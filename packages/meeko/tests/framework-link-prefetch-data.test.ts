import { Window as HappyWindow } from 'happy-dom'
import assert from 'node:assert/strict'
import test from 'node:test'

import type { ClientComponent } from '../src/app/runtime/client.ts'

import { mountClientApp } from '../src/app/runtime/client.ts'
import { createRouteManifest } from '../src/app/runtime/router.ts'
import { invalidate } from '../src/shared/invalidation.ts'

const wait = (ms: number) => new Promise<void>((done) => setTimeout(done, ms))

/** A request that the app sent: its URL, its `Accept` header and its signal. */
interface SentRequest {
	readonly url: string
	readonly accept: string | null
	readonly signal: AbortSignal | undefined
}

type Answer = (request: SentRequest, count: number) => Promise<Response> | Response

/** The navigation payload of a route, whose page receives `data`. */
function payload(route: string, data: unknown, init: ResponseInit = {}): Response {
	return new Response(JSON.stringify({ v: 2, route, props: { params: {}, search: {}, data }, state: {} }), { headers: { 'content-type': 'application/meeko+json' }, ...init })
}

/**
 * Mounts an app on `/start` whose page has `links`, with server data. Each request to a route
 * answers its payload with the number of requests to that path as data, unless `answer` says
 * otherwise; `rendered` records the data each committed page received.
 */
async function boot(links: string, setup: { answer?: Answer; connection?: { saveData?: boolean; effectiveType?: string }; loadRoute?: boolean } = {}) {
	const browser = new HappyWindow({ url: 'https://example.test/start' })
	if (setup.connection) Object.defineProperty(browser.navigator, 'connection', { configurable: true, value: setup.connection })
	// The expiry of a prefetch fires when the test says, not after 10 s.
	const expiries = new Map<object, () => void>()
	const setTimer = browser.setTimeout.bind(browser)
	browser.setTimeout = ((handler: () => void, ms?: number) => {
		if (ms !== 10_000) return setTimer(handler, ms)
		const handle = {}
		expiries.set(handle, handler)
		return handle
	}) as unknown as typeof browser.setTimeout
	const clearTimer = browser.clearTimeout.bind(browser)
	browser.clearTimeout = ((handle: unknown) => {
		if (!expiries.delete(handle as object)) clearTimer(handle as Parameters<typeof clearTimer>[0])
	}) as unknown as typeof browser.clearTimeout
	const root = browser.document.createElement('div')
	root.innerHTML = links
	browser.document.body.append(root)
	const routes = createRouteManifest([
		{ id: '/start', file: 'start.meeko', layouts: [] },
		{ id: '/next', file: 'next.meeko', layouts: [], sidecar: 'next.route.ts' },
		{ id: '/other', file: 'other.meeko', layouts: [] },
	])
	const requests: SentRequest[] = []
	const rendered: unknown[] = []
	const loaderRuns: string[] = []
	const counts = new Map<string, number>()
	const component: ClientComponent = {
		renderWithState: (props) => {
			// The dry pass before the commit and the commit render the same data: it is recorded once.
			if (rendered.at(-1) !== props.data) rendered.push(props.data)
			return { html: '<p>Page</p>', state: {} }
		},
		renderToString: () => '<p>Page</p>',
		hydrateScope: () => () => {},
	}
	const app = await mountClientApp({
		routes,
		root: root as unknown as Element,
		payload: { v: 2, route: '/start', props: { params: {}, search: {} }, state: {} },
		loadPage: async () => component,
		...(setup.loadRoute
			? {
					loadRoute: async (file: string) => ({
						load: () => {
							loaderRuns.push(file)
							return 'loaded'
						},
					}),
				}
			: {}),
		serverData: true,
		fetch: (async (input: RequestInfo | URL, init?: RequestInit) => {
			const request: SentRequest = { url: String(input), accept: new Headers(init?.headers).get('accept'), signal: init?.signal ?? undefined }
			requests.push(request)
			const path = new URL(request.url).pathname
			const count = (counts.get(path) ?? 0) + 1
			counts.set(path, count)
			return setup.answer ? await setup.answer(request, count) : payload(path, `${path}#${count}`)
		}) as typeof fetch,
		browser: browser as unknown as Window,
	})
	const link = (selector = 'a') => root.querySelector(selector)!
	const press = (selector?: string) => link(selector).dispatchEvent(new browser.Event('pointerdown', { bubbles: true }))
	const to = (path: string) => requests.filter((request) => new URL(request.url).pathname === path)
	const expire = () => {
		const handlers = [...expiries.values()]
		expiries.clear()
		for (const handler of handlers) handler()
	}
	const dispose = () => {
		app.dispose()
		browser.happyDOM.abort()
	}
	return { app, browser, root, requests, rendered, loaderRuns, press, link, to, expire, dispose }
}

