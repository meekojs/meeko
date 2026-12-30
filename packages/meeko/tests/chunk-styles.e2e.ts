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

/** A page whose color comes from `title`: a component with styles, or an element for the stylesheet that `imports` brings. */
const page = (title: string, { options = '', imports = '' } = {}): string => `<script server lang="ts">
export const route = definePage({ ${options}load: () => ({ ok: true }) })
</script>
<script lang="ts">
${imports}
const count = signal(0)
</script>
<template>${title}<button id="count" on:click="() => count.value++">{count.value}</button><input id="field"><MeekoLink to="/" id="to-home">home</MeekoLink></template>
`

const imported = { imports: "import '../styles/imported.css'" }
const client = "render: 'client', "

const files: Record<string, string> = {
	'package.json': '{"name":"chunk-styles-app","private":true,"type":"module"}\n',
	'meeko.config.mjs': 'export default {};\n',
	'app/styles/imported.css': '.imported { color: rgb(1, 2, 3); }\n',
	'app/components/SharedTitle.meeko': `<template><h1 id="title" class="shared">title</h1></template>
<style>
.shared { color: rgb(1, 2, 3); }
</style>
`,
	'app/plugins/errors.ts': "export default definePlugin((app) => app.onError((error) => console.log('reported', String(error))))\n",
	'app/layouts/default.meeko': '<template><main><MeekoOutlet /></main></template>\n',
	'app/pages/index.meeko': '<template><h1 id="home">home</h1><MeekoLink to="/component" id="to-component">one</MeekoLink><MeekoLink to="/component-client" id="to-component-client">two</MeekoLink></template>\n',
	'app/pages/component.meeko': page('<SharedTitle />'),
	'app/pages/component-client.meeko': page('<SharedTitle />', { options: client }),
	'app/pages/imported.meeko': page('<h1 id="title" class="imported">title</h1>', imported),
	'app/pages/imported-client.meeko': page('<h1 id="title" class="imported">title</h1>', { ...imported, options: client }),
}

/** Answers a request that reaches the server; `next` gives the answer of the application. Unlike a route of the browser, it leaves its HTTP cache on. */
type Serve = (request: Request, next: () => Promise<Response>) => Promise<Response>

async function withServedApp(run: (origin: string, during: (serve: Serve, work: () => Promise<void>) => Promise<void>) => Promise<void>): Promise<void> {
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
		// A server that answers a form with the page itself, as a proxy or a middleware may do.
		const answer = (request: Request): Promise<Response> => running.fetch(request.method === 'POST' ? new Request(request.url, { headers: { accept: 'text/html' } }) : request)
		let serve: Serve = (_request, next) => next()
		server = createHttpServer(toNodeListener((request: Request) => serve(request, () => answer(request))))
		await new Promise<void>((ready) => server!.listen(0, '127.0.0.1', ready))
		await run(`http://127.0.0.1:${(server.address() as AddressInfo).port}`, async (next, work) => {
			const previous = serve
			serve = next
			try {
				await work()
			} finally {
				serve = previous
			}
		})
	} finally {
		if (server) await new Promise<void>((done) => server!.close(() => done()))
		await app?.close()
		await project.remove()
	}
}

/** A tab where the files that match `file` answer 404 while `fails`, as while a deployment spreads. */
async function openFailing(browser: Browser, file: RegExp, fails: (tab: { readonly documents: readonly string[]; readonly failed: number }) => boolean | Promise<boolean>) {
	const context = await browser.newContext()
	const tab = await context.newPage()
	const documents: string[] = []
	const errors: string[] = []
	const reports: string[] = []
	let failed = 0
	await context.route(file, async (route) => {
		if (!(await fails({ documents, failed }))) return route.continue()
		failed++
		await route.fulfill({ status: 404, contentType: 'text/plain', headers: { 'cache-control': 'no-store' }, body: 'missing' })
	})
	tab.on('pageerror', (error) => errors.push(error.message))
	tab.on('console', (message) => {
		if (message.text().startsWith('reported')) reports.push(message.text())
	})
	tab.on('request', (request) => {
		if (request.isNavigationRequest()) documents.push(`${request.method()} ${new URL(request.url()).pathname}`)
	})
	return {
		tab,
		documents,
		errors,
		reports,
		/** Waits for the page to answer, and gives the color its stylesheet sets. */
		async color(): Promise<string> {
			await tab.waitForSelector('html[data-meeko-hydrated] #title', { timeout: 15_000 })
			await tab.click('#count')
			await tab.waitForFunction(() => document.querySelector('#count')?.textContent === '1', undefined, { timeout: 15_000 })
			return tab.locator('#title').evaluate((element) => getComputedStyle(element).color)
		},
		close: () => context.close(),
	}
}

