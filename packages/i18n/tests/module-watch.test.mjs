// The module declares its catalogs with `addWatchFile`, so `meeko dev` runs its setup again when one
// changes and messages.d.ts follows the keys without a restart. The dev side is covered by
// packages/meeko/tests/framework-module-watch.test.ts.
import assert from 'node:assert/strict'
import { mkdir, mkdtemp, realpath, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'

const { default: i18n } = await import('../dist/module.js')

/** What the setup calls on `meeko`, recorded; the rest of the context does nothing. */
function context(rootDir, { watch = true } = {}) {
	const calls = { watched: [], types: new Map() }
	const meeko = {
		rootDir,
		dev: true,
		config: {},
		hooks: { hook: () => () => {} },
		extendRoutes() {},
		addTypeTemplate: (name, contents) => calls.types.set(name, contents),
		addVitePlugin() {},
		addPlugin() {},
		addComponentsDir() {},
		addAutoImports() {},
		...(watch ? { addWatchFile: (files) => calls.watched.push(...(Array.isArray(files) ? files : [files])) } : {}),
	}
	return { calls, meeko }
}

test('the module watches every catalog file it reads, once, by its real path', async (t) => {
	const root = await realpath(await mkdtemp(join(tmpdir(), 'meeko-i18n-watch-')))
	t.after(() => rm(root, { recursive: true, force: true }))
	await mkdir(join(root, 'locales'), { recursive: true })
	await writeFile(join(root, 'locales', 'es.json'), '{"hello":"Hola"}')
	await writeFile(join(root, 'locales', 'en.json'), '{"hello":"Hello"}')
	await writeFile(join(root, 'locales', 'docs.json'), '{"docs.title":"Docs"}')
	// Two locales may share a namespace file: it is watched once.
	const options = { defaultLocale: 'es', catalogs: { es: { common: 'locales/es.json', docs: 'locales/docs.json' }, en: { common: 'locales/en.json', docs: './locales/docs.json' } } }
	const { calls, meeko } = context(root)
	await i18n.setup(options, meeko)
	assert.deepEqual(
		calls.watched.sort(),
		['docs.json', 'en.json', 'es.json'].map((name) => join(root, 'locales', name)),
	)
	assert.match(calls.types.get('messages.d.ts'), /"hello": \{ {2}\};/)
	// An earlier Meeko, without addWatchFile, still runs the module.
	const earlier = context(root, { watch: false })
	await i18n.setup(options, earlier.meeko)
	assert.ok(earlier.calls.types.has('messages.d.ts'))
})
