import { Window as HappyWindow } from 'happy-dom'
import assert from 'node:assert/strict'
import test from 'node:test'

import type { ClientAppOptions, ClientComponent } from '../src/app/runtime/client.ts'

import { mountClientApp } from '../src/app/runtime/client.ts'
import { createRouteManifest } from '../src/app/runtime/router.ts'

const ORIGIN = 'https://example.test'

const component = (name: string): ClientComponent => ({
	renderWithState: () => ({ html: `<p>${name}</p>`, state: {} }),
	renderToString: () => `<p>${name}</p>`,
	hydrateScope: () => () => {},
})

interface StaleTab {
	readonly app: Awaited<ReturnType<typeof mountClientApp>>
	readonly browser: HappyWindow
	/** The documents the tab asked for, in order: `[how, url]`. */
	readonly documents: Array<readonly [string, string]>
	readonly errors: unknown[]
}

/** A tab at `/start` whose deployment is gone: the code of `/next` fails to load with `failure`. */
async function withStaleTab(failure: unknown, run: (tab: StaleTab) => Promise<void>, options: Partial<ClientAppOptions> & { online?: boolean } = {}): Promise<void> {
	const { online = true, ...appOptions } = options
	const browser = new HappyWindow({ url: `${ORIGIN}/start` })
	const root = browser.document.createElement('main')
	root.innerHTML = '<p>Start</p>'
	browser.document.body.append(root)
	const documents: Array<readonly [string, string]> = []
	const errors: unknown[] = []
	browser.location.assign = (url: string) => void documents.push(['assign', url])
	browser.location.replace = (url: string) => void documents.push(['replace', url])
	browser.location.reload = () => void documents.push(['reload', browser.location.href])
	Object.defineProperty(browser.navigator, 'onLine', { value: online })
	const app = await mountClientApp({
		routes: createRouteManifest([
			{ id: '/start', file: 'start.meeko', layouts: [] },
			{ id: '/next', file: 'next.meeko', layouts: [] },
		]),
		root: root as unknown as Element,
		payload: { v: 2, route: '/start', props: { params: {}, search: {} }, state: {} },
		loadPage: async (file) => {
			if (file === 'next.meeko') throw failure
			return component('Start')
		},
		browser: browser as unknown as Window,
		onError: (error) => void errors.push(error),
		...appOptions,
	})
	try {
		await run({ app, browser, documents, errors })
	} finally {
		app.dispose()
		await browser.happyDOM.abort()
	}
}

const missingChunks = [
	['Chromium', new TypeError(`Failed to fetch dynamically imported module: ${ORIGIN}/assets/next-a1b2.js`)],
	['Firefox', new TypeError(`error loading dynamically imported module: ${ORIGIN}/assets/next-a1b2.js`)],
	['Safari', new TypeError('Importing a module script failed.')],
	['the styles of the chunk, as Vite reports them', new Error('Unable to preload CSS for /assets/next-a1b2.css')],
] as const

for (const [name, failure] of missingChunks) {
	test(`a page whose code is gone after a deployment loads as a document: ${name}`, () =>
		withStaleTab(failure, async ({ app, documents, errors }) => {
			assert.equal(await app.navigate('/next?tab=1#details'), false)
			assert.deepEqual(documents, [['assign', `${ORIGIN}/next?tab=1#details`]])
			assert.deepEqual(errors, [], 'a recovered navigation is not a failure')
		}))
}

test('a page that is still missing after its document load reports the failure instead of looping', () =>
	withStaleTab(missingChunks[0][1], async ({ app, documents }) => {
		await app.navigate('/next')
		await assert.rejects(app.navigate('/next'), (error: unknown) => error === missingChunks[0][1])
		assert.equal(documents.length, 1)
	}))

test('a history traversal to a page whose code is gone replaces its entry, also with a fragment', () =>
	withStaleTab(missingChunks[0][1], async ({ browser, documents, errors }) => {
		browser.history.replaceState(null, '', '/next#details')
		browser.dispatchEvent(new browser.Event('popstate'))
		await new Promise((resolve) => setTimeout(resolve, 20))
		assert.deepEqual(documents, [['replace', `${ORIGIN}/next#details`]])
		assert.deepEqual(errors, [])
	}))

const unrecovered: ReadonlyArray<readonly [string, unknown, { online?: boolean }]> = [
	['the page itself throws while its module runs', new Error('boom'), {}],
	['the tab has no connection', missingChunks[0][1], { online: false }],
]

for (const [name, failure, options] of unrecovered) {
	test(`the page stays and the navigation fails when ${name}`, () =>
		withStaleTab(
			failure,
			async ({ app, documents }) => {
				await assert.rejects(app.navigate('/next'), (error: unknown) => error === failure)
				assert.deepEqual(documents, [])
			},
			options,
		))
}
