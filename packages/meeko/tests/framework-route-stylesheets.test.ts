import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import test from 'node:test'

import type { AppManifest } from '../src/framework-server.ts'

import { createServerApp, defineServerRuntime } from '../src/framework-server.ts'
import { clientAssets } from '../src/framework/build-assets.ts'
import { buildProject } from '../src/framework/project.ts'
import { documentModules } from '../src/server/runtime/module-preload.ts'
import { staticAppConfig, writeStaticApp } from './helpers/static-app.ts'
import { tempProject } from './helpers/temp-project.ts'

const entryKey = '.meeko/generated/entry-client.ts'
const viteManifest = {
	[entryKey]: { file: 'assets/entry-1.js', imports: ['_runtime-1.js'], css: ['assets/main-1.css'] },
	'_runtime-1.js': { file: 'assets/runtime-1.js' },
	'app/app.meeko': { file: 'assets/app-1.js', imports: ['_runtime-1.js'], css: ['assets/app-1.css'] },
	'app/pages/index.meeko': { file: 'assets/index-1.js', imports: ['_chart-1.js', '_button-1.js'], css: ['assets/index-1.css', 'assets/main-1.css'] },
	'_chart-1.js': { file: 'assets/chart-1.js', imports: ['_button-1.js'], css: ['assets/chart-1.css'] },
	'_button-1.js': { file: 'assets/button-1.js', css: ['assets/button-1.css'] },
	'app/pages/plain.meeko': { file: 'assets/plain-1.js', imports: ['_button-1.js'] },
	'app/error.meeko': { file: 'assets/error-1.js', css: ['assets/error-1.css'] },
}
// button-1.css only holds the <style> of a component, which the document inlines.
const importedStyles = new Set(['assets/main-1.css', 'assets/app-1.css', 'assets/index-1.css', 'assets/chart-1.css', 'assets/error-1.css'])
const layouts = ['/app/app.meeko']
const errorPage = { file: '/app/error.meeko', layouts }
const routes: AppManifest['routes'] = [
	{ id: '/', file: '/app/pages/index.meeko', layouts },
	{ id: '/plain', file: '/app/pages/plain.meeko', layouts },
	{ id: '/early', file: '/app/pages/index.meeko', layouts, sidecar: '/early.route.ts', render: 'stream' },
	{ id: '/broken', file: '/app/pages/index.meeko', layouts: ['/broken.meeko'] },
]
const client = clientAssets(viteManifest, entryKey, documentModules(routes, errorPage), importedStyles)

const page = (name: string): unknown => ({ css: `.${name}{}`, renderWithState: () => ({ html: `<h1>${name}</h1>`, state: {} }) })
const fail = (message: string) => (): never => {
	throw new Error(message)
}
const modules: Record<string, unknown> = {
	'/app/app.meeko': { renderWithState: (props: { children?: string }) => ({ html: `<main>${props.children ?? ''}</main>`, state: {} }) },
	'/app/pages/index.meeko': page('home'),
	'/app/pages/plain.meeko': page('plain'),
	'/app/error.meeko': page('error'),
	'/early.route.ts': { route: { render: 'stream', earlyHead: true, load: fail('broken loader') } },
	'/broken.meeko': { renderWithState: fail('broken layout') },
}

const stylesheetsOf = (html: string): string[] => [...html.matchAll(/<link rel="stylesheet" href="([^"]+)">/g)].map((match) => match[1]!)

test('clientAssets lists the stylesheets that each module imports, those of its imports first, without the ones of the entry', () => {
	assert.deepEqual(client.css, ['/assets/main-1.css'])
	const { files, modules: graph } = client.stylesheets!
	const urls = Object.fromEntries(Object.entries(graph).map(([module, indices]) => [module, indices.map((index) => files[index])]))
	assert.deepEqual(urls, {
		'/app/app.meeko': ['/assets/app-1.css'],
		'/app/error.meeko': ['/assets/error-1.css'],
		'/app/pages/index.meeko': ['/assets/chart-1.css', '/assets/index-1.css'],
	})
})

