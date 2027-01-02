import { Window as HappyWindow } from 'happy-dom'
import assert from 'node:assert/strict'
import test from 'node:test'

import type { ClientComponent } from '../src/app/runtime/client.ts'
import type { Deferred } from '../src/app/runtime/deferred.ts'
import type { DomScope } from '../src/app/runtime/renderer.ts'
import type { ErrorPageRecord } from '../src/app/runtime/router.ts'
import type { RequestContext } from '../src/framework-server.ts'
import type { PageHandlerOptions, PageRequestContext, PageRoute } from '../src/server/runtime/framework-render.ts'

import { definePage } from '../src/app/definitions/define-page.ts'
import { mountClientApp } from '../src/app/runtime/client.ts'
import { defer } from '../src/app/runtime/deferred.ts'
import { defineLazyComponents, identifyLazyComponents } from '../src/app/runtime/lazy-components.ts'
import { renderComponent } from '../src/app/runtime/renderer.ts'
import { createRouteManifest } from '../src/app/runtime/router.ts'
import { effect } from '../src/core/reactivity.ts'
import { ApiError, createRequestContext, MemorySessionStore, SessionManager } from '../src/framework-server.ts'
import { createPageHandler, DOCUMENT_HEAD_PREFIX } from '../src/server/runtime/framework-render.ts'
import { definePageBody, notFound, redirect } from '../src/server/runtime/page-body.ts'

type Slow = { text: string }

function gate<T>(): { promise: Promise<T>; resolve(value: T): void } {
	let resolve!: (value: T) => void
	const promise = new Promise<T>((done) => {
		resolve = done
	})
	return { promise, resolve }
}

function later<T>(ms: number, value: T): Promise<T> {
	return new Promise((resolve) => setTimeout(() => resolve(value), ms))
}

/** Whether `promise` is still pending after `ms`. */
async function pending(promise: Promise<unknown>, ms = 30): Promise<boolean> {
	const marker = Symbol('pending')
	return (await Promise.race([promise.then(() => undefined), later(ms, marker)])) === marker
}

function describeDeferred(value: Deferred<Slow> | undefined): string {
	if (!value) return 'none'
	if (value.status === 'resolved') return value.value!.text
	if (value.status === 'rejected') return `error:${value.error!.code}`
	return 'pending'
}

/** A page that renders its title and `slow`, and keeps `#slow` in sync after hydration. */
const streamPage: ClientComponent = {
	css: '.page{color:red}',
	renderWithState: (props) => {
		const data = props.data as { title: string; slow?: Deferred<Slow> }
		return { html: `<h1>${data.title}</h1><p id="slow">${describeDeferred(data.slow)}</p>`, state: {} }
	},
	renderToString: (props) => streamPage.renderWithState(props).html,
	hydrateScope: (scope: DomScope, props) => {
		const data = props.data as { slow?: Deferred<Slow> }
		const target = scope.root.querySelector('#slow')!
		return effect(() => {
			target.textContent = describeDeferred(data.slow)
		})
	},
} as ClientComponent & { css: string }

const errorPage: ClientComponent = {
	renderWithState: (props) => ({ html: `<p id="error">${String(props.status)} ${String(props.message)}</p>`, state: {} }),
	renderToString: (props) => `<p id="error">${String(props.status)} ${String(props.message)}</p>`,
	hydrateScope: () => () => {},
}

const appErrorPage: ErrorPageRecord = { file: 'error.meeko', layouts: [] }

function handler(sidecar: PageRoute, options: Partial<PageHandlerOptions> = {}) {
	const routes = createRouteManifest([{ id: '/stream', file: 'stream.meeko', layouts: [], sidecar: 'stream.route.ts', render: 'stream' }])
	const modules: Record<string, ClientComponent> = { 'stream.meeko': streamPage, 'error.meeko': errorPage }
	return {
		routes,
		modules,
		fetch: createPageHandler({
			routes,
			loadPage: async (file) => modules[file]!,
			loadRoute: async () => ({ render: 'stream', earlyHead: true, ...sidecar }),
			clientEntry: '/entry.js',
			document: { head: '<link rel="stylesheet" href="/app.css">' },
			modulePreload: () => ({ entry: ['/chunk-runtime.js'], route: ['/chunk-page.js'] }),
			production: true,
			...options,
		}),
	}
}