test('a link with data-meeko-prefetch="data" requests the navigation data once and the click uses it', async () => {
	const { browser, rendered, press, link, to, dispose } = await boot('<a href="/next?tab=1#top" data-meeko-prefetch="data">Next</a>')
	try {
		press()
		press()
		assert.equal(to('/next').length, 1, 'a second intent reuses the request')
		assert.equal(to('/next')[0]!.accept, 'application/meeko+json', 'the same request as a navigation')
		assert.equal(to('/next')[0]!.url, 'https://example.test/next?tab=1#top')
		await wait(10)
		link().dispatchEvent(new browser.MouseEvent('click', { bubbles: true, button: 0 }))
		await wait(30)
		assert.equal(browser.location.pathname, '/next')
		assert.equal(to('/next').length, 1, 'the click requests nothing again')
		assert.deepEqual(rendered, ['/next#1'], 'the page received the prefetched data')
	} finally {
		dispose()
	}
})

test('a navigation joins a prefetch still in flight', async () => {
	let release!: () => void
	const gate = new Promise<void>((done) => {
		release = done
	})
	const { app, rendered, press, to, dispose } = await boot('<a href="/next" data-meeko-prefetch="data">Next</a>', {
		answer: async (request, count) => {
			await gate
			return payload(new URL(request.url).pathname, `answer ${count}`)
		},
	})
	try {
		press()
		const navigation = app.navigate('/next')
		await wait(10)
		release()
		assert.equal(await navigation, true)
		assert.equal(to('/next').length, 1)
		assert.deepEqual(rendered, ['answer 1'])
	} finally {
		dispose()
	}
})

test('without data-meeko-prefetch="data" a link prefetches code only', async () => {
	const { press, requests, dispose } = await boot('<a id="plain" href="/next">x</a><a id="off" href="/next" data-meeko-prefetch="false">x</a><a id="other" href="/other" data-meeko-prefetch="code">x</a>')
	try {
		for (const selector of ['#plain', '#off', '#other']) press(selector)
		await wait(10)
		assert.deepEqual(requests, [])
	} finally {
		dispose()
	}
})

test('a prefetched response is used once', async () => {
	const { app, rendered, press, to, dispose } = await boot('<a href="/next" data-meeko-prefetch="data">Next</a>')
	try {
		press()
		assert.equal(await app.navigate('/next'), true)
		assert.equal(await app.navigate('/start'), true)
		assert.equal(await app.navigate('/next'), true)
		assert.equal(to('/next').length, 2, 'the second navigation requests its own data')
		assert.deepEqual(
			rendered.filter((data) => String(data).startsWith('/next')),
			['/next#1', '/next#2'],
		)
	} finally {
		dispose()
	}
})

test('a prefetched response expires', async () => {
	const { app, rendered, press, to, expire, dispose } = await boot('<a href="/next" data-meeko-prefetch="data">Next</a>')
	try {
		press()
		await wait(10)
		const signal = to('/next')[0]!.signal!
		expire()
		assert.equal(signal.aborted, true, 'the expired response is released')
		// Once expired, a new intent requests it again, and the click uses that one.
		press()
		assert.equal(to('/next').length, 2)
		await wait(10)
		expire()
		assert.equal(await app.navigate('/next'), true)
		assert.equal(to('/next').length, 3, 'an expired response is never used')
		assert.deepEqual(rendered, ['/next#3'])
	} finally {
		dispose()
	}
})

test('a navigation to another URL drops the prefetch', async () => {
	const { app, rendered, press, to, dispose } = await boot('<a href="/next?a=1" data-meeko-prefetch="data">Next</a>')
	try {
		press()
		const signal = to('/next')[0]!.signal!
		assert.equal(await app.navigate('/other'), true)
		assert.equal(signal.aborted, true)
		// Another query is another URL.
		assert.equal(await app.navigate('/next?a=2'), true)
		assert.equal(await app.navigate('/next?a=1'), true)
		assert.equal(to('/next').length, 3)
		assert.deepEqual(rendered, ['/other#1', '/next#2', '/next#3'])
	} finally {
		dispose()
	}
})