/** A server where a file is missing, which holds the second and the third request of a document until the test lets each one go. */
function heldDocuments(path: string, missing: RegExp) {
	const held = [2, 3].map(() => ({ reached: Promise.withResolvers<void>(), gate: Promise.withResolvers<void>() }))
	let documents = 0
	const serve: Serve = async (request, next) => {
		const { pathname } = new URL(request.url)
		if (missing.test(pathname)) return new Response('missing', { status: 404, headers: { 'cache-control': 'no-store' } })
		if (pathname !== path) return next()
		const step = held[++documents - 2]
		step?.reached.resolve()
		await step?.gate.promise
		return next()
	}
	return { serve, reached: (step: 0 | 1) => held[step]!.reached.promise, open: (step: 0 | 1) => held[step]!.gate.resolve() }
}

const styled = 'rgb(1, 2, 3)'
const unstyled = 'rgb(0, 0, 0)'
const stylesheet = /\/assets\/.*\.css/

test('a page answers although a file of its code fails while a deployment spreads', { timeout: 600_000 }, async (context) => {
	await withServedApp(async (origin, during) => {
		for (const engine of e2eEngines)
			await context.test(engine, async (context) => {
				const browser = await launchEngine(engine)
				try {
					for (const [path, incomplete] of [
						// The server writes the styles of the components in the page it renders.
						['/component', styled],
						['/component-client', unstyled],
						// It links the ones that a script imports.
						['/imported', unstyled],
						['/imported-client', unstyled],
					] as const) {
						await context.test(`${path}: a stylesheet that fails once is asked for again`, async () => {
							const opened = await openFailing(browser, stylesheet, ({ failed }) => failed < 1)
							await opened.tab.goto(origin + path)
							await opened.tab.waitForFunction((color) => getComputedStyle(document.querySelector('#title') ?? document.body).color === color, styled)
							assert.equal(await opened.color(), styled)
							assert.deepEqual([opened.documents, opened.errors, opened.reports], [[`GET ${path}`], [], []])
							await opened.close()
						})
						await context.test(`${path}: a stylesheet that only the next document brings`, async () => {
							const opened = await openFailing(browser, stylesheet, ({ documents }) => documents.length < 2)
							const again = opened.tab.waitForEvent('framenavigated', () => opened.documents.length === 2)
							await opened.tab.goto(origin + path)
							await again
							assert.equal(await opened.color(), styled)
							assert.deepEqual([opened.documents, opened.errors, opened.reports], [[`GET ${path}`, `GET ${path}`], [], []])
							await opened.close()
						})
						await context.test(`${path}: a stylesheet that never arrives`, async () => {
							const opened = await openFailing(browser, stylesheet, () => true)
							const report = opened.tab.waitForEvent('console', (message) => message.text().startsWith('reported'))
							await opened.tab.goto(origin + path)
							await report
							assert.equal(await opened.color(), incomplete)
							assert.deepEqual([opened.documents, opened.errors], [[`GET ${path}`, `GET ${path}`], []], 'the document loads again once')
							assert.equal(opened.reports.length, 1, opened.reports.join('\n'))
							await opened.close()
						})
					}

					await context.test('a stylesheet that failed for a page that was only prefetched is asked for again by another one', async () => {
						const opened = await openFailing(browser, stylesheet, ({ failed }) => failed < 1)
						await opened.tab.goto(`${origin}/`)
						await opened.tab.waitForSelector('html[data-meeko-hydrated]')
						await Promise.all([opened.tab.waitForResponse((response) => stylesheet.test(response.url()) && response.status() === 200), opened.tab.hover('#to-component')])
						await opened.tab.click('#to-component-client')
						assert.equal(await opened.color(), styled)
						assert.deepEqual(opened.documents, ['GET /'])
						await opened.close()
					})

					await context.test('code that never arrives is still an error, after loading the document again once', async () => {
						const opened = await openFailing(browser, /\/assets\/component-.*\.js/, () => true)
						const thrown = opened.tab.waitForEvent('pageerror')
						await opened.tab.goto(`${origin}/component`)
						await thrown
						assert.deepEqual(opened.documents, ['GET /component', 'GET /component'])
						assert.equal(await opened.tab.locator('html[data-meeko-hydrated]').count(), 0)
						await opened.close()
					})

					await context.test('a document that a link opened loads again too', async () => {
						const opened = await openFailing(browser, /\/assets\/component-.*\.js/, ({ documents }) => documents.length < 3)
						await opened.tab.goto(`${origin}/`)
						await opened.tab.waitForSelector('html[data-meeko-hydrated]')
						await opened.tab.locator('#to-component').evaluate((link) => link.setAttribute('target', '_top'))
						await opened.tab.click('#to-component')
						assert.equal(await opened.color(), styled)
						assert.deepEqual(opened.documents, ['GET /', 'GET /component', 'GET /component'])
						await opened.close()
					})

					await context.test('the answer of a form never sends it again', async () => {
						const opened = await openFailing(browser, /\/assets\/component-.*\.js/, ({ documents }) => documents.length < 3)
						await opened.tab.goto(`${origin}/`)
						await opened.tab.waitForSelector('html[data-meeko-hydrated]')
						await opened.tab.evaluate(() => {
							const form = document.body.appendChild(document.createElement('form'))
							form.method = 'post'
							form.action = '/component#title'
							form.submit()
						})
						assert.equal(await opened.color(), styled)
						assert.deepEqual(opened.documents, ['GET /', 'POST /component', 'GET /component'])
						assert.equal(new URL(opened.tab.url()).hash, '#title')
						await opened.close()
					})

					// The new document is requested first to renew the copy of the browser, and then to show it.
					// Playwright holds its actions on elements while a document is on its way: these only use the keyboard and the mouse.
					for (const [step, last] of [
						['is requested', 0],
						['comes', 1],
					] as const) {
						/** Opens `path`, prepares the page, and acts once the new document is at `step`; then the document may come. */
						const whileLoading = async (path: string, missing: RegExp, prepare: (tab: Page) => Promise<() => Promise<unknown>>, check: (opened: Awaited<ReturnType<typeof openFailing>>) => Promise<void>): Promise<void> => {
							const { serve, open, reached } = heldDocuments(new URL(path, origin).pathname, missing)
							await during(serve, async () => {
								const opened = await openFailing(browser, /^$/, () => false)
								await opened.tab.goto(origin + path, { waitUntil: 'commit' })
								await reached(0)
								const act = await prepare(opened.tab)
								if (last === 1) {
									open(0)
									await reached(1)
								}
								await act()
								open(last)
								await opened.tab.evaluate(() => fetch('/').then((response) => response.text()))
								await check(opened)
								await opened.close()
							})
						}
						for (const [path, missing, hydrates] of [
							['/imported', stylesheet, true],
							['/component', /\/assets\/component-.*\.js/, false],
						] as const) {
							await context.test(`${path}: what is typed while the new document ${step} stays`, () =>
								whileLoading(
									`${path}#title`,
									missing,
									async (tab) => {
										if (hydrates) await tab.waitForSelector('html[data-meeko-hydrated]')
										await tab.locator('#field').evaluate((field: HTMLElement) => field.focus())
										return () => tab.keyboard.type('hello')
									},
									async (opened) => {
										assert.equal(await opened.tab.locator('#field').inputValue(), 'hello')
										assert.equal(opened.tab.url(), `${origin}${path}#title`)
										if (hydrates) assert.equal(await opened.color(), unstyled)
									},
								),
							)
						}
						for (const how of ['click', 'script'] as const) {
							await context.test(`a navigation that a ${how} starts while the new document ${step} is the one that stays`, () =>
								whileLoading(
									'/imported',
									stylesheet,
									async (tab) => {
										await tab.waitForSelector('html[data-meeko-hydrated]')
										const { x, y } = (await tab.locator('#to-home').boundingBox())!
										if (how === 'click') return () => tab.mouse.click(x + 2, y + 2)
										// A move of the mouse is not a use of the page: only the navigation is.
										await tab.evaluate(() => addEventListener('mousemove', () => document.querySelector<HTMLElement>('#to-home')!.click(), { once: true }))
										return () => tab.mouse.move(x + 200, y + 200)
									},
									async (opened) => {
										await opened.tab.waitForSelector('#home')
										assert.equal(opened.tab.url(), `${origin}/`)
										assert.deepEqual(opened.errors, [])
										assert.ok(
											opened.reports.every((report) => report.includes('Unable to load the stylesheet')),
											opened.reports.join('\n'),
										)
									},
								),
							)
						}
					}

					await context.test('a document that the browser may keep is not loaded again from its copy', async () => {
						let documents = 0
						const serve: Serve = async (request, next) => {
							const { pathname } = new URL(request.url)
							if (documents < 2 && /\/assets\/component-.*\.js/.test(pathname)) return new Response('missing', { status: 404, headers: { 'cache-control': 'no-store' } })
							const response = await next()
							if (pathname !== '/component') return response
							documents++
							const headers = new Headers(response.headers)
							headers.set('cache-control', 'private, max-age=60')
							return new Response(response.body, { status: response.status, headers })
						}
						await during(serve, async () => {
							// Without `openFailing`: a route of the browser turns its cache off.
							const tab = await browser.newPage()
							await tab.goto(`${origin}/component`)
							await tab.waitForSelector('html[data-meeko-hydrated] #title', { timeout: 15_000 })
							await tab.close()
						})
					})

					await context.test('a client page that someone already used is not loaded again', async () => {
						let used!: () => void
						const use = new Promise<void>((done) => (used = done))
						const opened = await openFailing(browser, /\/assets\/component-client-.*\.js/, () => use.then(() => true))
						const thrown = opened.tab.waitForEvent('console', (message) => message.text().startsWith('reported'))
						await opened.tab.goto(`${origin}/component-client`, { waitUntil: 'commit' })
						await opened.tab.waitForSelector('main', { state: 'attached' })
						await opened.tab.mouse.click(5, 5)
						await opened.tab.waitForFunction(() => performance.getEntriesByType('first-input').length > 0 || (!PerformanceObserver.supportedEntryTypes.includes('first-input') && navigator.userActivation.hasBeenActive))
						used()
						await thrown
						assert.deepEqual(opened.documents, ['GET /component-client'])
						await opened.close()
					})
				} finally {
					await browser.close()
				}
			})
	})
})
