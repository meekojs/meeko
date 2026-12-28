import assert from 'node:assert/strict'
import { execFile } from 'node:child_process'
import { existsSync } from 'node:fs'
import { readdir, readFile, rm, stat, symlink } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import test, { type TestContext } from 'node:test'
import { pathToFileURL } from 'node:url'
import { promisify } from 'node:util'

import { buildModule } from '../src/framework/build-module.ts'
import { linkRepositoryPackages, tempProject, writeProjectFiles } from './helpers/temp-project.ts'

const card = `<script lang="ts">
	import type { Tone } from '../runtime/tone'
	const { tone = 'calm' } = defineProps<{ tone?: Tone }>()
</script>
<template><p bind:data-tone="tone">Tarjeta</p></template>
`

/** A package with a module, as its author writes it: local imports without extension and its own files by URL. */
async function modulePackage(context: TestContext, files: Readonly<Record<string, string>> = {}, compilerOptions: object = {}): Promise<string> {
	const root = await tempProject(context, 'build-module-')
	await writeProjectFiles(root, {
		'package.json': JSON.stringify({ name: 'kit', type: 'module', exports: { '.': { types: './dist/index.d.ts', default: './dist/index.js' } } }),
		'tsconfig.json': JSON.stringify({ compilerOptions: { target: 'esnext', module: 'esnext', moduleResolution: 'bundler', strict: true, skipLibCheck: true, verbatimModuleSyntax: true, types: [], ...compilerOptions }, include: ['src/**/*.ts'], exclude: ['**/*.test.ts'] }),
		'src/index.ts': "export { tones } from './runtime'\nexport type { Tone } from './runtime/tone'\nexport type Other = import('./runtime/tone').Tone\nexport const plugin = new URL('./runtime/plugin.ts', import.meta.url)\nexport const load = () => import('./runtime/plugin')\n",
		'src/runtime/index.ts': "import type { Tone } from './tone'\n\n// The names in a comment, such as `KitDialog`, are not in use.\nexport const tones: readonly Tone[] = /* @__PURE__ */ Object.freeze(['calm', 'loud'])\n",
		'src/runtime/tone.ts': "export type Tone = 'calm' | 'loud'\n",
		'src/runtime/plugin.ts': 'export default 1\n',
		'src/components/Card.meeko': card,
		'src/components/card.css': '.kit-card { color: red; }\n',
		...files,
	})
	await linkRepositoryPackages(root)
	return root
}

const filesOf = async (directory: string): Promise<string[]> =>
	(await readdir(directory, { recursive: true, withFileTypes: true }))
		.filter((entry) => entry.isFile())
		.map((entry) =>
			join(entry.parentPath, entry.name)
				.slice(directory.length + 1)
				.replaceAll('\\', '/'),
		)
		.sort()

const compiled = (name: string): string[] => [`${name}.d.ts`, `${name}.js`, `${name}.js.map`]

test('a module is published with one file per source, and its paths work in Node and in a strict NodeNext consumer', async (context) => {
	const root = await modulePackage(context)
	const result = await buildModule(root)
	const dist = join(root, 'dist')
	assert.deepEqual({ modules: result.modules, components: result.components, diagnostics: result.diagnostics }, { modules: 4, components: 1, diagnostics: [] })
	assert.deepEqual(await filesOf(dist), ['components/Card.d.meeko.ts', 'components/Card.meeko', 'components/card.css', ...compiled('index'), ...compiled('runtime/index'), ...compiled('runtime/plugin'), ...compiled('runtime/tone')])
	assert.equal(
		(await readdir(root)).some((name) => name.startsWith('.dist-building')),
		false,
	)

	const entry = (await import(pathToFileURL(join(dist, 'index.js')).href)) as { tones: string[]; plugin: URL; load(): Promise<{ default: number }> }
	assert.deepEqual(entry.tones, ['calm', 'loud'])
	assert.equal(entry.plugin.href, pathToFileURL(join(dist, 'runtime/plugin.js')).href)
	assert.equal((await entry.load()).default, 1)

	assert.equal(await readFile(join(dist, 'components/Card.meeko'), 'utf8'), card)
	assert.match(await readFile(join(dist, 'components/Card.d.meeko.ts'), 'utf8'), /'\.\.\/runtime\/tone\.js'/)
	await writeProjectFiles(root, { 'consumer.ts': "import type * as Card from './dist/components/Card.meeko'\nimport { tones, type Other } from './dist/index.js'\nexport const tone: Other | undefined = tones[0]\nexport type Props = Card.ComponentProps\n" })
	const tsc = resolve('node_modules/typescript/bin/tsc')
	await promisify(execFile)(process.execPath, [tsc, '--ignoreConfig', '--noEmit', '--strict', '--skipLibCheck', '--allowArbitraryExtensions', '--module', 'nodenext', '--moduleResolution', 'nodenext', '--types', '', join(root, 'consumer.ts')], { windowsHide: true })
})

