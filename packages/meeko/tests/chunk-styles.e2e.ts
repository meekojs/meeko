import type { Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import type { Browser } from 'playwright-core'

import assert from 'node:assert/strict'
import { mkdir, writeFile } from 'node:fs/promises'
import { createServer as createHttpServer } from 'node:http'
import { dirname, join, resolve } from 'node:path'
import test from 'node:test'
import { pathToFileURL } from 'node:url'

import type * as framework_server_tsTypes from '../src/framework-server.ts'
import type * as node_tsTypes from '../src/node.ts'

import { buildProject } from '../src/framework/project.ts'
import { e2eEngines, launchEngine } from './helpers/e2e-engines.ts'
import { createTempProject, linkRepositoryPackages } from './helpers/temp-project.ts'

/** A page with the component that both pages share: the styles of its chunk are not linked in the document of the server. */
const page = (id: string, options: string): string => `<script server lang="ts">
export const route = definePage({ ${options}load: () => ({ ok: true }) })
</script>
<script lang="ts">
const count = signal(0)
</script>
<template><SharedTitle id="${id}" /><button id="count" on:click="() => count.value++">{count.value}</button></template>
`

const files: Record<string, string> = {
	'package.json': '{"name":"chunk-styles-app","private":true,"type":"module"}\n',
	'meeko.config.mjs': 'export default {};\n',
	'app/components/SharedTitle.meeko': `<script lang="ts">
const props = defineProps<{ id: string }>()
</script>
<template><h1 bind:id="props.id" class="shared">{props.id}</h1></template>
<style>
.shared { color: rgb(1, 2, 3); }
</style>
`,
	'app/layouts/default.meeko': '<template><main><MeekoOutlet /></main></template>\n',
	'app/pages/index.meeko': '<template><h1 id="home">home</h1><MeekoLink to="/ssr" id="to-ssr">ssr</MeekoLink></template>\n',
	'app/pages/ssr.meeko': page('ssr', ''),
	'app/pages/spa.meeko': page('spa', "render: 'client', "),
}

async function withServedApp(run: (origin: string) => Promise<void>): Promise<void> {
	const project = await createTempProject('chunk-styles-e2e')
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
		await run(`http://127.0.0.1:${(server.address() as AddressInfo).port}`)
	} finally {
		if (server) await new Promise<void>((done) => server!.close(() => done()))
		await app?.close()
		await project.remove()
	}
}

/** A tab where the first `times` requests of the files that match `file` answer 404, as while a deployment spreads. */
async function openFailing(browser: Browser, file: RegExp, times: number) {
	const context = await browser.newContext()
	const tab = await context.newPage()
	const documents: string[] = []
	const errors: string[] = []
	let failed = 0
	await context.route(file, async (route) => {
		if (failed >= times) return route.continue()
		failed++
		await route.fulfill({ status: 404, contentType: 'text/plain', headers: { 'cache-control': 'no-store' }, body: 'missing' })
	})
	tab.on('pageerror', (error) => errors.push(error.message))
	tab.on('request', (request) => {
		if (request.isNavigationRequest()) documents.push(new URL(request.url()).pathname)
	})
	return {
		tab,
		documents,
		errors,
		/** Waits for the page to answer, and gives the color its stylesheet sets. */
		async color(id: string): Promise<string> {
			await tab.waitForSelector(`html[data-meeko-hydrated] #${id}`, { timeout: 15_000 })
			await tab.click('#count')
			await tab.waitForFunction(() => document.querySelector('#count')?.textContent === '1', undefined, { timeout: 15_000 })
			return tab.locator(`#${id}`).evaluate((element) => getComputedStyle(element).color)
		},
		close: () => context.close(),
	}
}

const styled = 'rgb(1, 2, 3)'
const unstyled = 'rgb(0, 0, 0)'

test('a page answers although a file of its code fails while a deployment spreads', { timeout: 300_000 }, async (context) => {
	await withServedApp(async (origin) => {
		for (const engine of e2eEngines)
			await context.test(engine, async (context) => {
				const browser = await launchEngine(engine)
				try {
					// The server writes the styles of the components in the page it renders: only the client page can miss them.
					for (const [id, incomplete] of [
						['ssr', styled],
						['spa', unstyled],
					] as const)
						for (const [often, times, expected] of [
							['once', 1, styled],
							['always', Infinity, incomplete],
						] as const)
							await context.test(`${id}: the stylesheet fails ${often}`, async () => {
								const opened = await openFailing(browser, /\/assets\/.*\.css/, times)
								await opened.tab.goto(`${origin}/${id}`)
								assert.equal(await opened.color(id), expected)
								assert.deepEqual(opened.documents, [`/${id}`, `/${id}`], 'the document loads again once')
								assert.deepEqual(opened.errors, [])
								await opened.close()
							})

					await context.test('a navigation whose stylesheet fails once loads the page as a document', async () => {
						const opened = await openFailing(browser, /\/assets\/.*\.css/, 1)
						await opened.tab.goto(`${origin}/`)
						await opened.tab.waitForSelector('html[data-meeko-hydrated]')
						// The pointer prefetches the code of the page: the failure comes before the click.
						await Promise.all([opened.tab.waitForResponse((response) => response.url().endsWith('.css')), opened.tab.hover('#to-ssr')])
						await opened.tab.click('#to-ssr')
						assert.equal(await opened.color('ssr'), styled)
						assert.deepEqual(opened.documents, ['/', '/ssr'])
						await opened.close()
					})

					await context.test('code that never arrives is still an error, after loading the document again once', async () => {
						const opened = await openFailing(browser, /\/assets\/ssr-.*\.js/, Infinity)
						const thrown = opened.tab.waitForEvent('pageerror')
						await opened.tab.goto(`${origin}/ssr`)
						await thrown
						assert.deepEqual(opened.documents, ['/ssr', '/ssr'])
						assert.equal(await opened.tab.locator('html[data-meeko-hydrated]').count(), 0)
						await opened.close()
					})
				} finally {
					await browser.close()
				}
			})
	})
})
