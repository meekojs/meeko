import { type Element as HappyElement, Window as HappyWindow } from 'happy-dom'
import assert from 'node:assert/strict'
import test from 'node:test'

import type { ClientComponent } from '../src/app/runtime/client.ts'

import { mountClientApp } from '../src/app/runtime/client.ts'
import { createRouteManifest } from '../src/app/runtime/router.ts'

const component: ClientComponent = {
	renderWithState: () => ({ html: '<p>Page</p>', state: {} }),
	renderToString: () => '<p>Page</p>',
	hydrateScope: () => () => {},
}

const wait = (ms: number) => new Promise<void>((done) => setTimeout(done, ms))

/** Mounts an app whose page has the given links and records every module and request it makes. */
async function boot(links: string, connection?: { saveData?: boolean; effectiveType?: string }) {
	const browser = new HappyWindow({ url: 'https://example.test/start' })
	if (connection) Object.defineProperty(browser.navigator, 'connection', { configurable: true, value: connection })
	const root = browser.document.createElement('div')
	root.innerHTML = links
	browser.document.body.append(root)
	const routes = createRouteManifest([
		{ id: '/start', file: 'start.meeko', layouts: ['shell.meeko'], sidecar: 'start.route.ts' },
		{ id: '/next', file: 'next.meeko', layouts: ['shell.meeko', 'inner.meeko'], sidecar: 'next.route.ts' },
		{ id: '/other', file: 'other.meeko', layouts: [] },
	])
	const loaded: string[] = []
	const requests: string[] = []
	const routeLoads: string[] = []
	const app = await mountClientApp({
		routes,
		root: root as unknown as Element,
		payload: { v: 2, route: '/start', props: { params: {}, search: {} }, state: {} },
		loadPage: async (file) => {
			loaded.push(file)
			return component
		},
		loadRoute: async (file) => {
			routeLoads.push(file)
			return {}
		},
		serverData: true,
		fetch: (async (input: RequestInfo | URL) => {
			requests.push(String(input))
			return new Response('{}')
		}) as typeof fetch,
		browser: browser as unknown as Window,
	})
	// The first render loaded its own modules.
	loaded.length = 0
	const fire = (target: HappyElement, type: string, init: object = {}) => target.dispatchEvent(type.startsWith('mouse') ? new browser.MouseEvent(type, { bubbles: true, ...init }) : new browser.Event(type, { bubbles: true }))
	const dispose = () => {
		app.dispose()
		browser.happyDOM.abort()
	}
	return { app, browser, root, loaded, requests, routeLoads, fire, dispose }
}

test('pointing at an internal link downloads the code of its route once, without loading data', async () => {
	const { root, loaded, requests, routeLoads, fire, dispose } = await boot('<a id="a" href="/next?x=1">Next</a><a id="b" href="/next">Again</a>')
	try {
		const a = root.querySelector('#a')!
		fire(a, 'mouseover')
		assert.deepEqual(loaded, [], 'a pointer that has not rested downloads nothing')
		await wait(120)
		assert.deepEqual(loaded, ['next.meeko', 'shell.meeko', 'inner.meeko'])
		// The same route again, from another link, by hover or by press, is not requested again.
		fire(root.querySelector('#b')!, 'mouseover')
		fire(a, 'pointerdown')
		fire(a, 'touchstart')
		await wait(120)
		assert.equal(loaded.length, 3)
		assert.deepEqual(requests, [], 'no data is requested')
		assert.deepEqual(routeLoads, [], 'no route options module is loaded')
	} finally {
		dispose()
	}
})

test('leaving a link before the wait ends downloads nothing', async () => {
	const { root, loaded, fire, dispose } = await boot('<a href="/next"><span>Next</span></a><p>Text</p>')
	try {
		const span = root.querySelector('span')!
		fire(span, 'mouseover')
		fire(root.querySelector('a')!, 'mouseout', { relatedTarget: root.querySelector('p') })
		await wait(120)
		assert.deepEqual(loaded, [])
		// Moving between the children of the same link keeps waiting.
		fire(span, 'mouseover')
		fire(span, 'mouseout', { relatedTarget: root.querySelector('a') })
		await wait(120)
		assert.deepEqual(loaded, ['next.meeko', 'shell.meeko', 'inner.meeko'])
	} finally {
		dispose()
	}
})