/** Reads a body chunk by chunk. */
function reader(response: Response) {
	const stream = response.body!.getReader()
	const decoder = new TextDecoder()
	return {
		next: async (): Promise<string | undefined> => {
			const { done, value } = await stream.read()
			return done ? undefined : decoder.decode(value, { stream: true })
		},
		rest: async (): Promise<string> => {
			let text = ''
			while (true) {
				const { done, value } = await stream.read()
				if (done) return text
				text += decoder.decode(value, { stream: true })
			}
		},
		cancel: (reason?: unknown) => stream.cancel(reason),
	}
}

const count = (text: string, pattern: RegExp): number => [...text.matchAll(new RegExp(pattern.source, `${pattern.flags.replace('g', '')}g`))].length

test('definePage accepts earlyHead only as a boolean on a stream page', () => {
	assert.equal(definePage({ render: 'stream', earlyHead: true }).earlyHead, true)
	assert.equal(definePage({ earlyHead: false }).earlyHead, false)
	assert.throws(() => definePage({ earlyHead: true }), /earlyHead needs render: "stream", not render: "ssr"/)
	assert.throws(() => definePage({ render: 'prerender', earlyHead: true }), /earlyHead needs render: "stream"/)
	assert.throws(() => definePage({ render: 'stream', earlyHead: 'yes' as never }), /earlyHead must be a boolean/)
	assert.throws(() => definePage({ render: 'stream', earlyHead: true, cache: { maxAge: 60 } }), /earlyHead cannot be combined with cache/)
	// @ts-expect-error A client page has no server loader to wait for.
	assert.throws(() => definePage({ render: 'client', earlyHead: true }), /earlyHead needs render: "stream"/)
})

test('earlyHead sends the start of the document, stylesheets and module preloads included, before the loader resolves', async () => {
	const loader = gate<void>()
	let loaded = false
	const { fetch } = handler({
		load: async () => {
			await loader.promise
			loaded = true
			return { title: 'Early', slow: defer(later(5, { text: 'slow done' })) }
		},
		head: ({ data }) => ({ title: `Page ${(data as { title: string }).title}`, description: 'A streamed page' }),
	})
	const response = await fetch(new Request('https://example.test/stream'))
	assert.equal(loaded, false, 'the response arrived before the loader resolved')
	assert.equal(response.status, 200)
	assert.equal(response.headers.get('content-type'), 'text/html; charset=utf-8')
	assert.equal(response.headers.get('cache-control'), 'no-store, no-transform')
	assert.equal(response.headers.get('x-accel-buffering'), 'no')
	const body = reader(response)
	const first = (await body.next())!
	assert.equal(first.startsWith('<!doctype html><html><head><meta charset="utf-8"><link rel="stylesheet" href="/app.css">'), true, first)
	assert.match(first, /<link rel="modulepreload" href="\/chunk-runtime\.js">/)
	assert.match(first, /<link rel="modulepreload" href="\/entry\.js">/)
	assert.match(first, /data-meeko-preload="\[&quot;\/chunk-page\.js&quot;\]"/)
	assert.doesNotMatch(first, /<title>|name="viewport"|<\/head>|meeko-payload/)
	// Nothing else goes out while the loader runs.
	const second = body.next()
	assert.equal(await pending(second), true)
	loader.resolve()
	const html = first + ((await second) ?? '') + (await body.rest())
	assert.equal(loaded, true)
	assert.equal(count(html, /<title>/), 1)
	assert.match(html, /<title>Page Early<\/title>/)
	assert.equal(count(html, /<meta name="description"/), 1)
	assert.equal(count(html, /name="viewport"/), 1)
	assert.equal(count(html, /<link rel="icon"/), 1)
	assert.equal(count(html, /<\/head>/), 1)
	assert.equal(count(html, /rel="stylesheet"/), 1)
	assert.equal(count(html, /data-meeko-preload/), 1, 'the route preload script goes out once')
	assert.ok(html.indexOf('rel="stylesheet"') < html.indexOf('<title>'))
	assert.ok(html.indexOf('<title>') < html.indexOf('</head>'))
	assert.match(html, /<style>\.page\{color:red\}<\/style><\/head><body><div id="app"><h1>Early<\/h1><p id="slow">pending<\/p><\/div>/)
	assert.match(html, /<script type="module" async src="\/entry\.js"><\/script>/)
	assert.match(html, /<script type="application\/json" data-meeko-deferred="0">\{"deferred":0,"value":\{"text":"slow done"\}\}<\/script>/)
	assert.ok(html.endsWith('</body></html>'))
	assert.doesNotMatch(html, /noindex/)
})