test('the published JavaScript keeps the annotations and leaves out the other comments, with a map to the original text', async (context) => {
	const root = await modulePackage(context)
	await buildModule(root)
	const code = await readFile(join(root, 'dist/runtime/index.js'), 'utf8')
	// `meeko build` would take the name in a comment for a component in use.
	assert.doesNotMatch(code, /KitDialog/)
	assert.match(code, /\/\* @__PURE__ \*\/ Object\.freeze/)
	const map = JSON.parse(await readFile(join(root, 'dist/runtime/index.js.map'), 'utf8')) as { sources: string[]; sourcesContent: string[] }
	assert.deepEqual(map.sources, ['../../src/runtime/index.ts'])
	assert.deepEqual(map.sourcesContent, [await readFile(join(root, 'src/runtime/index.ts'), 'utf8')])
})

test('another build writes only what changed and removes what has no source', async (context) => {
	const root = await modulePackage(context, { 'src/old/Gone.meeko': '<template><p>old</p></template>', 'src/old/gone.ts': 'export const gone = 1\n' })
	const dist = join(root, 'dist')
	await buildModule(root)
	const written = async (file: string): Promise<number> => (await stat(join(dist, file))).mtimeMs
	const before = await written('components/Card.meeko')
	await rm(join(root, 'src/old'), { recursive: true })
	await writeProjectFiles(root, { 'src/runtime/plugin.ts': 'export default 2\n' })
	await buildModule(root)
	assert.equal(existsSync(join(dist, 'old')), false)
	assert.match(await readFile(join(dist, 'runtime/plugin.js'), 'utf8'), /2/)
	assert.equal(await written('components/Card.meeko'), before)
})

test('the options of the tsconfig that are for another build do not change this one', async (context) => {
	const root = await modulePackage(context, { 'src/runtime/tone.test.ts': 'export const testing = true\n' }, { composite: true, incremental: true, tsBuildInfoFile: './tsconfig.tsbuildinfo', declarationMap: true, declarationDir: './types' })
	await buildModule(root)
	const files = await filesOf(join(root, 'dist'))
	// The second one finds everything up to date in the record of an incremental build.
	await buildModule(root)
	assert.deepEqual(await filesOf(join(root, 'dist')), files)
	assert.deepEqual(
		files.filter((file) => file.startsWith('runtime/tone')),
		compiled('runtime/tone'),
	)
	assert.equal(existsSync(join(root, 'types')), false)
	assert.doesNotMatch(await readFile(join(root, 'dist/index.d.ts'), 'utf8'), /sourceMappingURL/)
})

test('the class fields follow the target of the package', async (context) => {
	const fields = "class Base {\n\tconstructor() { this.init() }\n\tinit(): void {}\n}\nexport class Kid extends Base {\n\tvalue?: string\n\toverride init(): void { this.value = 'set' }\n}\n"
	const root = await modulePackage(context, { 'src/kid.ts': fields }, { target: 'es2021' })
	await buildModule(root)
	const { Kid } = (await import(pathToFileURL(join(root, 'dist/kid.js')).href)) as { Kid: new () => { value?: string } }
	assert.equal(new Kid().value, 'set')
})

test('JavaScript with declarations of its own keeps its types', async (context) => {
	const root = await modulePackage(context, {
		'src/legacy.js': 'export const legacy = 1\n',
		'src/legacy.d.ts': "import type { Tone } from './runtime/tone'\nexport declare const legacy: number\nexport type LegacyTone = Tone\n",
		'src/shapes.d.ts': 'export interface Shape { readonly sides: number }\n',
		'src/entry.ts': "export { legacy } from './legacy'\nexport type { Shape } from './shapes'\n",
	})
	await buildModule(root)
	const dist = (file: string): Promise<string> => readFile(join(root, 'dist', file), 'utf8')
	assert.equal(((await import(pathToFileURL(join(root, 'dist/entry.js')).href)) as { legacy: number }).legacy, 1)
	assert.match(await dist('entry.d.ts'), /'\.\/legacy\.js'[\s\S]*'\.\/shapes\.js'/)
	assert.match(await dist('legacy.d.ts'), /'\.\/runtime\/tone\.js'/)
	assert.match(await dist('shapes.d.ts'), /sides/)
})

