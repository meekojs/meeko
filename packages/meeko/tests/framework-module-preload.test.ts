import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import test from 'node:test'

import type { AppManifest, ServerApp } from '../src/framework-server.ts'
import type { InternalServerApp } from '../src/server/runtime/app.ts'

import { createServerApp, defineServerRuntime, MemorySessionStore, SessionManager } from '../src/framework-server.ts'
import { clientAssets } from '../src/framework/build-assets.ts'
import { renderNotFound, renderPage } from '../src/server/runtime/app.ts'
import { documentHashes } from '../src/server/runtime/inline-sources.ts'
import { createModulePreload, documentModules, ROUTE_PRELOAD_SCRIPT, routePreloadScript } from '../src/server/runtime/module-preload.ts'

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
	'app/pages/reports.meeko': { file: 'assets/reports-1.js', isDynamicEntry: true, imports: ['_team-1.js'] },
	'app/pages/+error.meeko': { file: 'assets/near-error-1.js', isDynamicEntry: true, imports: ['_icon-1.js'] },
	'app/error.meeko': { file: 'assets/error-1.js', isDynamicEntry: true, imports: ['_runtime-1.js', '_oops-1.js'] },
	'_oops-1.js': { file: 'assets/oops-1.js' },
}

const routes: AppManifest['routes'] = [
	{ id: '/', file: '/app/pages/index.meeko', layouts: ['/app/app.meeko'], sidecar: '/app/pages/index.route.ts', render: 'prerender' },
	{ id: '/about', file: '/app/pages/about.meeko', layouts: ['/app/app.meeko'] },
	{ id: '/dashboard', file: '/app/pages/dashboard.meeko', layouts: ['/app/app.meeko'], sidecar: '/app/pages/dashboard.route.ts', render: 'client' },
]
/** A route with an error page of its own, whose loader fails. */
const reports = { id: '/reports', file: '/app/pages/reports.meeko', layouts: ['/app/app.meeko'], sidecar: '/app/pages/broken.route.ts', error: '/app/pages/+error.meeko' }
const errorPage = { file: '/app/error.meeko', layouts: ['/app/app.meeko'] }

const client = clientAssets(viteManifest, '.meeko/generated/entry-client.ts', documentModules(routes, errorPage))