test('a stream page without earlyHead still waits for its loader before answering, with the same document', async () => {
	const loader = gate<void>()
	const { fetch } = handler({
		earlyHead: false,
		load: async () => {
			await loader.promise
			return { title: 'Late' }
		},
	})
	const responding = fetch(new Request('https://example.test/stream'))
	assert.equal(await pending(responding), true)
	loader.resolve()
	const html = await (await responding).text()
	assert.ok(html.startsWith(DOCUMENT_HEAD_PREFIX), html)
	assert.ok(html.indexOf('<!--/meeko:head-->') < html.indexOf('rel="stylesheet"'))
})

test('the head of the page replaces the default tags once, and the html attributes of document go out first', async () => {
	const { fetch } = handler(
		{
			load: () => ({ title: 'Tags' }),
			head: () => ({ title: 'Tags', meta: [{ name: 'viewport', content: 'width=500' }], link: [{ rel: 'icon', href: '/icon.svg' }] }),
		},
		{ document: { config: { lang: 'es', head: { title: 'Site', titleTemplate: '%s · Site' } } } },
	)
	const html = await (await fetch(new Request('https://example.test/stream'))).text()
	assert.ok(html.startsWith('<!doctype html><html lang="es"><head><meta charset="utf-8">'), html)
	assert.equal(count(html, /name="viewport"/), 1)
	assert.match(html, /<meta name="viewport" content="width=500">/)
	assert.equal(count(html, /rel="icon"/), 1)
	assert.match(html, /<title>Tags · Site<\/title>/)
	assert.equal(count(html, /<title>/), 1)
})

test('html attributes that only the page head sets apply on hydration, with a development warning', async (t) => {
	const warnings: string[] = []
	t.mock.method(console, 'warn', (message: string) => warnings.push(message))
	const { fetch } = handler({ load: () => ({ title: 'Lang' }), head: () => ({ htmlAttrs: { lang: 'fr' } }) }, { production: false, document: { config: { lang: 'es' } } })
	const html = await (await fetch(new Request('https://example.test/stream'))).text()
	assert.ok(html.startsWith('<!doctype html><html lang="es">'))
	assert.equal(count(html, /<html/), 1)
	assert.equal(warnings.length, 1)
	assert.match(warnings[0]!, /Route \/stream uses earlyHead, but its head sets attributes of <html>/)
})

test('a redirect of the loader after the start becomes a refresh in the head, with status 200', async () => {
	const loader = gate<void>()
	const { fetch } = handler({
		load: async () => {
			await loader.promise
			return new Response(null, { status: 302, headers: { location: `/login?next=/a b&q="x"` } })
		},
	})
	const response = await fetch(new Request('https://example.test/stream'))
	loader.resolve()
	assert.equal(response.status, 200)
	assert.equal(response.headers.get('location'), null)
	const html = await response.text()
	assert.match(html, /<meta name="robots" content="noindex"><meta http-equiv="refresh" content="0;url=\/login\?next=\/a%20b&amp;q=%22x%22"><\/head><body><\/body><\/html>$/)
	assert.doesNotMatch(html, /meeko-payload|<title>/)
})

