import type { Browser, BrowserContext } from 'playwright-core'

import assert from 'node:assert/strict'
import { EventEmitter } from 'node:events'
import test from 'node:test'

import { withBrowserSession } from '../src/testing/browser-session.ts'

/** A page of the fake browser: `painting` says whether its animation frames fire, as `requestAnimationFrame` does. */
type FakePage = EventEmitter & { painting: boolean }

/**
 * A browser whose contexts hold one page at `url`, with the minimum of the Playwright surface the session uses. The
 * first `frozenPages` pages it creates paint no frame, like the Chrome tab that held two clicks in #676.
 */
function fakeBrowser(url: string, options: { closeHangs?: boolean; frozenPages?: number } = {}): { browser: Browser; closed: () => number; pages: FakePage[] } {
	let closed = 0
	const pages: FakePage[] = []
	const newContext = async (): Promise<BrowserContext> => {
		const page: FakePage = Object.assign(new EventEmitter(), {
			painting: pages.length >= (options.frozenPages ?? 0),
			url: () => url,
			title: async () => 'Fake page',
			isClosed: () => false,
			evaluate: () => (page.painting ? Promise.resolve() : new Promise<never>(() => undefined)),
		})
		pages.push(page)
		const context: EventEmitter = Object.assign(new EventEmitter(), {
			pages: () => [page],
			newPage: async () => {
				context.emit('page', page)
				return page
			},
			close: () => {
				closed++
				if (options.closeHangs) return new Promise<void>(() => undefined)
				context.emit('close')
				return Promise.resolve()
			},
		})
		return context as unknown as BrowserContext
	}
	const browser = { isConnected: () => true, newContext }
	return { browser: browser as unknown as Browser, closed: () => closed, pages }
}

/** Runs `run` with `console.warn` captured: returns what it gave and the warnings it printed. */
async function captureWarnings<T>(run: () => Promise<T>): Promise<{ result: T; warnings: string[] }> {
	const warnings: string[] = []
	const warn = console.warn
	console.warn = (...args: unknown[]) => void warnings.push(args.map(String).join(' '))
	try {
		return { result: await run(), warnings }
	} finally {
		console.warn = warn
	}
}

test('a test that never ends fails before its timeout, naming the page and the last console error it was waiting on', async () => {
	const { browser, closed } = fakeBrowser('http://127.0.0.1:4321/stuck')

	await assert.rejects(
		withBrowserSession(
			'hang',
			async () => browser,
			async (session) => {
				const page = (await session.newPage()) as unknown as EventEmitter
				page.emit('console', { type: () => 'error', text: () => 'boom', location: () => ({ url: 'http://127.0.0.1:4321/app.js' }) })
				await new Promise<never>(() => undefined)
			},
			{ timeout: 200 },
		),
		(error: Error) => {
			assert.match(error.message, /hang did not end in 180 ms/)
			assert.match(error.message, /page http:\/\/127\.0\.0\.1:4321\/stuck "Fake page"/)
			assert.match(error.message, /console\.error: boom @ http:\/\/127\.0\.0\.1:4321\/app\.js/)
			return true
		},
	)
	assert.equal(closed(), 1)
})

test('a context that does not close is reported and does not hold the test', async () => {
	const { browser } = fakeBrowser('about:blank', { closeHangs: true })

	const { result, warnings } = await captureWarnings(() =>
		withBrowserSession(
			'close',
			async () => browser,
			async (session) => {
				await session.newPage()
				return 'done'
			},
			{ timeout: 40_000, closeTimeout: 50 },
		),
	)

	assert.equal(result, 'done')
	assert.match(warnings[0] ?? '', /context\.close\(\) did not answer/)
})

test('a new page that paints no frame is replaced once, and the replacement is said', async () => {
	const { browser, closed, pages } = fakeBrowser('about:blank', { frozenPages: 1 })

	const { result: page, warnings } = await captureWarnings(() =>
		withBrowserSession(
			'frozen',
			async () => browser,
			(session) => session.newPage(),
			{ paintTimeout: 50 },
		),
	)

	assert.equal(page, pages[1])
	assert.equal(closed(), 2)
	assert.match(warnings[0] ?? '', /frozen: a new page painted no frame in 50 ms; trying another context/)
})

test('a browser whose new pages paint no frame fails saying so instead of waiting on a click', async () => {
	const { browser } = fakeBrowser('about:blank', { frozenPages: 2 })

	await assert.rejects(
		captureWarnings(() =>
			withBrowserSession(
				'frozen',
				async () => browser,
				(session) => session.newPage(),
				{ paintTimeout: 50 },
			),
		),
		/frozen: two new pages painted no frame in 50 ms: the browser does not render/,
	)
})

test('the report of a hang says which page stopped painting', async () => {
	const { browser, pages } = fakeBrowser('http://127.0.0.1:4321/stuck')

	await assert.rejects(
		withBrowserSession(
			'hang',
			async () => browser,
			async (session) => {
				await session.newPage()
				pages[0]!.painting = false
				await new Promise<never>(() => undefined)
			},
			{ timeout: 1_500 },
		),
		/page http:\/\/127\.0\.0\.1:4321\/stuck "Fake page" \(painted no frame in 1000 ms\)/,
	)
})
