import type { ChildProcess } from 'node:child_process'

import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { cp, readFile } from 'node:fs/promises'
import { createServer } from 'node:net'
import { join } from 'node:path'
import { test } from 'node:test'
import { transformWithOxc } from 'vite'

import type { AutoImport } from '../src/autoimports/registry.ts'

import { componentImports } from '../src/framework/dependency-scan.ts'
import { writeFrameworkApp } from './helpers/framework-app.ts'
import { repositoryRoot, stopChild, tempProject, writeProjectFiles } from './helpers/temp-project.ts'

/** The dependencies that Vite has optimized, once it has written them. */
async function optimizedDependencies(root: string): Promise<Record<string, { src: string }>> {
	const { optimized } = JSON.parse(await readFile(join(root, 'node_modules', '.vite', 'deps', '_metadata.json'), 'utf8')) as { optimized: Record<string, { src: string }> }
	return Object.fromEntries(Object.entries(optimized).filter(([name]) => !name.startsWith('@meekojs/')))
}

/** Waits for the optimizer, which answers with the runtime once it has written its result. */
const optimizerReady = async (origin: string): Promise<string> => load(origin, optimizedUrl(await load(origin, '/.meeko/generated/entry-client.ts'), '@meekojs_meeko_framework'))

async function freePort(): Promise<number> {
	const server = createServer().listen(0, '127.0.0.1')
	await once(server, 'listening')
	const address = server.address()
	assert.ok(address && typeof address !== 'string')
	server.close()
	await once(server, 'close')
	return address.port
}

/** A package that uses the runtime, as `@meekojs/utils/composables` does. */
const runtimePackage = (name: string): Record<string, string> => ({
	[`node_modules/${name}/package.json`]: JSON.stringify({ name, version: '1.0.0', type: 'module', exports: './index.js' }),
	[`node_modules/${name}/index.js`]: 'import { onMounted } from "@meekojs/meeko";\nexport const useLate = () => onMounted(() => {});\n',
})

const page = (script: string, template = '<p>Page</p>', server = ''): string => `${server}<script lang="ts">\n${script}\n</script>\n<template>${template}</template>\n`

/**
 * Runs `meeko dev` without Vite's cache on an application with an installed copy of Meeko: a linked
 * one is served as source, without the optimizer.
 */
async function startInstalledApp(context: { after(fn: () => Promise<void>): void }, files: Readonly<Record<string, string | Uint8Array>>): Promise<{ root: string; origin: string; logs: () => string }> {
	let child: ChildProcess | undefined
	const root = await tempProject(context, 'dependency-scan', () => stopChild(child))
	await writeFrameworkApp(root)
	await writeProjectFiles(root, files)
	const installed = join(root, 'node_modules', '@meekojs', 'meeko')
	for (const entry of ['package.json', 'dist', 'bin']) await cp(join(repositoryRoot, entry), join(installed, entry), { recursive: true })
	const port = await freePort()
	const running = spawn(process.execPath, [join(installed, 'dist', 'cli.js'), 'dev', root], {
		cwd: root,
		env: { ...process.env, PORT: String(port), MEEKO_HMR_PORT: String(await freePort()), MEEKO_EDITOR_BRIDGE: '0', PORTLESS: '0' },
		stdio: ['ignore', 'pipe', 'pipe'],
		windowsHide: true,
	})
	child = running
	let logs = ''
	for (const stream of [running.stdout, running.stderr]) stream.on('data', (chunk: Buffer) => (logs += chunk.toString()))
	const start = Date.now()
	while (!logs.includes(`http://localhost:${port}\n`)) {
		if (running.exitCode !== null || Date.now() - start > 30_000) throw new Error(`meeko dev did not listen: ${logs}`)
		await new Promise((done) => setTimeout(done, 25))
	}
	return { root, origin: `http://127.0.0.1:${port}`, logs: () => logs }
}

const load = async (origin: string, path: string): Promise<string> => {
	const response = await fetch(new URL(path, origin))
	const code = await response.text()
	assert.equal(response.status, 200, `${path}: ${code}`)
	return code
}

/** The URL with which `code` imports the optimized dependency `name`. */
function optimizedUrl(code: string, name: string): string {
	const url = new RegExp(String.raw`"(/[^"]*/deps/${name}\.js\?v=[^"]+)"`).exec(code)?.[1]
	assert.ok(url, `${name} is not an optimized import of: ${code}`)
	return url
}

