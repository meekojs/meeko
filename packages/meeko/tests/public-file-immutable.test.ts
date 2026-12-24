import assert from 'node:assert/strict'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import test from 'node:test'

import type { AssetManifest } from '../src/server/runtime/assets.ts'

import { loadConfiguredModules } from '../src/framework/config.ts'
import { buildProject } from '../src/framework/project.ts'
import { createNodeAssetReader } from '../src/node.ts'
import { linkRepositoryPackages, tempProject } from './helpers/temp-project.ts'

type Context = Parameters<typeof tempProject>[0]

const long = 'public, max-age=31536000, immutable'
const revalidate = 'public, max-age=0, must-revalidate'

/** A project whose module adds two public files with `immutable` set to `immutable`, one without it, and whose `public/` has another. */
async function project(context: Context, immutable: string): Promise<string> {
	const root = await tempProject(context, 'public-file-immutable')
	await linkRepositoryPackages(root)
	const sources: Record<string, string> = {
		'app/pages/index.meeko': '<template><p>x</p></template>\n',
		'public/logo.svg': '<svg xmlns="http://www.w3.org/2000/svg"/>\n',
		'modules/fonts/index.ts': `import { defineMeekoModule } from "@meekojs/meeko/framework";
export default defineMeekoModule({
  meta: { name: "fonts" },
  setup(_options, meeko) {
    meeko.addPublicFile("_fonts/inter-3f9a1c2b.woff2", "hashed", { immutable: ${immutable} });
    meeko.addPublicFile("_fonts/font name-ñ-9d8e7f6a.woff2", "encoded", { immutable: ${immutable} });
    meeko.addPublicFile("_fonts/mutable.woff2", "mutable");
  },
});
`,
		'meeko.config.ts': `export default { modules: ["./modules/fonts"], server: { adapter: "node" } };\n`,
	}
	for (const [path, source] of Object.entries(sources)) {
		await mkdir(dirname(join(root, path)), { recursive: true })
		await writeFile(join(root, path), source)
	}
	return root
}

test('a module declares which of its public files are immutable', { timeout: 60_000 }, async (context) => {
	const root = await project(context, 'true')
	const { modules } = await loadConfiguredModules(root)
	assert.deepEqual([...modules.publicFileImmutable].sort(), ['_fonts/font name-ñ-9d8e7f6a.woff2', '_fonts/inter-3f9a1c2b.woff2'])
})

test('immutable of a public file must be a boolean', { timeout: 60_000 }, async (context) => {
	const root = await project(context, '"yes" as never')
	await assert.rejects(loadConfiguredModules(root), /immutable del archivo público _fonts\/inter-3f9a1c2b\.woff2 debe ser un booleano/)
})

test('meeko build marks the immutable public files of a module in the asset manifest and the server answers with the long cache', { timeout: 180_000 }, async (context) => {
	const root = await project(context, 'true')
	const result = await buildProject(root, { adapter: 'node' })
	const { assets } = JSON.parse(await readFile(join(root, '.meeko', 'build', 'app-data.json'), 'utf8')) as { assets: AssetManifest }
	assert.equal(assets['/_fonts/inter-3f9a1c2b.woff2']?.immutable, true)
	assert.equal(assets['/_fonts/font%20name-%C3%B1-9d8e7f6a.woff2']?.immutable, true, 'the key is the URL pathname of the file')
	assert.equal(assets['/_fonts/mutable.woff2']?.immutable, undefined, 'a module file that does not declare it is not')
	assert.equal(assets['/logo.svg']?.immutable, undefined, 'nor is public/ of the application')
	const reader = createNodeAssetReader({ root: join(result.output, 'client'), assets })
	const cacheControl = async (pathname: string): Promise<string | null | undefined> => {
		const response = await reader.get(pathname, new Request(`http://localhost${pathname}`))
		await response?.body?.cancel()
		return response?.headers.get('cache-control')
	}
	assert.equal(await cacheControl('/_fonts/inter-3f9a1c2b.woff2'), long)
	assert.equal(await cacheControl('/_fonts/font%20name-%C3%B1-9d8e7f6a.woff2'), long)
	assert.equal(await cacheControl('/_fonts/mutable.woff2'), revalidate)
	assert.equal(await cacheControl('/logo.svg'), revalidate)
	assert.equal(await readFile(join(result.output, 'client', '_fonts', 'inter-3f9a1c2b.woff2'), 'utf8'), 'hashed')
})

test('meeko build warns about a CSS url() that nobody serves, not about a public file of a module', { timeout: 180_000 }, async (context) => {
	const root = await project(context, 'true')
	const face = (path: string): string => `@font-face { font-family: x; src: url("${path}") }\n`
	await mkdir(join(root, 'app', 'styles'), { recursive: true })
	await writeFile(join(root, 'app', 'styles', 'main.css'), ['/_fonts/mutable.woff2', '/_fonts/font%20name-%C3%B1-9d8e7f6a.woff2', '/_fonts/inter-3f9a1c2b.woff2#x', '/_fonts/missing.woff2'].map(face).join(''))
	const warnings: string[] = []
	context.mock.method(console, 'warn', (message: unknown) => void warnings.push(String(message)))
	await buildProject(root, { adapter: 'node' })
	assert.deepEqual(
		warnings.flatMap((warning) => /(\S+) referenced in/.exec(warning)?.[1] ?? []),
		['/_fonts/missing.woff2'],
	)
})