test('a component that imports a .ts by its extension is published with the path of its .js', async (context) => {
	const root = await modulePackage(context, { 'src/components/Card.meeko': card.replace('runtime/tone', 'runtime/tone.ts') }, { allowImportingTsExtensions: true, noEmit: true })
	assert.deepEqual((await buildModule(root)).diagnostics, [])
	assert.equal(await readFile(join(root, 'dist/components/Card.meeko'), 'utf8'), card.replace('runtime/tone', 'runtime/tone.js'))
})

test('a link to a file of another folder is published as a file', { skip: process.platform === 'win32' && 'a link needs permissions' }, async (context) => {
	const root = await modulePackage(context, { 'shared/theme.css': 'p { color: red; }\n' })
	await symlink('../shared/theme.css', join(root, 'src/theme.css'))
	await buildModule(root)
	assert.equal(await readFile(join(root, 'dist/theme.css'), 'utf8'), 'p { color: red; }\n')
})

for (const { title, files = {}, options, exclude, message } of [
	{ title: 'a type exported as a value', files: { 'src/names.ts': "import { tones } from './runtime'\nimport { Tone } from './runtime/tone'\nexport { Tone, tones }\n" }, options: { verbatimModuleSyntax: false }, message: /TypeScript encontró errores/ },
	{ title: 'a .tsx', files: { 'src/view.tsx': 'export const view = 1\n' }, message: /src\/view\.tsx: un módulo sólo compila archivos \.ts/ },
	{ title: 'an import of an excluded file', exclude: ['runtime/index.ts'], message: /usaría \.\/runtime\/index\.js, que no se publica/ },
	{ title: 'the URL of an excluded file', exclude: ['runtime/plugin.ts'], message: /usaría \.\/runtime\/plugin\.js, que no se publica/ },
] as { title: string; files?: Record<string, string>; options?: object; exclude?: string[]; message: RegExp }[]) {
	test(`${title} stops the build instead of publishing a package that does not load`, async (context) => {
		const root = await modulePackage(context, files, options)
		await assert.rejects(buildModule(root, exclude ? { exclude } : {}), message)
		assert.equal(existsSync(join(root, 'dist')), false)
	})
}

test('two processes can build the same package at once', async (context) => {
	const root = await modulePackage(context)
	// Of a build that was interrupted: no process has this number.
	await writeProjectFiles(root, { '.dist-building-4194999/index.js': '' })
	const cli = resolve('src/cli.ts')
	const build = (): Promise<unknown> => promisify(execFile)(process.execPath, ['--import', 'tsx', cli, 'build-module', root], { windowsHide: true, timeout: 60_000 })
	await Promise.all([build(), build()])
	assert.equal((await filesOf(join(root, 'dist'))).length, 15)
	assert.deepEqual(
		(await readdir(root)).filter((name) => name.startsWith('.dist-building')),
		[],
	)
})

test('exclude leaves files of src/ out of the package', async (context) => {
	const root = await modulePackage(context, { 'src/runtime/tone.test.ts': 'export const testing = true\n' })
	await buildModule(root, { exclude: ['**/*.test.ts', '**/*.css'] })
	assert.deepEqual(
		(await filesOf(join(root, 'dist'))).filter((file) => /test|css/.test(file)),
		[],
	)
})

test('a component with an error is reported in src/ and the published components stay as they were', async (context) => {
	const root = await modulePackage(context)
	await buildModule(root)
	await writeProjectFiles(root, { 'src/components/Card.meeko': card.replace("'calm'", '1') })
	const { diagnostics } = await buildModule(root)
	assert.deepEqual([...new Set(diagnostics.map(({ filename }) => filename))], [join(root, 'src/components/Card.meeko')])
	assert.equal(await readFile(join(root, 'dist/components/Card.meeko'), 'utf8'), card)
	assert.equal(
		(await readdir(root)).some((name) => name.startsWith('.dist-building')),
		false,
	)
})

test('a type error in a .ts leaves dist/ as it was', async (context) => {
	const root = await modulePackage(context)
	await buildModule(root)
	await writeProjectFiles(root, { 'src/runtime/plugin.ts': "export default 'text' satisfies number\n" })
	await assert.rejects(buildModule(root), /TypeScript encontró errores/)
	assert.match(await readFile(join(root, 'dist/runtime/plugin.js'), 'utf8'), /1/)
})

for (const { title, files, message } of [
	{ title: 'without src/', files: { 'tsconfig.json': '{}' }, message: /Falta la carpeta src/ },
	{ title: 'without tsconfig.json', files: { 'src/index.ts': '' }, message: /Falta el tsconfig\.json/ },
]) {
	test(`a folder ${title} is not a module to build`, async (context) => {
		const root = await tempProject(context, 'build-module-')
		await writeProjectFiles(root, files)
		await assert.rejects(buildModule(root), message)
	})
}
