import type { Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import type { Browser, Page } from 'playwright-core'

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

const files: Record<string, string> = {
	'package.json': '{"name":"leave-guard-app","private":true,"type":"module"}\n',
	'meeko.config.mjs': 'export default {};\n',
	'app/pages/index.meeko': `<script lang="ts">
const text = signal('')
useLeaveGuard(() => text.value !== '')
</script>
<template>
	<input id="field" model="text">
	<MeekoLink to="/next" id="to-next">next</MeekoLink>
	<MeekoLink to="/moved" id="to-moved">moved</MeekoLink>
</template>
`,
	'app/pages/next.meeko': '<template><h1 id="next">next</h1></template>\n',
	'app/pages/moved.meeko': `<script server lang="ts">
redirect('/next')
</script>
<template><h1>moved</h1></template>
`,
}

async function withServedApp(run: (origin: string) => Promise<void>): Promise<void> {
	const project = await createTempProject('leave-guard-e2e')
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

/** The form with something typed in it, and the questions the browser shows, which the person accepts. */
async function openDirty(browser: Browser, origin: string): Promise<{ page: Page; questions: string[]; close: () => Promise<void> }> {
	const context = await browser.newContext()
	const page = await context.newPage()
	const questions: string[] = []
	page.on('dialog', (dialog) => {
		questions.push(dialog.type())
		void dialog.accept()
	})
	await page.goto(origin)
	await page.waitForSelector('html[data-meeko-hydrated]')
	await page.click('#field')
	await page.keyboard.type('draft')
	return { page, questions, close: () => context.close() }
}

test('useLeaveGuard asks once for a navigation, whatever loads its target', { timeout: 300_000 }, async (context) => {
	await withServedApp(async (origin) => {
		for (const engine of e2eEngines)
			await context.test(engine, async (context) => {
				const browser = await launchEngine(engine)
				try {
					await context.test('the code of the page is gone and it loads as a document', async () => {
						const { page, questions, close } = await openDirty(browser, origin)
						await page.route(/\/assets\/next-.*\.js/, (route) => route.fulfill({ status: 404, body: 'missing' }))
						await page.click('#to-next')
						await page.waitForSelector('#next')
						assert.deepEqual(questions, ['confirm'])
						await close()
					})

					await context.test('its loader redirects to another page', async () => {
						const { page, questions, close } = await openDirty(browser, origin)
						await page.click('#to-moved')
						await page.waitForSelector('#next')
						assert.deepEqual(questions, ['confirm'])
						await close()
					})

					await context.test('the target keeps the document, which then asks again', async () => {
						const { page, questions, close } = await openDirty(browser, origin)
						await page.route(/\/assets\/next-.*\.js/, (route) => route.fulfill({ status: 404, body: 'missing' }))
						// An answer without content leaves the document where it was.
						let answered!: () => void
						const empty = new Promise<void>((done) => (answered = done))
						await page.route(`${origin}/next`, async (route) => {
							if (!route.request().isNavigationRequest()) return route.continue()
							await route.fulfill({ status: 204 })
							answered()
						})
						await page.click('#to-next')
						await empty
						assert.deepEqual(questions, ['confirm'])
						await page.goto(`${origin}/moved`)
						assert.deepEqual(questions, ['confirm', 'beforeunload'], 'leaving again is another decision')
						await close()
					})
				} finally {
					await browser.close()
				}
			})
	})
})
