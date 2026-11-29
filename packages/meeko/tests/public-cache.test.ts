import assert from 'node:assert/strict'
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import test from 'node:test'

import type { AssetManifest } from '../src/server/runtime/assets.ts'

import { loadMeekoConfig } from '../src/framework/config.ts'
import { buildProject } from '../src/framework/project.ts'
import { publicCacheFor } from '../src/framework/public-cache.ts'
import { createNodeAssetReader } from '../src/node.ts'
import { linkRepositoryPackages, tempProject } from './helpers/temp-project.ts'

type Context = Parameters<typeof tempProject>[0]

const revalidate = 'public, max-age=0, must-revalidate'
const long = 'public, max-age=31536000, immutable'

test('patterns: * stays in a segment, ** crosses them, the first match wins and false opts out', () => {
	const rules = { '/fonts/keep.woff2': false, '/fonts/**': 'long', '/*.png': 'day', '/**/*.svg': 'svg' } as const
	assert.equal(publicCacheFor(rules, '/fonts/a.woff2'), 'long')
	assert.equal(publicCacheFor(rules, '/fonts/deep/er/a.woff2'), 'long')
	assert.equal(publicCacheFor(rules, '/fonts/keep.woff2'), undefined, 'a matching false wins over the rules that follow')
	assert.equal(publicCacheFor(rules, '/logo.png'), 'day')
	assert.equal(publicCacheFor(rules, '/img/logo.png'), undefined, '* does not cross /')
	assert.equal(publicCacheFor(rules, '/logo.svg'), 'svg', '**/ also matches no folder')
	assert.equal(publicCacheFor(rules, '/a/b/logo.svg'), 'svg')
	assert.equal(publicCacheFor(rules, '/logo.svg.map'), undefined, 'the pattern is anchored')
	assert.equal(publicCacheFor({ '/a.b': 'x' }, '/aXb'), undefined, 'a . is literal')
})

test('patterns with repeated wildcards do not backtrack, and ** crosses a line break in a name', () => {
	const start = Date.now()
	assert.equal(publicCacheFor({ '/**********************x': 'slow' }, `/${'a'.repeat(200)}`), undefined)
	assert.equal(publicCacheFor({ '/**/**/**/**/**/**/**/**/*.png': 'deep' }, `/${'a/'.repeat(30)}b.jpg`), undefined)
	assert.equal(publicCacheFor({ '/**/**/*.png': 'deep' }, '/a/b/c.png'), 'deep')
	assert.equal(publicCacheFor({ '/***': 'all' }, '/a/b'), 'all')
	assert.ok(Date.now() - start < 1000, 'the expressions answer at once')
	assert.equal(publicCacheFor({ '/**': 'all' }, '/a\nb.png'), 'all')
})

test('precedence: a matching false stops the search', () => {
	const rules = { '/img/raw/**': false, '/img/**': 'long' } as const
	assert.equal(publicCacheFor(rules, '/img/raw/a.png'), undefined)
	assert.equal(publicCacheFor(rules, '/img/a.png'), 'long')
})

