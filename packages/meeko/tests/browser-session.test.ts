import type { Browser, BrowserContext } from 'playwright-core'

import assert from 'node:assert/strict'
import { EventEmitter } from 'node:events'
import test from 'node:test'

import { withBrowserSession } from './helpers/browser-session.ts'

/** A browser whose contexts hold one page at `url`, with the minimum of the Playwright surface the session uses. */
function fakeBrowser(url: string, options: { closeHangs?: boolean } = {}): { browser: Browser; closed: () => number } {
	let closed = 0
	const page = Object.assign(new EventEmitter(), { url: () => url, title: async () => 'Fake page', isClosed: () => false })
	const context: EventEmitter & Record<string, unknown> = Object.assign(new EventEmitter(), {
		pages: () => [page],
		newPage: async () => {
			context.emit('page', page)
			return page
		},
		close: () => {
			closed++
			return options.closeHangs ? new Promise<void>(() => undefined) : Promise.resolve()
		},
	})
	const browser = { isConnected: () => true, newContext: async () => context as unknown as BrowserContext }
	return { browser: browser as unknown as Browser, closed: () => closed }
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
	const warnings: unknown[][] = []
	const warn = console.warn
	console.warn = (...args: unknown[]) => void warnings.push(args)
	try {
		const result = await withBrowserSession(
			'close',
			async () => browser,
			async (session) => {
				await session.newPage()
				return 'done'
			},
			{ timeout: 40_000, closeTimeout: 50 },
		)
		assert.equal(result, 'done')
	} finally {
		console.warn = warn
	}
	assert.match(String(warnings[0]?.[0]), /context\.close\(\) did not answer/)
})