const sha256 = (text: string): string => `'sha256-${createHash('sha256').update(text, 'utf8').digest('base64')}'`
const decodeAttribute = (value: string): string => value.replaceAll('&quot;', '"').replaceAll('&#39;', "'").replaceAll('&lt;', '<').replaceAll('&gt;', '>').replaceAll('&amp;', '&')
/** The `modulepreload` links anywhere in the document. */
const preloadsOf = (html: string): string[] => [...html.matchAll(/<link rel="modulepreload"(?: nonce="[^"]+")? href="([^"]+)"[^>]*>/g)].map((match) => match[1]!)
const routeScriptPattern = /<script(?: nonce="([^"]+)")? data-meeko-preload="([^"]*)">([^<]*)<\/script>/g

/** The route preload scripts of a document: their nonce, their URLs and where they start. */
function routeScriptsOf(html: string): Array<{ nonce: string | undefined; urls: string[]; index: number }> {
	return [...html.matchAll(routeScriptPattern)].map((match) => {
		assert.equal(match[3], ROUTE_PRELOAD_SCRIPT, 'the script text never changes, so one hash covers it')
		return { nonce: match[1], urls: JSON.parse(decodeAttribute(match[2]!)) as string[], index: match.index }
	})
}

/** The URLs that the one route preload script of `html` announces, checked after the client entry. */
function routeUrlsOf(html: string): string[] {
	const scripts = routeScriptsOf(html)
	assert.equal(scripts.length, 1, html)
	const entry = html.indexOf('<script type="module"')
	assert.ok(entry > html.indexOf('<script id="meeko-payload"') && scripts[0]!.index > entry, 'the script follows the payload and the client entry')
	return scripts[0]!.urls
}

/** The entry preloads are the only `modulepreload` links of the document, all in its `<head>`. */
function assertEntryPreloadsOnly(html: string): void {
	const head = html.slice(0, html.indexOf('</head>'))
	assert.deepEqual(preloadsOf(head), client.preload)
	assert.deepEqual(preloadsOf(html), client.preload, 'no route module is announced in the markup')
}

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
	'/app/pages/about.cached.route.ts': { route: { cache: { etag: () => 'v1' } } },
	'/app/pages/about.stream.route.ts': { route: { render: 'stream' } },
	'/app/pages/broken.route.ts': {
		route: {
			load: () => {
				throw new Error('broken loader')
			},
		},
	},
	'/app/error.meeko': page('error'),
	'/app/pages/+error.meeko': page('near-error'),
	'/app/broken.meeko': {
		renderWithState: () => {
			throw new Error('broken layout')
		},
	},
}

/** `/about` with a sidecar: its page and layouts, so its preloads, stay those of {@link routes}. */
const aboutWith = (sidecar: string, render?: 'stream'): AppManifest['routes'] => [routes[0]!, { ...routes[1]!, sidecar, ...(render ? { render } : {}) }, routes[2]!]
const strictDynamic = { 'script-src': ["'self'", "'strict-dynamic'"], 'object-src': ["'none'"] }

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

test('routePreloadScript serializes the URLs into an attribute that no markup can close, and nothing without URLs', () => {
	assert.equal(routePreloadScript([], ''), '')
	assert.equal(routePreloadScript([], ' nonce="n"'), '')
	const urls = ['/assets/a".js', "/assets/b'.js", '/assets/</script><script>alert(1)</script>.js', '/assets/c&d.js']
	const markup = routePreloadScript(urls, ' nonce="abc"')
	assert.equal(markup.match(/<\/script>/g)?.length, 1, markup)
	assert.ok(!/[<>]/.test(markup.slice(markup.indexOf('data-meeko-preload="'), markup.indexOf('">'))), markup)
	assert.deepEqual(routeScriptsOf(markup), [{ nonce: 'abc', urls, index: 0 }])
})

test('routePreloadScript gives each document of a route its own nonce around the same URLs', () => {
	const urls = ['/assets/page.js', '/assets/a&b.js']
	const scripts = [' nonce="first"', '', ' nonce="second"'].map((nonceAttribute) => routePreloadScript(urls, nonceAttribute))
	assert.deepEqual(scripts.map(routeScriptsOf), [[{ nonce: 'first', urls, index: 0 }], [{ nonce: undefined, urls, index: 0 }], [{ nonce: 'second', urls, index: 0 }]])
	assert.equal(scripts[1], `<script data-meeko-preload="[&quot;/assets/page.js&quot;,&quot;/assets/a\\u0026b.js&quot;]">${ROUTE_PRELOAD_SCRIPT}</script>`)
})

test('the route preload script appends a low-priority modulepreload per URL to <head>, with its own nonce', () => {
	const run = (nonce: string, urls: readonly string[]): Array<Record<string, string>> => {
		const appended: Array<Record<string, string>> = []
		const document = {
			currentScript: { nonce, dataset: { meekoPreload: JSON.stringify(urls) } },
			createElement: (tag: string) => ({ tag }) as Record<string, string>,
			head: { append: (link: Record<string, string>) => appended.push({ ...link }) },
		}
		new Function('document', ROUTE_PRELOAD_SCRIPT)(document)
		return appended
	}
	assert.deepEqual(run('abc', ['/assets/a.js', '/assets/b.js']), [
		{ tag: 'link', rel: 'modulepreload', fetchPriority: 'low', nonce: 'abc', href: '/assets/a.js' },
		{ tag: 'link', rel: 'modulepreload', fetchPriority: 'low', nonce: 'abc', href: '/assets/b.js' },
	])
	// A document read by hashes has no nonce: the links carry none.
	assert.deepEqual(run('', ['/assets/a.js']), [{ tag: 'link', rel: 'modulepreload', fetchPriority: 'low', href: '/assets/a.js' }])
})

test('the document of a route announces its own modules from the end of the body, and only those of the entry in the head', async () => {
	const server = await app()
	try {
		const about = await html(server, '/about')
		assert.equal(about.status, 200)
		const aboutHtml = await about.text()
		assertEntryPreloadsOnly(aboutHtml)
		assert.deepEqual(routeUrlsOf(aboutHtml), createModulePreload(client)(routes[1]).route)
		assert.ok(!aboutHtml.includes('/assets/index-1.js') && !aboutHtml.includes('/assets/hero-1.js'), 'the home page chunks are not preloaded on /about')
		const dashboardHtml = await (await html(server, '/dashboard')).text()
		assertEntryPreloadsOnly(dashboardHtml)
		assert.deepEqual(routeUrlsOf(dashboardHtml), ['/assets/app-1.js', '/assets/nav-1.js', '/assets/dashboard-1.js', '/assets/dashboard.route-1.js', '/assets/stats-1.js'], 'a render: "client" route preloads its sidecar imports')
		assert.ok(!dashboardHtml.includes('/assets/team-1.js'))
		// The 404 document hydrates app/error.meeko inside the root layouts.
		const missing = await html(server, '/nowhere')
		assert.equal(missing.status, 404)
		const missingHtml = await missing.text()
		assertEntryPreloadsOnly(missingHtml)
		assert.deepEqual(routeUrlsOf(missingHtml), ['/assets/app-1.js', '/assets/nav-1.js', '/assets/error-1.js', '/assets/oops-1.js'])
	} finally {
		await server.close()
	}
})

test('the document of the error page of a route announces the modules of that page, not those of the one that failed', async () => {
	const server = await app({ routes: [...routes, reports], client: clientAssets(viteManifest, '.meeko/generated/entry-client.ts', documentModules([...routes, reports], errorPage)) }, true)
	try {
		const response = await html(server, '/reports')
		assert.equal(response.status, 500)
		assert.deepEqual(routeUrlsOf(await response.text()), ['/assets/app-1.js', '/assets/nav-1.js', '/assets/near-error-1.js', '/assets/icon-1.js', '/assets/button-1.js'])
	} finally {
		await server.close()
	}
})

test('an error document that does not hydrate has no route preload script', async () => {
	// A layout fails around the error page too, so it goes alone. The other one is in the graph: the document of the route would preload it.
	const broken = { id: '/broken', file: '/app/pages/about.meeko', layouts: ['/app/broken.meeko', '/app/app.meeko'], sidecar: '/app/pages/broken.route.ts' }
	const server = await app({ routes: [...routes, broken] }, true)
	try {
		const response = await html(server, '/broken')
		const body = await response.text()
		assert.equal(response.status, 500, body)
		assert.match(body, /<h1>error<\/h1>/)
		assert.deepEqual(routeScriptsOf(body), [])
		assert.doesNotMatch(body, /data-meeko-preload/)
		assert.deepEqual(preloadsOf(body), client.preload)
	} finally {
		await server.close()
	}
})

test('prerendered and 404 build documents carry the route preload script without a nonce, allowed by its hash', async () => {
	const server = (await app({ contentSecurityPolicy: strictDynamic }, true)) as InternalServerApp
	try {
		const home = await server[renderPage](new Request('http://local.test/', { headers: { accept: 'text/html' } }))
		const homeHtml = await home.text()
		assertEntryPreloadsOnly(homeHtml)
		assert.deepEqual(routeUrlsOf(homeHtml), createModulePreload(client)(routes[0]).route)
		assert.ok(routeUrlsOf(homeHtml).includes('/assets/hero-1.js'))
		assert.doesNotMatch(homeHtml, / nonce="/, 'a stored page never carries the nonce of one response')
		// The prerender index and the static adapter hash what documentHashes reads.
		assert.ok((await documentHashes(homeHtml)).scripts.includes(sha256(ROUTE_PRELOAD_SCRIPT)))
		const notFound = await server[renderNotFound](new Request('http://local.test/404', { headers: { accept: 'text/html' } }))
		const notFoundHtml = await notFound.text()
		assert.ok(routeUrlsOf(notFoundHtml).includes('/assets/oops-1.js'))
		assert.doesNotMatch(notFoundHtml, / nonce="/)
		assert.ok((await documentHashes(notFoundHtml)).scripts.includes(sha256(ROUTE_PRELOAD_SCRIPT)))
	} finally {
		await server.close()
	}
})

test("with Meeko's CSP, a server-rendered document's preloads and its route preload script carry its nonce", async () => {
	const server = await app({ contentSecurityPolicy: strictDynamic }, true)
	try {
		for (const path of ['/about', '/nowhere']) {
			const response = await html(server, path)
			const nonce = /'nonce-([A-Za-z0-9_-]+)'/.exec(response.headers.get('content-security-policy') ?? '')?.[1]
			assert.ok(nonce, path)
			const body = await response.text()
			assertEntryPreloadsOnly(body)
			for (const link of body.matchAll(/<link rel="modulepreload"[^>]*>/g)) assert.ok(link[0].includes(` nonce="${nonce}"`), link[0])
			const [script] = routeScriptsOf(body)
			assert.equal(script?.nonce, nonce, path)
			assert.ok(script.urls.length > 0)
		}
	} finally {
		await server.close()
	}
})

test('a cached document, the same for everyone, has no nonce and its policy allows the route preload script by its hash', async () => {
	const server = await app({ routes: aboutWith('/app/pages/about.cached.route.ts'), contentSecurityPolicy: strictDynamic }, true)
	try {
		const response = await html(server, '/about')
		assert.equal(response.status, 200)
		const csp = response.headers.get('content-security-policy') ?? ''
		assert.doesNotMatch(csp, /'nonce-/)
		assert.ok(csp.includes(sha256(ROUTE_PRELOAD_SCRIPT)), csp)
		const body = await response.text()
		assert.doesNotMatch(body, / nonce="/)
		assertEntryPreloadsOnly(body)
		assert.deepEqual(routeUrlsOf(body), createModulePreload(client)(routes[1]).route)
	} finally {
		await server.close()
	}
})

test('a "stream" document sends the route preload script with its shell, after the async client entry', async () => {
	const server = await app({ routes: aboutWith('/app/pages/about.stream.route.ts', 'stream'), contentSecurityPolicy: strictDynamic }, true)
	try {
		const response = await html(server, '/about')
		assert.equal(response.status, 200)
		const nonce = /'nonce-([A-Za-z0-9_-]+)'/.exec(response.headers.get('content-security-policy') ?? '')?.[1]
		assert.ok(nonce)
		const body = await response.text()
		assert.match(body, /<script type="module" async nonce=/)
		assertEntryPreloadsOnly(body)
		assert.deepEqual(routeUrlsOf(body), createModulePreload(client)(routes[1]).route)
		assert.equal(routeScriptsOf(body)[0]?.nonce, nonce)
	} finally {
		await server.close()
	}
})