test('server.publicCache is validated when the configuration loads', { timeout: 60_000 }, async (context) => {
	const attempt = async (name: string, publicCache: string, adapter = 'node'): Promise<unknown> => {
		const root = await tempProject(context, `public-cache-${name}`)
		await writeFile(join(root, 'meeko.config.ts'), `export default { server: { adapter: ${JSON.stringify(adapter)}, publicCache: ${publicCache} } };\n`)
		return loadMeekoConfig(root)
	}
	await assert.doesNotReject(attempt('ok', `{ "/fonts/**": "public, max-age=60", "/x.png": false }`))
	await assert.rejects(attempt('key', `{ "fonts/**": "x" }`), /server\.publicCache "fonts\/\*\*" debe ser un patrón de ruta pública que empiece por \//)
	await assert.rejects(attempt('query', `{ "/a?b": "x" }`), /sin \?, # ni \\/)
	await assert.rejects(attempt('empty', `{ "/a": "  " }`), /Cache-Control no vacío o false/)
	await assert.rejects(attempt('type', `{ "/a": true }`), /Cache-Control no vacío o false/)
	await assert.rejects(attempt('newline', `{ "/a": "public\\nx: y" }`), /saltos de línea/)
	await assert.rejects(attempt('shape', `["/a"]`), /debe ser un objeto/)
	await assert.rejects(attempt('static', `{ "/a": "x" }`, 'static'), /necesita un adaptador con servidor/)
})

/** A project with a `public/` tree, a module file at /_mod and the given `publicCache`. */
async function project(context: Context, publicCache: string): Promise<string> {
	const root = await tempProject(context, 'public-cache-build')
	await linkRepositoryPackages(root)
	const sources: Record<string, string> = {
		'app/pages/index.meeko': '<template><p>x</p></template>\n',
		'public/fonts/a.woff2': 'font',
		'public/fonts/keep.woff2': 'keep',
		'public/logo.png': 'png',
		'public/other.txt': 'text',
		'modules/files/index.ts': `import { defineMeekoModule } from "@meekojs/meeko/framework";
export default defineMeekoModule({
  meta: { name: "files" },
  setup(_options, meeko) {
    meeko.addPublicFile("_mod/file.png", "module");
    meeko.addPublicFile("_mod/hashed-3f9a1c2b.woff2", "hashed", { immutable: true });
  },
});
`,
		'meeko.config.ts': `export default { modules: ["./modules/files"], server: { adapter: "node", publicCache: ${publicCache} } };\n`,
	}
	for (const [path, source] of Object.entries(sources)) {
		await mkdir(dirname(join(root, path)), { recursive: true })
		await writeFile(join(root, path), source)
	}
	return root
}

test('the Node server answers public/ files with the configured Cache-Control and leaves the rest alone', { timeout: 180_000 }, async (context) => {
	const root = await project(context, `{ "/fonts/keep.woff2": false, "/fonts/**": "${long}", "/**/*.png": "public, max-age=86400" }`)
	const result = await buildProject(root, { adapter: 'node' })
	const { assets } = JSON.parse(await readFile(join(root, '.meeko', 'build', 'app-data.json'), 'utf8')) as { assets: AssetManifest }
	assert.equal(assets['/fonts/a.woff2']?.cacheControl, long)
	assert.equal(assets['/fonts/keep.woff2']?.cacheControl, undefined)
	assert.equal(assets['/_mod/file.png']?.cacheControl, undefined, 'a module file is not public/ of the application')
	const reader = createNodeAssetReader({ root: join(result.output, 'client'), assets })
	const cacheControl = async (pathname: string): Promise<string | null | undefined> => {
		const response = await reader.get(pathname, new Request(`http://localhost${pathname}`))
		await response?.body?.cancel()
		return response?.headers.get('cache-control')
	}
	assert.equal(await cacheControl('/fonts/a.woff2'), long)
	assert.equal(await cacheControl('/logo.png'), 'public, max-age=86400')
	assert.equal(await cacheControl('/fonts/keep.woff2'), revalidate, 'false keeps the default')
	assert.equal(await cacheControl('/other.txt'), revalidate, 'no rule matches')
	assert.equal(await cacheControl('/_mod/file.png'), revalidate, 'a module file is not touched by /**/*.png')
	assert.equal(await cacheControl('/_mod/hashed-3f9a1c2b.woff2'), long, 'module immutable files keep theirs')
	const hashed = Object.entries(assets).filter(([key, record]) => key.startsWith('/assets/') && record.immutable)
	assert.ok(hashed.length > 0, 'the hashed build output stays immutable')
	for (const [key, record] of hashed) assert.equal(record.cacheControl, undefined, key)
	await rm(join(result.output, '..'), { recursive: true, force: true })
})