test('a redirect of the loader with a set-cookie fails like context.cookies instead of losing the cookie', async () => {
	for (const mode of ['return', 'throw'] as const) {
		const reported: unknown[] = []
		const { fetch } = handler(
			{
				load: async () => {
					await later(5, undefined)
					const logout = new Response(null, { status: 303, headers: { location: '/', 'set-cookie': 'auth=; Max-Age=0' } })
					if (mode === 'throw') throw logout
					return logout
				},
			},
			{ errorPage: appErrorPage, onError: (error) => reported.push(error) },
		)
		const response = await fetch(new Request('https://example.test/stream'))
		assert.equal(response.headers.get('set-cookie'), null)
		const html = await response.text()
		assert.doesNotMatch(html, /http-equiv="refresh"/, mode)
		assert.match(html, /<p id="error">500 Internal Server Error<\/p>/, mode)
		assert.equal((reported[0] as { code?: string }).code, 'RESPONSE_LOCKED', mode)
		assert.match((reported[0] as Error).message, /"set-cookie" header/, mode)
	}
	// The headers redirect() writes (location, cache-control) are covered by the early document.
	const { fetch: plain } = handler({ load: () => new Response(null, { status: 302, headers: { location: '/ok', 'cache-control': 'no-store' } }) })
	assert.match(await (await plain(new Request('https://example.test/stream'))).text(), /content="0;url=\/ok"/)
})

test('a refresh only follows relative, http and https URLs', async () => {
	const targets = ['javascript:alert(1)', ' JaVa\tScRiPt:alert(1)', 'data:text/html,<b>x</b>', 'vbscript:x']
	for (const target of targets) {
		const reported: unknown[] = []
		const { fetch } = handler(
			{
				load: async () => {
					await later(5, undefined)
					throw new Response(null, { status: 302, headers: { location: target } })
				},
			},
			{ errorPage: appErrorPage, onError: (error) => reported.push(error) },
		)
		const html = await (await fetch(new Request('https://example.test/stream'))).text()
		assert.doesNotMatch(html, /http-equiv="refresh"|javascript:/i, target)
		assert.match(html, /<p id="error">500 Internal Server Error<\/p>/, target)
		assert.equal((reported[0] as { status?: number }).status, 500, target)
	}
	for (const target of ['/a?b=c:d', 'next/page', './x:y', '//cdn.example.test/x', 'https://example.test/x', 'HTTP://example.test/x']) {
		const { fetch } = handler({
			load: async () => {
				await later(5, undefined)
				throw new Response(null, { status: 302, headers: { location: target } })
			},
		})
		assert.match(await (await fetch(new Request('https://example.test/stream'))).text(), /<meta http-equiv="refresh" content="0;url=[^"]+">/, target)
	}
})

