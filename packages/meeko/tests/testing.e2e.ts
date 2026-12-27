import type { Server } from 'node:http'

import assert from 'node:assert/strict'
import { once } from 'node:events'
import { createServer } from 'node:http'
import { after, before, test } from 'node:test'

import { launchBrowser, withPage, type WithPageOptions } from '../dist/testing.js'

/** Documents as a Meeko server sends them: the payload and the client, which marks its hydration when it ends. */
const meeko = (client: string): string => `<!doctype html><h1>Page</h1><script id="meeko-payload" type="application/json">{}</script><script type="module" src="data:text/javascript,${encodeURIComponent(client)}"></script>`
const documents: Readonly<Record<string, string>> = {
	'/hydrates': meeko('setTimeout(() => { document.body.dataset.ready = "yes"; performance.measure("meeko-hydration") }, 500)'),
	'/plain': '<!doctype html><h1>No client</h1>',
	'/throws': '<!doctype html><script>throw new Error("boom")</script>',
	'/logs': '<!doctype html><script>console.error("expected failure")</script>',
}

let server: Server
let origin = ''
let browser: Awaited<ReturnType<typeof launchBrowser>>

before(async () => {
	server = createServer((request, response) => {
		response.writeHead(200, { 'content-type': 'text/html' }).end(documents[request.url ?? ''] ?? '')
	}).listen(0, '127.0.0.1')
	await once(server, 'listening')
	const address = server.address()
	assert.ok(address && typeof address === 'object')
	origin = `http://127.0.0.1:${address.port}`
	browser = await launchBrowser()
})

after(async () => {
	await browser.close()
	server.close()
})

const visit = (path: string, options?: WithPageOptions) => withPage({ origin }, browser, async ({ goto, page }) => (await goto(path), page.evaluate(() => document.body.dataset.ready ?? 'not hydrated')), { timeout: 30_000, ...options })

test('goto waits for the hydration of a Meeko document', async () => {
	assert.equal(await visit('/hydrates'), 'yes')
})

test('goto does not wait on a document without the Meeko client, nor with JavaScript disabled', async () => {
	assert.equal(await visit('/plain'), 'not hydrated')
	assert.equal(await visit('/hydrates', { context: { javaScriptEnabled: false } }), 'not hydrated')
})

test('a page that throws or writes console.error fails the run', async () => {
	await assert.rejects(visit('/throws'), /pageerror: boom/)
	await assert.rejects(visit('/logs'), /console\.error: expected failure/)
})

test('allowErrors lets the expected errors through, by text or pattern', async () => {
	await visit('/logs', { allowErrors: ['expected failure'] })
	await visit('/throws', { allowErrors: [/pageerror: bo+m/] })
})
