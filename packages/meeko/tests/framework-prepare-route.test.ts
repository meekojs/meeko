// `app.prepareRoute`: what a plugin loads for a route travels with the code and the data of the page,
// and the page waits for it before rendering.
import { Window as HappyWindow } from 'happy-dom'
import assert from 'node:assert/strict'
import test from 'node:test'

import type { PluginApp } from '../src/app/definitions/define-plugin.ts'
import type { ClientComponent } from '../src/app/runtime/client.ts'

import { definePlugin } from '../src/app/definitions/define-plugin.ts'
import { mountClientApp } from '../src/app/runtime/client.ts'
import { createRouteManifest } from '../src/app/runtime/router.ts'

const page = (text: string): ClientComponent => ({
	renderWithState: () => ({ html: `<p>${text}</p>`, state: {} }),
	renderToString: () => `<p>${text}</p>`,
	hydrateScope: () => () => {},
})

const payloadOf = (route: string) => ({ v: 2 as const, route, props: { params: {}, search: {} }, state: {} })

/** Lets every promise that does not depend on a pending preparation run. */
const settled = () => new Promise((done) => setTimeout(done, 20))

/** Mounts `/start`, with a link to `/next`, and records in order the requests for `/next`. */
async function boot(setup: (app: PluginApp, events: string[]) => void) {
	const browser = new HappyWindow({ url: 'https://example.test/start' })
	const root = browser.document.createElement('div')
	root.innerHTML = '<a href="/next">Next</a>'
	browser.document.body.append(root)
	const events: string[] = []
	const app = await mountClientApp({
		routes: createRouteManifest([
			{ id: '/start', file: 'start.meeko', layouts: [] },
			{ id: '/next', file: 'next.meeko', layouts: [] },
		]),
		root: root as unknown as Element,
		payload: payloadOf('/start'),
		loadPage: async (file) => page(file),
		serverData: true,
		fetch: (async () => {
			events.push('data')
			return Response.json(payloadOf('/next'))
		}) as typeof fetch,
		plugins: [{ plugin: definePlugin((plugin) => setup(plugin, events)) }],
		onError: () => {},
		browser: browser as unknown as Window,
	})
	const press = () => root.querySelector('a')!.dispatchEvent(new browser.Event('pointerdown', { bubbles: true }))
	const dispose = () => {
		app.dispose()
		browser.happyDOM.abort()
	}
	return { app, root, events, press, dispose }
}

test('a navigation requests its data without waiting for the preparation, and renders after it', async () => {
	const preparation = Promise.withResolvers<void>()
	const { app, root, events, dispose } = await boot((plugin, log) =>
		plugin.prepareRoute((url, routeId) => {
			log.push(`prepare ${url.pathname} ${routeId}`)
			return preparation.promise
		}),
	)
	try {
		const navigation = app.navigate('/next')
		await settled()
		assert.deepEqual(events, ['prepare /next /next', 'data'])
		assert.doesNotMatch(root.innerHTML, /next\.meeko/, 'the page waits for what it needs')
		preparation.resolve()
		await navigation
		assert.match(root.innerHTML, /next\.meeko/)
	} finally {
		dispose()
	}
})

test('the intent of a link prepares its route, and again only if it failed', async () => {
	let attempts = 0
	const { events, press, dispose } = await boot((plugin) =>
		plugin.prepareRoute(async () => {
			attempts += 1
			if (attempts === 1) throw new Error('offline')
		}),
	)
	try {
		for (const expected of [1, 2, 2]) {
			press()
			await settled()
			assert.equal(attempts, expected)
		}
		assert.deepEqual(events, [], 'no data is requested')
	} finally {
		dispose()
	}
})

test('a navigation that beforeNavigate cancels prepares nothing', async () => {
	const { app, events, dispose } = await boot((plugin, log) => {
		plugin.beforeNavigate(() => false)
		plugin.prepareRoute(() => void log.push('prepare'))
	})
	try {
		await app.navigate('/next')
		assert.deepEqual(events, [])
	} finally {
		dispose()
	}
})

test('a failed preparation fails the navigation and keeps the current page', async () => {
	const offline = new Error('offline')
	const { app, root, dispose } = await boot((plugin) => plugin.prepareRoute(() => Promise.reject(offline)))
	try {
		await assert.rejects(app.navigate('/next'), (error) => error === offline)
		assert.doesNotMatch(root.innerHTML, /next\.meeko/)
	} finally {
		dispose()
	}
})
