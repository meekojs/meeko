import { build } from 'esbuild'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import { readFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import test from 'node:test'
import { pathToFileURL } from 'node:url'

import type * as compiler_tsTypes from '../src/compiler.ts'

test('engine and framework browser bundles exclude server transports', async () => {
	const result = await build({
		entryPoints: [resolve('dist/index.js'), resolve('dist/framework.js')],
		bundle: true,
		format: 'esm',
		platform: 'browser',
		write: false,
		metafile: true,
		outdir: 'out',
	})
	const inputs = Object.keys(result.metafile.inputs).map((input) => input.replaceAll('\\', '/'))
	assert.ok(!inputs.some((input) => /(?:^|\/)(?:ws|framework-server)(?:\/|$)/.test(input)), inputs.join('\n'))
})

/** The built modules whose code reaches a browser bundle of `source`, resolved as an application does. */
async function bundledModules(source: string): Promise<string[]> {
	const result = await build({
		stdin: { contents: source, resolveDir: process.cwd() },
		bundle: true,
		format: 'esm',
		platform: 'browser',
		write: false,
		metafile: true,
		outdir: 'out',
	})
	return Object.values(result.metafile.outputs)
		.flatMap((output) => Object.entries(output.inputs))
		.filter(([input, { bytesInOutput }]) => input.startsWith('dist/') && bytesInOutput > 0)
		.map(([input]) => input)
		.sort()
}

for (const { name, source, modules } of [
	{ name: 'an import without names adds no code', source: "import '@meekojs/meeko'", modules: [] },
	{ name: 'a signal adds only the reactive core', source: "import { signal } from '@meekojs/meeko'; console.log(signal(1))", modules: ['dist/core/reactivity.js'] },
	{ name: 'an unused composable adds no code', source: "import { useAuth } from '@meekojs/meeko/framework'", modules: [] },
]) {
	test(`tree shaking: ${name}`, async () => {
		assert.deepEqual(await bundledModules(source), modules)
	})
}

test('package.json exports exactly the public subpaths', async () => {
	const manifest = JSON.parse(await readFile(resolve('package.json'), 'utf8')) as { exports: Record<string, unknown> }
	assert.deepEqual(Object.keys(manifest.exports), [
		'./compiler',
		'./parse',
		'.',
		'./vite',
		'./framework',
		'./i18n',
		'./i18n/module',
		'./server',
		'./node',
		'./password',
		'./auth',
		'./auth/client',
		'./postgres',
		'./postgres/testing',
		'./push',
		'./push/client',
		'./analytics',
		'./analytics/server',
		'./bun',
		'./deno',
		'./cloudflare',
		'./build',
		'./eslint',
		'./prettier',
		'./internal',
		'./builtins/*',
		'./devtools-ui',
		'./devtools',
		'./vscode',
		'./grammar',
		'./test-loader',
		'./testing',
		'./catalog.json',
		'./lighthouse.json',
		'./package.json',
	])
})

test('the runtime entries do not carry <MeekoAwait>: only a component that uses the tag imports them', async () => {
	const result = await build({
		entryPoints: ['index', 'framework', 'internal'].map((entry) => resolve(`dist/${entry}.js`)),
		bundle: true,
		format: 'esm',
		platform: 'browser',
		write: false,
		metafile: true,
		outdir: 'out',
	})
	const inputs = Object.keys(result.metafile.inputs).map((input) => input.replaceAll('\\', '/'))
	assert.ok(!inputs.some((input) => /\/dist\/builtins\//.test(input)), inputs.filter((input) => input.includes('builtins')).join('\n'))
})

test('PostCSS stays an internal parser of the compiler: no runtime entry loads it and no entry publishes a plugin', async () => {
	const runtimeEntries = ['index', 'framework', 'framework-server', 'node', 'bun', 'deno', 'cloudflare', 'internal']
	const result = await build({
		entryPoints: runtimeEntries.map((entry) => resolve(`dist/${entry}.js`)),
		bundle: true,
		format: 'esm',
		platform: 'node',
		packages: 'external',
		write: false,
		metafile: true,
		outdir: 'out',
	})
	const importers = Object.entries(result.metafile.inputs)
		.filter(([, input]) => input.imports.some((imported) => /^postcss(?:$|-|\/)/.test(imported.path)))
		.map(([file]) => file.replaceAll('\\', '/'))
	assert.deepEqual(importers, [])
	assert.equal(existsSync(resolve('dist/postcss.js')), false)
	assert.equal(existsSync(resolve('dist/compiler/css')), false)
})

test('the root entry exposes only the documented public runtime', async () => {
	const root = await import(pathToFileURL(resolve('dist/index.js')).href)
	assert.deepEqual(Object.keys(root).sort(), [
		'batch',
		'computed',
		'createContext',
		'createId',
		'createRoot',
		'effect',
		'inject',
		'isTooLargeToAnimate',
		'onCleanup',
		'onMounted',
		'provide',
		'provideErrorHandler',
		'serializeJson',
		'signal',
		'trustHtml',
		'untrack',
		'useId',
		'withViewTransition',
		'writableComputed',
	])
})

test('importing the Node entry does not load the optional ws transport', () => {
	const script = `import { createRequire } from "node:module";
    const require = createRequire(import.meta.url);
    await import("./dist/node.js");
    if (require.cache[require.resolve("ws")]) process.exit(1);`
	const result = spawnSync(process.execPath, ['--input-type=module', '-e', script], {
		cwd: resolve('.'),
		encoding: 'utf8',
	})
	assert.equal(result.status, 0, result.stderr || result.stdout)
})

test('published entry source maps carry their sources without local absolute paths', async () => {
	for (const entry of ['index', 'framework', 'framework-server', 'node', 'build']) {
		const output = await readFile(resolve(`dist/${entry}.js`), 'utf8')
		assert.match(output, new RegExp(`sourceMappingURL=${entry}\\.js\\.map`))
		const map = JSON.parse(await readFile(resolve(`dist/${entry}.js.map`), 'utf8')) as {
			sources: string[]
			sourcesContent: Array<string | null>
		}
		assert.equal(map.sources.length, map.sourcesContent.length)
		assert.ok(map.sourcesContent.every((source) => typeof source === 'string'))
		assert.ok(
			map.sources.every((source) => !/^(?:[A-Za-z]:|\/)/.test(source)),
			map.sources.join('\n'),
		)
	}
})

test('a component without the framework leaves the theme and the router state out of its bundle', async () => {
	// A compiled component imports `@meekojs/meeko/internal`; Meeko's own components come from
	// `@meekojs/meeko/builtins/*`, which only a component that uses their tags imports.
	const { compile } = (await import(pathToFileURL(resolve('dist/compiler.js')).href)) as typeof compiler_tsTypes
	const component = compile(`<script lang="ts">\nimport { signal } from "@meekojs/meeko";\nconst count = signal(0);\n</script>\n<template><button on:click="() => count.value++">{count.value}</button></template>\n`, resolve('Counter.meeko')).code
	const result = await build({
		stdin: { contents: component, loader: 'ts', resolveDir: resolve('.'), sourcefile: 'Counter.ts' },
		bundle: true,
		format: 'esm',
		platform: 'browser',
		minify: true,
		write: false,
		metafile: true,
		outfile: 'out.js',
		alias: { '@meekojs/meeko/internal': resolve('dist/internal.js'), '@meekojs/meeko': resolve('dist/index.js') },
	})
	const code = result.outputFiles[0]!.text
	for (const marker of ['Meeko theme', 'Meeko route', 'Meeko navigation', 'Meeko framework state', 'Meeko browser window', 'Meeko head', 'data-meeko-theme-icon', '/_meeko/theme']) {
		assert.ok(!code.includes(marker), `${marker} reached the bundle`)
	}
	const output = Object.values(result.metafile.outputs)[0]!
	for (const module of ['app/runtime/navigation', 'app/runtime/state', 'framework/storage', 'builtins/await.compiled']) {
		const input = Object.entries(output.inputs).find(([path]) => path.replaceAll('\\', '/').endsWith(`dist/${module}.js`))
		assert.equal(input?.[1].bytesInOutput ?? 0, 0, `dist/${module}.js reached the bundle`)
	}
})