test('a failed, redirected or unusable prefetch neither navigates nor breaks the click', async () => {
	const answers: ((path: string) => Response | Promise<Response>)[] = [
		() => Promise.reject(new TypeError('offline')),
		() => {
			const response = payload('/login', 'login')
			Object.defineProperties(response, { redirected: { value: true }, url: { value: 'https://example.test/login' } })
			return response
		},
		() => new Response(null, { status: 302, headers: { location: '/login' } }),
		() => new Response('{"code":"BOOM"}', { status: 500 }),
		() => new Response('<!doctype html>', { headers: { 'content-type': 'text/html' } }),
	]
	for (const [index, prefetchAnswer] of answers.entries()) {
		const errors: unknown[] = []
		const { app, browser, rendered, press, to, dispose } = await boot('<a href="/next" data-meeko-prefetch="data">Next</a>', {
			answer: (request, count) => (count === 1 ? prefetchAnswer(new URL(request.url).pathname) : payload('/next', `click ${count}`)),
		})
		browser.addEventListener('error', (event) => errors.push(event))
		try {
			press()
			await wait(20)
			assert.equal(browser.location.pathname, '/start', `prefetch ${index} does not navigate`)
			assert.deepEqual(rendered, [], `prefetch ${index} renders nothing`)
			assert.equal(await app.navigate('/next'), true, `click after prefetch ${index}`)
			assert.equal(to('/next').length, 2, `the click of prefetch ${index} makes its own request`)
			assert.deepEqual(rendered, ['click 2'])
			assert.deepEqual(errors, [])
		} finally {
			dispose()
		}
	}
})

test('an invalidation, a write, a form submission or a new session drop the prefetch', async () => {
	const changes: [string, (browser: HappyWindow) => unknown][] = [
		['invalidate', () => invalidate('orders')],
		['submit', (browser) => browser.document.body.dispatchEvent(new browser.Event('submit', { bubbles: true }))],
		[
			'session',
			(browser) => {
				const meta = browser.document.createElement('meta')
				meta.setAttribute('name', 'meeko-csrf-token')
				meta.setAttribute('content', 'after-login')
				browser.document.head.append(meta)
			},
		],
	]
	for (const [name, change] of changes) {
		const { app, browser, rendered, press, to, dispose } = await boot('<a href="/next" data-meeko-prefetch="data">Next</a>')
		try {
			press()
			await wait(10)
			await change(browser)
			assert.equal(await app.navigate('/next'), true, name)
			assert.equal(to('/next').length, 2, `${name}: the navigation requests fresh data`)
			assert.deepEqual(rendered, ['/next#2'], name)
		} finally {
			dispose()
		}
	}
})

test('an API write drops the prefetch', async () => {
	const { createApiClient } = await import('../src/shared/clients.ts')
	const { app, rendered, press, to, dispose } = await boot('<a href="/next" data-meeko-prefetch="data">Next</a>')
	try {
		const api = createApiClient({ version: 1, api: [{ clientKey: 'orders', pathname: '/api/orders', method: 'POST' }], rpc: [] } as never, { fetch: (async () => new Response('{}')) as typeof fetch }) as unknown as { orders: { post: () => Promise<unknown> } }
		press()
		await wait(10)
		await api.orders.post()
		assert.equal(await app.navigate('/next'), true)
		assert.equal(to('/next').length, 2)
		assert.deepEqual(rendered, ['/next#2'])
	} finally {
		dispose()
	}
})

test('save-data, 2G, browser loaders and the current page request no data ahead', async () => {
	for (const connection of [{ saveData: true }, { effectiveType: '2g' }]) {
		const { press, requests, dispose } = await boot('<a href="/next" data-meeko-prefetch="data">Next</a>', { connection })
		try {
			press()
			assert.deepEqual(requests, [], JSON.stringify(connection))
		} finally {
			dispose()
		}
	}
	const client = await boot('<a href="/next" data-meeko-prefetch="data">Next</a>', { loadRoute: true })
	try {
		client.press()
		await wait(10)
		assert.deepEqual(client.requests, [], 'a browser loader is not asked for data ahead')
		assert.deepEqual(client.loaderRuns, [], 'nor run ahead')
	} finally {
		client.dispose()
	}
	const current = await boot('<a href="/start" data-meeko-prefetch="data">Here</a>')
	try {
		current.press()
		assert.deepEqual(current.requests, [])
	} finally {
		current.dispose()
	}
})

test('dispose aborts a prefetch in flight', async () => {
	const { app, press, to, dispose } = await boot('<a href="/next" data-meeko-prefetch="data">Next</a>', { answer: () => new Promise<Response>(() => {}) })
	try {
		press()
		const signal = to('/next')[0]!.signal!
		app.dispose()
		assert.equal(signal.aborted, true)
	} finally {
		dispose()
	}
})