test('a title of the host comes after the title of the page, with and without earlyHead', async () => {
	const hostHead = '<meta name="theme-color" content="#fff"><title>Host</title><script>const t = "<title>Script</title>"</script><link rel="stylesheet" href="/app.css"><!-- <title>Comment</title> -->'
	const titles = (html: string): string[] => [...html.replace(/<script>[\s\S]*?<\/script>|<!--[\s\S]*?-->/g, '').matchAll(/<title>([^<]*)<\/title>/g)].map((found) => found[1]!)
	const render = async (earlyHead: boolean) => {
		const { fetch } = handler({ earlyHead, load: () => ({ title: 'T' }), head: () => ({ title: 'Page' }) }, { document: { head: hostHead } })
		const response = await fetch(new Request('https://example.test/stream'))
		const stream = reader(response)
		const first = (await stream.next())!
		return { first, html: first + (await stream.rest()) }
	}
	const late = await render(false)
	const early = await render(true)
	assert.deepEqual(titles(late.html), ['Page', 'Host'])
	assert.deepEqual(titles(early.html), titles(late.html))
	// The start of the early document holds back the host's title; its script and comment stay.
	assert.doesNotMatch(early.first, /<title>Host<\/title>/)
	assert.match(early.first, /<meta name="theme-color" content="#fff"><script>const t = "<title>Script<\/title>"<\/script><link rel="stylesheet" href="\/app.css"><!-- <title>Comment<\/title> -->/)
	assert.ok(early.html.indexOf('<title>Page</title>') < early.html.indexOf('<title>Host</title>'))
	assert.ok(early.html.indexOf('<title>Host</title>') < early.html.indexOf('</head>'))
	// The error page that completes an early document keeps the same order.
	for (const earlyHead of [false, true]) {
		const { fetch } = handler({ earlyHead, load: () => Promise.reject(new ApiError('GONE', 410)) }, { document: { head: hostHead }, errorPage: appErrorPage })
		assert.deepEqual(titles(await (await fetch(new Request('https://example.test/stream'))).text()), ['Error', 'Host'], `earlyHead ${String(earlyHead)}`)
	}
})

test('redirect() and notFound() in <script server> code after the start complete the document', async () => {
	const { fetch: redirecting } = handler(
		definePageBody(
			{ render: 'stream', earlyHead: true },
			async () => {
				await later(5, undefined)
				redirect('/elsewhere', 307)
			},
			false,
		) as PageRoute,
	)
	const moved = await redirecting(new Request('https://example.test/stream'))
	assert.equal(moved.status, 200)
	assert.match(await moved.text(), /<meta http-equiv="refresh" content="0;url=\/elsewhere">/)

	const reported: unknown[] = []
	const {
		fetch: missing,
		routes,
		modules,
	} = handler(
		definePageBody(
			{ render: 'stream', earlyHead: true },
			async () => {
				await later(5, undefined)
				notFound()
			},
			false,
		) as PageRoute,
		{ errorPage: appErrorPage, onError: (error) => reported.push(error) },
	)
	const response = await missing(new Request('https://example.test/stream', { headers: { accept: 'text/html' } }))
	assert.equal(response.status, 200)
	const html = await response.text()
	assert.equal(count(html, /<!doctype html>/), 1)
	assert.equal(count(html, /<\/head>/), 1)
	assert.match(html, /<meta name="robots" content="noindex">/)
	assert.match(html, /<title>Error<\/title>/)
	assert.match(html, /<div id="app"><p id="error">404 NOT_FOUND<\/p><\/div>/)
	assert.deepEqual(reported, [])
	// The page that was not found hydrates like the 404 of a URL without a route.
	const browser = new HappyWindow({ url: 'https://example.test/stream' })
	browser.document.write(html)
	const payload = JSON.parse(browser.document.getElementById('meeko-payload')!.textContent!) as Record<string, unknown>
	assert.equal(payload.error, true)
	const app = await mountClientApp({
		routes,
		errorPage: appErrorPage,
		root: browser.document.getElementById('app') as unknown as Element,
		payload: browser.document.getElementById('meeko-payload')!.textContent!,
		loadPage: async (file) => modules[file]!,
		browser: browser as unknown as Window,
	})
	assert.equal(browser.document.getElementById('error')!.textContent, '404 NOT_FOUND')
	assert.equal(browser.document.title, 'Error')
	app.dispose()
})

