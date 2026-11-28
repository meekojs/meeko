import assert from 'node:assert/strict'
import test from 'node:test'

import type { AppManifest, ServerApp } from '../src/framework-server.ts'
import type { InternalServerApp } from '../src/server/runtime/app.ts'
import type { ModulePreloadLinks } from '../src/server/runtime/module-preload.ts'

import { createServerApp, defineServerRuntime, MemorySessionStore, SessionManager } from '../src/framework-server.ts'
import { clientAssets } from '../src/framework/build-assets.ts'
import { renderNotFound, renderPage } from '../src/server/runtime/app.ts'
import { createModulePreload, hydrationModules } from '../src/server/runtime/module-preload.ts'

/** A client build: the entry, a shared layout and two pages that share a UI chunk. */
const viteManifest = {
	'.meeko/generated/entry-client.ts': { file: 'assets/entry-client-1.js', isEntry: true, imports: ['_runtime-1.js'], dynamicImports: ['app/app.meeko', 'app/pages/index.meeko', 'app/pages/about.meeko', 'app/pages/dashboard.meeko', 'app/pages/dashboard.route.ts', 'app/error.meeko'] },
	'_runtime-1.js': { file: 'assets/runtime-1.js', imports: ['_signals-1.js'] },
	'_signals-1.js': { file: 'assets/signals-1.js' },
	'app/app.meeko': { file: 'assets/app-1.js', isDynamicEntry: true, imports: ['_runtime-1.js', '_nav-1.js'], css: ['assets/app-1.css'] },
	'_nav-1.js': { file: 'assets/nav-1.js', imports: ['_runtime-1.js'] },
	'app/pages/index.meeko': { file: 'assets/index-1.js', isDynamicEntry: true, imports: ['_runtime-1.js', '_button-1.js', '_hero-1.js'], dynamicImports: ['_chart-1.js'] },
	'_button-1.js': { file: 'assets/button-1.js', imports: ['_runtime-1.js', '_icon-1.js'] },
	'_icon-1.js': { file: 'assets/icon-1.js', imports: ['_button-1.js'] },
	'_hero-1.js': { file: 'assets/hero-1.js' },
	'_chart-1.js': { file: 'assets/chart-1.js', isDynamicEntry: true, imports: ['_d3-1.js'] },
	'_d3-1.js': { file: 'assets/d3-1.js' },
	'app/pages/about.meeko': { file: 'assets/about-1.js', isDynamicEntry: true, imports: ['_button-1.js', '_team-1.js'] },
	'_team-1.js': { file: 'assets/team-1.js' },
	'app/pages/dashboard.meeko': { file: 'assets/dashboard-1.js', isDynamicEntry: true, imports: ['_runtime-1.js'] },
	'app/pages/dashboard.route.ts': { file: 'assets/dashboard.route-1.js', isDynamicEntry: true, imports: ['_stats-1.js'] },
	'_stats-1.js': { file: 'assets/stats-1.js' },
	'app/error.meeko': { file: 'assets/error-1.js', isDynamicEntry: true, imports: ['_runtime-1.js', '_oops-1.js'] },
	'_oops-1.js': { file: 'assets/oops-1.js' },
}

const routes: AppManifest['routes'] = [
	{ id: '/', file: '/app/pages/index.meeko', layouts: ['/app/app.meeko'], sidecar: '/app/pages/index.route.ts', render: 'prerender' },
	{ id: '/about', file: '/app/pages/about.meeko', layouts: ['/app/app.meeko'] },
	{ id: '/dashboard', file: '/app/pages/dashboard.meeko', layouts: ['/app/app.meeko'], sidecar: '/app/pages/dashboard.route.ts', render: 'client' },
]
const errorPage = { file: '/app/error.meeko', layouts: ['/app/app.meeko'] }

const client = clientAssets(viteManifest, '.meeko/generated/entry-client.ts', [...routes, errorPage].flatMap(hydrationModules))

