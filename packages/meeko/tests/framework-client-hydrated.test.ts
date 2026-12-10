import { Window as HappyWindow } from 'happy-dom'
import assert from 'node:assert/strict'
import test from 'node:test'

import type { ClientComponent } from '../src/app/runtime/client.ts'

import { mountClientApp } from '../src/app/runtime/client.ts'
import { createRouteManifest } from '../src/app/runtime/router.ts'
import { createFrameworkHandler } from '../src/server/runtime/framework-render.ts'

const page: ClientComponent = {
	renderWithState: () => ({ html: '<p>a</p>', state: {} }),
	renderToString: () => '<p>a</p>',
	hydrateScope: () => () => {},
}

async function setup() {
	const routes = createRouteManifest([{ id: '/a', file: 'a.meeko', layouts: [] }])
	const html = await (await createFrameworkHandler({ routes, loadPage: async () => page })(new Request('https://example.test/a'))).text()
	const browser = new HappyWindow({ url: 'https://example.test/a' })
	browser.document.write(html)
	const options = () => ({
		routes,
		root: browser.document.getElementById('app')! as unknown as Element,
		payload: browser.document.getElementById('meeko-payload')!.textContent!,
		loadPage: async () => page,
		browser: browser as unknown as Window,
	})
	return { browser, options }
}

test('the document is marked as hydrated once the first page is interactive, and only once', async () => {
	const { browser, options } = await setup()
	const root = browser.document.documentElement
	let events = 0
	browser.addEventListener('meeko:hydrated', () => events++)
	assert.equal(root.hasAttribute('data-meeko-hydrated'), false)

	const first = await mountClientApp(options())
	assert.equal(root.hasAttribute('data-meeko-hydrated'), true)
	assert.equal(events, 1)

	// A remount of the same document (hot module replacement) keeps the marker and does not announce again.
	first.dispose()
	const second = await mountClientApp(options())
	assert.equal(root.hasAttribute('data-meeko-hydrated'), true)
	assert.equal(events, 1)
	second.dispose()
	browser.happyDOM.abort()
})