test('a loader error after the start renders the error page inside the document and reaches onError', async () => {
	const reported: unknown[] = []
	const routes = createRouteManifest([{ id: '/stream', file: 'stream.meeko', layouts: [], sidecar: 'stream.route.ts', render: 'stream', error: 'route-error.meeko' }])
	const modules: Record<string, ClientComponent> = { 'stream.meeko': streamPage, 'route-error.meeko': errorPage }
	const fetch = createPageHandler({
		routes,
		loadPage: async (file) => modules[file]!,
		loadRoute: async () => ({
			render: 'stream',
			earlyHead: true,
			load: async () => {
				await later(5, undefined)
				throw new Error('private database failure')
			},
		}),
		clientEntry: '/entry.js',
		document: { head: '<link rel="stylesheet" href="/app.css">' },
		onError: (error) => reported.push(error),
	})
	const response = await fetch(new Request('https://example.test/stream'))
	assert.equal(response.status, 200)
	const html = await response.text()
	assert.match(html, /<meta name="robots" content="noindex">/)
	assert.match(html, /<div id="app"><p id="error">500 Internal Server Error<\/p><\/div><script id="meeko-payload" type="application\/json">\{"v":2,"error":true,"route":"\/stream",.*<\/script><script type="module" src="\/entry\.js"><\/script><\/body><\/html>$/)
	assert.doesNotMatch(html, /private database failure/)
	assert.equal(count(html, /rel="stylesheet"/), 1)
	assert.equal(reported.length, 1)
	assert.equal((reported[0] as Error).message, 'private database failure')
	// Without an error page, the text of the error ends the document.
	const bare = createPageHandler({
		routes: createRouteManifest([{ id: '/stream', file: 'stream.meeko', layouts: [], sidecar: 'stream.route.ts', render: 'stream' }]),
		loadPage: async (file) => modules[file]!,
		loadRoute: async () => ({ render: 'stream', earlyHead: true, load: () => Promise.reject(new ApiError('GONE', 410)) }),
	})
	const gone = await bare(new Request('https://example.test/stream'))
	assert.equal(gone.status, 200)
	assert.match(await gone.text(), /<meta name="robots" content="noindex"><\/head><body>GONE<\/body><\/html>$/)
})

async function sessionHandler(load: (context: PageRequestContext) => unknown, onError?: (error: unknown) => void) {
	const sessions = new SessionManager({ store: new MemorySessionStore(), secure: false })
	const record = await (await sessions.load(new Request('https://example.test/'))).create({ user: 'alice' })
	const cookie = `${sessions.cookieName}=${record.id}`
	const { fetch } = handler(
		{ load },
		{
			errorPage: appErrorPage,
			createContext: async (request): Promise<RequestContext> => createRequestContext(request, {}, await sessions.load(request)),
			...(onError ? { onError } : {}),
		},
	)
	return { fetch, cookie, record, sessions }
}

test('after the start, the loader cannot set cookies or change the session', async () => {
	const reported: unknown[] = []
	const { fetch, cookie } = await sessionHandler(
		({ context }) => {
			context!.cookies.set('theme', 'dark')
			return { title: 'Cookie' }
		},
		(error) => reported.push(error),
	)
	const response = await fetch(new Request('https://example.test/stream', { headers: { cookie } }))
	assert.equal(response.status, 200)
	assert.equal(response.headers.get('set-cookie'), null)
	assert.match(response.headers.get('x-meeko-csrf-token') ?? '', /.+/)
	const html = await response.text()
	assert.match(html, /<p id="error">500 Internal Server Error<\/p>/)
	assert.equal((reported[0] as { code?: string }).code, 'RESPONSE_LOCKED')

	const changes: unknown[] = []
	const {
		fetch: rotating,
		cookie: rotatingCookie,
		record,
		sessions,
	} = await sessionHandler(
		async ({ context }) => {
			await context!.session.rotate()
			return { title: 'Rotate' }
		},
		(error) => changes.push(error),
	)
	const rotated = await rotating(new Request('https://example.test/stream', { headers: { cookie: rotatingCookie } }))
	assert.equal(rotated.headers.get('set-cookie'), null)
	assert.match(await rotated.text(), /<p id="error">500 Internal Server Error<\/p>/)
	assert.equal((changes[0] as { code?: string }).code, 'SESSION_LOCKED')
	// The browser keeps its cookie, so the stored session survives.
	assert.equal((await sessions.store.get(record.id))?.id, record.id)
})

test('the CSRF meta tag of the session follows the start, and a session revoked while the loader runs gets the 401 error page', async () => {
	const { fetch, cookie, record } = await sessionHandler(() => ({ title: 'Session' }))
	const response = await fetch(new Request('https://example.test/stream', { headers: { cookie } }))
	assert.equal(response.headers.get('x-meeko-csrf-token'), record.csrfToken)
	const html = await response.text()
	assert.equal(count(html, /<meta name="meeko-csrf-token"/), 1)
	assert.match(html, new RegExp(`<meta name="meeko-csrf-token" content="${record.csrfToken}">`))

	const reported: unknown[] = []
	const revoking = await sessionHandler(
		async ({ context }) => {
			// Another device signs out while this loader runs.
			await revoking.sessions.store.revokeFamily!(context!.session.current!.familyId ?? context!.session.current!.id)
			return { title: 'Private', slow: defer(later(1, { text: 'secret' })) }
		},
		(error) => reported.push(error),
	)
	const revoked = await revoking.fetch(new Request('https://example.test/stream', { headers: { cookie: revoking.cookie } }))
	assert.equal(revoked.status, 200)
	const text = await revoked.text()
	assert.match(text, /<p id="error">401 SESSION_REVOKED<\/p>/)
	assert.doesNotMatch(text, /Private|secret|meeko-payload/)
	assert.deepEqual(reported, [])
})

test('with Meeko CSP every inline tag of an early document carries the nonce of its header', async () => {
	const policy = { 'default-src': ["'self'"], 'script-src': ["'self'"], 'style-src': ["'self'"] }
	const { fetch } = handler({ load: () => ({ title: 'Policy', slow: defer(later(1, { text: 'x' })) }), head: () => ({ title: 'Policy', script: [{ children: 'window.ready = true' }], style: [{ children: 'body{margin:0}' }] }) }, { contentSecurityPolicy: policy, document: { config: { theme: {} } } })
	const response = await fetch(new Request('https://example.test/stream'))
	const header = response.headers.get('content-security-policy') ?? ''
	const nonce = /'nonce-([^']+)'/.exec(header)?.[1]
	assert.ok(nonce, header)
	const html = await response.text()
	const scripts = [...html.matchAll(/<script\b([^>]*)>/g)].map((match) => match[1]!).filter((attributes) => !/type="application\/json"/.test(attributes))
	assert.ok(scripts.length >= 4, html)
	for (const attributes of scripts) assert.match(attributes, new RegExp(`nonce="${nonce}"`), attributes)
	const styles = [...html.matchAll(/<style\b([^>]*)>/g)].map((match) => match[1]!)
	assert.ok(styles.length >= 3, html)
	for (const attributes of styles) assert.match(attributes, new RegExp(`nonce="${nonce}"`), attributes)
	for (const link of html.matchAll(/<link rel="modulepreload"([^>]*)>/g)) assert.match(link[1]!, new RegExp(`nonce="${nonce}"`))
})