/** Every URL a document announces: the entry's first, then those of its route. */
const urlsOf = (links: ModulePreloadLinks): string[] => [...links.entry, ...links.route]
const preloadsOf = (html: string): string[] => [...html.matchAll(/<link rel="modulepreload"(?: nonce="[^"]+")? href="([^"]+)"[^>]*>/g)].map((match) => match[1]!)

test('clientAssets records the static import closure of each route module once, without the entry preloads', () => {
	assert.equal(client.entry, '/assets/entry-client-1.js')
	assert.deepEqual(client.preload, ['/assets/runtime-1.js', '/assets/signals-1.js'])
	const graph = client.modulePreload!
	// Every URL is stored once, however many modules import it.
	assert.equal(new Set(graph.files).size, graph.files.length)
	const urls = (module: string): string[] => graph.modules[module]!.map((index) => graph.files[index]!)
	assert.deepEqual(urls('/app/app.meeko'), ['/assets/app-1.js', '/assets/nav-1.js'])
	// A cycle (button ↔ icon) ends; the dynamic chart import and the entry's runtime stay out.
	assert.deepEqual(urls('/app/pages/index.meeko'), ['/assets/index-1.js', '/assets/button-1.js', '/assets/icon-1.js', '/assets/hero-1.js'])
	assert.deepEqual(urls('/app/pages/about.meeko'), ['/assets/about-1.js', '/assets/button-1.js', '/assets/icon-1.js', '/assets/team-1.js'])
	assert.deepEqual(urls('/app/pages/dashboard.route.ts'), ['/assets/dashboard.route-1.js', '/assets/stats-1.js'])
	assert.deepEqual(urls('/app/error.meeko'), ['/assets/error-1.js', '/assets/oops-1.js'])
	assert.ok(!graph.files.some((file) => /chart|d3|entry-client|runtime|signals/.test(file)), graph.files.join(' '))
	// The prerender sidecar is not a client module: only render: "client" sidecars join the browser graph.
	assert.equal(graph.modules['/app/pages/index.route.ts'], undefined)
	assert.deepEqual(Object.keys(graph.modules).sort(), ['/app/app.meeko', '/app/error.meeko', '/app/pages/about.meeko', '/app/pages/dashboard.meeko', '/app/pages/dashboard.route.ts', '/app/pages/index.meeko'])
})

test('clientAssets without route modules, or with modules the entry chunk already holds, adds no graph', () => {
	assert.deepEqual(clientAssets(viteManifest, '.meeko/generated/entry-client.ts'), { entry: '/assets/entry-client-1.js', css: [], preload: ['/assets/runtime-1.js', '/assets/signals-1.js'] })
	assert.equal(clientAssets(viteManifest, '.meeko/generated/entry-client.ts', ['/app/pages/missing.meeko']).modulePreload, undefined)
})

test('createModulePreload joins the entry preloads with those of the layouts, the page and a client sidecar', () => {
	const preload = createModulePreload(client)
	assert.deepEqual(preload(), { entry: ['/assets/runtime-1.js', '/assets/signals-1.js'], route: [] })
	assert.deepEqual(preload(routes[1]), { entry: ['/assets/runtime-1.js', '/assets/signals-1.js'], route: ['/assets/app-1.js', '/assets/nav-1.js', '/assets/about-1.js', '/assets/button-1.js', '/assets/icon-1.js', '/assets/team-1.js'] })
	assert.deepEqual(preload(routes[2]), { entry: ['/assets/runtime-1.js', '/assets/signals-1.js'], route: ['/assets/app-1.js', '/assets/nav-1.js', '/assets/dashboard-1.js', '/assets/dashboard.route-1.js', '/assets/stats-1.js'] })
	assert.equal(preload(routes[1]), preload(routes[1]), 'computed once per record')
	// A hand-written manifest without the graph keeps preloading only the entry's imports.
	assert.deepEqual(createModulePreload({ entry: '/e.js', css: [], preload: ['/r.js'] })(routes[0]), { entry: ['/r.js'], route: [] })
})

function page(name: string): unknown {
	return { renderWithState: () => ({ html: `<h1>${name}</h1>`, state: {} }) }
}

const table: Record<string, unknown> = {
	'/app/app.meeko': { renderWithState: (props: { children?: string }) => ({ html: `<main>${props.children ?? ''}</main>`, state: {} }) },
	'/app/pages/index.meeko': page('home'),
	'/app/pages/about.meeko': page('about'),
	'/app/pages/dashboard.meeko': page('dashboard'),
	'/app/pages/index.route.ts': { route: { render: 'prerender' } },
	'/app/pages/dashboard.route.ts': { route: { render: 'client' } },
	'/app/error.meeko': page('error'),
}

async function app(overrides: Partial<AppManifest> = {}, production = false): Promise<ServerApp> {
	const manifest: AppManifest = { version: 1, routes, errorPage, server: { api: [], rpc: [], socket: [] }, routeMiddleware: [], serverMiddleware: [], client, ...overrides }
	return await createServerApp({
		manifest,
		production,
		runtime: defineServerRuntime(() => ({ sessions: new SessionManager({ store: new MemorySessionStore(), secure: false }), onError: () => {} })),
		load: async (key) => {
			if (!Object.hasOwn(table, key)) throw new Error(`Missing ${key}`)
			return table[key]
		},
	})
}

const html = async (server: ServerApp, path: string): Promise<Response> => await server.fetch(new Request(`http://local.test${path}`, { headers: { accept: 'text/html' } }))

test('the document of a route preloads its own modules and not those of another route', async () => {
	const server = await app()
	try {
		const about = await html(server, '/about')
		assert.equal(about.status, 200)
		const aboutHtml = await about.text()
		assert.deepEqual(preloadsOf(aboutHtml), urlsOf(createModulePreload(client)(routes[1])))
		assert.ok(!aboutHtml.includes('/assets/index-1.js') && !aboutHtml.includes('/assets/hero-1.js'), 'the home page chunks are not preloaded on /about')
		const dashboardHtml = await (await html(server, '/dashboard')).text()
		assert.ok(preloadsOf(dashboardHtml).includes('/assets/stats-1.js'), 'a render: "client" route preloads its sidecar imports')
		assert.ok(!dashboardHtml.includes('/assets/team-1.js'))
		// The 404 document hydrates app/error.meeko inside the root layouts.
		const missing = await html(server, '/nowhere')
		assert.equal(missing.status, 404)
		assert.deepEqual(preloadsOf(await missing.text()), ['/assets/runtime-1.js', '/assets/signals-1.js', '/assets/app-1.js', '/assets/nav-1.js', '/assets/error-1.js', '/assets/oops-1.js'])
	} finally {
		await server.close()
	}
})

test('prerendered and 404 build documents carry the route preloads without a nonce', async () => {
	const server = (await app({ contentSecurityPolicy: { 'script-src': ["'self'", "'strict-dynamic'"] } }, true)) as InternalServerApp
	try {
		const home = await server[renderPage](new Request('http://local.test/', { headers: { accept: 'text/html' } }))
		const homeHtml = await home.text()
		assert.deepEqual(preloadsOf(homeHtml), urlsOf(createModulePreload(client)(routes[0])))
		assert.ok(preloadsOf(homeHtml).includes('/assets/hero-1.js'))
		assert.doesNotMatch(homeHtml, /nonce=/, 'a stored page never carries the nonce of one response')
		const notFound = await server[renderNotFound](new Request('http://local.test/404', { headers: { accept: 'text/html' } }))
		assert.ok(preloadsOf(await notFound.text()).includes('/assets/oops-1.js'))
	} finally {
		await server.close()
	}
})

test("with Meeko's CSP, a server-rendered document's modulepreload links carry its nonce", async () => {
	const server = await app({ contentSecurityPolicy: { 'script-src': ["'self'", "'strict-dynamic'"] } }, true)
	try {
		const response = await html(server, '/about')
		const nonce = /'nonce-([A-Za-z0-9_-]+)'/.exec(response.headers.get('content-security-policy') ?? '')?.[1]
		assert.ok(nonce)
		const body = await response.text()
		const links = [...body.matchAll(/<link rel="modulepreload"[^>]*>/g)].map((match) => match[0])
		const expected = createModulePreload(client)(routes[1])
		assert.equal(links.length, expected.entry.length + expected.route.length)
		// Those of the route yield to the stylesheet and the font; those of the entry keep their priority.
		assert.equal(links.filter((link) => link.includes(' fetchpriority="low"')).length, expected.route.length)
		assert.ok(expected.route.length > 0)
		for (const link of links) assert.ok(link.includes(` nonce="${nonce}"`), link)
	} finally {
		await server.close()
	}
})