for (const { document, path, status, stylesheets } of [
	{ document: 'a page', path: '/', status: 200, stylesheets: ['app', 'chart', 'index'] },
	{ document: 'a page whose script imports none', path: '/plain', status: 200, stylesheets: ['app'] },
	{ document: 'a URL without a route', path: '/nowhere', status: 404, stylesheets: ['app', 'error'] },
	{ document: 'an error page without its layouts', path: '/broken', status: 500, stylesheets: ['error'] },
	{ document: 'an error page that completes an early document', path: '/early', status: 200, stylesheets: ['app', 'chart', 'index', 'error'] },
]) {
	test(`the document of ${document} links its stylesheets once, between the global one and the <style> tags`, async () => {
		const server = await createServerApp({
			manifest: { version: 1, routes, errorPage, server: { api: [], rpc: [], socket: [] }, routeMiddleware: [], serverMiddleware: [], client },
			production: true,
			runtime: defineServerRuntime(() => ({ sessions: false, onError: () => {} })),
			load: (key) => Promise.resolve(modules[key]),
		})
		try {
			const response = await server.fetch(new Request(`http://local.test${path}`, { headers: { accept: 'text/html' } }))
			const html = await response.text()
			assert.equal(response.status, status, html)
			assert.deepEqual(stylesheetsOf(html), ['/assets/main-1.css', ...stylesheets.map((name) => `/assets/${name}-1.css`)])
			assert.ok(html.lastIndexOf('<link rel="stylesheet"') < html.indexOf('<style'), html)
			assert.ok(html.indexOf('<style') < html.indexOf('</head>'), html)
		} finally {
			await server.close()
		}
	})
}

test('the build links in a prerendered page the stylesheets that its script and its components import, and not those that only hold a <style>', { timeout: 240_000 }, async (context) => {
	const root = await tempProject(context, 'route-stylesheets')
	await writeStaticApp(root, staticAppConfig)
	const prerendered = 'import { definePage } from "@meekojs/meeko/framework";\n\nexport const route = definePage({ render: "prerender" });\n'
	const files: Record<string, string> = {
		'app/styles/theme.css': '.themed { background: navy; }\n',
		'app/styles/panel.css': '.panel-sheet { color: teal; }\n',
		'app/styles/text.css': '.read-as-text { color: red; }\n',
		'app/components/Panel.meeko': '<script lang="ts">\nimport "../styles/panel.css";\n</script>\n<template><aside class="panel-sheet">Panel</aside></template>\n',
		'app/components/Scoped.meeko': '<template><b class="scoped">Scoped</b></template>\n<style scoped>.scoped { color: olive; }</style>\n',
		'app/pages/index.meeko': '<script lang="ts">\nimport "@/styles/theme.css";\n</script>\n<template><main class="themed">Inicio<Panel /><Scoped /></main></template>\n',
		'app/pages/about.meeko': '<script lang="ts">\nimport "@/styles/theme.css";\n</script>\n<template><main class="themed">About<Scoped /></main></template>\n',
		'app/pages/about.route.ts': prerendered,
		'app/pages/plain.meeko': '<script lang="ts">\nimport text from "@/styles/text.css?inline";\n</script>\n<template><p bind:title="text">Plain</p><Scoped /></template>\n',
		'app/pages/plain.route.ts': prerendered,
	}
	for (const [file, contents] of Object.entries(files)) {
		await mkdir(dirname(join(root, file)), { recursive: true })
		await writeFile(join(root, file), contents)
	}
	const { output } = await buildProject(root)
	const linkedCss = async (page: string): Promise<string> => {
		const file = page && existsSync(join(output, `${page}.html`)) ? `${page}.html` : join(page, 'index.html')
		const html = await readFile(join(output, file), 'utf8')
		assert.match(html, /<style[^>]*>\.scoped/, `${file} inlines the <style> of its component`)
		return (await Promise.all(stylesheetsOf(html).map((href) => readFile(join(output, href), 'utf8')))).join('\n')
	}
	const home = await linkedCss('')
	assert.match(home, /\.themed/)
	assert.match(home, /\.panel-sheet/)
	// The sheet that two pages share is a file of its own, linked by both.
	const about = await linkedCss('about')
	assert.match(about, /\.themed/)
	assert.doesNotMatch(about, /\.panel-sheet/)
	assert.equal(await linkedCss('plain'), '')
})