test('a cached response, a HEAD request and a navigation answer as a plain stream, after the loader', async () => {
	const loader = gate<void>()
	const { fetch } = handler(
		{
			cache: { etag: () => 'v1' },
			load: async () => {
				await loader.promise
				return { title: 'Cached' }
			},
		},
		{ contentSecurityPolicy: { 'default-src': ["'self'"] } },
	)
	const cached = fetch(new Request('https://example.test/stream'))
	const head = fetch(new Request('https://example.test/stream', { method: 'HEAD' }))
	const navigation = fetch(new Request('https://example.test/stream', { headers: { accept: 'application/meeko+json' } }))
	assert.equal(await pending(Promise.race([cached, head, navigation])), true)
	loader.resolve()
	const document = await cached
	assert.match(document.headers.get('etag') ?? '', /^W\//)
	assert.match(document.headers.get('content-security-policy') ?? '', /'sha256-/)
	assert.ok((await document.text()).startsWith(DOCUMENT_HEAD_PREFIX))
	assert.equal((await head).body, null)
	const ndjson = await navigation
	assert.equal(ndjson.headers.get('content-type'), 'application/meeko+ndjson; charset=utf-8')
	assert.equal((JSON.parse((await ndjson.text()).split('\n')[0]!) as { render: string }).render, 'stream')
})

test('a client that leaves while the loader runs aborts its signal without onError', async () => {
	const reported: unknown[] = []
	const aborted = gate<unknown>()
	const { fetch } = handler(
		{
			load: ({ signal }) =>
				new Promise((_resolve, reject) => {
					signal.addEventListener('abort', () => {
						aborted.resolve(signal.reason)
						reject(signal.reason)
					})
				}),
		},
		{ onError: (error) => reported.push(error) },
	)
	const response = await fetch(new Request('https://example.test/stream'))
	const body = reader(response)
	await body.next()
	await body.cancel(new Error('client gone'))
	assert.equal(((await aborted.promise) as Error).message, 'client gone')
	await later(10, undefined)
	assert.deepEqual(reported, [])
})

test('an early document hydrates with its deferred values and its final head', async () => {
	const { fetch, routes, modules } = handler({
		load: async () => {
			await later(5, undefined)
			return { title: 'Hydrated', slow: defer(later(1, { text: 'arrived' })) }
		},
		head: () => ({ title: 'Hydrated page', meta: [{ name: 'description', content: 'Early' }] }),
	})
	const html = await (await fetch(new Request('https://example.test/stream'))).text()
	const browser = new HappyWindow({ url: 'https://example.test/stream' })
	browser.document.write(html)
	const app = await mountClientApp({
		routes,
		root: browser.document.getElementById('app') as unknown as Element,
		payload: browser.document.getElementById('meeko-payload')!.textContent!,
		loadPage: async (file) => modules[file]!,
		browser: browser as unknown as Window,
	})
	assert.equal(browser.document.getElementById('slow')!.textContent, 'arrived')
	assert.equal(browser.document.querySelector('h1')!.textContent, 'Hydrated')
	assert.equal(browser.document.title, 'Hydrated page')
	assert.equal(browser.document.querySelectorAll('meta[name="description"]').length, 1)
	assert.equal(browser.document.querySelectorAll('meta[name="viewport"]').length, 1)
	assert.equal(browser.document.querySelectorAll('title').length, 1)
	app.dispose()
})

test('earlyHead announces after the render the code of the components that defineLazyComponents chose', async () => {
	const homes = defineLazyComponents({ a: async () => errorPage, b: async () => errorPage })
	identifyLazyComponents(homes, { a: '/app/A.meeko', b: '/app/B.meeko' })
	const render = (): string => renderComponent(0, homes.b, {})
	const { fetch } = handler(
		{ load: () => ({}) },
		{
			loadPage: async () => ({ ...errorPage, renderToString: render, renderWithState: () => ({ html: render(), state: {} }) }),
			modulePreload: (_record, lazy = []) => ({ entry: [], route: ['/chunk-page.js', ...lazy.map((id) => `/chunk${id}.js`)] }),
		},
	)
	const chunks = reader(await fetch(new Request('https://example.test/stream')))
	assert.match((await chunks.next())!, /data-meeko-preload="\[&quot;\/chunk-page\.js&quot;\]"/)
	const rest = await chunks.rest()
	assert.match(rest, /data-meeko-preload="\[&quot;\/chunk\/app\/B\.meeko\.js&quot;\]"/)
	assert.match(rest, /"lazy":\["\/app\/B\.meeko"\]/)
})