test('keyboard focus, a touch and a press download at once', async () => {
	const { root, loaded, fire, dispose } = await boot('<a id="a" href="/next">Next</a><a id="b" href="/other">Other</a>')
	try {
		fire(root.querySelector('#a')!, 'focusin')
		assert.deepEqual(loaded, ['next.meeko', 'shell.meeko', 'inner.meeko'])
		fire(root.querySelector('#b')!, 'touchstart')
		assert.deepEqual(loaded.slice(3), ['other.meeko'])
	} finally {
		dispose()
	}
})

test('only links that the router would navigate download their route', async () => {
	const { root, loaded, fire, dispose } = await boot(
		[
			'<a id="external" href="https://other.test/next">x</a>',
			'<a id="file" href="/next" download>x</a>',
			'<a id="blank" href="/next" target="_blank">x</a>',
			'<a id="unknown" href="/missing">x</a>',
			'<a id="fragment" href="/start#top">x</a>',
			'<a id="opt-out" href="/next" data-meeko-prefetch="false">x</a>',
			'<a id="current" href="/start">x</a>',
		].join(''),
	)
	try {
		for (const link of root.querySelectorAll('a')) fire(link, 'pointerdown')
		assert.deepEqual(loaded, [])
	} finally {
		dispose()
	}
})

test('save-data and 2G connections download nothing ahead of a click', async () => {
	for (const connection of [{ saveData: true }, { effectiveType: '2g' }, { effectiveType: 'slow-2g' }]) {
		const { root, loaded, fire, dispose } = await boot('<a href="/next">Next</a>', connection)
		try {
			fire(root.querySelector('a')!, 'pointerdown')
			assert.deepEqual(loaded, [], JSON.stringify(connection))
		} finally {
			dispose()
		}
	}
	const { root, loaded, fire, dispose } = await boot('<a href="/other">Other</a>', { saveData: false, effectiveType: '4g' })
	try {
		fire(root.querySelector('a')!, 'pointerdown')
		assert.deepEqual(loaded, ['other.meeko'])
	} finally {
		dispose()
	}
})

test('a failed download is tried again by the next intent and the click still navigates', async () => {
	const browser = new HappyWindow({ url: 'https://example.test/start' })
	const root = browser.document.createElement('div')
	root.innerHTML = '<a href="/next">Next</a>'
	browser.document.body.append(root)
	const routes = createRouteManifest([
		{ id: '/start', file: 'start.meeko', layouts: [] },
		{ id: '/next', file: 'next.meeko', layouts: [] },
	])
	let attempts = 0
	const app = await mountClientApp({
		routes,
		root: root as unknown as Element,
		payload: { v: 2, route: '/start', props: { params: {}, search: {} }, state: {} },
		loadPage: async (file) => {
			if (file !== 'next.meeko') return component
			attempts += 1
			if (attempts === 1) throw new Error('offline')
			return component
		},
		browser: browser as unknown as Window,
	})
	try {
		const link = root.querySelector('a')!
		const press = () => link.dispatchEvent(new browser.Event('pointerdown', { bubbles: true }))
		press()
		await wait(10)
		press()
		await wait(10)
		assert.equal(attempts, 2)
		press()
		await wait(10)
		assert.equal(attempts, 2, 'a route that loaded is not requested again')
		assert.equal(await app.navigate('/next'), true)
	} finally {
		app.dispose()
		browser.happyDOM.abort()
	}
})

test('dispose removes the listeners and cancels a pending wait', async () => {
	const { app, root, loaded, fire, dispose } = await boot('<a href="/next">Next</a>')
	try {
		const link = root.querySelector('a')!
		fire(link, 'mouseover')
		app.dispose()
		await wait(120)
		assert.deepEqual(loaded, [], 'the wait was cancelled')
		for (const type of ['mouseover', 'pointerdown', 'touchstart', 'focusin']) fire(link, type)
		await wait(120)
		assert.deepEqual(loaded, [])
	} finally {
		dispose()
	}
})