/** The URL with which the module at `path` imports a file of the package `name`, optimized or not. */
async function importedUrl(origin: string, path: string, name: string): Promise<string> {
	const url = new RegExp(String.raw`"(/[^"]*(?:deps|node_modules)/[^"]*${name}[^"]*\.js[^"]*)"`).exec(await load(origin, path))?.[1]
	assert.ok(url, `${path} imports ${name}`)
	return url
}

/** The version of the shared chunks, the runtime among them, that an optimized module imports. */
const chunkVersions = (code: string): Set<string> => new Set(Array.from(code.matchAll(/from\s*"[^"]+\?v=([^"&]+)"/g), ([, version]) => version!))

test('the first visit to a page whose package no other page imports keeps a single runtime', { timeout: 90_000 }, async (context) => {
	const { origin, logs } = await startInstalledApp(context, {
		...runtimePackage('late-package'),
		'app/pages/later.meeko': page('import { useLate } from "late-package";\nuseLate();'),
	})
	const framework = await optimizerReady(origin)
	const late = await load(origin, optimizedUrl(await load(origin, '/app/pages/later.meeko?import'), 'late-package'))
	assert.equal(chunkVersions(framework).size, 1, framework)
	assert.deepEqual(chunkVersions(late), chunkVersions(framework), logs())
})

test('the dependency scan finds what the browser imports from every page, and nothing else', { timeout: 90_000 }, async (context) => {
	const found = ['late-script', 'late-composable', 'late-template', 'late-component', 'late-sidecar', 'late-plugin']
	const absent = ['server-only', 'only-types', 'excluded-package']
	const broken = ['not-installed', '../utils/unfinished.ts', '../utils/unfinished.js', '../utils/unfinished.mjs', '../../shared/outside']
	const { root, origin, logs } = await startInstalledApp(context, {
		...Object.assign({}, ...[...found, ...absent].map(runtimePackage)),
		'meeko.config.ts': 'import { defineMeekoConfig } from "@meekojs/meeko/framework";\n\nexport default defineMeekoConfig({ modules: ["./modules/exclude"] });\n',
		'modules/exclude.ts': `import { defineMeekoModule } from "@meekojs/meeko/framework";

export default defineMeekoModule({
	meta: { name: "exclude" },
	setup: (_options, meeko) => meeko.addVitePlugin({ name: "exclude", config: () => ({ optimizeDeps: { exclude: ["excluded-package"] } }) }),
});
`,
		'app/pages/script.meeko': page('import { useLate } from "late-script";\nimport { useLate as other } from "excluded-package";\nimport type { Late } from "only-types";\nuseLate();\nother();\nconst late: Late | undefined = undefined;', '<p>{String(late)}</p>', '<script server lang="ts">\nimport { useLate } from "server-only";\nexport const data = String(useLate);\n</script>\n'),
		// Autoimports: a composable from the script, a value and a component from the template.
		'app/pages/autoimport.meeko': page('useComposed();', '<LateCard /><p>{lateLabel()}</p>'),
		'app/composables/useComposed.ts': 'import { useLate } from "late-composable";\nexport const useComposed = () => useLate();\n',
		'app/utils/lateLabel.ts': 'import { useLate } from "late-template";\nexport const lateLabel = () => typeof useLate;\n',
		'app/components/LateCard.meeko': page('import { useLate } from "late-component";\nuseLate();'),
		'app/pages/browser.meeko': page('const props = defineProps<{ data?: unknown }>();', '<p>{String(props.data)}</p>', '<script server lang="ts">\nimport { useLate } from "late-sidecar";\nexport const route = definePage({ render: "client", load: () => typeof useLate });\n</script>\n'),
		'app/plugins/late.client.ts': 'import { useLate } from "late-plugin";\nexport default defineMeekoPlugin(() => void useLate);\n',
		// A page that cannot load must not leave the others without their dependencies.
		...Object.fromEntries(broken.map((specifier, index) => [`app/pages/broken${index}.meeko`, page(`import * as value from "${specifier}";\nconst label = String(value);`, '<p>{label}</p>')])),
		...Object.fromEntries(['ts', 'js', 'mjs'].map((extension) => [`app/utils/unfinished.${extension}`, 'export const value = (;\n'])),
		'shared/outside.ts': 'export { lateLabel } from "@/utils/lateLabel";\n',
	})
	await optimizerReady(origin)
	assert.deepEqual(Object.keys(await optimizedDependencies(root)).toSorted(), found.toSorted(), logs())
})

/** A package whose browser entry is `index.js`, with other files beside it. */
const packageWith = (name: string, index: string, files: Readonly<Record<string, string>> = {}): Record<string, string> => ({
	[`node_modules/${name}/package.json`]: JSON.stringify({ name, version: '1.0.0', type: 'module', exports: './index.js' }),
	...Object.fromEntries(Object.entries({ 'index.js': index, ...files }).map(([file, content]) => [`node_modules/${name}/${file}`, content])),
})

/** Files that the package `owner` brings in its own `node_modules`. */
const nestedIn = (owner: string, files: Readonly<Record<string, string>>): Record<string, string> => Object.fromEntries(Object.entries(files).map(([file, content]) => [`node_modules/${owner}/${file}`, content]))

test('a package that Vite cannot bundle leaves the rest of the application working', { timeout: 90_000 }, async (context) => {
	const broken = {
		'native-addon': packageWith('native-addon', 'import { createRequire } from "node:module";\nimport addon from "./addon.node";\nexport const value = addon ?? createRequire;\n', { 'addon.node': '\u007fELF\u0000\u0001 not JavaScript' }),
		'component-reexport': packageWith('component-reexport', 'export { hydrate as value } from "./Card.meeko";\n', { 'Card.meeko': page('const label = "card";', '<p>{label}</p>') }),
		'syntax-error': packageWith('syntax-error', 'export const value = (;\n'),
		'missing-export': packageWith('missing-export', 'import { absent } from "./other.js";\nexport const value = absent;\n', { 'other.js': 'export const present = 1;\n' }),
		'missing-file': packageWith('missing-file', 'export { value } from "./absent.js";\n'),
		// Vite reads as JavaScript any file that is not in its list of assets.
		'shader-import': packageWith('shader-import', 'import shader from "./wave.glsl";\nexport const value = shader;\n', { 'wave.glsl': 'precision mediump float;\n' }),
	}
	// What Vite leaves out of the bundle does not make a package a broken one.
	const assets = packageWith('with-assets', 'import "./style.css";\nimport logo from "./logo.svg";\nimport remote from "https://example.com/remote.js";\nexport const value = [logo, remote];\n', { 'style.css': 'p { color: red; }\n', 'logo.svg': '<svg xmlns="http://www.w3.org/2000/svg"></svg>\n' })
	const { root, origin, logs } = await startInstalledApp(context, {
		...runtimePackage('late-package'),
		'app/pages/later.meeko': page('import { useLate } from "late-package";\nuseLate();'),
		...assets,
		'app/pages/assets.meeko': page('onMounted(async () => void (await import("with-assets")));'),
		...Object.assign({}, ...Object.values(broken)),
		// The scan reads what a component of a package imports, where the same errors must not stop it.
		...packageWith('kit', '', { 'Card.meeko': page([...Object.keys(broken), 'broken-commonjs', 'latin1-package', 'not-installed'].map((name, index) => `import { value as value${index} } from "${name}";\nvoid value${index};`).join('\n')), 'package.json': JSON.stringify({ name: 'kit', version: '1.0.0', type: 'module', exports: { './*': './*' } }) }),
		...packageWith('broken-commonjs', 'exports.value = require("node:fs") || require("./absent") || require("not-installed");\n', { 'package.json': JSON.stringify({ name: 'broken-commonjs', version: '1.0.0', main: './index.js' }) }),
		// Not UTF-8, which Rolldown refuses to read by itself.
		...packageWith('latin1-package', ''),
		'node_modules/latin1-package/index.js': Buffer.from('/* España */\nexport const value = 1;\n', 'latin1'),
		'app/pages/kit.meeko': page('onMounted(async () => void (await import("kit/Card.meeko")));'),
		...Object.fromEntries(Object.keys(broken).map((name) => [`app/pages/${name}.meeko`, page(`onMounted(async () => void (await import("${name}")));`)])),
	})
	await optimizerReady(origin)
	assert.deepEqual(Object.keys(await optimizedDependencies(root)).toSorted(), ['late-package', 'with-assets'], logs())
	// An import that the scan could not see, as with Vite's cache.
	const added = packageWith('added-later', 'export const value = (;\n')
	await writeProjectFiles(root, { ...added, 'app/utils/added.ts': 'export const added = () => import("added-later");\n' })
	const importers = { ...Object.fromEntries(Object.keys(broken).map((name) => [name, `/app/pages/${name}.meeko?import`])), 'added-later': '/app/utils/added.ts' }
	for (const [name, importer] of Object.entries(importers)) {
		assert.match(await load(origin, importer), new RegExp(String.raw`"/node_modules/${name}/index\.js`), `${name} is not optimized`)
		assert.match(logs(), new RegExp(String.raw`"${name}".*optimizeDeps\.exclude`), `the terminal names ${name}`)
	}
})

test('the application gets its own version of a package that a component of node_modules nests', { timeout: 90_000 }, async (context) => {
	const component = (name: string, template = ''): string => page(`import { version } from "${name}";`, `${template}<p>{version}</p>`)
	const { root, origin, logs } = await startInstalledApp(context, {
		'meeko.config.ts': 'import { defineMeekoConfig } from "@meekojs/meeko/framework";\n\nexport default defineMeekoConfig({ extends: ["./node_modules/layer"] });\n',
		...packageWith('shared-dependency', 'export const version = "application";\n'),
		// The scan reaches the component of the package before the import of the application.
		...packageWith('kit', '', { 'Card.meeko': component('shared-dependency'), 'package.json': JSON.stringify({ name: 'kit', version: '1.0.0', type: 'module', exports: { './*': './*' } }) }),
		...nestedIn('kit', packageWith('shared-dependency', 'export const version = "kit";\n')),
		'app/pages/card.meeko': page('import * as Card from "kit/Card.meeko";', '<Card />'),
		'app/pages/deep.meeko': page('import { first } from "../utils/first";', '<p>{first}</p>'),
		'app/utils/first.ts': 'export { second as first } from "./second";\n',
		'app/utils/second.ts': 'export { version as second } from "shared-dependency";\n',
		// An installed layer is a package too, and what it imports is served from its own folder.
		...packageWith('layer', '', { 'app/pages/layer.meeko': component('layer-dependency', '<LayerCard />'), 'app/components/LayerCard.meeko': component('layer-dependency'), 'app/components/LayerCard.d.meeko.ts': 'export {};\n' }),
		...nestedIn('layer', packageWith('layer-dependency', 'export const version = "layer";\n')),
	})
	await optimizerReady(origin)
	assert.deepEqual(
		Object.entries(await optimizedDependencies(root)).map(([name, { src }]) => [name, src]),
		[
			['node_modules/kit/node_modules/shared-dependency/index.js > shared-dependency', '../../kit/node_modules/shared-dependency/index.js'],
			['shared-dependency', '../../shared-dependency/index.js'],
		],
		logs(),
	)
	for (const file of ['pages/layer', 'components/LayerCard']) {
		assert.match(await load(origin, `/node_modules/layer/app/${file}.meeko?import`), /"\/node_modules\/layer\/node_modules\/layer-dependency\/index\.js/)
	}
})

test('a component of node_modules gets the version of a dependency that its package nests', { timeout: 90_000 }, async (context) => {
	const commonjs = (name: string, version: string): Record<string, string> => packageWith(name, `exports.version = "${version}";\n`, { 'package.json': JSON.stringify({ name, version: '1.0.0', main: './index.js' }) })
	const names = ['esm-dependency', 'cjs-dependency', 'same-dependency', 'deduped-dependency', 'late-dependency', 'broken-dependency', 'runtime-package']
	const use = (name: string): string => `import * as value from "${name}";\nconst label = String(value);`
	const { root, origin, logs } = await startInstalledApp(context, {
		'meeko.config.ts': 'import { defineMeekoConfig } from "@meekojs/meeko/framework";\n\nexport default defineMeekoConfig({ modules: ["./modules/dedupe"] });\n',
		'modules/dedupe.ts': `import { defineMeekoModule } from "@meekojs/meeko/framework";

export default defineMeekoModule({
	meta: { name: "dedupe" },
	setup: (_options, meeko) => meeko.addVitePlugin({ name: "dedupe", config: () => ({ resolve: { dedupe: ["deduped-dependency"] } }) }),
});
`,
		...packageWith('esm-dependency', 'export const version = "application";\n'),
		...commonjs('cjs-dependency', 'application'),
		...packageWith('same-dependency', 'export const version = "application";\n'),
		...packageWith('deduped-dependency', 'export const version = "application";\n'),
		...packageWith('late-dependency', 'export const version = "application";\n'),
		...packageWith('broken-dependency', 'export const version = "application";\n'),
		...runtimePackage('runtime-package'),
		...packageWith('kit', '', {
			...Object.fromEntries(names.map((name) => [`${name}.meeko`, page(use(name), '<p>{label}</p>')])),
			'package.json': JSON.stringify({ name: 'kit', version: '1.0.0', type: 'module', exports: { './*': './*' } }),
		}),
		...nestedIn('kit', {
			...packageWith('esm-dependency', 'export const version = "kit";\n'),
			...commonjs('cjs-dependency', 'kit'),
			...packageWith('deduped-dependency', 'export const version = "kit";\n'),
			...packageWith('late-dependency', 'export const version = "kit";\n'),
			...packageWith('broken-dependency', 'export const version = (;\n'),
			...runtimePackage('runtime-package'),
		}),
		...Object.fromEntries(names.map((name) => [`app/pages/${name}.meeko`, page(use(name), '<p>{label}</p>')])),
		// The application imports the component later, as with Vite's cache.
		...Object.fromEntries(names.filter((name) => name !== 'late-dependency').map((name) => [`app/pages/kit-${name}.meeko`, page(`import * as Card from "kit/${name}.meeko";`, '<Card />')])),
	})
	const framework = await optimizerReady(origin)
	const scanned = Object.values(await optimizedDependencies(root)).map(({ src }) => src)
	const nested = (name: string): string => `../../kit/node_modules/${name}/index.js`
	assert.deepEqual(scanned.filter((src) => src.includes('/kit/')).toSorted(), ['cjs-dependency', 'esm-dependency', 'runtime-package'].map(nested), logs())
	const fromApplication = (name: string): Promise<string> => importedUrl(origin, `/app/pages/${name}.meeko?import`, name)
	const fromKit = (name: string): Promise<string> => importedUrl(origin, `/node_modules/kit/${name}.meeko?import`, name)
	// Every package shares the runtime of the application.
	const runtimeUser = await load(origin, await fromKit('runtime-package'))
	assert.deepEqual(chunkVersions(runtimeUser), chunkVersions(framework))
	assert.equal(await importedUrl(origin, '/node_modules/kit/esm-dependency.meeko?import', '@meekojs_meeko_internal'), await importedUrl(origin, '/app/pages/esm-dependency.meeko?import', '@meekojs_meeko_internal'))
	for (const name of ['esm-dependency', 'cjs-dependency']) {
		assert.match(await load(origin, await fromApplication(name)), /version = "application"/, name)
		const url = await fromKit(name)
		assert.match(url, /\/deps\//, `${name} is optimized, as CommonJS needs`)
		assert.match(await load(origin, url), /version = "kit"/, name)
	}
	for (const name of ['same-dependency', 'deduped-dependency']) assert.equal(await fromKit(name), await fromApplication(name), `a single copy of ${name}`)
	// Those that cannot have their own without breaking the page or loading it again.
	for (const name of ['broken-dependency', 'late-dependency']) assert.equal(await fromKit(name), await fromApplication(name), `${name} is that of the application`)
	assert.match(logs(), /"node_modules\/kit\/node_modules\/broken-dependency\/index\.js"/, 'the terminal names the package that Vite cannot bundle')
	assert.equal(await optimizerReady(origin), framework, 'no visit optimizes again')
})

test('a version that another package nests does not optimize again on the first visit', { timeout: 90_000 }, async (context) => {
	const kit = packageWith('kit', '', { 'Chain.meeko': page('import { useLibrary } from "library";\nuseLibrary();'), 'package.json': JSON.stringify({ name: 'kit', version: '1.0.0', type: 'module', exports: { './*': './*' } }) })
	const { origin, logs } = await startInstalledApp(context, {
		...runtimePackage('runtime-package'),
		...kit,
		// The application does not import this one, which Vite serves file by file.
		...packageWith('library', 'export { useLibrary } from "./use.js";\n', { 'use.js': 'import { useLate } from "runtime-package";\nexport const useLibrary = () => useLate();\n' }),
		...nestedIn('library', runtimePackage('runtime-package')),
		'app/pages/own.meeko': page('import { useLate } from "runtime-package";\nuseLate();'),
		'app/pages/chain.meeko': page('import * as Chain from "kit/Chain.meeko";', '<Chain />'),
	})
	const framework = await optimizerReady(origin)
	const library = await importedUrl(origin, '/node_modules/kit/Chain.meeko?import', 'library')
	const nested = await importedUrl(origin, await importedUrl(origin, library, 'use'), 'runtime-package')
	assert.notEqual(nested, await importedUrl(origin, '/app/pages/own.meeko?import', 'runtime-package'), 'the version that the library nests')
	assert.deepEqual(chunkVersions(await load(origin, nested)), chunkVersions(framework), logs())
	assert.equal(await optimizerReady(origin), framework, 'the visit optimizes nothing again')
})

test('a package that nests another version of Meeko keeps what it had', { timeout: 90_000 }, async (context) => {
	const newer = packageWith('@meekojs/meeko', 'export const future = "newer runtime";\n')
	const { origin, logs } = await startInstalledApp(context, {
		...packageWith('newer-package', 'export { future as version } from "@meekojs/meeko";\n'),
		...nestedIn('newer-package', newer),
		...packageWith('shared-dependency', 'export const version = "application";\n'),
		...packageWith('kit', '', { 'Card.meeko': page('import { version } from "shared-dependency";', '<p>{version}</p>'), 'package.json': JSON.stringify({ name: 'kit', version: '1.0.0', type: 'module', exports: { './*': './*' } }) }),
		...nestedIn('kit', { ...newer, ...packageWith('shared-dependency', 'export { future as version } from "@meekojs/meeko";\n') }),
		'app/pages/newer.meeko': page('import { version } from "newer-package";\nimport { version as shared } from "shared-dependency";', '<p>{version}{shared}</p>'),
		'app/pages/card.meeko': page('import * as Card from "kit/Card.meeko";', '<Card />'),
	})
	await optimizerReady(origin)
	assert.match(await load(origin, optimizedUrl(await load(origin, '/app/pages/newer.meeko?import'), 'newer-package')), /newer runtime/, logs())
	// Its own version would bring a second runtime to a page that works without it.
	assert.match(await load(origin, await importedUrl(origin, '/node_modules/kit/Card.meeko?import', 'shared-dependency')), /version = "application"/, logs())
})

test('the imports of a component include every name that its template reads', async () => {
	const entry = (name: string, scope: AutoImport['scope'], component = false, file = `/app/${name}`): AutoImport => ({ name, imported: name, file, scope, typeOnly: false, component })
	const registry = [
		...['late', 'other', 'get', 'type'].map((name) => entry(name, 'app')),
		...['CardA', 'CardB', 'CardC'].map((name) => entry(name, 'app', true, `/app/${name}.meeko`)),
		entry('database', 'server'),
		entry('twice', 'app', false, '/app/one'),
		entry('twice', 'app', false, '/app/two'),
	]
	const cases: readonly { name: string; template: string; script?: string; imports: readonly string[] }[] = [
		{ name: 'the components of is', template: '<component is="late ? CardA : CardB" />', imports: ['late', 'CardA', 'CardB'] },
		{ name: 'a component named by a string in is', template: `<component is="ok ? 'CardC' : 'a'" />`, script: 'const ok = true;', imports: ['CardC'] },
		{ name: 'the object of bind', template: '<div bind="late()"></div>', imports: ['late'] },
		{ name: 'an apostrophe between two expressions', template: "<p>{other} it's {late()}</p>", imports: ['late', 'other'] },
		{ name: 'an expression with entities', template: '<p>{other &amp;&amp; late}</p>', imports: ['late', 'other'] },
		{ name: 'the text between two expressions', template: '<p>{other} late {other}</p>', imports: ['other'] },
		{ name: 'a contextual keyword', template: '<p>{get(type)}</p>', imports: ['get', 'type'] },
		{ name: 'a reserved word', template: '<p>{typeof late === "string" ? true : this}</p>', imports: ['late'] },
		{ name: 'a server name used as a key', template: '<p>{late({ database: 1 })}</p>', imports: ['late'] },
		{ name: 'an ambiguous name used as a loop variable', template: '<p each:of="[1]" each:as="twice">{late(twice)}</p>', imports: ['late'] },
		{ name: 'an import of the script that is also a server name', template: '<p>{database}</p>', script: 'import { database } from "package";', imports: ['database'] },
	]
	const wrong: string[] = []
	for (const { name, template, script = '', imports } of cases) {
		const code = componentImports(page(script, template), '/app/page.meeko', registry)
		// As the scan reads it: without the imports that only types use.
		const { code: output } = await transformWithOxc(code, 'page.ts', { lang: 'ts' })
		const found = Array.from(output.matchAll(/^import (?:\* as (\w+)|\{ (\w+)[^}]*\}) from/gm), ([, namespace, named]) => namespace ?? named).toSorted()
		if (found.join() !== imports.toSorted().join()) wrong.push(`${name}: ${found.join()}`)
	}
	assert.deepEqual(wrong, [])
})
