import assert from 'node:assert/strict'
import test from 'node:test'

import { launchBrowser } from './helpers/browser.mjs'
import { createNativeApp } from './helpers/native-app.mjs'

const endpoint = (define, schema, count) => `import { ${define} } from '@meekojs/meeko/server'
import { countSchema } from '../${define === 'defineRpc' ? '../' : ''}../shared/schemas/count'
export default ${define}({ ${schema}: countSchema, handler: () => ({ count: ${count} }) })
`

const files = {
	'app/pages/loads/index.meeko': '<template><main><h1>Cargas</h1><MeekoLink id="to-orders" to="/loads/orders">Pedidos</MeekoLink></main></template>\n',
	'app/pages/loads/orders.meeko': `<script lang="ts">
	const orders = useApi('/api/orders')
	const team = useRpcQuery('team.members')
</script>
<template><main><h1 id="orders">Pedidos</h1><p id="total">{orders.data.value?.count ?? 'sin datos'}</p><p id="team">{team.data.value?.count ?? 'sin datos'}</p><MeekoLink id="to-loads" to="/loads">Volver</MeekoLink></main></template>
`,
	'shared/schemas/count.ts': `interface Count { count: number }
export const countSchema = { '~standard': { version: 1 as const, vendor: 'test', validate: (value: unknown) => ({ value: value as Count }), types: undefined as { input: Count; output: Count } | undefined } }
`,
	'server/api/orders.get.ts': endpoint('defineApiRoute', 'response', 12),
	'server/rpc/team/members.ts': endpoint('defineRpc', 'output', 4),
}

/** The bar as the reader sees it. */
const readBar = (page) =>
	page.evaluate(() => {
		const root = globalThis.document.documentElement
		const style = globalThis.getComputedStyle(root, '::before')
		return { state: root.getAttribute('data-meeko-ui-navigation-progress'), opacity: Number(style.opacity), scale: style.scale === 'none' ? 1 : Number.parseFloat(style.scale), color: style.backgroundColor }
	})

const waitForState = (page, state) => page.waitForFunction((expected) => globalThis.document.documentElement.getAttribute('data-meeko-ui-navigation-progress') === expected, state)

/** Holds the requests that match until the test answers them. */
async function hold(page, matches) {
	const arrived = Promise.withResolvers()
	const answer = Promise.withResolvers()
	await page.route(matches, async (route) => {
		arrived.resolve()
		const respond = await answer.promise
		await respond(route)
	})
	return {
		arrived: arrived.promise,
		continue: () => answer.resolve((route) => route.continue()),
		offline: () => answer.resolve((route) => route.abort('internetdisconnected')),
		fail: (status) => answer.resolve((route) => route.fulfill({ status, json: { code: 'BOOM', status, requestId: 'r' } })),
	}
}

test('the bar follows a navigation and the requests of its page, and turns red when they fail', { timeout: 180_000 }, async (t) => {
	const { origin } = await createNativeApp(t, files)
	const browser = await launchBrowser()
	t.after(() => browser.close())
	const open = async (options) => {
		const page = await browser.newPage(options)
		await page.goto(`${origin}/loads`, { waitUntil: 'networkidle' })
		await page.waitForFunction(() => globalThis.performance.getEntriesByName('meeko-hydration').length > 0)
		// The modules of the page are compiled on demand: visited once, only the requests that a test holds take time.
		await page.click('#to-orders')
		await page.getByText('12').waitFor()
		await page.click('#to-loads')
		await page.locator('#to-orders').waitFor()
		await waitForState(page, null)
		return page
	}

	await t.test('it continues from the navigation to the API and RPC requests, and leaves with the last one', async () => {
		const page = await open()
		const data = await hold(page, (url) => url.pathname === '/loads/orders')
		const api = await hold(page, '**/api/orders')
		const rpc = await hold(page, '**/_meeko/rpc/team/members')
		await page.click('#to-orders')
		await data.arrived
		await page.waitForFunction(() => globalThis.getComputedStyle(globalThis.document.documentElement, '::before').opacity === '1')
		const navigating = await readBar(page)
		assert.equal(navigating.state, 'loading')
		assert.ok(navigating.scale < 1)
		data.continue()
		await page.locator('#orders').waitFor()
		await Promise.all([api.arrived, rpc.arrived])
		api.continue()
		await page.getByText('12').waitFor()
		const waiting = await readBar(page)
		assert.equal(waiting.state, 'loading', 'the RPC request is still loading')
		assert.ok(waiting.scale < 1 && waiting.scale >= navigating.scale, JSON.stringify({ navigating, waiting }))
		rpc.continue()
		await waitForState(page, null)
		await page.waitForFunction(() => globalThis.getComputedStyle(globalThis.document.documentElement, '::before').opacity === '0')
		await page.close()
	})

	for (const [name, matches, failure] of [
		['a navigation without connection', (url) => url.pathname === '/loads/orders', 'offline'],
		['a request of the page that answers 500', '**/api/orders', 'fail'],
	]) {
		await t.test(`${name} shows the error color, and it leaves by itself`, async () => {
			const page = await open()
			const normal = (await readBar(page)).color
			const held = await hold(page, matches)
			await page.click('#to-orders')
			await held.arrived
			held[failure](500)
			await waitForState(page, 'error')
			await page.waitForFunction((color) => globalThis.getComputedStyle(globalThis.document.documentElement, '::before').backgroundColor !== color, normal)
			assert.equal((await readBar(page)).opacity, 1)
			if (process.env.MEEKO_SCREENSHOTS) await page.screenshot({ path: `${process.env.MEEKO_SCREENSHOTS}/${failure}.png`, clip: { x: 0, y: 0, width: 800, height: 200 } })
			await waitForState(page, null)
			await page.close()
		})
	}

	await t.test('with reduced motion the bar appears whole', async () => {
		const page = await open({ reducedMotion: 'reduce' })
		const data = await hold(page, (url) => url.pathname === '/loads/orders')
		await page.click('#to-orders')
		await page.waitForFunction(() => globalThis.getComputedStyle(globalThis.document.documentElement, '::before').opacity === '1')
		assert.equal((await readBar(page)).scale, 1)
		data.continue()
		await waitForState(page, null)
		await page.close()
	})
})
