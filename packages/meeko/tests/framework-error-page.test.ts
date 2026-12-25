import { Window as HappyWindow } from 'happy-dom'
import assert from 'node:assert/strict'
import { mkdir, mkdtemp, readFile, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import test from 'node:test'

import type { ClientComponent } from '../src/app/runtime/client.ts'
import type { Component, DomScope } from '../src/app/runtime/renderer.ts'
import type { ErrorPageRecord } from '../src/app/runtime/router.ts'
import type { InternalServerApp } from '../src/server/runtime/app.ts'
import type { PageModule, PageRoute } from '../src/server/runtime/framework-render.ts'
import type { RequestContext } from '../src/server/runtime/request-context.ts'

import { mountClientApp } from '../src/app/runtime/client.ts'
import { bindComponent, renderComponent } from '../src/app/runtime/renderer.ts'
import { createRouteManifest } from '../src/app/runtime/router.ts'
import { effect } from '../src/core/reactivity.ts'
import { ClientError, href } from '../src/framework.ts'
import { clientRoutesSource, discoverAppManifest } from '../src/framework/app-manifest.ts'
import { discoverErrorPage, discoverRoutes } from '../src/framework/routes-discovery.ts'
import { ApiError } from '../src/server/errors.ts'
import { createServerApp, renderNotFound } from '../src/server/runtime/app.ts'
import { createFrameworkHandler, createPageHandler } from '../src/server/runtime/framework-render.ts'
import { createRequestContext } from '../src/server/runtime/request-context.ts'
import { MemorySessionStore, SessionManager } from '../src/server/runtime/sessions.ts'
import { invalidate } from '../src/shared/invalidation.ts'
import { removeDirectory } from './helpers/remove-directory.ts'

async function project(files: readonly string[]): Promise<string> {
	const root = await mkdtemp(join(tmpdir(), 'meeko-error-page-'))
	for (const file of files) {
		const path = join(root, file)
		await mkdir(dirname(path), { recursive: true })
		await writeFile(path, '')
	}
	return root
}

const page = (render: (props: Record<string, unknown>) => string): ClientComponent => ({
	renderWithState: (props) => ({ html: render(props), state: {} }),
	renderToString: render,
	hydrateScope: () => () => {},
})

const layout = (name: string, released: string[] = []): ClientComponent => ({
	renderWithState: (props) => ({
		html: `<section data-layout="${name}">${renderComponent(0, props.outlet as Component<Record<string, unknown>>, {}, true)}</section>`,
		state: {},
	}),
	renderToString: (props) => `<section data-layout="${name}">${renderComponent(0, props.outlet as Component<Record<string, unknown>>, {}, false)}</section>`,
	hydrateScope: (scope: DomScope, props) => {
		const stop = bindComponent(
			scope,
			0,
			() => props.outlet as Component<Record<string, unknown>>,
			() => ({}),
			'layout',
		)
		return () => {
			stop()
			released.push(name)
		}
	},
})

const errorPage: ErrorPageRecord = { file: 'error.meeko', layouts: ['app.meeko', 'default.meeko'] }

function fixture() {
	const modules: Record<string, ClientComponent> = {
		'app.meeko': layout('app'),
		'default.meeko': layout('default'),
		'home.meeko': page(() => `<p id="home">${href('/users/[id]', { params: { id: 'a b' } })}</p>`),
		'user.meeko': page((props) => `<p id="user">${(props.params as Record<string, string>).id}</p>`),
		'error.meeko': page((props) => `<p id="error">${String(props.status)}:${String(props.message)}</p>`),
	}
	const routes = createRouteManifest([
		{ id: '/', file: 'home.meeko', layouts: ['app.meeko', 'default.meeko'], error: 'error.meeko' },
		{ id: '/users/[id]', file: 'user.meeko', layouts: ['app.meeko', 'default.meeko'], error: 'error.meeko' },
	])
	const server = createFrameworkHandler({ routes, errorPage, loadPage: async (file) => modules[file]!, clientEntry: '/client.js' })
	return { modules, routes, server }
}

test('href(id) uses the manifest of the running application and keeps the explicit form', async () => {
	const routes = createRouteManifest([
		{ id: '/users/[id]', file: 'user.meeko', layouts: [] },
		{ id: '/', file: 'home.meeko', layouts: [], sidecar: 'home.route.ts' },
	])
	assert.equal(href(routes, '/users/[id]', { params: { id: 'a' }, search: { tab: 'x' } }), '/users/a?tab=x')
	assert.throws(() => href('/users/[id]', { params: { id: 'a' } }), /href\(id\) needs a running Meeko application/)
	const seen: string[] = []
	const handler = createFrameworkHandler({
		routes,
		loadRoute: async () => ({
			load: async () => {
				await Promise.resolve()
				seen.push(href('/users/[id]', { params: { id: 'loader' } }))
				return { ok: true }
			},
			head: () => ({ title: href('/') }),
		}),
		loadPage: async () => ({ renderWithState: () => ({ html: `<a href="${href('/users/[id]', { params: { id: 'render' } })}">x</a>`, state: {} }) }),
	})
	const html = await (await handler(new Request('https://example.test/'))).text()
	assert.deepEqual(seen, ['/users/loader'])
	assert.match(html, /href="\/users\/render"/)
	assert.match(html, /<title>\/<\/title>/)
	// Each handler serves its own manifest, also concurrently.
	const other = createFrameworkHandler({
		routes: createRouteManifest([{ id: '/', file: 'home.meeko', layouts: [] }]),
		loadPage: async () => ({
			renderWithState: () => {
				href('/users/[id]', { params: { id: 'x' } })
				return { html: '', state: {} }
			},
		}),
	})
	assert.equal((await other(new Request('https://example.test/'))).status, 500)
	assert.throws(() => href('/'), /needs a running Meeko application/)
})

test('href(id) resolves in the browser while the app is mounted', async () => {
	const { modules, routes, server } = fixture()
	const browser = new HappyWindow({ url: 'https://example.test/' })
	browser.document.write(await (await server(new Request('https://example.test/'))).text())
	assert.match(browser.document.getElementById('home')!.textContent, /\/users\/a%20b/)
	const app = await mountClientApp({
		routes,
		errorPage,
		root: browser.document.getElementById('app') as unknown as Element,
		payload: browser.document.getElementById('meeko-payload')!.textContent!,
		loadPage: async (file) => modules[file]!,
		browser: browser as unknown as Window,
	})
	assert.equal(href('/'), '/')
	app.dispose()
	assert.throws(() => href('/'), /needs a running Meeko application/)
	browser.happyDOM.abort()
})

test('app/error.meeko backs routes without +error.meeko and conflicts with app/pages/+error.meeko', async () => {
	const root = await project([
		'app/app.meeko',
		'app/layouts/default.meeko',
		'app/error.meeko',
		'app/pages/index.meeko',
		'app/pages/blog/+error.meeko',
		'app/pages/blog/post.meeko',
	])
	try {
		const routes = await discoverRoutes(root)
		assert.equal(routes.find((route) => route.id === '/')?.error, join(root, 'app/error.meeko'))
		assert.equal(routes.find((route) => route.id === '/blog/post')?.error, join(root, 'app/pages/blog/+error.meeko'))
		assert.deepEqual(await discoverErrorPage(root), {
			file: join(root, 'app/error.meeko'),
			layouts: [join(root, 'app/app.meeko'), join(root, 'app/layouts/default.meeko')],
			layout: { name: 'default', file: join(root, 'app/layouts/default.meeko') },
		})
		const { manifest, modules } = await discoverAppManifest(root, { entry: '/client.js', css: [], preload: [] })
		assert.deepEqual(manifest.errorPage, {
			file: '/app/error.meeko',
			layouts: ['/app/app.meeko', '/app/layouts/default.meeko'],
			layout: { name: 'default', file: '/app/layouts/default.meeko' },
		})
		assert.ok(modules.includes('/app/error.meeko'))
		assert.match(await clientRoutesSource(root), /export const errorPage = \{"file":"\/app\/error\.meeko","layouts":\["\/app\/app\.meeko","\/app\/layouts\/default\.meeko"\],"layout":\{"name":"default","file":"\/app\/layouts\/default\.meeko"\}\};/)
		await writeFile(join(root, 'app/pages/+error.meeko'), '')
		await assert.rejects(discoverRoutes(root), /error\.meeko y .*\+error\.meeko definen los dos la página de error raíz/)
		await assert.rejects(discoverErrorPage(root), /la página de error raíz/)
	} finally {
		await removeDirectory(root)
	}
})

test('the generated manifest uses the default error page until app/error.meeko exists', async () => {
	const root = await project(['app/pages/+layout.meeko', 'app/pages/index.meeko'])
	try {
		assert.equal(await discoverErrorPage(root), undefined)
		assert.match(await clientRoutesSource(root), /export const errorPage = .*default-error\.meeko/)
		const { manifest } = await discoverAppManifest(root, { entry: '/client.js', css: [], preload: [] })
		assert.deepEqual(manifest.errorPage, { file: '/.meeko/generated/default-error.meeko', layouts: [] })
		await writeFile(join(root, 'app/error.meeko'), '')
		assert.deepEqual((await discoverErrorPage(root))?.layouts, [join(root, 'app/pages/+layout.meeko')])
	} finally {
		await removeDirectory(root)
	}
})

test('a page request without a route renders app/error.meeko inside the root layouts with status 404', async () => {
	const { server } = fixture()
	const html = await server(new Request('https://example.test/missing', { headers: { accept: 'text/html,application/xhtml+xml' } }))
	assert.equal(html.status, 404)
	assert.match(html.headers.get('content-type') ?? '', /^text\/html/)
	const body = await html.text()
	assert.match(body, /<section data-layout="app">.*<section data-layout="default">.*<p id="error">404:NOT_FOUND<\/p>/s)
	const payload = JSON.parse(/<script id="meeko-payload" type="application\/json">(.*?)<\/script>/.exec(body)![1]!) as Record<string, unknown>
	assert.equal(payload.error, true)
	assert.equal(payload.render, 'ssr')
	assert.deepEqual(payload.props, { status: 404, message: 'NOT_FOUND', requestId: html.headers.get('x-request-id') })
	// Titled like the error document of a matched route. The title is not in the payload head: that
	// is the route head, which would win over a useHead of the error page.
	assert.match(body, /<head>.*<title>Error<\/title>.*<\/head>/s)
	assert.deepEqual(payload.head, {})
	assert.match(body, /src="\/client.js"/)

	const navigation = await server(new Request('https://example.test/missing', { headers: { accept: 'application/meeko+json' } }))
	assert.equal(navigation.status, 404)
	assert.match(navigation.headers.get('content-type') ?? '', /^application\/meeko\+json/)
	assert.deepEqual(((await navigation.json()) as { props: unknown }).props, { status: 404, message: 'NOT_FOUND', requestId: navigation.headers.get('x-request-id') })

	const head = await server(new Request('https://example.test/missing', { method: 'HEAD', headers: { accept: 'text/html' } }))
	assert.equal(head.status, 404)
	assert.equal(await head.text(), '')

	for (const [path, accept] of [
		['/missing.js', '*/*'],
		['/api/missing', 'text/html'],
		['/_meeko/missing', 'text/html'],
	] as const) {
		const plain = await server(new Request(`https://example.test${path}`, { headers: { accept } }))
		assert.equal(plain.status, 404)
		assert.equal(await plain.text(), 'Not Found', path)
	}
})

test('without app/error.meeko a URL without a route keeps the plain 404', async () => {
	const handler = createFrameworkHandler({
		routes: createRouteManifest([{ id: '/', file: 'home.meeko', layouts: [] }]),
		loadPage: async () => {
			throw new Error('no page')
		},
	})
	const response = await handler(new Request('https://example.test/missing', { headers: { accept: 'text/html' } }))
	assert.equal(response.status, 404)
	assert.equal(await response.text(), 'Not Found')
})

test('a failing route without +error.meeko renders app/error.meeko and the nearest +error wins', async () => {
	const modules: Record<string, PageModule> = {
		'broken.meeko': {
			renderWithState: () => {
				throw new Error('private failure')
			},
		},
		'error.meeko': { renderWithState: (props) => ({ html: `<h1>app:${String(props.status)}</h1>`, state: {} }) },
		'+error.meeko': { renderWithState: (props) => ({ html: `<h1>nearest:${String(props.status)}</h1>`, state: {} }) },
	}
	const handler = createFrameworkHandler({
		routes: createRouteManifest([
			{ id: '/broken', file: 'broken.meeko', layouts: [] },
			{ id: '/nested/broken', file: 'broken.meeko', layouts: [], error: '+error.meeko' },
		]),
		errorPage: { file: 'error.meeko', layouts: [] },
		loadPage: async (file) => modules[file]!,
		onError: () => {},
	})
	const fallback = await handler(new Request('https://example.test/broken'))
	assert.equal(fallback.status, 500)
	const body = await fallback.text()
	assert.match(body, /app:500/)
	assert.doesNotMatch(body, /private failure/)
	assert.match(await (await handler(new Request('https://example.test/nested/broken'))).text(), /nearest:500/)
})

test('a 4xx ClientError of a query keeps its status in the error page, and a 5xx stays 500', async () => {
	const failing = (error: Error): PageModule => ({
		renderWithState: () => {
			throw error
		},
	})
	const modules: Record<string, PageModule> = {
		'forbidden.meeko': failing(new ClientError('FORBIDDEN', 403)),
		'broken.meeko': failing(new ClientError('UPSTREAM', 502)),
		'error.meeko': { renderWithState: (props) => ({ html: `<h1>app:${String(props.status)}:${String(props.message)}</h1>`, state: {} }) },
	}
	const handler = createFrameworkHandler({
		routes: createRouteManifest([
			{ id: '/forbidden', file: 'forbidden.meeko', layouts: [] },
			{ id: '/broken', file: 'broken.meeko', layouts: [] },
		]),
		errorPage: { file: 'error.meeko', layouts: [] },
		loadPage: async (file) => modules[file]!,
		onError: () => {},
	})
	const forbidden = await handler(new Request('https://example.test/forbidden'))
	assert.equal(forbidden.status, 403)
	assert.match(await forbidden.text(), /app:403:FORBIDDEN/)
	const broken = await handler(new Request('https://example.test/broken'))
	assert.equal(broken.status, 500)
	assert.match(await broken.text(), /app:500:Internal Server Error/)
})

interface ErrorPayload {
	error: boolean
	route?: string
	props: Record<string, unknown>
}

const payloadOf = (html: string): ErrorPayload => JSON.parse(/<script id="meeko-payload" type="application\/json">(.*?)<\/script>/.exec(html)![1]!) as ErrorPayload

/** A private zone: a layout with a menu, a guard, a loader that refuses and a page that breaks. */
function privateZone(options: { layout?: ClientComponent; createContext?: (request: Request) => Promise<RequestContext> } = {}) {
	const reported: unknown[] = []
	const modules: Record<string, ClientComponent> = {
		'zone.meeko': options.layout ?? layout('zone'),
		'panel.meeko': {
			...page((props) => `<p id="panel">${String((props.data as { visits: number }).visits)}</p>`),
			hydrateScope: (scope, props) =>
				effect(() => {
					scope.root.querySelector('#panel')!.textContent = String((props.data as { visits: number }).visits)
				}),
		},
		'broken.meeko': page(() => {
			throw new Error('private failure')
		}),
		'error.meeko': page((props) => `<p id="error">app:${String(props.status)}:${String(props.message)}:${String(props.requestId)}</p>`),
		'+error.meeko': page((props) => `<p id="error">near:${String(props.status)}:${String(props.message)}:${String(props.requestId)}</p>`),
	}
	const layouts = ['zone.meeko']
	const routes = createRouteManifest([
		{ id: '/panel', file: 'panel.meeko', layouts, sidecar: 'panel' },
		{ id: '/guarded', file: 'panel.meeko', layouts, sidecar: 'panel', serverMiddleware: ['guard.server.ts'] },
		{ id: '/refused/[id]', file: 'panel.meeko', layouts, sidecar: 'refused', error: '+error.meeko' },
		{ id: '/broken', file: 'broken.meeko', layouts, sidecar: 'secret' },
		{ id: '/absent', file: 'panel.meeko', layouts, sidecar: 'absent' },
		{ id: '/order/[id]', file: 'panel.meeko', layouts, sidecar: 'order' },
	])
	let visits = 0
	const sidecars: Record<string, PageRoute> = {
		panel: { load: ({ depends }) => (depends('visits'), { visits: ++visits }) },
		refused: {
			params: { '~standard': { version: 1, vendor: 'test', validate: (value: unknown) => ({ value: { ...(value as object), owner: 'secret-owner' } }) } } as never,
			load: ({ state }) => {
				state.get('draft', () => 'secret-state')
				throw new ApiError('FORBIDDEN', 403, 'secret-detail')
			},
		},
		order: { params: { '~standard': { version: 1, vendor: 'test', validate: () => ({ issues: [{ message: 'secret-detail' }] }) } } as never },
		absent: {
			load: ({ state }) => {
				state.get('draft', () => 'secret-state')
				throw new ApiError('NOT_FOUND', 404)
			},
		},
		secret: { load: () => ({ value: 'secret-data' }), head: () => ({ title: 'secret-title' }), layoutProps: { title: 'secret-prop' } },
	}
	const appErrorPage: ErrorPageRecord = { file: 'error.meeko', layouts: [] }
	const server = createFrameworkHandler({
		routes,
		errorPage: appErrorPage,
		loadPage: async (file) => modules[file]!,
		loadRoute: async (file) => sidecars[file]!,
		loadServerMiddleware: async () => () => {
			throw new ApiError('FORBIDDEN', 403, 'secret-detail')
		},
		createContext: options.createContext ?? (async (request) => createRequestContext(request, {}, await new SessionManager({ store: new MemorySessionStore(), secure: false }).load(request))),
		clientEntry: '/client.js',
		onError: (error) => reported.push(error),
	})
	const mount = async (path: string, fetch: (request: Request) => Promise<Response> = server) => {
		const navigationErrors: unknown[] = []
		const browser = new HappyWindow({ url: `https://example.test${path}` })
		const response = await server(new Request(`https://example.test${path}`))
		browser.document.write(await response.text())
		const root = browser.document.getElementById('app')!
		const app = await mountClientApp({
			routes,
			errorPage: appErrorPage,
			root: root as unknown as Element,
			payload: browser.document.getElementById('meeko-payload')!.textContent!,
			loadPage: async (file) => modules[file]!,
			serverData: true,
			fetch: ((input: RequestInfo | URL, init?: RequestInit) => fetch(new Request(input, init))) as typeof globalThis.fetch,
			onNavigationError: (error) => navigationErrors.push(error),
			browser: browser as unknown as Window,
		})
		return { app, browser, navigationErrors, response, root }
	}
	return { modules, mount, reported, server }
}

for (const [path, route, status, text] of [
	['/guarded', '/guarded', 403, 'app:403:FORBIDDEN'],
	['/refused/7', '/refused/[id]', 403, 'near:403:FORBIDDEN'],
	['/broken', '/broken', 500, 'app:500:Internal Server Error'],
	['/order/abc', '/order/[id]', 400, 'app:400:INVALID_PARAMS'],
] as const) {
	test(`${path} answers its error page in the layouts of the route, with a payload that says nothing of the page`, async () => {
		const { server, reported } = privateZone()
		const response = await server(new Request(`https://example.test${path}`))
		const html = await response.text()
		const requestId = response.headers.get('x-request-id')
		assert.equal(response.status, status)
		assert.equal(response.headers.get('cache-control'), 'no-store')
		assert.match(html, new RegExp(`<section data-layout="zone">.*<p id="error">${text}:${requestId}</p>.*</section>`))
		assert.match(html, /<script type="module" src="\/client\.js">/)
		assert.deepEqual(payloadOf(html), {
			v: 2,
			error: true,
			route,
			render: 'ssr',
			url: path,
			props: { status, message: text.split(':')[2], requestId },
			state: {},
			sharedState: {},
			head: {},
		})
		assert.doesNotMatch(html, /secret|private failure/)
		assert.equal(reported.length, status === 500 ? 1 : 0)
	})
}

test('a page that is not found answers the document of a URL without a route, with an empty state', async () => {
	const { server } = privateZone()
	const response = await server(new Request('https://example.test/absent'))
	const html = await response.text()
	assert.equal(response.status, 404)
	assert.match(html, /<p id="error">app:404:NOT_FOUND:/)
	assert.deepEqual((payloadOf(html) as ErrorPayload & { sharedState: unknown }).sharedState, {})
	assert.doesNotMatch(html, /secret/)
})

test('the browser hydrates the 403 of a route, keeps its layout into the next page and refreshes its data', async () => {
	const { mount } = privateZone()
	const { app, browser, response, root } = await mount('/refused/7')
	const zone = root.querySelector('[data-layout="zone"]')
	assert.equal(root.querySelector('#error')?.textContent, `near:403:FORBIDDEN:${response.headers.get('x-request-id')}`)
	assert.equal(browser.document.title, 'Error')
	assert.equal(await app.navigate('/panel'), true)
	assert.equal(root.querySelector('#panel')?.textContent, '1')
	assert.equal(root.querySelector('[data-layout="zone"]'), zone)
	await invalidate('visits')
	assert.equal(root.querySelector('#panel')?.textContent, '2')
	app.dispose()
	browser.happyDOM.abort()
})

for (const [path, text, reported] of [
	['/refused/7', 'near:403:FORBIDDEN', 0],
	['/order/abc', 'app:400:INVALID_PARAMS', 0],
	['/broken', 'app:500:Internal Server Error', 1],
] as const) {
	test(`a navigation to ${path} shows the same error page as its document, inside the layouts it keeps`, async () => {
		const { mount } = privateZone()
		const { app, browser, navigationErrors, root } = await mount('/panel')
		const zone = root.querySelector('[data-layout="zone"]')
		assert.equal(await app.navigate(path), true)
		assert.match(root.querySelector('#error')!.textContent, new RegExp(`^${text}:[0-9a-f-]{36}$`))
		assert.equal(root.querySelector('[data-layout="zone"]'), zone)
		assert.equal(browser.location.pathname, path)
		assert.equal(navigationErrors.length, reported)
		assert.equal(await app.navigate('/panel'), true)
		assert.equal(root.querySelector('#panel')?.textContent, '2')
		app.dispose()
		browser.happyDOM.abort()
	})
}

for (const [name, response] of [
	['the HTML of a proxy', () => new Response('<h1>Bad Gateway</h1>', { status: 502, headers: { 'content-type': 'text/html' } })],
	['the JSON of another service', () => Response.json({ error: 'busy' }, { status: 503 })],
] as const) {
	test(`a navigation that fails with ${name} stays on the page and rejects`, async () => {
		const { mount } = privateZone()
		const { app, browser, root } = await mount('/panel', async () => response())
		await assert.rejects(app.navigate('/broken'), /Route data request failed: HTTP 50[23]/)
		assert.equal(root.querySelector('#panel')?.textContent, '1')
		assert.equal(browser.location.pathname, '/panel')
		app.dispose()
		browser.happyDOM.abort()
	})
}

test('a layout that fails leaves the error page alone, reported once and not rendered again when it was the cause', async () => {
	let renders = 0
	const failing = (message: string): ClientComponent =>
		page(() => {
			renders++
			throw new Error(message)
		})
	const { server, reported } = privateZone({ layout: failing('layout failed') })
	const get = async (path: string) => {
		const response = await server(new Request(`https://example.test${path}`))
		return { status: response.status, html: await response.text() }
	}
	// The layout is what failed.
	const cause = await get('/panel')
	assert.equal(cause.status, 500)
	assert.match(cause.html, /<div id="app"><p id="error">app:500:Internal Server Error:[^<]+<\/p><\/div>/)
	assert.doesNotMatch(cause.html, /meeko-payload|layout failed/)
	assert.equal(renders, 1)
	assert.deepEqual(reported.splice(0).map(String), ['Error: layout failed'])
	// The guard refused, and then the layout fails around the error page: the 403 stays.
	const refused = await get('/guarded')
	assert.equal(refused.status, 403)
	assert.match(refused.html, /<div id="app"><p id="error">app:403:FORBIDDEN:[^<]+<\/p><\/div>/)
	assert.deepEqual(reported.map(String), ['Error: layout failed'])
})

/** A page whose guard asks for a public response and then refuses, unless the URL says otherwise. */
function guardedPage(options: { layout?: ClientComponent } = {}) {
	const reported: unknown[] = []
	const modules: Record<string, ClientComponent> = {
		'zone.meeko': options.layout ?? layout('zone'),
		'page.meeko': page(() => '<p>page</p>'),
		'error.meeko': page((props) => `<p id="error">${String(props.status)}</p>`),
	}
	const server = createPageHandler({
		routes: createRouteManifest([{ id: '/page', file: 'page.meeko', layouts: ['zone.meeko'], sidecar: 'page', serverMiddleware: ['guard.server.ts'] }]),
		errorPage: { file: 'error.meeko', layouts: [] },
		loadPage: async (file) => modules[file]!,
		loadRoute: async () => ({ headers: { frameAncestors: 'none' }, cache: { maxAge: 60 } }) as PageRoute,
		loadServerMiddleware: async () =>
			(({ url, responseHeaders }: { url: URL; responseHeaders: { set(name: string, value: string): void } }) => {
				responseHeaders.set('cache-control', 'public, max-age=600')
				responseHeaders.set('cdn-cache-control', 'public, max-age=600')
				responseHeaders.set('expires', 'Fri, 01 Jan 2100 00:00:00 GMT')
				responseHeaders.set('vary', 'Accept-Language')
				if (url.searchParams.has('login')) return new Response(null, { status: 302, headers: { location: '/login' } })
				if (url.searchParams.has('refuse')) throw new ApiError('FORBIDDEN', 403)
			}) as never,
		createContext: async (request) => createRequestContext(request, {}, await new SessionManager({ store: new MemorySessionStore(), secure: false }).load(request)),
		contentSecurityPolicy: { 'default-src': ["'self'"], 'frame-ancestors': ["'self'"] },
		clientEntry: '/client.js',
		onError: (error) => reported.push(error),
	})
	const get = (path: string, accept = 'text/html') => server(new Request(`https://example.test${path}`, { headers: { accept } }))
	return { get, reported }
}

for (const accept of ['text/html', 'application/meeko+json']) {
	test(`an error or a redirect is never cached as the public page the request asked for (${accept})`, async () => {
		const { get } = guardedPage()
		const caching = async (path: string) => {
			const { status, headers } = await get(path, accept)
			return [status, headers.get('cache-control'), headers.get('cdn-cache-control'), headers.get('expires')]
		}
		assert.deepEqual(await caching('/page'), [200, 'public, max-age=600', 'public, max-age=600', 'Fri, 01 Jan 2100 00:00:00 GMT'])
		assert.deepEqual(await caching('/page?refuse'), [403, 'no-store', null, null])
		assert.deepEqual(await caching('/page?login'), [302, 'no-store', null, null])
	})
}

test('a Vary of the request joins the one of the page, which tells a document from its payload', async () => {
	const { get } = guardedPage()
	const vary = (await get('/page')).headers.get('vary') ?? ''
	assert.deepEqual(vary.split(', ').sort(), ['Accept', 'Accept-Language', 'Cookie'])
})

test('the error page of a request that a guard refuses keeps the framing of its route', async () => {
	const { get } = guardedPage()
	const refused = await get('/page?refuse')
	assert.match(refused.headers.get('content-security-policy') ?? '', /frame-ancestors 'none'/)
	assert.equal(refused.headers.get('x-frame-options'), 'DENY')
})

test('a layout that also refuses the visitor of an error page is not reported', async () => {
	const { get, reported } = guardedPage({
		layout: page(() => {
			throw new ClientError('UNAUTHORIZED', 401)
		}),
	})
	assert.equal((await get('/page?refuse')).status, 403)
	assert.deepEqual(reported, [])
})

test('an error page that fails is reported once and leaves the plain text', async () => {
	const { modules, reported, server } = privateZone()
	modules['error.meeko'] = page(() => {
		throw new Error('error page failed')
	})
	const response = await server(new Request('https://example.test/broken'))
	assert.equal(response.status, 500)
	assert.equal(await response.text(), 'Internal Server Error')
	assert.deepEqual(reported.map(String), ['Error: private failure', 'Error: error page failed'])

	reported.length = 0
	modules['error.meeko'] = page(() => {
		throw new ClientError('NOT_FOUND', 404)
	})
	assert.equal(await (await server(new Request('https://example.test/guarded'))).text(), 'FORBIDDEN')
	assert.equal(reported.length, 1, 'also when it fails with a 4xx')
})

test('without a session that could be read, the error page does not show the layouts as signed out', async () => {
	const { server } = privateZone({ createContext: () => Promise.reject(new Error('session store down')) })
	const response = await server(new Request('https://example.test/panel'))
	assert.equal(response.status, 500)
	assert.doesNotMatch(await response.text(), /data-layout|meeko-payload/)
})

test('createServerApp passes the manifest error page to the page handler', async () => {
	const modules: Record<string, unknown> = {
		'/app/error.meeko': { renderWithState: (props: Record<string, unknown>) => ({ html: `<p>${String(props.status)}</p>`, state: {} }) },
		'/app/pages/index.meeko': { renderWithState: () => ({ html: '<p>home</p>', state: {} }) },
	}
	const app = await createServerApp({
		manifest: {
			version: 1,
			routes: [{ id: '/', file: '/app/pages/index.meeko', layouts: [] }],
			errorPage: { file: '/app/error.meeko', layouts: [] },
			server: { api: [], rpc: [] },
			routeMiddleware: [],
			serverMiddleware: [],
			client: { entry: '/client.js', css: [], preload: [] },
		},
		load: async (key) => modules[key],
		production: false,
	})
	try {
		const request = () => new Request('https://example.test/nope', { headers: { accept: 'text/html' } })
		const response = await app.fetch(request())
		assert.equal(response.status, 404)
		const html = await response.text()
		assert.match(html, /<p>404<\/p>/)
		assert.equal(payloadOf(html).props.requestId, response.headers.get('x-request-id'))
		// The 404.html of a static build answers any later request: it carries the ID of none.
		const stored = await (await (app as InternalServerApp)[renderNotFound](request())).text()
		assert.deepEqual(payloadOf(stored).props, { status: 404, message: 'NOT_FOUND' })
	} finally {
		await app.close()
	}
})

test('the browser hydrates a 404 page, keeps its layouts into a route and loads other missing URLs as documents', async () => {
	const { modules, routes, server } = fixture()
	const browser = new HappyWindow({ url: 'https://example.test/missing' })
	browser.document.write(await (await server(new Request('https://example.test/missing', { headers: { accept: 'text/html' } }))).text())
	const root = browser.document.getElementById('app')!
	const shell = root.querySelector('[data-layout="default"]')
	const requests: string[] = []
	const assigned: string[] = []
	Object.defineProperty(browser.location, 'assign', {
		configurable: true,
		value: (url: string) => {
			assigned.push(String(url))
		},
	})
	const app = await mountClientApp({
		routes,
		errorPage,
		root: root as unknown as Element,
		payload: browser.document.getElementById('meeko-payload')!.textContent!,
		loadPage: async (file) => modules[file]!,
		serverData: true,
		fetch: ((input: RequestInfo | URL, init?: RequestInit) => {
			requests.push(String(input))
			return server(new Request(input, init))
		}) as typeof fetch,
		browser: browser as unknown as Window,
	})
	assert.equal(root.querySelector('#error')?.textContent, '404:NOT_FOUND')
	assert.equal(await app.navigate('/users/7'), true)
	assert.equal(root.querySelector('#user')?.textContent, '7')
	assert.equal(root.querySelector('[data-layout="default"]'), shell)
	// A missing URL may belong to a server handler: no probe request, a document load.
	assert.equal(await app.navigate('/another/missing'), false)
	assert.deepEqual(assigned, ['https://example.test/another/missing'])
	assert.equal(root.querySelector('#user')?.textContent, '7')
	assert.deepEqual(requests, ['https://example.test/users/7'])
	app.dispose()
	browser.happyDOM.abort()
})

test('a 404 at a URL that matches a route starts its first navigation from the layouts of the error page', async () => {
	const modules: Record<string, ClientComponent> = {
		'landing.meeko': layout('landing'),
		'docs.meeko': layout('docs'),
		'home.meeko': page(() => '<p id="home">home</p>'),
		'guide.meeko': page((props) => `<p id="guide">${(props.params as Record<string, string>).slug}</p>`),
		'error.meeko': page((props) => `<p id="error">${String(props.status)}</p>`),
	}
	const landingError: ErrorPageRecord = { file: 'error.meeko', layouts: ['landing.meeko'] }
	const routes = createRouteManifest([
		{ id: '/', file: 'home.meeko', layouts: ['landing.meeko'], error: 'error.meeko' },
		{ id: '/guides/[slug]', file: 'guide.meeko', layouts: ['docs.meeko'], error: 'error.meeko' },
	])
	const server = createFrameworkHandler({ routes, errorPage: landingError, loadPage: async (file) => modules[file]!, clientEntry: '/client.js' })
	const mount = async () => {
		// The document of the error page at /guides/missing, whose route has another layout.
		const browser = new HappyWindow({ url: 'https://example.test/guides/missing' })
		browser.document.write(await (await server(new Request('https://example.test/missing', { headers: { accept: 'text/html' } }))).text())
		const root = browser.document.getElementById('app')!
		const app = await mountClientApp({
			routes,
			errorPage: landingError,
			root: root as unknown as Element,
			payload: browser.document.getElementById('meeko-payload')!.textContent!,
			loadPage: async (file) => modules[file]!,
			serverData: true,
			fetch: ((input: RequestInfo | URL, init?: RequestInit) => server(new Request(input, init))) as typeof fetch,
			browser: browser as unknown as Window,
		})
		assert.equal(root.querySelector('#error')?.textContent, '404')
		return { app, browser, root }
	}

	// Into the route of the URL: its own layout, not the page inside the layout of the error page.
	const guide = await mount()
	assert.equal(await guide.app.navigate('/guides/intro'), true)
	assert.equal(guide.root.querySelector('[data-layout="docs"] #guide')?.textContent, 'intro')
	assert.equal(guide.root.querySelector('[data-layout="landing"]'), null)
	guide.app.dispose()
	guide.browser.happyDOM.abort()

	// Into a route with the layout of the error page: that layout stays.
	const home = await mount()
	const shell = home.root.querySelector('[data-layout="landing"]')
	assert.equal(await home.app.navigate('/'), true)
	assert.equal(home.root.querySelector('#home')?.textContent, 'home')
	assert.equal(home.root.querySelector('[data-layout="landing"]'), shell)
	home.app.dispose()
	home.browser.happyDOM.abort()
})

test("a static host's 404.html hydrates at any missing URL and navigates in the client with payload files", async () => {
	const { modules, routes, server } = fixture()
	// A static host answers 404.html, rendered once at build, for every missing file: here a URL
	// that matches the dynamic route /users/[id] but whose page was not prerendered.
	const notFound = await (await server(new Request('https://example.test/404.html', { headers: { accept: 'text/html' } }))).text()
	const browser = new HappyWindow({ url: 'https://example.test/users/zz' })
	browser.document.write(notFound)
	const root = browser.document.getElementById('app')!
	const shell = root.querySelector('[data-layout="default"]')
	const requests: string[] = []
	const assigned: string[] = []
	Object.defineProperty(browser.location, 'assign', {
		configurable: true,
		value: (url: string) => {
			assigned.push(String(url))
		},
	})
	// The host: each prerendered page's payload as a file; any other file is 404.html.
	const host = (async (input: RequestInfo | URL) => {
		const url = new URL(String(input))
		requests.push(url.pathname + url.search)
		const page = /^(.*)\/index\.meeko\.json$/.exec(url.pathname)?.[1] || '/'
		if (page === '/users/7') {
			const payload = await server(new Request(new URL(page, url), { headers: { accept: 'application/meeko+json' } }))
			return new Response(await payload.text(), { headers: { 'content-type': 'application/json' } })
		}
		return new Response(notFound, { status: 404, headers: { 'content-type': 'text/html' } })
	}) as typeof fetch
	const app = await mountClientApp({
		routes,
		errorPage,
		root: root as unknown as Element,
		payload: browser.document.getElementById('meeko-payload')!.textContent!,
		loadPage: async (file) => modules[file]!,
		serverData: 'static',
		fetch: host,
		browser: browser as unknown as Window,
	})
	assert.equal(root.querySelector('#error')?.textContent, '404:NOT_FOUND')
	assert.equal(await app.navigate('/users/7?tab=x'), true)
	assert.equal(root.querySelector('#user')?.textContent, '7')
	assert.equal(root.querySelector('[data-layout="default"]'), shell, 'the layouts stay mounted')
	// A route URL whose payload file is missing shows the error page in the client.
	assert.equal(await app.navigate('/users/8'), true)
	assert.equal(root.querySelector('#error')?.textContent, '404:NOT_FOUND')
	assert.deepEqual(requests, ['/users/7/index.meeko.json', '/users/8/index.meeko.json'])
	assert.deepEqual(assigned, [])
	app.dispose()
	browser.happyDOM.abort()
})

test('links without a route are left to the browser, so server handlers run once and may redirect anywhere', async () => {
	const { modules, routes, server } = fixture()
	const browser = new HappyWindow({ url: 'https://example.test/' })
	browser.document.write(await (await server(new Request('https://example.test/'))).text())
	const root = browser.document.getElementById('app')!
	const assigned: string[] = []
	const fetched: string[] = []
	Object.defineProperty(browser.location, 'assign', {
		configurable: true,
		value: (url: string) => {
			assigned.push(String(url))
		},
	})
	const app = await mountClientApp({
		routes,
		errorPage,
		root: root as unknown as Element,
		payload: browser.document.getElementById('meeko-payload')!.textContent!,
		loadPage: async (file) => modules[file]!,
		serverData: true,
		fetch: (async (input: RequestInfo | URL, init?: RequestInit) => {
			fetched.push(String(input))
			return server(new Request(input, init))
		}) as typeof fetch,
		browser: browser as unknown as Window,
	})
	const click = (path: string): boolean => {
		const anchor = browser.document.createElement('a')
		anchor.setAttribute('href', path)
		root.append(anchor)
		const event = new browser.MouseEvent('click', { bubbles: true, cancelable: true, button: 0 })
		anchor.dispatchEvent(event)
		anchor.remove()
		return event.defaultPrevented
	}
	assert.equal(click('/files/report.pdf'), false)
	assert.equal(click('/api/export'), false)
	assert.equal(click('/auth/github'), false)
	assert.equal(click('/nowhere'), false)
	assert.equal(await app.navigate('/auth/login'), false)
	assert.deepEqual(assigned, ['https://example.test/auth/login'])
	assert.deepEqual(fetched, [])
	app.dispose()
	browser.happyDOM.abort()
})

test('without errorPage the browser leaves URLs without a route to the document load', async () => {
	const { modules, routes, server } = fixture()
	const browser = new HappyWindow({ url: 'https://example.test/' })
	browser.document.write(await (await server(new Request('https://example.test/'))).text())
	const app = await mountClientApp({
		routes,
		root: browser.document.getElementById('app') as unknown as Element,
		payload: browser.document.getElementById('meeko-payload')!.textContent!,
		loadPage: async (file) => modules[file]!,
		browser: browser as unknown as Window,
	})
	assert.equal(await app.navigate('/missing'), false)
	assert.equal(browser.location.pathname, '/')
	app.dispose()
	// An error payload cannot hydrate without the error page.
	const missing = new HappyWindow({ url: 'https://example.test/missing' })
	const html = await (await server(new Request('https://example.test/missing', { headers: { accept: 'text/html' } }))).text()
	missing.document.write(html)
	await assert.rejects(
		mountClientApp({
			routes,
			root: missing.document.getElementById('app') as unknown as Element,
			payload: missing.document.getElementById('meeko-payload')!.textContent!,
			loadPage: async (file) => modules[file]!,
			browser: missing as unknown as Window,
		}),
		/hydration mismatch/,
	)
	missing.happyDOM.abort()
	browser.happyDOM.abort()
})

test('a client loader without +error.meeko falls back to app/error.meeko in the browser', async () => {
	const modules: Record<string, ClientComponent> = {
		'app.meeko': layout('app'),
		'default.meeko': layout('default'),
		'home.meeko': page(() => '<p>home</p>'),
		'note.meeko': page(() => '<p>note</p>'),
		'error.meeko': page((props) => `<p id="error">${String(props.status)}:${String(props.message)}</p>`),
	}
	const routes = createRouteManifest([
		{ id: '/', file: 'home.meeko', layouts: ['app.meeko', 'default.meeko'] },
		{ id: '/note', file: 'note.meeko', layouts: ['app.meeko', 'default.meeko'], sidecar: 'note.route.ts', render: 'client' },
	])
	const server = createFrameworkHandler({ routes, errorPage, loadPage: async (file) => modules[file]! })
	const browser = new HappyWindow({ url: 'https://example.test/' })
	browser.document.write(await (await server(new Request('https://example.test/'))).text())
	const app = await mountClientApp({
		routes,
		errorPage,
		root: browser.document.getElementById('app') as unknown as Element,
		payload: browser.document.getElementById('meeko-payload')!.textContent!,
		loadPage: async (file) => modules[file]!,
		loadClientRoute: async () => ({
			load: () => {
				throw new Error('private')
			},
		}),
		onNavigationError: () => {},
		browser: browser as unknown as Window,
	})
	assert.equal(await app.navigate('/note'), true)
	assert.equal(browser.document.getElementById('error')?.textContent, '500:Internal Server Error')
	app.dispose()
	browser.happyDOM.abort()
})

test('page contracts check app/error.meeko props', async () => {
	const root = await project(['app/pages/index.meeko'])
	try {
		await writeFile(join(root, 'app/error.meeko'), '')
		const { generatePageContracts } = await import('../src/framework/page-contracts-generate.ts')
		const output = await readFile(await generatePageContracts(root), 'utf8')
		assert.match(output, /__CheckShell<import\("\.\.\/\.\.\/app\/error\.meeko"\)\.ComponentProps, \{ status: number; message: string; requestId\?: string \}, "app\/error\.meeko", "Las props de la página de error">/)
	} finally {
		await removeDirectory(root)
	}
})
