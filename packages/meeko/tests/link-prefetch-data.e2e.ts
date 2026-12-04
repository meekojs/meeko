import type { Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import type { Browser, Request as BrowserRequest, Page } from 'playwright-core'

import assert from 'node:assert/strict'
import { mkdir, writeFile } from 'node:fs/promises'
import { createServer as createHttpServer } from 'node:http'
import { dirname, join, resolve } from 'node:path'
import test from 'node:test'
import { pathToFileURL } from 'node:url'

import type * as framework_server_tsTypes from '../src/framework-server.ts'
import type * as node_tsTypes from '../src/node.ts'
import type { E2eEngine } from './helpers/e2e-engines.ts'

import { buildProject } from '../src/framework/project.ts'
import { e2eEngines, launchEngine } from './helpers/e2e-engines.ts'
import { createTempProject, linkRepositoryPackages } from './helpers/temp-project.ts'

/** The state of the server of the fixture, which the pages read when they load and the test changes. */
type Gate = { version: string }
const gate = globalThis as typeof globalThis & { __meekoPrefetchGate?: Gate }

const nav = `<nav>
	<a id="to-data" href="/data" data-meeko-prefetch="data">data</a>
	<a id="to-plain" href="/plain">plain</a>
	<a id="to-off" href="/off" data-meeko-prefetch="false">off</a>
	<a id="to-start" href="/">start</a>
</nav>
<form id="form" action="/"><button id="send" type="submit">send</button></form>`

/** A page whose data comes from the server, and which shows the version it was loaded with. */
const dataPage = (id: string) => `<script server lang="ts">
export const route = definePage({
	load: () => ({ version: (globalThis as typeof globalThis & { __meekoPrefetchGate?: { version: string } }).__meekoPrefetchGate?.version ?? 'none' }),
})
</script>
<script lang="ts">
const props = defineProps<{ data: { version: string } }>()
</script>
<template>${nav}<h1 id="${id}">${id}</h1><p id="version">{props.data.version}</p></template>
`

const files: Record<string, string> = {
	'package.json': '{"name":"link-prefetch-data-app","private":true,"type":"module"}\n',
	'meeko.config.mjs': 'export default {};\n',
	'app/pages/index.meeko': `<script lang="ts">
if (typeof window !== 'undefined') {
	Object.assign(window, { __invalidate: () => invalidate('items'), __write: () => api.ping.post({}) })
}
</script>
<template>${nav}<h1 id="start">start</h1></template>\n`,
	'shared/schemas/ping.ts': `export interface Ping { ok: boolean }
export const pingResult = {
  "~standard": {
    version: 1 as const,
    vendor: "e2e",
    types: undefined as { input: Ping; output: Ping } | undefined,
    validate(value: unknown) { return { value: value as Ping }; },
  },
};
`,
	'server/api/ping.post.ts': `import { defineApiRoute } from "@meekojs/meeko/server";
import { pingResult } from "../../shared/schemas/ping.js";
export default defineApiRoute({ response: pingResult, status: 200, handler: () => ({ ok: true }) });
`,
	'app/pages/data.meeko': dataPage('data'),
	'app/pages/plain.meeko': dataPage('plain'),
	'app/pages/off.meeko': dataPage('off'),
}

async function withServedApp(run: (origin: string, launch: (engine: E2eEngine) => Promise<Browser>) => Promise<void>): Promise<void> {
	const project = await createTempProject('link-prefetch-data-e2e')
	const root = project.root
	type ServerModule = typeof framework_server_tsTypes
	type NodeModule = typeof node_tsTypes
	let server: Server | undefined
	let app: Awaited<ReturnType<ServerModule['createServerApp']>> | undefined
	try {
		for (const [file, contents] of Object.entries(files)) {
			await mkdir(dirname(join(root, file)), { recursive: true })
			await writeFile(join(root, file), contents)
		}
		await linkRepositoryPackages(root, ['@meekojs/meeko', 'vite'])
		const built = await buildProject(root)
		const { createServerApp } = (await import(pathToFileURL(resolve('dist/framework-server.js')).href)) as ServerModule
		const { createNodeAssetReader, toNodeListener } = (await import(pathToFileURL(resolve('dist/node.js')).href)) as NodeModule
		const output = (await import(pathToFileURL(join(built.output, 'index.mjs')).href)) as Pick<Parameters<ServerModule['createServerApp']>[0], 'load' | 'manifest'>
		app = await createServerApp({
			manifest: output.manifest,
			load: output.load,
			production: false,
			assets: createNodeAssetReader({ root: join(built.output, 'client'), assets: output.manifest.assets ?? {} }),
		})
		const running = app
		server = createHttpServer(toNodeListener((request) => running.fetch(request)))
		await new Promise<void>((ready) => server!.listen(0, '127.0.0.1', ready))
		const origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
		await run(origin, launchEngine)
	} finally {
		delete gate.__meekoPrefetchGate
		if (server) await new Promise<void>((done) => server!.close(() => done()))
		await app?.close()
		await project.remove()
	}
}

interface Opened {
	readonly page: Page
	/** The paths whose navigation data was requested, in order. */
	readonly dataRequests: string[]
	readonly errors: string[]
	close: () => Promise<void>
}

async function open(browser: Browser, origin: string, contextOptions: Parameters<Browser['newContext']>[0] = {}): Promise<Opened> {
	gate.__meekoPrefetchGate = { version: 'v1' }
	const context = await browser.newContext({ viewport: { width: 1000, height: 700 }, ...contextOptions })
	const page = await context.newPage()
	const errors: string[] = []
	const dataRequests: string[] = []
	page.on('pageerror', (error) => errors.push(error.message))
	page.on('console', (message) => {
		if (message.type() === 'error' || message.type() === 'warning') errors.push(message.text())
	})
	page.on('request', (request: BrowserRequest) => {
		if (request.headers()['accept']?.includes('application/meeko+json')) dataRequests.push(new URL(request.url()).pathname)
	})
	await page.goto(origin + '/', { waitUntil: 'domcontentloaded' })
	await page.waitForFunction(() => performance.getEntriesByName('meeko-hydration').length > 0, undefined, { timeout: 30_000 })
	return { page, dataRequests, errors, close: () => context.close() }
}

const count = (opened: Opened, path: string): number => opened.dataRequests.filter((entry) => entry === path).length
const settle = (ms = 400): Promise<void> => new Promise((done) => setTimeout(done, ms))

/** Waits until the data of `path` has been requested `expected` times. */
async function requested(opened: Opened, path: string, expected: number): Promise<void> {
	const start = Date.now()
	while (count(opened, path) < expected) {
		if (Date.now() - start > 15_000) assert.fail(`${path} was requested ${count(opened, path)} times, expected ${expected}`)
		await settle(25)
	}
}

async function arrived(page: Page, heading: string, version: string): Promise<void> {
	await page.waitForFunction(([id, expected]) => document.querySelector('h1')?.id === id && document.querySelector('#version')?.textContent === expected, [heading, version] as const, { timeout: 15_000 })
}

test('prefetching the data of a link', { timeout: 180_000 }, async (context) => {
	await withServedApp(async (origin, launch) => {
		for (const engine of e2eEngines)
			await context.test(engine, async (context) => {
				const browser = await launch(engine)
				try {
					await context.test('hover requests the data once and the click reuses it', async () => {
						const opened = await open(browser, origin)
						await opened.page.hover('#to-data')
						await requested(opened, '/data', 1)
						await settle()
						await opened.page.click('#to-data')
						await arrived(opened.page, 'data', 'v1')
						await settle()
						assert.equal(count(opened, '/data'), 1, 'the click makes no second request')
						assert.deepEqual(opened.errors, [])
						await opened.close()
					})

					await context.test('a link without the attribute loads code on hover but its data on the click', async () => {
						const opened = await open(browser, origin)
						await opened.page.hover('#to-plain')
						await settle(800)
						assert.equal(count(opened, '/plain'), 0, 'the hover requests no data')
						await opened.page.click('#to-plain')
						await arrived(opened.page, 'plain', 'v1')
						assert.equal(count(opened, '/plain'), 1, 'the click requests the data')
						assert.deepEqual(opened.errors, [])
						await opened.close()
					})

					await context.test('data-meeko-prefetch="false" requests nothing on hover', async () => {
						const opened = await open(browser, origin)
						await opened.page.hover('#to-off')
						await settle(800)
						assert.deepEqual(opened.dataRequests, [])
						await opened.page.click('#to-off')
						await arrived(opened.page, 'off', 'v1')
						assert.equal(count(opened, '/off'), 1)
						assert.deepEqual(opened.errors, [])
						await opened.close()
					})

					await context.test('a submitted form discards the prefetch and the click asks for fresh data', async () => {
						const opened = await open(browser, origin)
						await opened.page.evaluate(() => document.querySelector('#form')?.addEventListener('submit', (event) => event.preventDefault()))
						await opened.page.hover('#to-data')
						await requested(opened, '/data', 1)
						await settle()
						gate.__meekoPrefetchGate!.version = 'v2'
						await opened.page.click('#send')
						await settle()
						await opened.page.click('#to-data')
						await arrived(opened.page, 'data', 'v2')
						assert.equal(count(opened, '/data'), 2, 'the click asked again')
						assert.deepEqual(opened.errors, [])
						await opened.close()
					})

					await context.test('keyboard focus prefetches too', async () => {
						const opened = await open(browser, origin)
						// WebKit only moves Tab onto links when "Tab highlights each item" is on, and on Windows it is not:
						// focus the link directly. The prefetch listens to focusin, so it is the same path as a keyboard
						// user reaching the link.
						await opened.page.focus('#to-data')
						assert.equal(await opened.page.evaluate(() => document.activeElement?.id), 'to-data')
						await requested(opened, '/data', 1)
						await settle()
						await opened.page.keyboard.press('Enter')
						await arrived(opened.page, 'data', 'v1')
						await settle()
						assert.equal(count(opened, '/data'), 1, 'Enter reuses the response')
						assert.deepEqual(opened.errors, [])
						await opened.close()
					})

					await context.test('a prefetch expires after its TTL', async () => {
						const opened = await open(browser, origin)
						// The clock is faked once the page is hydrated: it then takes the timer of the expiry, which only counts from the hover.
						await opened.page.clock.install()
						await opened.page.hover('#to-data')
						await opened.page.clock.fastForward(200)
						await requested(opened, '/data', 1)
						await settle()
						await opened.page.clock.fastForward(11_000)
						gate.__meekoPrefetchGate!.version = 'v2'
						await opened.page.click('#to-data')
						await arrived(opened.page, 'data', 'v2')
						assert.equal(count(opened, '/data'), 2, 'the click asked again')
						assert.deepEqual(opened.errors, [])
						await opened.close()
					})

					await context.test('an invalidate() discards the prefetch and the click asks for fresh data', async () => {
						const opened = await open(browser, origin)
						await opened.page.hover('#to-data')
						await requested(opened, '/data', 1)
						await settle()
						gate.__meekoPrefetchGate!.version = 'v2'
						await opened.page.evaluate(() => (window as unknown as { __invalidate: () => Promise<void> }).__invalidate())
						await opened.page.click('#to-data')
						await arrived(opened.page, 'data', 'v2')
						assert.equal(count(opened, '/data'), 2, 'the click asked again')
						assert.deepEqual(opened.errors, [])
						await opened.close()
					})

					await context.test('a write of api.* discards the prefetch and the click asks for fresh data', async () => {
						const opened = await open(browser, origin)
						await opened.page.hover('#to-data')
						await requested(opened, '/data', 1)
						await settle()
						gate.__meekoPrefetchGate!.version = 'v2'
						await opened.page.evaluate(() => (window as unknown as { __write: () => Promise<unknown> }).__write())
						await opened.page.click('#to-data')
						await arrived(opened.page, 'data', 'v2')
						assert.equal(count(opened, '/data'), 2, 'the click asked again')
						assert.deepEqual(opened.errors, [])
						await opened.close()
					})

					await context.test('a change of session discards the prefetch and the click asks for fresh data', async () => {
						const opened = await open(browser, origin)
						await opened.page.hover('#to-data')
						await requested(opened, '/data', 1)
						await settle()
						gate.__meekoPrefetchGate!.version = 'v2'
						// What a login does in the same tab: the token of the session in the head is replaced (the fixture has no auth).
						await opened.page.evaluate(() => {
							const meta = document.createElement('meta')
							meta.name = 'meeko-csrf-token'
							meta.content = 'token-after-login'
							document.head.append(meta)
						})
						await opened.page.click('#to-data')
						await arrived(opened.page, 'data', 'v2')
						assert.equal(count(opened, '/data'), 2, 'the click asked again')
						assert.deepEqual(opened.errors, [])
						await opened.close()
					})

					await context.test('a touch prefetches the data and the tap reuses it', async () => {
						const touch = { hasTouch: true, ...(engine === 'firefox' ? {} : { isMobile: true }) }
						const opened = await open(browser, origin, touch)
						await opened.page.dispatchEvent('#to-data', 'touchstart')
						await requested(opened, '/data', 1)
						await settle()
						await opened.page.tap('#to-data')
						await arrived(opened.page, 'data', 'v1')
						await settle()
						assert.equal(count(opened, '/data'), 1, 'the tap makes no second request')
						assert.deepEqual(opened.errors, [])
						await opened.close()
					})

					await context.test('a tap alone requests the data once', async () => {
						const touch = { hasTouch: true, ...(engine === 'firefox' ? {} : { isMobile: true }) }
						const opened = await open(browser, origin, touch)
						await opened.page.tap('#to-data')
						await arrived(opened.page, 'data', 'v1')
						await settle()
						assert.equal(count(opened, '/data'), 1)
						assert.deepEqual(opened.errors, [])
						await opened.close()
					})
				} finally {
					await browser.close()
				}
			})
	})
})
