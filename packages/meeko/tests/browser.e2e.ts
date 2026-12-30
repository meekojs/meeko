import type { Server } from 'node:http'
import type { AddressInfo } from 'node:net'

import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { mkdir, writeFile } from 'node:fs/promises'
import { createServer as createHttpServer } from 'node:http'
import { dirname, join, resolve } from 'node:path'
import { after, test as nodeTest } from 'node:test'
import { pathToFileURL } from 'node:url'
import { chromium } from 'playwright-core'
import { createServer, preview } from 'vite'

import type * as framework_server_tsTypes from '../src/framework-server.ts'
import type * as node_tsTypes from '../src/node.ts'
import type { BrowserSession } from '../src/testing/browser-session.ts'

import { createExampleServer } from '../examples/counter/server.ts'
import { prepareFrameworkTypes } from '../src/framework/check-project.ts'
import { generateServerContracts } from '../src/framework/contracts-generate.ts'
import { buildProject } from '../src/framework/project.ts'
import { previewStatic } from '../src/framework/static-adapter.ts'
import { withBrowserSession } from '../src/testing/browser-session.ts'
import { startConformanceOutput } from './conformance/harness.ts'
import { componentIsListFiles } from './helpers/component-is-list.ts'
import { polymorphicButton } from './helpers/polymorphic-button.ts'
import { staticAppConfig, writeStaticApp } from './helpers/static-app.ts'
import { createTempProject, linkRepositoryPackages } from './helpers/temp-project.ts'
import { themeToggleSource } from './helpers/theme-toggle.ts'

let chromiumBrowser: ReturnType<typeof chromium.launch> | undefined

after(async () => {
	const browser = await chromiumBrowser?.catch(() => undefined)
	await browser?.close()
})

function browserTest(name: string, timeout: number, run: (browser: BrowserSession) => Promise<void>): void {
	nodeTest(name, { timeout }, () =>
		withBrowserSession(
			`chromium-${name}`,
			() => {
				return (chromiumBrowser ??= chromium
					.launch({
						...(process.env.MEEKO_CHROME_PATH ? { executablePath: process.env.MEEKO_CHROME_PATH } : { channel: 'chrome' as const }),
						headless: true,
					})
					.catch((error: unknown) => {
						chromiumBrowser = undefined
						throw error
					}))
			},
			run,
			{ timeout },
		),
	)
}

/**
 * Closes the HTTP server of a test. `close()` only resolves once every connection ends, and the pages of the test are
 * still open (their contexts close after it): a socket one of them keeps, such as a request in flight when an assertion
 * fails, held the test until its timeout, with a message that says nothing about what failed.
 */
async function closeServer(server: Server | undefined): Promise<void> {
	if (!server) return
	const closed = new Promise<void>((done, fail) => server.close((error) => (error ? fail(error) : done())))
	server.closeAllConnections()
	await closed
}

async function assertBrowserBehavior(browser: BrowserSession, url: string, development: boolean): Promise<void> {
	const page = await browser.newPage()
	const errors: string[] = []
	page.on('pageerror', (error) => errors.push(error.message))
	page.on('console', (message) => {
		if (message.type() === 'error') errors.push(`${message.text()} @ ${message.location().url}`)
	})
	await page.goto(url)
	if (development) {
		await page.waitForFunction(() => Boolean(window.__MEEKO_DEVTOOLS__))
		const initial = await page.evaluate(() => window.__MEEKO_DEVTOOLS__!.snapshot())
		assert.ok(initial.instances.some((instance) => instance.name === 'Counter'))
		assert.ok(initial.instances.some((instance) => instance.name === 'Parent'))
		assert.ok(initial.instances.every((instance) => instance.status === 'hydrated'))
		await page.locator('[data-meeko-devtools-panel] button[data-action="select"]', { hasText: 'Counter' }).click()
		assert.equal(await page.locator('[data-meeko-devtools-panel] h3', { hasText: 'Señales' }).count(), 1)
	} else {
		assert.equal(await page.evaluate(() => window.__MEEKO_DEVTOOLS__ === undefined), true)
		assert.equal(await page.locator('[data-meeko-devtools-panel]').count(), 0)
	}
	assert.equal(await page.locator("header img[alt='Meeko']").evaluate((image: HTMLImageElement) => image.naturalWidth > 0), true)
	assert.match(await page.locator('#app button').innerText(), /^2 · doble: 4$/)
	await page.locator('#app button').click()
	assert.match(await page.locator('#app button').innerText(), /^3 · doble: 6$/)
	if (development) {
		const updated = await page.evaluate(() => window.__MEEKO_DEVTOOLS__!.snapshot())
		const counter = updated.instances.find((instance) => instance.name === 'Counter')
		assert.ok(counter)
		assert.equal(counter.signals.count, 3)
		assert.equal(updated.protocolVersion, 1)
		const clicked = updated.events.filter((event) => event.kind === 'signal' && event.instanceId === counter.id).at(-1)
		assert.ok(clicked?.write?.kind === 'assignment' && clicked.write.expression === 'count.value++' && clicked.write.file.endsWith('Counter.meeko'))
		assert.ok(clicked.reads?.some((read) => read.kind === 'computed'))
		const panel = page.locator('[data-meeko-devtools-panel]')
		await panel.locator('button[data-action="select"]', { hasText: 'Counter' }).click()
		await panel.locator('textarea[data-action="edit-value"]').fill('7')
		await panel.locator('button[data-action="edit-apply"]').click()
		await page.locator('#app button', { hasText: '7 · doble: 14' }).waitFor()
		assert.match(await panel.locator('.editor-message').innerText(), /Señal count actualizada/)
		assert.deepEqual(await page.evaluate((id) => window.__MEEKO_DEVTOOLS__!.setSignal(id, 'count', 3), counter.id), { ok: true })
		assert.match(await page.locator('#app button').innerText(), /^3 · doble: 6$/)
	}

	await page.locator('#regions button', { hasText: 'Prepend' }).click()
	await page.locator('#regions button', { hasText: 'Reverse' }).click()
	assert.equal(await page.locator('#regions li').count(), 3)
	assert.equal(await page.locator('#hot button').evaluate((button) => getComputedStyle(button).color), 'rgb(29, 78, 216)')
	await page.locator('#hot button').click()
	assert.match(await page.locator('#hot button').innerText(), /^Hot v3 1$/)
	const firstChild = page.locator('#nested section > button').first()
	assert.equal(await firstChild.innerText(), 'Root: 0')
	await firstChild.click()
	assert.equal(await firstChild.innerText(), 'Root: 1')
	await page.locator('#nested button', { hasText: 'Update' }).click()
	assert.equal(await firstChild.innerText(), 'Updated: 1')
	await page.locator('#nested button', { hasText: 'Reverse' }).click()
	assert.equal(await page.locator('#nested li').first().getAttribute('data-id'), 'b')
	await page.locator('#nested button', { hasText: 'Toggle' }).click()
	assert.equal(await page.locator('#nested button', { hasText: 'Conditional' }).count(), 0)
	assert.deepEqual(errors, [])
}

browserTest('Vite en desarrollo hidrata y actualiza componentes en Chrome real', 120_000, async (browser) => {
	const server = await createServer({
		configFile: resolve('examples/vite/vite.config.ts'),
		root: resolve('examples/vite'),
		server: { host: '127.0.0.1', port: 0 },
	})
	try {
		await server.listen()
		const address = server.httpServer?.address() as AddressInfo | null
		if (!address) throw new Error('Vite did not open an HTTP server')
		await assertBrowserBehavior(browser, `http://127.0.0.1:${address.port}/`, true)
	} finally {
		await server.close()
	}
})

browserTest('Vite en producción hidrata y actualiza componentes en Chrome real', 120_000, async (browser) => {
	const server = await preview({
		configFile: resolve('examples/vite/vite.config.ts'),
		root: resolve('examples/vite'),
		preview: { host: '127.0.0.1', port: 0 },
	})
	try {
		const address = server.httpServer.address() as AddressInfo | null
		if (!address) throw new Error('Vite preview did not open an HTTP server')
		await assertBrowserBehavior(browser, `http://127.0.0.1:${address.port}/`, false)
	} finally {
		await new Promise<void>((resolveDone, reject) => server.httpServer.close((error) => (error ? reject(error) : resolveDone())))
	}
})

browserTest('la página SSR hidrata y vuelve a crear estado al navegar', 120_000, async (browser) => {
	const server = createExampleServer()
	await new Promise<void>((resolveReady) => server.listen(0, '127.0.0.1', resolveReady))
	const address = server.address() as AddressInfo
	const url = `http://127.0.0.1:${address.port}/`
	try {
		const response = await fetch(url)
		assert.equal(response.status, 200)
		assert.match(await response.text(), /<!--mt0-->2/)
		const logoResponse = await fetch(`${url}meeko-logo.svg`)
		assert.equal(logoResponse.status, 200)
		assert.match(logoResponse.headers.get('content-type') ?? '', /^image\/svg\+xml/)
		const page = await browser.newPage()
		const errors: string[] = []
		page.on('pageerror', (error) => errors.push(error.message))
		page.on('console', (message) => {
			if (message.type() === 'error') errors.push(`${message.text()} @ ${message.location().url}`)
		})
		await page.goto(url)
		assert.match(await page.locator('#app button').innerText(), /^2 · doble: 4$/)
		await page.locator('#app button').click()
		assert.match(await page.locator('#app button').innerText(), /^3 · doble: 6$/)
		await page.getByRole('link', { name: 'Otro valor' }).click()
		assert.match(await page.locator('#app button').innerText(), /^5 · doble: 10$/)
		await page.goBack()
		await page.locator('#app button', { hasText: '2 · doble: 4' }).waitFor()
		assert.match(await page.locator('#app button').innerText(), /^2 · doble: 4$/)
		assert.deepEqual(errors, [])
	} finally {
		await closeServer(server)
	}
})

browserTest('una página render: stream es interactiva antes del diferido y respeta una CSP estricta', 240_000, async (browser) => {
	// Builds the conformance fixture with the Node adapter, then serves its
	// output in-process with a CSP nonce and no 'unsafe-inline'.
	const built = await startConformanceOutput('node')
	type ServerModule = typeof framework_server_tsTypes
	type NodeModule = typeof node_tsTypes
	const { createServerApp } = (await import(pathToFileURL(resolve('dist/framework-server.js')).href)) as ServerModule
	const { createNodeAssetReader, toNodeListener } = (await import(pathToFileURL(resolve('dist/node.js')).href)) as NodeModule
	const output = (await import(pathToFileURL(join(built.output, 'index.mjs')).href)) as Pick<Parameters<ServerModule['createServerApp']>[0], 'load' | 'manifest'>
	const nonce = randomUUID().replaceAll('-', '')
	const policy = `default-src 'self'; script-src 'self' 'nonce-${nonce}'; style-src 'self' 'nonce-${nonce}'; img-src 'self' data:; connect-src 'self'; object-src 'none'; base-uri 'none'`
	const app = await createServerApp({
		manifest: output.manifest,
		load: output.load,
		production: false,
		assets: createNodeAssetReader({ root: join(built.output, 'client'), assets: output.manifest.assets ?? {} }),
		document: { nonce: () => nonce },
	})
	// The deferred value leaves when the test says so: against a clock, a busy machine would hydrate after it.
	const released = Promise.withResolvers<void>()
	const holdDeferred = (): TransformStream<Uint8Array, Uint8Array> => {
		const decoder = new TextDecoder()
		return new TransformStream({
			async transform(chunk, controller) {
				if (decoder.decode(chunk, { stream: true }).includes('Deferred done')) await released.promise
				controller.enqueue(chunk)
			},
		})
	}
	// Loads the modules of the page, so the timed render starts with its value still pending.
	await (await app.fetch(new Request('http://localhost/stream'))).text()
	const server = createHttpServer(
		toNodeListener(async (request) => {
			const response = await app.fetch(request)
			const headers = new Headers(response.headers)
			headers.set('content-security-policy', policy)
			return new Response(response.body?.pipeThrough(holdDeferred()), { status: response.status, statusText: response.statusText, headers })
		}),
	)
	await new Promise<void>((resolveReady) => server.listen(0, '127.0.0.1', resolveReady))
	const { port } = server.address() as AddressInfo
	try {
		const page = await browser.newPage()
		const errors: string[] = []
		page.on('pageerror', (error) => errors.push(error.message))
		page.on('console', (message) => {
			if (message.type() === 'error') errors.push(`${message.text()} @ ${message.location().url}`)
		})
		await page.addInitScript(() => {
			const violations: string[] = []
			;(window as unknown as { __cspViolations: string[] }).__cspViolations = violations
			document.addEventListener('securitypolicyviolation', (event) => violations.push(`${event.violatedDirective} ${event.blockedURI}`))
		})
		await page.goto(`http://127.0.0.1:${port}/stream?delay=1000`, { waitUntil: 'commit' })
		await page.waitForFunction(() => performance.getEntriesByName('meeko-hydration').length > 0)
		assert.equal(await page.locator('#stream-pending').innerText(), 'Loading slow data')
		await page.locator('#stream-count').click()
		assert.equal(await page.locator('#stream-count').innerText(), 'Count: 1')
		assert.equal(await page.locator('#stream-value').count(), 0, 'the deferred value arrived before the page was interactive')
		released.resolve()
		await page.locator('#stream-value', { hasText: 'Deferred done' }).waitFor()
		assert.equal(await page.locator('#stream-pending').count(), 0)
		// Local state survives the deferred update.
		assert.equal(await page.locator('#stream-count').innerText(), 'Count: 1')
		assert.deepEqual(await page.evaluate(() => (window as unknown as { __cspViolations: string[] }).__cspViolations), [])
		assert.deepEqual(errors, [])
	} finally {
		released.resolve()
		await closeServer(server)
		await app.close()
		await built.stop()
	}
})

browserTest('Chrome real envía las excepciones y los rechazos globales a onError sin duplicados y deja de hacerlo al desmontar', 120_000, async (browser) => {
	const { build } = await import('esbuild')
	const { createFrameworkHandler } = await import('../src/server/runtime/framework-render.ts')
	const { page: fixturePage, routes } = await import('./fixtures/global-errors/page.ts')
	const bundle = await build({
		entryPoints: [resolve('tests/fixtures/global-errors/client.ts')],
		bundle: true,
		format: 'esm',
		platform: 'browser',
		target: 'es2022',
		write: false,
	})
	const script = bundle.outputFiles[0]!.text
	const render = createFrameworkHandler({ routes, loadPage: async () => fixturePage, clientEntry: '/client.js' })
	const server = createHttpServer((request, response) => {
		if (request.url === '/client.js') {
			response.writeHead(200, { 'content-type': 'text/javascript; charset=utf-8' })
			response.end(script)
			return
		}
		void render(new Request(`http://127.0.0.1${request.url ?? '/'}`, { headers: { accept: 'text/html' } })).then(async (page) => {
			response.writeHead(page.status, Object.fromEntries(page.headers))
			response.end(await page.text())
		})
	})
	await new Promise<void>((resolveReady) => server.listen(0, '127.0.0.1', resolveReady))
	const { port } = server.address() as AddressInfo
	try {
		const page = await browser.newPage()
		const consoleErrors: string[] = []
		page.on('console', (message) => {
			if (message.type() === 'error') consoleErrors.push(message.text())
		})
		await page.goto(`http://127.0.0.1:${port}/`, { waitUntil: 'domcontentloaded' })
		type Report = { message: string; source: string }
		type FixtureWindow = Window & { __ready?: boolean; __repeatFinished?: boolean; __reports: Report[] }
		await page.waitForFunction(() => (window as unknown as FixtureWindow).__ready === true)
		const reports = () => page.evaluate(() => (window as unknown as FixtureWindow).__reports)
		await page.locator('#timer').click()
		await page.waitForFunction(() => (window as unknown as FixtureWindow).__reports.length === 1)
		await page.locator('#reject').click()
		await page.waitForFunction(() => (window as unknown as FixtureWindow).__reports.length === 2)
		assert.deepEqual(await reports(), [
			{ message: 'timer failure', source: 'uncaught' },
			{ message: 'rejected failure', source: 'rejection' },
		])
		// Both were prevented: Chrome does not log them a second time.
		assert.ok(!consoleErrors.some((text) => /timer failure|rejected failure/.test(text)), consoleErrors.join('\n'))
		// The same error thrown again by the app is not reported twice.
		await page.locator('#reported').click()
		await page.waitForFunction(() => (window as unknown as FixtureWindow).__repeatFinished === true)
		assert.equal((await reports()).length, 2)
		// After dispose the browser's own report is back and onError hears nothing.
		await Promise.all([
			page.waitForEvent('pageerror', { predicate: (error) => error.message === 'after dispose' }),
			page.locator('#dispose').click(),
		])
		assert.equal((await reports()).length, 2)
	} finally {
		await closeServer(server)
	}
})

browserTest('el 404.html del adaptador static hidrata en cualquier URL y navega en el cliente bajo su CSP', 240_000, async (browser) => {
	const project = await createTempProject('static-e2e')
	let server: Server | undefined
	try {
		await writeStaticApp(project.root, staticAppConfig)
		await buildProject(project.root)
		const previous = { port: process.env.MEEKO_PORT, host: process.env.MEEKO_HOST }
		process.env.MEEKO_PORT = '0'
		process.env.MEEKO_HOST = '127.0.0.1'
		try {
			server = await previewStatic(project.root)
		} finally {
			if (previous.port === undefined) delete process.env.MEEKO_PORT
			else process.env.MEEKO_PORT = previous.port
			if (previous.host === undefined) delete process.env.MEEKO_HOST
			else process.env.MEEKO_HOST = previous.host
		}
		const origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
		const page = await browser.newPage()
		const errors: string[] = []
		const documents: string[] = []
		const payloads: string[] = []
		page.on('pageerror', (error) => errors.push(error.message))
		page.on('console', (message) => {
			// The browser logs the 404 status of the document and of the missing payload file.
			if (message.type() === 'error' && !message.text().includes('404 (Not Found)')) errors.push(`${message.text()} @ ${message.location().url}`)
		})
		page.on('request', (request) => {
			if (request.resourceType() === 'document') documents.push(new URL(request.url()).pathname)
			if (request.url().endsWith('index.meeko.json')) payloads.push(new URL(request.url()).pathname)
		})
		await page.addInitScript(() => {
			const violations: string[] = []
			;(window as unknown as { __cspViolations: string[] }).__cspViolations = violations
			document.addEventListener('securitypolicyviolation', (event) => violations.push(`${event.violatedDirective} ${event.blockedURI}`))
		})
		// /docs/zz matches the dynamic route /docs/[slug], but only a and b were prerendered.
		const response = await page.goto(`${origin}/docs/zz`)
		assert.equal(response?.status(), 404)
		await page.waitForFunction(() => performance.getEntriesByName('meeko-hydration').length > 0)
		assert.equal(await page.locator('#error').innerText(), '404')
		assert.equal(await page.evaluate(() => (window as unknown as { boot?: number }).boot), 1, 'the inline script allowed by its hash ran')
		await page.evaluate(() => {
			;(window as unknown as { marker: number }).marker = 1
		})
		await page.locator('#error-a').click()
		await page.locator('#doc', { hasText: 'a' }).waitFor()
		assert.equal(new URL(page.url()).pathname, '/docs/a')
		assert.equal(await page.title(), 'Doc a · Test')
		assert.equal(await page.locator('link[rel="canonical"]').getAttribute('href'), 'https://example.com/docs/a')
		await page.locator('#to-b').click()
		await page.locator('#doc', { hasText: 'b' }).waitFor()
		assert.equal(await page.locator('link[rel="canonical"]').getAttribute('href'), 'https://example.com/docs/b')
		await page.locator('#to-home').click()
		await page.locator('#home').waitFor()
		// A route URL that was not prerendered shows the error page in the client too.
		await page.locator('#to-missing').click()
		await page.locator('#error').waitFor()
		assert.equal(await page.locator('link[rel="canonical"]').count(), 0)
		assert.equal(await page.evaluate(() => (window as unknown as { marker?: number }).marker), 1, 'every navigation stayed in the client')
		// History navigation reads the payload files too.
		await page.goBack()
		await page.locator('#home').waitFor()
		assert.equal(await page.evaluate(() => (window as unknown as { marker?: number }).marker), 1)
		assert.deepEqual(documents, ['/docs/zz'])
		assert.deepEqual(payloads, ['/docs/a/index.meeko.json', '/docs/b/index.meeko.json', '/index.meeko.json', '/docs/zz/index.meeko.json', '/index.meeko.json'])
		assert.deepEqual(await page.evaluate(() => (window as unknown as { __cspViolations: string[] }).__cspViolations), [])
		assert.deepEqual(errors, [])
	} finally {
		await closeServer(server)
		await project.remove()
	}
})

/** What `<html>` showed in the first frame and every later change of its theme. */
type ThemeProbe = { first?: { theme: string | null; moon: string; scheme: string; lightDark: string }; changes: string[] }

/** Records, from the start of each document, what `<html>` shows before the first paint and every later theme change. */
const themeProbe = (): void => {
	const probe: { first?: unknown; changes: string[] } = { changes: [] }
	;(window as unknown as { __theme: unknown }).__theme = probe
	new MutationObserver((records) => {
		for (const record of records) {
			const value = (record.target as Element).getAttribute('data-theme')
			if (record.attributeName === 'data-theme' && record.oldValue !== value) probe.changes.push(`${record.oldValue}→${value}${document.body ? '' : ' (before <body>)'}`)
		}
	}).observe(document, { subtree: true, attributes: true, attributeOldValue: true, attributeFilter: ['data-theme'] })
	// The first frame: rendering waits for <head>, so this is what the first paint shows.
	requestAnimationFrame(() => {
		const moon = document.querySelector('.moon')
		const lightDark = document.querySelector('.light-dark')
		probe.first = {
			theme: document.documentElement.getAttribute('data-theme'),
			moon: moon ? getComputedStyle(moon).display : 'missing',
			scheme: getComputedStyle(document.documentElement).colorScheme,
			lightDark: lightDark ? getComputedStyle(lightDark).color : 'missing',
		}
	})
	const violations: string[] = []
	;(window as unknown as { __cspViolations: string[] }).__cspViolations = violations
	document.addEventListener('securitypolicyviolation', (event) => violations.push(`${event.violatedDirective} ${event.blockedURI}`))
}

/** A theme toggle with both icons (the CSS shows one) and a text that `useTheme()` renders. */
const themeToggle = `<script lang="ts">
const { resolved, set } = useTheme();
</script>
<template><span class="light-dark">tema</span><button id="toggle" type="button" aria-label="Tema oscuro" bind:aria-pressed="String(resolved.value === 'dark')" on:click="() => set(resolved.value === 'dark' ? 'light' : 'dark')"><span class="sun">sol</span><span class="moon">luna</span></button><p id="resolved">{resolved.value}</p></template>
`

browserTest('el tema llega en el primer byte con la cookie y sin parpadeo en modo sistema, bajo una CSP estricta con nonce', 240_000, async (browser) => {
	const project = await createTempProject('theme-e2e')
	const root = project.root
	type ServerModule = typeof framework_server_tsTypes
	type NodeModule = typeof node_tsTypes
	let server: Server | undefined
	let app: Awaited<ReturnType<ServerModule['createServerApp']>> | undefined
	try {
		const files: Record<string, string> = {
			'package.json': '{"name":"theme-app","private":true,"type":"module"}\n',
			'meeko.config.mjs': 'export default { theme: true };\n',
			'app/styles/main.css': '.moon { display: none }\n:root[data-theme="dark"] .sun { display: none }\n:root[data-theme="dark"] .moon { display: inline }\n.light-dark { color: light-dark(rgb(17, 17, 17), rgb(238, 238, 238)); transition: color 10s linear }\n',
			'app/pages/index.meeko': themeToggle,
		}
		for (const [file, contents] of Object.entries(files)) {
			await mkdir(dirname(join(root, file)), { recursive: true })
			await writeFile(join(root, file), contents)
		}
		await linkRepositoryPackages(root, ['@meekojs/meeko', 'vite'])
		const built = await buildProject(root)
		const { createServerApp } = (await import(pathToFileURL(resolve('dist/framework-server.js')).href)) as ServerModule
		const { createNodeAssetReader, toNodeListener } = (await import(pathToFileURL(resolve('dist/node.js')).href)) as NodeModule
		const output = (await import(pathToFileURL(join(built.output, 'index.mjs')).href)) as Pick<Parameters<ServerModule['createServerApp']>[0], 'load' | 'manifest'>
		const nonce = randomUUID().replaceAll('-', '')
		// No 'unsafe-inline' anywhere: the theme script runs by its nonce and color-scheme goes through CSSOM.
		const policy = `default-src 'self'; script-src 'self' 'nonce-${nonce}'; style-src 'self' 'nonce-${nonce}'; img-src 'self' data:; connect-src 'self'; object-src 'none'; base-uri 'none'`
		app = await createServerApp({
			manifest: output.manifest,
			load: output.load,
			production: false,
			assets: createNodeAssetReader({ root: join(built.output, 'client'), assets: output.manifest.assets ?? {} }),
			document: { nonce: () => nonce },
		})
		const running = app
		const documents: Array<{ hint: string | null; html: string; criticalCh: string | null }> = []
		server = createHttpServer(
			toNodeListener(async (request) => {
				const response = await running.fetch(request)
				const headers = new Headers(response.headers)
				headers.set('content-security-policy', policy)
				if (!headers.get('content-type')?.startsWith('text/html')) return new Response(response.body, { status: response.status, headers })
				const html = await response.text()
				documents.push({ hint: request.headers.get('sec-ch-prefers-color-scheme'), html, criticalCh: headers.get('critical-ch') })
				return new Response(html, { status: response.status, headers })
			}),
		)
		await new Promise<void>((ready) => server!.listen(0, '127.0.0.1', ready))
		const origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
		const open = async (options: { colorScheme: 'light' | 'dark'; cookie?: string }) => {
			const context = await browser!.newContext({ colorScheme: options.colorScheme })
			if (options.cookie) await context.addCookies([{ name: 'meeko-theme', value: options.cookie, url: origin }])
			await context.addInitScript(themeProbe)
			const page = await context.newPage()
			const errors: string[] = []
			page.on('pageerror', (error) => errors.push(error.message))
			page.on('console', (message) => {
				if (message.type() === 'error') errors.push(message.text())
			})
			await page.goto(`${origin}/`)
			await page.waitForFunction(() => performance.getEntriesByName('meeko-hydration').length > 0)
			await page.waitForFunction(() => (window as unknown as { __theme: ThemeProbe }).__theme.first !== undefined)
			const probe = () => page.evaluate(() => (window as unknown as { __theme: ThemeProbe }).__theme)
			return { context, page, errors, probe }
		}

		// 1. A dark cookie on a light system: the first HTML already has the theme and the icon.
		documents.length = 0
		const cookie = await open({ colorScheme: 'light', cookie: 'dark' })
		const first = documents.at(-1)!
		assert.match(first.html, /<html data-theme="dark" data-theme-choice="dark">/)
		assert.match(first.html, /<p id="resolved"(?: data-meeko="\d+")?>(?:<!--[^>]*-->)?dark/)
		assert.match(first.html, /aria-pressed="true"/)
		assert.deepEqual((await cookie.probe()).first, { theme: 'dark', moon: 'inline', scheme: 'dark', lightDark: 'rgb(238, 238, 238)' })
		assert.equal(await cookie.page.locator('#resolved').innerText(), 'dark')
		// Hydration changed nothing.
		assert.deepEqual((await cookie.probe()).changes, [])
		// A change applies at once, and the next document comes from the server with it.
		const changed = await cookie.page.evaluate(() => {
			;(document.querySelector('#toggle') as HTMLButtonElement).click()
			const probe = document.querySelector('.light-dark')!
			return {
				theme: document.documentElement.getAttribute('data-theme'),
				suppressed: document.documentElement.hasAttribute('data-meeko-theme-changing'),
				color: getComputedStyle(probe).color,
				animations: probe.getAnimations().length,
			}
		})
		assert.deepEqual(changed, { theme: 'light', suppressed: true, color: 'rgb(17, 17, 17)', animations: 0 })
		await cookie.page.waitForFunction(() => !document.documentElement.hasAttribute('data-meeko-theme-changing'))
		assert.equal(await cookie.page.locator('.light-dark').evaluate((element) => getComputedStyle(element).transitionDuration), '10s')
		assert.equal(await cookie.page.locator('#resolved').innerText(), 'light')
		assert.equal((await cookie.context.cookies(origin)).find((entry) => entry.name === 'meeko-theme')?.value, 'light')
		await cookie.page.reload()
		await cookie.page.waitForFunction(() => performance.getEntriesByName('meeko-hydration').length > 0)
		assert.match(documents.at(-1)!.html, /<html data-theme="light" data-theme-choice="light">/)
		assert.deepEqual((await cookie.probe()).first, { theme: 'light', moon: 'none', scheme: 'light', lightDark: 'rgb(17, 17, 17)' })
		assert.deepEqual((await cookie.probe()).changes, [])
		assert.deepEqual(await cookie.page.evaluate(() => (window as unknown as { __cspViolations: string[] }).__cspViolations), [])
		assert.deepEqual(cookie.errors, [])
		await cookie.context.close()

		// 2. No cookie and a dark system: dark before the first paint, by the client hint or the script.
		documents.length = 0
		const system = await open({ colorScheme: 'dark' })
		assert.deepEqual((await system.probe()).first, { theme: 'dark', moon: 'inline', scheme: 'dark', lightDark: 'rgb(238, 238, 238)' })
		const served = documents.at(-1)!
		assert.equal(served.criticalCh, 'Sec-CH-Prefers-Color-Scheme')
		// When Chromium sends the hint, the server resolves the theme with it. Under CDP emulation the
		// hint can still say light on the first navigation while matchMedia already says dark (seen on
		// the Windows CI runner): the server then writes light and the script corrects it before the
		// first paint, which the probe above already checked.
		if (served.hint !== null) assert.match(served.html, new RegExp(`<html data-theme="${served.hint.includes('dark') ? 'dark' : 'light'}">`))
		else assert.match(served.html, /<html><head>/)
		assert.equal(await system.page.locator('#resolved').innerText(), 'dark')
		// Whatever the server knew, the theme of <html> never changed after it was first set.
		const changes = (await system.probe()).changes
		// The script set it before <body> existed, so nothing was painted with another theme.
		// From nothing, or from the light the server wrote with a stale hint: always before <body>.
		assert.ok(
			changes.every((change) => /^(?:null|light)→dark \(before <body>\)$/.test(change)),
			JSON.stringify(changes),
		)
		// "system" follows the operating system while the page is open.
		await system.page.emulateMedia({ colorScheme: 'light' })
		await system.page.waitForFunction(() => document.documentElement.getAttribute('data-theme') === 'light')
		await system.page.waitForFunction(() => !document.documentElement.hasAttribute('data-meeko-theme-changing'))
		assert.equal(await system.page.locator('#resolved').innerText(), 'light')
		assert.equal(await system.page.locator('.light-dark').evaluate((element) => getComputedStyle(element).color), 'rgb(17, 17, 17)')
		assert.equal(await system.page.locator('.light-dark').evaluate((element) => element.getAnimations().length), 0)
		assert.deepEqual(await system.page.evaluate(() => (window as unknown as { __cspViolations: string[] }).__cspViolations), [])
		assert.deepEqual(system.errors, [])
		console.log(`[theme e2e] hints of the documents in system mode: ${JSON.stringify(documents.map((entry) => entry.hint))}`)
		await system.context.close()
	} finally {
		await closeServer(server)
		await app?.close()
		await project.remove()
	}
})

browserTest('una página estática aplica el tema guardado antes del primer pintado con el script permitido por su hash', 240_000, async (browser) => {
	const project = await createTempProject('theme-static-e2e')
	let server: Server | undefined
	try {
		await writeStaticApp(project.root, staticAppConfig.replace('sitemap: true,', 'sitemap: true,\n  theme: true,'))
		await mkdir(join(project.root, 'app', 'styles'), { recursive: true })
		await writeFile(join(project.root, 'app', 'styles', 'main.css'), '.moon { display: none }\n:root[data-theme="dark"] .moon { display: inline }\n')
		await writeFile(join(project.root, 'app', 'pages', 'index.meeko'), themeToggle.replace('<template>', '<template><p id="home">Inicio</p>'))
		await buildProject(project.root)
		const previous = { port: process.env.MEEKO_PORT, host: process.env.MEEKO_HOST }
		process.env.MEEKO_PORT = '0'
		process.env.MEEKO_HOST = '127.0.0.1'
		try {
			server = await previewStatic(project.root)
		} finally {
			if (previous.port === undefined) delete process.env.MEEKO_PORT
			else process.env.MEEKO_PORT = previous.port
			if (previous.host === undefined) delete process.env.MEEKO_HOST
			else process.env.MEEKO_HOST = previous.host
		}
		const origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
		for (const setup of [{ cookie: 'dark' }, { stored: 'dark' }]) {
			const context = await browser.newContext({ colorScheme: 'light' })
			if (setup.cookie) await context.addCookies([{ name: 'meeko-theme', value: setup.cookie, url: origin }])
			if (setup.stored)
				await context.addInitScript((value) => {
					if (!localStorage.getItem('meeko-theme')) localStorage.setItem('meeko-theme', value)
				}, setup.stored)
			await context.addInitScript(themeProbe)
			const page = await context.newPage()
			const errors: string[] = []
			page.on('pageerror', (error) => errors.push(error.message))
			page.on('console', (message) => {
				if (message.type() === 'error') errors.push(message.text())
			})
			const response = await page.goto(`${origin}/`)
			// The prerendered file is the same for everyone: no theme on <html>.
			assert.match(await response!.text(), /^<!doctype html><html lang="es"><head>/)
			await page.waitForFunction(() => performance.getEntriesByName('meeko-hydration').length > 0)
			await page.waitForFunction(() => (window as unknown as { __theme: ThemeProbe }).__theme.first !== undefined)
			const probe = await page.evaluate(() => (window as unknown as { __theme: ThemeProbe }).__theme)
			assert.ok(probe.first, JSON.stringify(setup))
			const { theme, moon, scheme } = probe.first
			assert.deepEqual({ theme, moon, scheme }, { theme: 'dark', moon: 'inline', scheme: 'dark' }, JSON.stringify(setup))
			// Only the inline script set the theme, before <body> existed: nothing was painted light.
			assert.deepEqual(probe.changes, ['null→dark (before <body>)'])
			// The component rendered the prerendered default and switched once hydration ended.
			assert.equal(await page.locator('#resolved').innerText(), 'dark')
			assert.deepEqual(await page.evaluate(() => (window as unknown as { __cspViolations: string[] }).__cspViolations), [])
			assert.deepEqual(errors, [])
			// A choice that only localStorage kept goes back to the cookie.
			assert.equal((await context.cookies(origin)).find((entry) => entry.name === 'meeko-theme')?.value, 'dark')
			await context.close()
		}
	} finally {
		await closeServer(server)
		await project.remove()
	}
})

/** What the theme toggle showed in the first frame, and every later change inside it. */
type ToggleProbe = { first?: { choice: string | null; theme: string | null; icons: string[]; count: number }; changes: string[] }

/** Records, from the start of each document, the icons that the CSS shows and any DOM change of the toggle. */
const toggleProbe = (): void => {
	// No named function inside: the test runner would wrap it with a helper that the page lacks.
	const probe: ToggleProbe = { changes: [] }
	Object.assign(window, { __toggle: probe })
	// From the end of parsing ("interactive", before the module scripts run): what hydration changes.
	document.addEventListener('readystatechange', () => {
		if (document.readyState !== 'interactive') return
		new MutationObserver((records) => {
			for (const record of records) {
				const target = record.target.nodeType === Node.ELEMENT_NODE ? (record.target as Element) : record.target.parentElement
				if (target?.closest('form.toggle')) probe.changes.push(record.type === 'attributes' ? `${(record.target as Element).localName}@${record.attributeName}` : record.type)
			}
		}).observe(document, { subtree: true, childList: true, characterData: true, attributes: true })
	})
	// The first frame: rendering waits for <head>, so this is what the first paint shows.
	requestAnimationFrame(() => {
		probe.first = {
			choice: document.documentElement.getAttribute('data-theme-choice'),
			theme: document.documentElement.getAttribute('data-theme'),
			icons: [...document.querySelectorAll('[data-meeko-theme-icon]')].filter((icon) => getComputedStyle(icon).display !== 'none').map((icon) => icon.getAttribute('data-meeko-theme-icon')!),
			count: document.querySelectorAll('[data-meeko-theme-icon]').length,
		}
	})
	const violations: string[] = []
	Object.assign(window, { __cspViolations: violations })
	document.addEventListener('securitypolicyviolation', (event) => violations.push(`${event.violatedDirective} ${event.blockedURI}`))
}

browserTest('a toggle on useThemeToggle() shows the right icon in the first frame, cycles with JavaScript and posts without it, under a strict CSP', 240_000, async (browser) => {
	const project = await createTempProject('theme-toggle-e2e')
	const root = project.root
	type ServerModule = typeof framework_server_tsTypes
	type NodeModule = typeof node_tsTypes
	let server: Server | undefined
	let app: Awaited<ReturnType<ServerModule['createServerApp']>> | undefined
	try {
		const files: Record<string, string> = {
			'package.json': '{"name":"theme-toggle-app","private":true,"type":"module"}\n',
			'meeko.config.mjs': 'export default { theme: true };\n',
			'app/pages/index.meeko': themeToggleSource,
		}
		for (const [file, contents] of Object.entries(files)) {
			await mkdir(dirname(join(root, file)), { recursive: true })
			await writeFile(join(root, file), contents)
		}
		await linkRepositoryPackages(root, ['@meekojs/meeko', 'vite'])
		const built = await buildProject(root)
		const { createServerApp } = (await import(pathToFileURL(resolve('dist/framework-server.js')).href)) as ServerModule
		const { createNodeAssetReader, toNodeListener } = (await import(pathToFileURL(resolve('dist/node.js')).href)) as NodeModule
		const output = (await import(pathToFileURL(join(built.output, 'index.mjs')).href)) as Pick<Parameters<ServerModule['createServerApp']>[0], 'load' | 'manifest'>
		const nonce = randomUUID().replaceAll('-', '')
		// No 'unsafe-inline': the theme script and the style of the icons run by their nonce.
		const policy = `default-src 'self'; script-src 'self' 'nonce-${nonce}'; style-src 'self' 'nonce-${nonce}'; img-src 'self' data:; connect-src 'self'; form-action 'self'; object-src 'none'; base-uri 'none'`
		app = await createServerApp({
			manifest: output.manifest,
			load: output.load,
			production: false,
			assets: createNodeAssetReader({ root: join(built.output, 'client'), assets: output.manifest.assets ?? {} }),
			document: { nonce: () => nonce },
		})
		const running = app
		const posts: Array<{ status: number; location: string | null; cookie: string | null }> = []
		server = createHttpServer(
			toNodeListener(async (request) => {
				const response = await running.fetch(request)
				const headers = new Headers(response.headers)
				headers.set('content-security-policy', policy)
				if (request.method === 'POST') posts.push({ status: response.status, location: headers.get('location'), cookie: headers.get('set-cookie') })
				return new Response(response.body, { status: response.status, headers })
			}),
		)
		await new Promise<void>((ready) => server!.listen(0, '127.0.0.1', ready))
		const origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`

		// 1. "system" without a cookie on a dark system: the first frame already shows the system icon and the dark theme.
		const context = await browser.newContext({ colorScheme: 'dark' })
		await context.addInitScript(toggleProbe)
		const page = await context.newPage()
		const errors: string[] = []
		page.on('pageerror', (error) => errors.push(error.message))
		page.on('console', (message) => {
			if (message.type() === 'error') errors.push(message.text())
		})
		await page.goto(`${origin}/`)
		await page.waitForFunction(() => performance.getEntriesByName('meeko-hydration').length > 0)
		await page.waitForFunction(() => (window as unknown as { __toggle: ToggleProbe }).__toggle.first !== undefined)
		const probe = () => page.evaluate(() => (window as unknown as { __toggle: ToggleProbe }).__toggle)
		const visible = () => page.evaluate(() => [...document.querySelectorAll('[data-meeko-theme-icon]')].filter((icon) => getComputedStyle(icon).display !== 'none').map((icon) => icon.getAttribute('data-meeko-theme-icon')!))
		assert.deepEqual((await probe()).first, { choice: 'system', theme: 'dark', icons: ['system'], count: 3 })
		// Hydration changed nothing visible: the same icon, no node of the toggle replaced.
		assert.deepEqual(await visible(), ['system'])
		assert.ok(
			(await probe()).changes.every((change) => /@(?:aria-label|value)$/.test(change)),
			JSON.stringify((await probe()).changes),
		)
		assert.equal(await page.locator('.toggle button').getAttribute('aria-label'), 'Tema: system')

		// 2. The cycle: light, dark, system, at once and without a navigation.
		const before = page.url()
		for (const [choice, theme] of [
			['light', 'light'],
			['dark', 'dark'],
			['system', 'dark'],
		] as const) {
			await page.locator('.toggle button').click()
			await page.waitForFunction((expected) => document.documentElement.getAttribute('data-theme-choice') === expected, choice)
			assert.equal(await page.evaluate(() => document.documentElement.getAttribute('data-theme')), theme)
			assert.deepEqual(await visible(), [choice])
		}
		assert.equal(page.url(), before)
		assert.equal(posts.length, 0, 'with JavaScript the form never posts')
		assert.equal((await context.cookies(origin)).find((entry) => entry.name === 'meeko-theme')?.value, 'system')
		assert.deepEqual(await page.evaluate(() => (window as unknown as { __cspViolations: string[] }).__cspViolations), [])
		assert.deepEqual(errors, [])
		await context.close()

		// 3. Without JavaScript the button is a form: POST, 303 back to the page, and the server renders the new theme.
		const plain = await browser.newContext({ colorScheme: 'dark', javaScriptEnabled: false })
		const noScript = await plain.newPage()
		const consoleErrors: string[] = []
		noScript.on('console', (message) => {
			if (message.type() === 'error') consoleErrors.push(message.text())
		})
		await noScript.goto(`${origin}/`)
		const shown = async (): Promise<string[]> => {
			const icons: string[] = []
			for (const name of ['light', 'dark', 'system']) if (await noScript.locator(`[data-meeko-theme-icon="${name}"]`).isVisible()) icons.push(name)
			return icons
		}
		// Without a cookie and without the script, the CSS shows the default choice.
		assert.equal(await noScript.locator('html').getAttribute('data-theme-choice'), null)
		assert.deepEqual(await shown(), ['system'])
		/** Clicks the button and waits for the document that the redirect brings. */
		const submit = async (): Promise<void> => {
			await Promise.all([noScript.waitForEvent('framenavigated'), noScript.locator('.toggle button').click()])
			await noScript.waitForLoadState('load')
		}
		await submit()
		assert.equal(noScript.url(), `${origin}/`)
		assert.deepEqual(posts.at(-1), { status: 303, location: '/', cookie: 'meeko-theme=light; Path=/; Max-Age=31536000; SameSite=Lax' })
		assert.equal(await noScript.locator('html').getAttribute('data-theme-choice'), 'light')
		assert.equal(await noScript.locator('html').getAttribute('data-theme'), 'light')
		assert.deepEqual(await shown(), ['light'])
		await submit()
		assert.equal(await noScript.locator('html').getAttribute('data-theme-choice'), 'dark')
		assert.deepEqual(await shown(), ['dark'])
		assert.deepEqual(
			consoleErrors.filter((message) => /Content Security Policy/i.test(message)),
			[],
		)
		await plain.close()
	} finally {
		await closeServer(server)
		await app?.close()
		await project.remove()
	}
})

const signupSchemas = `export interface SignupInput { email: string; password: string; confirm: string }
export interface SignupResult { email: string }
type Issue = { message: string; path: { key: string }[] };
type Validation<T> = { value: T; issues?: undefined } | { issues: Issue[] };

/** As Valibot would write it, with v.forward(v.partialCheck(...), ["confirm"]) for the confirmation. */
export const signupInput = {
  "~standard": {
    version: 1 as const,
    vendor: "e2e",
    types: undefined as { input: SignupInput; output: SignupInput } | undefined,
    validate(value: unknown): Validation<SignupInput> {
      const input = value as SignupInput;
      const issues: Issue[] = [];
      if (!input.email.includes("@")) issues.push({ message: "Escribe un correo válido.", path: [{ key: "email" }] });
      if (input.password.length < 10) issues.push({ message: "Usa al menos 10 caracteres.", path: [{ key: "password" }] });
      if (input.password !== input.confirm) issues.push({ message: "Las contraseñas no coinciden.", path: [{ key: "confirm" }] });
      return issues.length ? { issues } : { value: input };
    },
  },
};

export const signupResult = {
  "~standard": {
    version: 1 as const,
    vendor: "e2e",
    types: undefined as { input: SignupResult; output: SignupResult } | undefined,
    validate(value: unknown): Validation<SignupResult> { return { value: value as SignupResult }; },
  },
};
`

const signupRoute = `import { ApiError, defineApiRoute } from "@meekojs/meeko/server";
import { signupInput, signupResult } from "../../shared/schemas/signup.js";

export default defineApiRoute({
  body: signupInput,
  response: signupResult,
  status: 201,
  handler: ({ body }) => {
    if (body.email === "ada@example.com") {
      throw new ApiError("EMAIL_TAKEN", 409, { message: "duplicate key users_email", issues: [{ path: "email", message: "Ese correo ya tiene una cuenta." }] });
    }
    return { email: body.email };
  },
});
`

const signupField = `<script lang="ts">
import type { FormField } from "@meekojs/meeko/framework";
const props = defineProps<{ field: FormField<string>; label: string }>();
</script>
<template>
  <div class="field">
    <label bind:for="props.field.id">{props.label}</label>
    <input type="text" bind:id="props.field.id" bind:name="props.field.name" model="props.field.value"
      bind:aria-invalid="props.field.invalid.value ? 'true' : null" bind:aria-describedby="props.field.describedBy.value ?? null">
    <p class="error" if="props.field.error.value" bind:id="props.field.errorId">{props.field.error.value}</p>
  </div>
</template>
`

const signupPage = `<script lang="ts">
import { signupInput } from "../../shared/schemas/signup.js";
const form = useForm({
  schema: signupInput,
  initial: { email: "", password: "", confirm: "" },
  submit: (values) => api.signup.post({ body: values }),
  focusInvalid: true,
  errorMessage: (failure) => isClientError(failure) ? failure.code : "network",
});
const created = signal("");
async function send(event: SubmitEvent): Promise<void> {
  const outcome = await form.trySubmit(event);
  if (outcome.ok) created.value = outcome.result.email;
}
</script>
<template>
  <form on:submit="send" novalidate>
    <AppField bind:field="form.field('email')" label="Correo" />
    <AppField bind:field="form.field('password')" label="Contraseña" />
    <AppField bind:field="form.field('confirm')" label="Repite la contraseña" />
    <p id="form-error">{form.error.value ?? ""}</p>
    <button id="send">Crear cuenta</button>
    <p id="created">{created.value}</p>
  </form>
</template>
`

browserTest('useForm en Chrome real: revalida la confirmación, lleva el 409 con issues al campo y enfoca el primer inválido', 240_000, async (browser) => {
	const project = await createTempProject('form-e2e')
	const root = project.root
	type ServerModule = typeof framework_server_tsTypes
	type NodeModule = typeof node_tsTypes
	let server: Server | undefined
	let app: Awaited<ReturnType<ServerModule['createServerApp']>> | undefined
	try {
		const files: Record<string, string> = {
			'package.json': '{"name":"form-app","private":true,"type":"module"}\n',
			'meeko.config.mjs': 'export default { document: { idPrefix: "signup" } };\n',
			'shared/schemas/signup.ts': signupSchemas,
			'server/api/signup.post.ts': signupRoute,
			'app/components/AppField.meeko': signupField,
			'app/pages/index.meeko': signupPage,
		}
		for (const [file, contents] of Object.entries(files)) {
			await mkdir(dirname(join(root, file)), { recursive: true })
			await writeFile(join(root, file), contents)
		}
		await linkRepositoryPackages(root, ['@meekojs/meeko', 'vite'])
		// The api.* client of the page, as `meeko routes` and `meeko dev` generate it.
		await generateServerContracts(root)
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
		const page = await browser.newPage()
		const errors: string[] = []
		page.on('pageerror', (error) => errors.push(error.message))
		page.on('console', (message) => {
			if (message.type() === 'error' && !/409 \(Conflict\)/.test(message.text())) errors.push(message.text())
		})
		await page.goto(`${origin}/`)
		await page.waitForFunction(() => performance.getEntriesByName('meeko-hydration').length > 0)

		const input = (name: string) => page.locator(`input[name="${name}"]`)
		const message = (name: string) => page.locator('.field', { has: input(name) }).locator('.error')
		const focused = () => page.evaluate(() => document.activeElement?.getAttribute('name') ?? null)

		// The IDs of form.field link label, control and message, with the prefix of meeko.config.
		const emailId = await input('email').getAttribute('id')
		assert.match(emailId ?? '', /^signup-[A-Za-z0-9_-]+-email$/)
		assert.equal(await page.locator('label', { hasText: 'Correo' }).getAttribute('for'), emailId)

		// 1. The schema fails in two fields: the focus goes to the first one, once the messages are painted.
		await input('email').fill('ada@example.com')
		await input('password').fill('corta1')
		await input('confirm').fill('contrasena123')
		await page.locator('#send').click()
		await message('confirm').waitFor()
		assert.equal(await message('password').innerText(), 'Usa al menos 10 caracteres.')
		assert.equal(await message('confirm').innerText(), 'Las contraseñas no coinciden.')
		await page.waitForFunction(() => document.activeElement?.getAttribute('name') === 'password')
		assert.equal(await input('password').getAttribute('aria-invalid'), 'true')
		assert.equal(await input('confirm').getAttribute('aria-describedby'), await message('confirm').getAttribute('id'))

		// 2. Fixing the password also clears the confirmation that depended on it.
		await input('password').fill('contrasena123')
		assert.equal(await page.locator('.error').count(), 0)
		assert.equal(await input('confirm').getAttribute('aria-invalid'), null)

		// 3. The server's 409 carries issues: the message lands on the email field, which takes the focus.
		await page.locator('#send').click()
		await message('email').waitFor()
		assert.equal(await message('email').innerText(), 'Ese correo ya tiene una cuenta.')
		assert.equal(await page.locator('#form-error').innerText(), '')
		await page.waitForFunction(() => document.activeElement?.getAttribute('name') === 'email')
		assert.equal(await focused(), 'email')
		assert.equal(await input('email').getAttribute('aria-describedby'), await message('email').getAttribute('id'))

		// 4. Changing the email drops the server's message; the next submission succeeds.
		await input('email').fill('grace@example.com')
		assert.equal(await message('email').count(), 0)
		await page.locator('#send').click()
		await page.locator('#created', { hasText: 'grace@example.com' }).waitFor()
		assert.deepEqual(errors, [])
	} finally {
		await closeServer(server)
		await app?.close()
		await project.remove()
	}
})

/** A hand-written Standard Schema factory (as Valibot would produce it), shared by the form e2e projects. */
const standardSchemaModule = `type Issue = { message: string; path: { key: string | number }[] };
export function issue(message: string, ...path: (string | number)[]): Issue {
  return { message, path: path.map((key) => ({ key })) };
}
export function standardSchema<T>(check: (input: T) => Issue[]) {
  return {
    "~standard": {
      version: 1 as const,
      vendor: "e2e",
      types: undefined as { input: T; output: T } | undefined,
      validate(value: unknown): { value: T; issues?: undefined } | { issues: Issue[] } {
        const issues = check(value as T);
        return issues.length ? { issues } : { value: value as T };
      },
    },
  };
}
`

/**
 * Writes `files` (plus `package.json`, the config and the shared schema helper) into a temp project, builds it and serves it
 * with `createServerApp`; `run` receives the origin. The server and the project are closed and removed afterwards.
 */
async function withFormApp(name: string, files: Record<string, string>, run: (origin: string) => Promise<void>, options: { readonly sessions?: boolean } = {}): Promise<void> {
	const project = await createTempProject(name)
	const root = project.root
	type ServerModule = typeof framework_server_tsTypes
	type NodeModule = typeof node_tsTypes
	let server: Server | undefined
	let app: Awaited<ReturnType<ServerModule['createServerApp']>> | undefined
	try {
		const all: Record<string, string> = {
			'package.json': '{"name":"form-app","private":true,"type":"module"}\n',
			'meeko.config.mjs': 'export default { document: { idPrefix: "frm" } };\n',
			'shared/schemas/standard.ts': standardSchemaModule,
			...files,
		}
		for (const [file, contents] of Object.entries(all)) {
			await mkdir(dirname(join(root, file)), { recursive: true })
			await writeFile(join(root, file), contents)
		}
		await linkRepositoryPackages(root, ['@meekojs/meeko', 'vite'])
		await generateServerContracts(root)
		const built = await buildProject(root)
		const { createServerApp, defineServerRuntime, MemorySessionStore, SessionManager } = (await import(pathToFileURL(resolve('dist/framework-server.js')).href)) as ServerModule
		const { createNodeAssetReader, toNodeListener } = (await import(pathToFileURL(resolve('dist/node.js')).href)) as NodeModule
		const output = (await import(pathToFileURL(join(built.output, 'index.mjs')).href)) as Pick<Parameters<ServerModule['createServerApp']>[0], 'load' | 'manifest'>
		app = await createServerApp({
			manifest: output.manifest,
			load: output.load,
			production: false,
			// Sessions give the pages a CSRF token for the hidden `_csrf` field of a form.
			...(options.sessions ? { runtime: defineServerRuntime(() => ({ sessions: new SessionManager({ store: new MemorySessionStore(), secure: false }), onError: () => {} })) } : {}),
			assets: createNodeAssetReader({ root: join(built.output, 'client'), assets: output.manifest.assets ?? {} }),
		})
		const running = app
		server = createHttpServer(toNodeListener((request) => running.fetch(request)))
		await new Promise<void>((ready) => server!.listen(0, '127.0.0.1', ready))
		await run(`http://127.0.0.1:${(server.address() as AddressInfo).port}`)
	} finally {
		await closeServer(server)
		await app?.close()
		await project.remove()
	}
}

const blurSchemas = `import { issue, standardSchema } from "./standard.js";
export interface Profile { email: string; nick: string; plan: string }
export interface Newsletter { email: string }
export const profileInput = standardSchema<Profile>((input) => [
  ...(input.email.includes("@") ? [] : [issue("Escribe un correo válido.", "email")]),
  ...(input.nick.length >= 3 ? [] : [issue("Usa al menos 3 caracteres.", "nick")]),
  ...(input.plan !== "" ? [] : [issue("Elige un plan.", "plan")]),
]);
export const newsletterInput = standardSchema<Newsletter>((input) => (input.email.includes("@") ? [] : [issue("Correo no válido.", "email")]));
`

const blurPage = `<script lang="ts">
import { newsletterInput, profileInput } from "../../shared/schemas/blur.js";
const profile = useForm({
  schema: profileInput,
  initial: { email: "", nick: "", plan: "" },
  submit: async (values) => values,
  validateOn: "blur",
  fieldValidateOn: { nick: "change" },
});
const email = useField(profile, "email");
const nick = useField(profile, "nick");
const plan = useField(profile, "plan");
const news = useForm({ schema: newsletterInput, initial: { email: "" }, submit: async (values) => values, validateOn: "blur" });
const newsEmail = useField(news, "email");
</script>
<template>
  <form id="profile" on:submit="profile.submit" novalidate>
    <label bind:for="email.id">Correo</label>
    <input type="text" model="email.value" bind="email.attrs.value">
    <p class="error" data-for="email" if="email.error.value" bind:id="email.errorId">{email.error.value}</p>
    <span data-touched="email">{email.touched.value ? "yes" : "no"}</span>

    <label bind:for="nick.id">Alias</label>
    <input type="text" model="nick.value" bind="nick.attrs.value">
    <p class="error" data-for="nick" if="nick.error.value" bind:id="nick.errorId">{nick.error.value}</p>
    <span data-touched="nick">{nick.touched.value ? "yes" : "no"}</span>

    <input type="radio" value="free" bind="plan.optionAttrs('free')" bind:checked="plan.value.value === 'free'" on:change="() => (plan.value.value = 'free')">
    <input type="radio" value="pro" bind="plan.optionAttrs('pro')" bind:checked="plan.value.value === 'pro'" on:change="() => (plan.value.value = 'pro')">
    <p class="error" data-for="plan" if="plan.error.value" bind:id="plan.errorId">{plan.error.value}</p>
    <span data-touched="plan">{plan.touched.value ? "yes" : "no"}</span>
    <button type="button" id="after">Después</button>
  </form>
  <form id="news" on:submit="news.submit" novalidate>
    <label bind:for="newsEmail.id">Correo del boletín</label>
    <input type="text" model="newsEmail.value" bind="newsEmail.attrs.value">
    <p class="error" data-for="news-email" if="newsEmail.error.value" bind:id="newsEmail.errorId">{newsEmail.error.value}</p>
    <span data-touched="news-email">{newsEmail.touched.value ? "yes" : "no"}</span>
    <button type="submit">Suscribirme</button>
    <span data-sent="news">{news.submitCount.value}</span>
  </form>
</template>
`

browserTest('useForm en Chrome real: validateOn blur por focusout, fieldValidateOn change tras tocar, radios con optionAttrs y dos formularios independientes', 240_000, async (browser) => {
	await withFormApp('form-blur-e2e', { 'shared/schemas/blur.ts': blurSchemas, 'app/pages/index.meeko': blurPage }, async (origin) => {
		const page = await browser.newPage()
		const errors: string[] = []
		page.on('pageerror', (error) => errors.push(error.message))
		page.on('console', (message) => {
			if (message.type() === 'error') errors.push(message.text())
		})
		await page.goto(`${origin}/`)
		await page.waitForFunction(() => performance.getEntriesByName('meeko-hydration').length > 0)

		const profile = page.locator('#profile')
		const news = page.locator('#news')
		const email = profile.locator('input[type="text"]').nth(0)
		const nick = profile.locator('input[type="text"]').nth(1)
		const newsEmail = news.locator('input[type="text"]')
		const radios = profile.locator('input[type="radio"]')
		const message = (key: string) => page.locator(`.error[data-for="${key}"]`)
		const touched = (key: string) => page.locator(`[data-touched="${key}"]`).innerText()
		const activeName = () => page.evaluate(() => document.activeElement?.getAttribute('name') ?? null)

		// The two forms of the page get different ids for the same field name, and each label points to its control.
		const emailId = (await email.getAttribute('id')) ?? ''
		const prefix = emailId.replace(/-email$/, '')
		assert.match(emailId, /^frm-.+-email$/)
		assert.notEqual(emailId, await newsEmail.getAttribute('id'))
		assert.equal(await profile.locator('label', { hasText: 'Correo' }).getAttribute('for'), emailId)

		// 1. validateOn "blur": typing an invalid email shows nothing; a real focus change (Tab) shows the message.
		await email.focus()
		await page.keyboard.type('ada')
		assert.equal(await message('email').count(), 0)
		assert.equal(await touched('email'), 'no')
		assert.equal(await email.getAttribute('aria-invalid'), null)
		await page.keyboard.press('Tab')
		await message('email').waitFor()
		assert.equal(await message('email').innerText(), 'Escribe un correo válido.')
		assert.equal(await touched('email'), 'yes')
		assert.equal(await email.getAttribute('aria-invalid'), 'true')
		assert.equal(await email.getAttribute('aria-describedby'), await message('email').getAttribute('id'))
		// Only the field that lost the focus validated: nick and plan show nothing yet.
		assert.equal(await message('nick').count(), 0)
		assert.equal(await message('plan').count(), 0)
		assert.equal(await activeName(), 'nick')

		// 2. fieldValidateOn "change" on nick: no message while typing before it is touched ...
		await page.keyboard.type('ab')
		assert.equal(await message('nick').count(), 0)
		assert.equal(await touched('nick'), 'no')
		// ... leaving it (the focus goes to the body) touches and validates it, and from then on every change validates it.
		await nick.blur()
		await message('nick').waitFor()
		assert.equal(await message('nick').innerText(), 'Usa al menos 3 caracteres.')
		assert.equal(await touched('nick'), 'yes')
		assert.equal(await nick.getAttribute('aria-invalid'), 'true')
		await nick.focus()
		await page.keyboard.press('End')
		await page.keyboard.type('c')
		assert.equal(await message('nick').count(), 0, 'the error of a field is revalidated on every change')
		await page.keyboard.press('Backspace')
		await message('nick').waitFor()
		assert.equal(await nick.getAttribute('aria-describedby'), await message('nick').getAttribute('id'))

		// 3. "blur" mode: a valid email that turns invalid while typing shows nothing until it loses the focus.
		await email.focus()
		await page.keyboard.press('End')
		await page.keyboard.type('@x.es')
		assert.equal(await message('email').count(), 0, 'a valid value clears the message')
		for (let index = 0; index < 5; index++) await page.keyboard.press('Backspace')
		assert.equal(await email.inputValue(), 'ada')
		assert.equal(await message('email').count(), 0, 'in blur mode an invalid value does not show the message while typing')
		await nick.focus()
		await message('email').waitFor()

		// 4. A radio group with optionAttrs: Tab enters it (nothing is checked), Tab leaves it and marks it touched.
		await page.keyboard.press('Tab')
		assert.equal(await page.evaluate(() => (document.activeElement as HTMLInputElement | null)?.value), 'free')
		assert.equal(await touched('plan'), 'no')
		assert.equal(await message('plan').count(), 0)
		assert.deepEqual(await radios.evaluateAll((nodes) => nodes.map((node) => node.id)), [`${prefix}-plan__free`, `${prefix}-plan__pro`])
		await page.keyboard.press('Tab')
		assert.equal(await page.evaluate(() => document.activeElement?.id), 'after')
		await message('plan').waitFor()
		assert.equal(await message('plan').innerText(), 'Elige un plan.')
		assert.equal(await touched('plan'), 'yes')
		assert.equal(await radios.nth(0).getAttribute('aria-invalid'), 'true')
		assert.equal(await radios.nth(1).getAttribute('aria-invalid'), 'true')
		// Choosing an option clears the message and the radios stop being invalid.
		await radios.nth(1).click()
		assert.equal(await message('plan').count(), 0)
		assert.equal(await radios.nth(1).getAttribute('aria-invalid'), null)

		// 5. The second form is untouched by all of this, and its own blur does not reach the first.
		assert.equal(await message('news-email').count(), 0)
		assert.equal(await touched('news-email'), 'no')
		const emailMessage = await message('email').innerText()
		await newsEmail.focus()
		await page.keyboard.type('x')
		assert.equal(await message('news-email').count(), 0)
		await page.keyboard.press('Tab')
		await message('news-email').waitFor()
		assert.equal(await message('news-email').innerText(), 'Correo no válido.')
		assert.equal(await touched('news-email'), 'yes')
		assert.equal(await message('email').innerText(), emailMessage)
		assert.equal(await message('plan').count(), 0)
		assert.equal(await message('nick').count(), 1)

		// 6. One press on the submit button under a wrong field: the message moves the button, so it waits for the release.
		for (const hasTouch of [false, true]) {
			const pressed = await browser.newPage({ hasTouch })
			await pressed.goto(`${origin}/`)
			await pressed.waitForFunction(() => performance.getEntriesByName('meeko-hydration').length > 0)
			const field = pressed.locator('#news input[type="text"]')
			const button = pressed.locator('#news button[type="submit"]')
			const error = pressed.locator('.error[data-for="news-email"]')
			await field.fill('x')
			await button.scrollIntoViewIfNeeded()
			const box = (await button.boundingBox())!
			const [x, y] = [box.x + box.width / 2, box.y + 2]
			if (hasTouch) await pressed.touchscreen.tap(x, y)
			else {
				await pressed.mouse.move(x, y)
				await pressed.mouse.down()
				// Two frames: whatever the press changed is on screen by now.
				await pressed.evaluate(() => new Promise<void>((done) => requestAnimationFrame(() => requestAnimationFrame(() => done()))))
				assert.equal(await error.count(), 0, 'nothing moves while the button is held')
				await pressed.mouse.up()
			}
			await error.waitFor()
			assert.equal(await pressed.locator('[data-sent="news"]').innerText(), '1', `the press sends the form (touch: ${hasTouch})`)
		}
		assert.deepEqual(errors, [])
	})
})

const arraySchemas = `import { issue, standardSchema } from "./standard.js";
export interface Tag { label: string }
export interface Item { name: string; tags: Tag[] }
export interface Basket { items: Item[] }
export const basketInput = standardSchema<Basket>((input) =>
  input.items.flatMap((item, index) => (item.name === "bad" ? [issue("Nombre no válido.", "items", index, "name")] : [])),
);
`

const arrayPage = `<script lang="ts">
import type { Basket } from "../../shared/schemas/array.js";
import { basketInput } from "../../shared/schemas/array.js";
const initial: Basket = { items: [{ name: "uno", tags: [] }, { name: "dos", tags: [] }, { name: "tres", tags: [] }] };
const form = useForm({ schema: basketInput, initial, submit: async (values) => values });
const items = useFieldArray(form, "items");
</script>
<template>
  <form on:submit="form.submit" novalidate>
    <fieldset class="row" each:of="items.rows.value" each:as="row" each:key="row.key" bind:data-key="row.key">
      <label bind:for="row.field('name').id">Nombre {row.index.value + 1}</label>
      <input type="text" model="row.field('name').value" bind="row.field('name').attrs.value">
      <p class="error" if="row.field('name').error.value" bind:id="row.field('name').errorId">{row.field('name').error.value}</p>
      <span class="tag" each:of="row.array('tags').rows.value" each:as="tag" each:key="tag.key">
        <input type="text" model="tag.field('label').value" bind="tag.field('label').attrs.value">
      </span>
      <button type="button" class="add-tag" on:click="() => row.array('tags').push({ label: 'etq' })">Etiqueta</button>
      <button type="button" class="remove" on:click="row.remove">Quitar</button>
    </fieldset>
    <button type="button" id="push" on:click="() => items.push({ name: 'nuevo', tags: [] })">Añadir</button>
    <button type="button" id="move-first" on:click="() => items.move(1, 0)">Mover 1 al inicio</button>
    <button type="button" id="move-last" on:click="() => items.move(1, 3)">Mover 1 al final</button>
    <button type="button" id="validate" on:click="() => form.validate()">Validar</button>
  </form>
</template>
`

browserTest('useFieldArray en Chrome real: push, move y remove tras hidratar conservan nodos, valores, ids y mensajes de cada fila, también con un row.array hijo', 240_000, async (browser) => {
	await withFormApp('form-array-e2e', { 'shared/schemas/array.ts': arraySchemas, 'app/pages/index.meeko': arrayPage }, async (origin) => {
		// SSR renders the three rows, with their keys and indexed names, before any script runs.
		const html = await (await fetch(`${origin}/`)).text()
		for (const [index, key] of ['r0', 'r1', 'r2'].entries()) {
			assert.match(html, new RegExp(`data-key="${key}"`))
			assert.match(html, new RegExp(`name="items\\.${index}\\.name"`))
		}

		const page = await browser.newPage()
		const errors: string[] = []
		page.on('pageerror', (error) => errors.push(error.message))
		page.on('console', (message) => {
			if (message.type() === 'error') errors.push(message.text())
		})
		await page.goto(`${origin}/`)
		await page.waitForFunction(() => performance.getEntriesByName('meeko-hydration').length > 0)

		const rowKeys = () => page.locator('fieldset.row').evaluateAll((nodes) => nodes.map((node) => node.getAttribute('data-key')))
		const row = (key: string) => page.locator(`fieldset[data-key="${key}"]`)
		const nameInput = (key: string) => row(key).locator('input').first()
		const inputName = (key: string) => nameInput(key).getAttribute('name')
		const inputId = (key: string) => nameInput(key).getAttribute('id')
		/** True when the control is the very DOM node marked by {@link tagNodes}: the expando only survives on it. */
		const isMarked = (key: string) => nameInput(key).evaluate((node) => (node as unknown as { __mark?: string }).__mark === node.id)
		const tagNodes = () =>
			page.evaluate(() => {
				for (const input of document.querySelectorAll<HTMLInputElement>('fieldset.row > input')) (input as unknown as { __mark: string }).__mark = input.id
			})

		assert.deepEqual(await rowKeys(), ['r0', 'r1', 'r2'])
		const ids = { r0: await inputId('r0'), r1: await inputId('r1'), r2: await inputId('r2') }
		for (const id of Object.values(ids)) assert.ok(html.includes(`id="${id}"`), `${id} comes from the SSR HTML`)
		assert.equal(new Set(Object.values(ids)).size, 3)
		assert.match(ids.r1 ?? '', /-items-_Rr1-name$/)
		await tagNodes()

		// Type into the rows after hydrating; the second one gets the value the schema rejects.
		await nameInput('r0').fill('uno-x')
		await nameInput('r1').fill('bad')
		await nameInput('r2').fill('tres-x')
		await page.locator('#validate').click()
		await row('r1').locator('.error').waitFor()
		assert.equal(await row('r1').locator('.error').innerText(), 'Nombre no válido.')
		assert.equal(await page.locator('.error').count(), 1)
		assert.equal(await row('r1').locator('label').getAttribute('for'), ids.r1)

		// move(1, 0): the row with the message goes first, with the same node, value, id and label.
		await page.locator('#move-first').click()
		await page.waitForFunction(() => document.querySelector('fieldset.row')?.getAttribute('data-key') === 'r1')
		assert.deepEqual(await rowKeys(), ['r1', 'r0', 'r2'])
		assert.deepEqual([await inputName('r1'), await inputName('r0'), await inputName('r2')], ['items.0.name', 'items.1.name', 'items.2.name'])
		assert.deepEqual([await nameInput('r1').inputValue(), await nameInput('r0').inputValue(), await nameInput('r2').inputValue()], ['bad', 'uno-x', 'tres-x'])
		assert.deepEqual([await inputId('r0'), await inputId('r1'), await inputId('r2')], [ids.r0, ids.r1, ids.r2])
		for (const key of ['r0', 'r1', 'r2']) {
			assert.equal(await row(key).locator('label').getAttribute('for'), await inputId(key), `label of ${key}`)
			assert.equal(await isMarked(key), true, `node of ${key}`)
		}
		assert.equal(await page.locator('fieldset.row').first().locator('.error').innerText(), 'Nombre no válido.', 'the message follows its row to position 0')
		assert.equal(await page.locator('.error').count(), 1)
		assert.equal(await row('r1').locator('label').innerText(), 'Nombre 1')
		assert.equal(await row('r0').locator('label').innerText(), 'Nombre 2')

		// push: a fourth row at the end; the others keep their nodes and values.
		await page.locator('#push').click()
		await row('r3').waitFor()
		assert.deepEqual(await rowKeys(), ['r1', 'r0', 'r2', 'r3'])
		assert.equal(await inputName('r3'), 'items.3.name')
		assert.equal(await nameInput('r3').inputValue(), 'nuevo')
		for (const key of ['r0', 'r1', 'r2']) assert.equal(await isMarked(key), true, `node of ${key}`)
		assert.equal(await nameInput('r0').inputValue(), 'uno-x')

		// A nested row.array: a child row appears in the second row, with indexed names for both levels.
		await row('r0').locator('.add-tag').click()
		const tag = row('r0').locator('.tag input')
		await tag.waitFor()
		assert.equal(await tag.getAttribute('name'), 'items.1.tags.0.label')
		assert.match((await tag.getAttribute('id')) ?? '', /-items-_Rr0-tags-_Rr0-label$/)
		await tag.fill('mi-etiqueta')
		const tagId = await tag.getAttribute('id')
		await tag.evaluate((node) => ((node as unknown as { __mark: string }).__mark = 'child'))

		// move(1, 3): the parent travels with its child row, which keeps node, id and value; the names follow the indexes.
		await page.locator('#move-last').click()
		await page.waitForFunction(() => [...document.querySelectorAll('fieldset.row')].at(-1)?.getAttribute('data-key') === 'r0')
		assert.deepEqual(await rowKeys(), ['r1', 'r2', 'r3', 'r0'])
		assert.deepEqual([await inputName('r1'), await inputName('r2'), await inputName('r3'), await inputName('r0')], ['items.0.name', 'items.1.name', 'items.2.name', 'items.3.name'])
		assert.equal(await tag.getAttribute('name'), 'items.3.tags.0.label')
		assert.equal(await tag.getAttribute('id'), tagId)
		assert.equal(await tag.inputValue(), 'mi-etiqueta')
		assert.equal(await tag.evaluate((node) => (node as unknown as { __mark?: string }).__mark), 'child', 'the child input is the same node')
		assert.equal(await nameInput('r0').inputValue(), 'uno-x')
		assert.equal(await row('r1').locator('.error').innerText(), 'Nombre no válido.')

		// remove: the row r3 goes; the rest renumber, keep their nodes, and the message stays with its row.
		await row('r3').locator('.remove').click()
		await row('r3').waitFor({ state: 'detached' })
		assert.deepEqual(await rowKeys(), ['r1', 'r2', 'r0'])
		assert.deepEqual([await inputName('r1'), await inputName('r2'), await inputName('r0')], ['items.0.name', 'items.1.name', 'items.2.name'])
		assert.equal(await tag.getAttribute('name'), 'items.2.tags.0.label')
		assert.equal(await tag.inputValue(), 'mi-etiqueta')
		for (const key of ['r0', 'r1', 'r2']) {
			assert.equal(await isMarked(key), true, `node of ${key}`)
			assert.equal(await row(key).locator('label').getAttribute('for'), await inputId(key))
		}
		assert.equal(await page.locator('.error').count(), 1)
		assert.equal(await row('r1').locator('.error').innerText(), 'Nombre no válido.')
		assert.deepEqual(errors, [])
	})
})

const orderSchemas = `import { issue, standardSchema } from "./standard.js";
export interface Order { address: { city: string; zip: string }; items: { name: string }[] }
export interface OrderResult { city: string; count: number }
export const orderInput = standardSchema<Order>((input) => [
  ...(/^\\d{5}$/.test(input.address.zip) ? [] : [issue("Código postal de 5 dígitos.", "address", "zip")]),
  ...input.items.flatMap((item, index) => (item.name === "" ? [issue("Escribe un nombre.", "items", index, "name")] : [])),
]);
export const orderResult = standardSchema<OrderResult>(() => []);
`

const orderRoute = `import { ApiError, defineApiRoute } from "@meekojs/meeko/server";
import { orderInput, orderResult } from "../../shared/schemas/order.js";

export default defineApiRoute({
  body: orderInput,
  response: orderResult,
  status: 201,
  form: { echo: ["address.city", "items"] },
  handler: ({ body }) => {
    if (body.address.city === "Atlantis") {
      throw new ApiError("NO_SUCH_CITY", 400, { message: "unknown city", issues: [{ path: "address.city", message: "Esa ciudad no existe." }] });
    }
    return { city: body.address.city, count: body.items.length };
  },
});
`

const loginRoute = `import { defineApiRoute } from "@meekojs/meeko/server";

export default defineApiRoute({
  contentType: "response",
  async handler({ context }) {
    await context.session.create({ user: "ada" });
    return new Response(null, { status: 204 });
  },
});
`

const orderPage = `<script lang="ts">
import { orderInput } from "../../shared/schemas/order.js";
const form = useForm({
  schema: orderInput,
  initial: { address: { city: "", zip: "" }, items: [{ name: "" }, { name: "" }] },
  action: "/api/orders",
});
const city = useField(form, "address.city");
const zip = useField(form, "address.zip");
const items = useFieldArray(form, "items");
</script>
<template>
  <form id="order" bind="form.formAttrs.value" on:submit="form.submit">
    <input type="hidden" name="_csrf" bind:value="form.csrfToken">
    <input type="hidden" name="return" value="/">
    <input type="text" model="city.value" bind="city.attrs.value">
    <p class="error" data-for="city" if="city.error.value" bind:id="city.errorId">{city.error.value}</p>
    <input type="text" model="zip.value" bind="zip.attrs.value">
    <p class="error" data-for="zip" if="zip.error.value" bind:id="zip.errorId">{zip.error.value}</p>
    <div class="row" each:of="items.rows.value" each:as="row" each:key="row.key">
      <input type="text" model="row.field('name').value" bind="row.field('name').attrs.value">
      <p class="error" data-for="item" if="row.field('name').error.value" bind:id="row.field('name').errorId">{row.field('name').error.value}</p>
    </div>
    <p id="form-error" if="form.error.value">{form.error.value}</p>
    <p id="done" if="form.submitted.value">Enviado</p>
    <button id="send">Enviar</button>
  </form>
</template>
`

browserTest('envío nativo sin JavaScript con rutas con puntos y echo anidado vuelve con el mensaje en el campo anidado; con JavaScript el submit por defecto envía JSON con CSRF y pinta el 400', 240_000, async (browser) => {
	await withFormApp(
		'form-native-e2e',
		{ 'shared/schemas/order.ts': orderSchemas, 'server/api/orders.post.ts': orderRoute, 'server/api/login.post.ts': loginRoute, 'app/pages/index.meeko': orderPage },
		async (origin) => {
			// 1. Without JavaScript: the markup comes from formAttrs and carries the CSRF token and the dotted names.
			const plain = await browser.newContext({ javaScriptEnabled: false })
			assert.equal((await plain.request.post(`${origin}/api/login`, { headers: { origin } })).status(), 204)
			const noScript = await plain.newPage()
			await noScript.goto(`${origin}/`)
			const form = noScript.locator('#order')
			assert.equal(await form.getAttribute('method'), 'post')
			assert.equal(await form.getAttribute('action'), '/api/orders')
			assert.equal(await form.getAttribute('enctype'), 'multipart/form-data')
			assert.equal(await form.getAttribute('novalidate'), '')
			assert.ok(((await form.locator('input[name="_csrf"]').getAttribute('value')) ?? '').length > 10, 'the server renders the CSRF token')
			assert.deepEqual(await form.locator('input[type="text"]').evaluateAll((nodes) => nodes.map((node) => node.getAttribute('name'))), ['address.city', 'address.zip', 'items.0.name', 'items.1.name'])
			const field = (name: string) => form.locator(`input[name="${name}"]`)
			const message = (key: string) => noScript.locator(`.error[data-for="${key}"]`)
			/** Clicks the button and waits for the document that the 303 brings back. */
			const submit = async (): Promise<void> => {
				await Promise.all([noScript.waitForEvent('framenavigated'), noScript.locator('#send').click()])
				await noScript.waitForLoadState('load')
			}

			// 2. The schema rejects a nested field (address.zip): 303 back, the message on that field, the echoed values in the inputs.
			await field('address.city').fill('Lima')
			await field('address.zip').fill('123')
			await field('items.0.name').fill('Pan')
			await field('items.1.name').fill('Vino')
			await submit()
			assert.equal(noScript.url(), `${origin}/`)
			assert.equal(await message('zip').innerText(), 'Código postal de 5 dígitos.')
			assert.equal(await field('address.zip').getAttribute('aria-invalid'), 'true')
			assert.equal(await field('address.zip').getAttribute('aria-describedby'), await message('zip').getAttribute('id'))
			assert.equal(await message('city').count(), 0)
			assert.equal(await field('address.city').inputValue(), 'Lima', 'address.city is echoed')
			assert.equal(await field('items.0.name').inputValue(), 'Pan', 'items is echoed')
			assert.equal(await field('items.1.name').inputValue(), 'Vino')
			assert.equal(await field('address.zip').inputValue(), '', 'zip is not in echo: it comes back empty')
			assert.equal(await noScript.locator('#done').count(), 0)

			// 3. Fixing it and resubmitting succeeds: the page comes back with submitted and no message.
			await field('address.zip').fill('15001')
			await submit()
			await noScript.locator('#done').waitFor()
			assert.equal(await noScript.locator('.error').count(), 0)
			await plain.close()

			// 4. The same page with JavaScript: the default submit posts JSON to the action, with the CSRF header, and shows the 400's issue on the nested field.
			const scripted = await browser.newContext()
			assert.equal((await scripted.request.post(`${origin}/api/login`, { headers: { origin } })).status(), 204)
			const page = await scripted.newPage()
			const errors: string[] = []
			page.on('pageerror', (error) => errors.push(error.message))
			page.on('console', (consoleMessage) => {
				if (consoleMessage.type() === 'error' && !/400 \(Bad Request\)/.test(consoleMessage.text())) errors.push(consoleMessage.text())
			})
			const posts: { contentType: string | undefined; csrf: string | undefined; body: unknown }[] = []
			page.on('request', (request) => {
				if (request.method() !== 'POST' || !request.url().endsWith('/api/orders')) return
				const headers = request.headers()
				posts.push({ contentType: headers['content-type'], csrf: headers['x-meeko-csrf'], body: request.postDataJSON() })
			})
			let navigations = 0
			page.on('framenavigated', () => navigations++)
			await page.goto(`${origin}/`)
			await page.waitForFunction(() => performance.getEntriesByName('meeko-hydration').length > 0)
			const jsField = (name: string) => page.locator(`#order input[name="${name}"]`)
			const jsMessage = (key: string) => page.locator(`.error[data-for="${key}"]`)
			const navigationsBefore = navigations
			await jsField('address.city').fill('Atlantis')
			await jsField('address.zip').fill('15001')
			await jsField('items.0.name').fill('Pan')
			await jsField('items.1.name').fill('Vino')
			await page.locator('#send').click()
			await jsMessage('city').waitFor()
			assert.equal(await jsMessage('city').innerText(), 'Esa ciudad no existe.')
			assert.equal(await jsField('address.city').getAttribute('aria-invalid'), 'true')
			assert.equal(await page.locator('#done').count(), 0)
			assert.equal(posts.length, 1)
			assert.match(posts[0]!.contentType ?? '', /^application\/json/)
			assert.ok((posts[0]!.csrf ?? '').length > 10, 'the JSON request carries the CSRF header')
			assert.deepEqual(posts[0]!.body, { address: { city: 'Atlantis', zip: '15001' }, items: [{ name: 'Pan' }, { name: 'Vino' }] })
			assert.equal(navigations, navigationsBefore, 'with JavaScript the form does not navigate')

			// Changing the city drops the server's message; the next submission succeeds.
			await jsField('address.city').fill('Lima')
			assert.equal(await jsMessage('city').count(), 0)
			await page.locator('#send').click()
			await page.locator('#done').waitFor()
			assert.equal(posts.length, 2)
			assert.equal(navigations, navigationsBefore)
			assert.deepEqual(errors, [])
			await scripted.close()
		},
		{ sessions: true },
	)
})

browserTest('named layouts: the page chooses the layout and its props, the same layout keeps its state and another replaces it', 240_000, async (browser) => {
	const project = await createTempProject('named-layouts-e2e')
	const root = project.root
	type ServerModule = typeof framework_server_tsTypes
	type NodeModule = typeof node_tsTypes
	let server: Server | undefined
	let app: Awaited<ReturnType<ServerModule['createServerApp']>> | undefined
	try {
		const files: Record<string, string> = {
			'package.json': '{"name":"layouts-app","private":true,"type":"module"}\n',
			'app/app.meeko': '<template><div id="shell"><MeekoOutlet /></div></template>\n',
			'app/layouts/dashboard.meeko': `<script lang="ts">
export interface Props { title?: string; showAlert?: boolean }
const props = defineProps<Props>({ title: "Panel", showAlert: false });
const filter = signal("");
</script>
<template><header id="title">{props.title}</header><p id="alert" if="props.showAlert">Revisa las conexiones</p><input id="sidebar" model="filter"><nav><MeekoLink to="/a" id="to-a">A</MeekoLink><MeekoLink to="/c" id="to-c">C</MeekoLink><MeekoLink to="/b" id="to-b">B</MeekoLink></nav><main><MeekoOutlet /></main></template>
`,
			'app/layouts/auth.meeko': '<template><section id="auth"><MeekoLink to="/a" id="auth-to-a">A</MeekoLink><MeekoOutlet /></section></template>\n',
			'app/pages/(dashboard)/+group.ts': 'export default defineGroup({ layout: "dashboard" });\n',
			'app/pages/(dashboard)/a.meeko': `<script server lang="ts">
export const route = definePage({ layoutProps: { title: "Conexiones", showAlert: true } });
</script>
<template><p id="page">a</p></template>
`,
			'app/pages/(dashboard)/c.meeko': `<script lang="ts">
const layout = useLayout();
const title = signal("Informe");
layout.set({ title: title.value });
effect(() => layout.set({ title: title.value }));
</script>
<template><p id="page">c</p><input id="c-title" model="title"></template>
`,
			'app/pages/b.meeko': `<script server lang="ts">
export const route = definePage({ layout: "auth" });
</script>
<template><p id="page">b</p></template>
`,
		}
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
		// What the page writes during its setup is in the first HTML, before any script runs.
		const ssr = (await (await fetch(`${origin}/c`)).text()).replace(/<!--[^>]*-->/g, '')
		assert.match(ssr, /<header id="title"(?: data-meeko="\d+")?>Informe<\/header>/)
		const page = await browser.newPage()
		const errors: string[] = []
		page.on('pageerror', (error) => errors.push(error.message))
		page.on('console', (message) => {
			if (message.type() === 'error') errors.push(message.text())
		})
		await page.goto(`${origin}/a`)
		await page.waitForFunction(() => performance.getEntriesByName('meeko-hydration').length > 0)
		assert.equal(await page.locator('#title').innerText(), 'Conexiones')
		assert.equal(await page.locator('#alert').innerText(), 'Revisa las conexiones')
		// State of the layout: what the user typed and a mark on its node.
		await page.locator('#sidebar').fill('búsqueda')
		await page.evaluate(() => {
			;(document.getElementById('sidebar') as HTMLInputElement & { mark?: number }).mark = 1
			;(window as unknown as { kept: number }).kept = 1
		})
		await page.locator('#to-c').click()
		await page.locator('#page', { hasText: 'c' }).waitFor()
		// Same layout: same node, same value; the props are those of c, nothing of a stays.
		assert.equal(await page.evaluate(() => (document.getElementById('sidebar') as HTMLInputElement & { mark?: number }).mark), 1)
		assert.equal(await page.locator('#sidebar').inputValue(), 'búsqueda')
		assert.equal(await page.locator('#title').innerText(), 'Informe')
		assert.equal(await page.locator('#alert').count(), 0)
		// The page writes the layout's title reactively.
		await page.locator('#c-title').fill('Informe mensual')
		await page.locator('#title', { hasText: 'Informe mensual' }).waitFor()
		assert.equal(await page.evaluate(() => (document.getElementById('sidebar') as HTMLInputElement & { mark?: number }).mark), 1, 'a prop change does not remount the layout')
		// Another layout replaces the dashboard.
		await page.locator('#to-b').click()
		await page.locator('#auth').waitFor()
		assert.equal(await page.locator('#sidebar').count(), 0)
		assert.equal(await page.locator('#alert').count(), 0)
		await page.locator('#auth-to-a').click()
		await page.locator('#alert').waitFor()
		assert.equal(await page.locator('#title').innerText(), 'Conexiones')
		assert.equal(await page.locator('#sidebar').inputValue(), '', 'a new dashboard starts empty')
		assert.equal(await page.evaluate(() => (window as unknown as { kept?: number }).kept), 1, 'every navigation stayed in the client')
		// Straight to /c: it hydrates the title its setup wrote on the server, without a mismatch.
		await page.goto(`${origin}/c`)
		await page.waitForFunction(() => performance.getEntriesByName('meeko-hydration').length > 0)
		assert.equal(await page.locator('#title').innerText(), 'Informe')
		assert.deepEqual(errors, [])
	} finally {
		await closeServer(server)
		await app?.close()
		await project.remove()
	}
})

/** What `<MeekoAwait>` showed in the first frame, every layout shift and the CSP violations. */
type AwaitProbe = {
	first?: { state: string | null; height: number; skeleton: boolean }
	/** Every `layout-shift` entry, with what moved (`NODE.class YxH->YxH`, top and height) to explain a failure. */
	shifts: Array<{ value: number; time: number; recent: boolean; sources: string }>
	lists: number[]
}

/** Records, from the start of each document, the first frame of the zone and every `layout-shift` entry. */
const awaitProbe = (): void => {
	// No named function inside: the test runner would wrap it with a helper that the page lacks.
	const probe: AwaitProbe = { shifts: [], lists: [] }
	Object.assign(window, { __await: probe })
	new PerformanceObserver((list) => {
		for (const entry of list.getEntries() as unknown as Array<{ value: number; startTime: number; hadRecentInput: boolean; sources?: Array<{ node?: Node; previousRect: DOMRectReadOnly; currentRect: DOMRectReadOnly }> }>) {
			probe.shifts.push({ value: entry.value, time: entry.startTime, recent: entry.hadRecentInput, sources: (entry.sources ?? []).map((source) => `${source.node?.nodeName}.${(source.node as Element | undefined)?.className ?? ''} ${source.previousRect.y}x${source.previousRect.height}->${source.currentRect.y}x${source.currentRect.height}`).join(' | ') })
		}
	}).observe({ type: 'layout-shift', buffered: true })
	// The first frame: rendering waits for <head>, so this is what the first paint shows.
	requestAnimationFrame(() => {
		const zone = document.querySelector('[data-meeko-await]')
		if (zone) probe.first = { state: zone.getAttribute('data-meeko-await'), height: zone.getBoundingClientRect().height, skeleton: zone.querySelector('.skeleton') !== null }
	})
	const violations: string[] = []
	Object.assign(window, { __cspViolations: violations })
	document.addEventListener('securitypolicyviolation', (event) => violations.push(`${event.violatedDirective} ${event.blockedURI}`))
}

/** A card that lists items loaded without await; `reserve` decides whether the zone remembers its height. */
const awaitCard = (reserve: boolean): string => `<script lang="ts">
const items = useApi("/api/items");
</script>
<template><main><MeekoLink id="back" to="/">Inicio</MeekoLink><section class="card"><h2>Items</h2><MeekoAwait for="items"${reserve ? ' reserve' : ''}><snippet name="pending"><p class="skeleton">Cargando…</p></snippet><snippet name="error" params="error, retry"><p role="alert">No se pudo cargar. <button on:click="retry">Reintentar</button></p></snippet><ul class="items"><li each:of="items.data.value" each:as="item" each:key="item.id">{item.name}</li></ul></MeekoAwait><button id="reload" type="button" on:click="() => items.refresh()">Recargar</button></section><footer class="after">Pie de página</footer></main></template>
`

browserTest('<MeekoAwait reserve> keeps a card with late data from shifting the page on a second visit, under a strict CSP', 300_000, async (browser) => {
	const project = await createTempProject('await-e2e')
	const root = project.root
	type ServerModule = typeof framework_server_tsTypes
	type NodeModule = typeof node_tsTypes
	let server: Server | undefined
	let app: Awaited<ReturnType<ServerModule['createServerApp']>> | undefined
	const itemsGate = () => ({ requested: Promise.withResolvers<void>(), release: Promise.withResolvers<void>() })
	let items = itemsGate()
	try {
		const files: Record<string, string> = {
			'package.json': '{"name":"await-app","private":true,"type":"module"}\n',
			'app/styles/main.css': [
				'body { margin: 0; font: 16px/20px sans-serif; }',
				'p { margin: 0; }',
				'.card { width: 420px; padding: 8px; }',
				'h2 { margin: 0; height: 30px; }',
				'.skeleton { margin: 0; height: 60px; }',
				'.items { margin: 0; padding: 0; list-style: none; }',
				'.items li { height: 40px; }',
				'.after { height: 400px; background: #eee; }',
			].join('\n'),
			'app/pages/index.meeko': '<template><main><p id="home">Inicio</p><MeekoLink id="to-reserve" to="/reserve">Con reserva</MeekoLink> <MeekoLink id="to-plain" to="/plain">Sin reserva</MeekoLink></main></template>\n',
			'app/pages/reserve.meeko': awaitCard(true),
			'app/pages/plain.meeko': awaitCard(false),
			'shared/schemas/items.ts': `export type Item = { id: number; name: string };
export const items = { "~standard": { version: 1 as const, vendor: "e2e", types: undefined as unknown as { input: Item[]; output: Item[] }, validate: (value: unknown) => ({ value: value as Item[] }) } };
`,
			'server/api/items/index.get.ts': `import { items } from "../../../shared/schemas/items.js";
export default defineApiRoute({
  response: items,
  handler: () => Array.from({ length: 8 }, (_, index) => ({ id: index + 1, name: \`Item \${index + 1}\` })),
});
`,
		}
		for (const [file, contents] of Object.entries(files)) {
			await mkdir(dirname(join(root, file)), { recursive: true })
			await writeFile(join(root, file), contents)
		}
		await linkRepositoryPackages(root, ['@meekojs/meeko', 'vite'])
		// The generated clients autoimport useApi, as meeko build and meeko check prepare them.
		await prepareFrameworkTypes(root)
		const built = await buildProject(root)
		const { createServerApp } = (await import(pathToFileURL(resolve('dist/framework-server.js')).href)) as ServerModule
		const { createNodeAssetReader, toNodeListener } = (await import(pathToFileURL(resolve('dist/node.js')).href)) as NodeModule
		const output = (await import(pathToFileURL(join(built.output, 'index.mjs')).href)) as Pick<Parameters<ServerModule['createServerApp']>[0], 'load' | 'manifest'>
		const nonce = randomUUID().replaceAll('-', '')
		// No 'unsafe-inline': the script of the memory runs by its nonce, its rules go through the CSSOM.
		const policy = `default-src 'self'; script-src 'self' 'nonce-${nonce}'; style-src 'self' 'nonce-${nonce}'; img-src 'self' data:; connect-src 'self'; object-src 'none'; base-uri 'none'`
		app = await createServerApp({
			manifest: output.manifest,
			load: output.load,
			production: false,
			assets: createNodeAssetReader({ root: join(built.output, 'client'), assets: output.manifest.assets ?? {} }),
			document: { nonce: () => nonce },
		})
		const running = app
		server = createHttpServer(
			toNodeListener(async (request) => {
				if (new URL(request.url).pathname === '/api/items') {
					const pending = items
					pending.requested.resolve()
					await pending.release.promise
				}
				const response = await running.fetch(request)
				const headers = new Headers(response.headers)
				headers.set('content-security-policy', policy)
				return new Response(response.body, { status: response.status, headers })
			}),
		)
		await new Promise<void>((ready) => server!.listen(0, '127.0.0.1', ready))
		const origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
		const context = await browser.newContext({ viewport: { width: 800, height: 600 } })
		await context.addInitScript(awaitProbe)
		const page = await context.newPage()
		const errors: string[] = []
		page.on('pageerror', (error) => errors.push(error.message))
		page.on('console', (message) => {
			if (message.type() === 'error') errors.push(message.text())
		})
		const probe = () => page.evaluate(() => (window as unknown as { __await: AwaitProbe }).__await)
		/** Layout shifts since `since` (ms of the document): every entry, also those right after a click. */
		const shiftsSince = async (since: number): Promise<number> => (await probe()).shifts.filter((entry) => entry.time >= since).reduce((total, entry) => total + entry.value, 0)
		const nextFrames = () => page.evaluate(() => new Promise<void>((ready) => requestAnimationFrame(() => requestAnimationFrame(() => ready()))))
		const releaseItems = async (): Promise<void> => {
			const pending = items
			const timeout = setTimeout(() => pending.requested.reject(new Error('The page did not request /api/items')), 15_000)
			try {
				await pending.requested.promise
				await nextFrames()
				items = itemsGate()
				pending.release.resolve()
			} finally {
				clearTimeout(timeout)
			}
		}
		const ready = async (): Promise<void> => {
			await page.waitForSelector('[data-meeko-await=pending]')
			await releaseItems()
			await page.waitForSelector('[data-meeko-await=ready] .items li')
			await nextFrames()
		}
		const load = async (path: string): Promise<void> => {
			await page.goto(`${origin}${path}`)
			await page.waitForFunction(() => performance.getEntriesByName('meeko-hydration').length > 0)
		}
		const navigate = async (link: string): Promise<number> => {
			const since = await page.evaluate(() => performance.now())
			await page.locator(link).click()
			return since
		}
		const measures: Record<string, number> = {}

		// 1. First visit: the skeleton in the first frame; without memory the zone grows once, no more than without reserve.
		await load('/reserve')
		await page.waitForFunction(() => (window as unknown as { __await: AwaitProbe }).__await.first !== undefined)
		const first = (await probe()).first
		assert.equal(first?.state, 'pending')
		assert.equal(first?.skeleton, true)
		assert.equal(await page.locator('[data-meeko-await]').getAttribute('aria-busy'), 'true')
		await ready()
		measures.firstReserve = await shiftsSince(0)
		const zoneHeight = await page.locator('[data-meeko-await]').evaluate((zone) => zone.getBoundingClientRect().height)
		assert.equal(zoneHeight, 320)
		const memory = JSON.parse(await page.evaluate(() => sessionStorage.getItem('meeko:await') ?? '{}')) as Record<string, number>
		assert.deepEqual(Object.values(memory), [320], 'the height with data is remembered')
		await load('/plain')
		await ready()
		measures.firstPlain = await shiftsSince(0)
		assert.ok(measures.firstPlain > 0.05, `the card shifts the page without a reserve: ${measures.firstPlain}`)
		assert.ok(measures.firstReserve <= measures.firstPlain + 0.005, `the first visit shifts no more than the skeleton: ${JSON.stringify(measures)}`)

		// 2. Second visit by client navigation: the zone is inserted with the remembered height.
		await load('/')
		let since = await navigate('#to-reserve')
		await page.waitForSelector('[data-meeko-await=pending]')
		assert.equal(await page.locator('[data-meeko-await]').evaluate((zone) => zone.getBoundingClientRect().height), 320, 'reserved while pending')
		await ready()
		measures.navigationReserve = await shiftsSince(since)
		since = await navigate('#back')
		await page.waitForSelector('#to-plain')
		since = await navigate('#to-plain')
		await ready()
		measures.navigationPlain = await shiftsSince(since)
		assert.ok(measures.navigationReserve < 0.01, `no shift with the memory: ${JSON.stringify(measures)} ${JSON.stringify((await probe()).shifts)}`)
		assert.ok(measures.navigationPlain > 0.05, `the same navigation shifts without reserve: ${JSON.stringify(measures)}`)

		// 3. Second visit by a full load: the script of <head> reserves the height before the first paint.
		await load('/reserve')
		await page.waitForFunction(() => (window as unknown as { __await: AwaitProbe }).__await.first !== undefined)
		const reloaded = (await probe()).first
		assert.equal(reloaded?.state, 'pending')
		assert.equal(reloaded?.height, 320, 'the first frame already has the remembered height')
		await ready()
		measures.reloadReserve = await shiftsSince(0)
		await load('/plain')
		await ready()
		measures.reloadPlain = await shiftsSince(0)
		assert.ok(measures.reloadReserve < 0.01, `no shift on a reload with the memory: ${JSON.stringify(measures)}`)
		assert.ok(measures.reloadPlain > 0.05, JSON.stringify(measures))

		// 4. A refresh keeps the list on screen (keepPrevious), marks the zone and never empties it.
		await load('/reserve')
		await ready()
		await page.evaluate(() => {
			const probe = (window as unknown as { __await: AwaitProbe }).__await
			new MutationObserver(() => {
				probe.lists.push(document.querySelectorAll('.items li').length)
			}).observe(document.querySelector('[data-meeko-await]')!, { subtree: true, childList: true, attributes: true })
		})
		since = await navigate('#reload')
		await page.waitForSelector('[data-meeko-await][data-meeko-refreshing][aria-busy=true]')
		assert.equal(await page.locator('.items li').count(), 8)
		await releaseItems()
		await page.waitForSelector('[data-meeko-await]:not([data-meeko-refreshing]):not([aria-busy])')
		const lists = (await probe()).lists
		assert.ok(lists.length > 0 && lists.every((count) => count === 8), `the list never emptied: ${JSON.stringify(lists)}`)
		measures.refresh = await shiftsSince(since)
		assert.ok(measures.refresh < 0.01, JSON.stringify(measures))

		assert.deepEqual(await page.evaluate(() => (window as unknown as { __cspViolations: string[] }).__cspViolations), [])
		assert.deepEqual(errors, [])
		console.log(`[await e2e] layout shift (CLS) by visit: ${JSON.stringify(Object.fromEntries(Object.entries(measures).map(([name, value]) => [name, Number(value.toFixed(4))])))}`)
		await context.close()
	} finally {
		items.release.resolve()
		await closeServer(server)
		await app?.close()
		await project.remove()
	}
})

/** A button that is a link when it receives `href`, with one template for both tags. */
const dynamicButton = `<script lang="ts">
import { computed } from "@meekojs/meeko";
const props = defineProps<{ href?: string; target?: string; type?: "button" | "submit" | "reset"; disabled?: boolean; loading?: boolean }>();
const emit = defineEmits<{ click: [event: MouseEvent] }>();
const snippets = defineSnippets<{ default?: []; leading?: []; trailing?: [] }>();
const inactive = computed(() => Boolean(props.disabled || props.loading));
const rel = computed(() => props.target === "_blank" ? "noopener noreferrer" : undefined);
const state = computed(() => ({ "data-loading": props.loading ? "" : undefined, "aria-disabled": inactive.value ? "true" : undefined }));
function onClick(event: MouseEvent): void {
  if (inactive.value) {
    event.preventDefault();
    return;
  }
  emit("click", event);
}
</script>
<template>
  <component is="props.href ? 'a' : 'button'" class="button" bind="state.value" on:click="onClick"
    bind:href="inactive.value ? undefined : props.href" bind:target="props.target" bind:rel="rel.value"
    bind:type="props.type" bind:disabled="props.disabled">
    <span if="props.loading" class="button__spinner" aria-hidden="true"></span>
    <span class="button__label"><render snippet="snippets.leading" /><render snippet="snippets.default" /><render snippet="snippets.trailing" /></span>
  </component>
</template>
`

browserTest('un <component is> con etiqueta pasa de <button> a <a> al recibir href y conserva el foco y el texto', 240_000, async (browser) => {
	const project = await createTempProject('dynamic-tag-e2e')
	const root = project.root
	type ServerModule = typeof framework_server_tsTypes
	type NodeModule = typeof node_tsTypes
	let server: Server | undefined
	let app: Awaited<ReturnType<ServerModule['createServerApp']>> | undefined
	try {
		const files: Record<string, string> = {
			'package.json': '{"name":"dynamic-tag-app","private":true,"type":"module"}\n',
			'meeko.config.mjs': 'export default {};\n',
			'app/components/Button.meeko': dynamicButton,
			'app/pages/index.meeko': `<script lang="ts">
import { signal } from "@meekojs/meeko";
const href = signal("");
const clicks = signal(0);
function open(): void {
  clicks.value++;
  href.value = "/docs";
}
</script>
<template><main><Button bind:href="href.value || undefined" type="button" on:click="open"><input class="inside" value="">Abrir</Button><p id="clicks">{clicks.value}</p></main></template>
`,
		}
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
		const html = await (await fetch(`${origin}/`)).text()
		// The server renders a <button> with its type and without target or href.
		assert.match(html, /<button class="button" type="button" data-meeko="0">/)
		const page = await browser.newPage()
		const errors: string[] = []
		page.on('pageerror', (error) => errors.push(error.message))
		page.on('console', (message) => {
			if (message.type() === 'error') errors.push(message.text())
		})
		await page.goto(`${origin}/`)
		await page.waitForFunction(() => performance.getEntriesByName('meeko-hydration').length > 0)
		// The text typed in a control inside the button survives the change of tag.
		await page.locator('input.inside').fill('hola')
		await page.locator('button.button').focus()
		await page.keyboard.press('Enter')
		await page.locator('a.button').waitFor()
		assert.equal(await page.locator('#clicks').innerText(), '1')
		const link = await page.evaluate(() => {
			const active = document.activeElement as HTMLElement | null
			const anchor = document.querySelector('a.button') as HTMLAnchorElement
			return {
				focused: active === anchor,
				href: anchor.getAttribute('href'),
				type: anchor.hasAttribute('type'),
				text: anchor.innerText.trim(),
				input: (anchor.querySelector('input.inside') as HTMLInputElement).value,
				buttons: document.querySelectorAll('button.button').length,
			}
		})
		assert.deepEqual(link, { focused: true, href: '/docs', type: false, text: 'Abrir', input: 'hola', buttons: 0 })
		assert.deepEqual(errors, [])
	} finally {
		await closeServer(server)
		await app?.close()
		await project.remove()
	}
})

browserTest("un botón de una sola plantilla con 'MeekoLink' en is pasa de <button> a ruta y a enlace, y navega en el cliente", 240_000, async (browser) => {
	const project = await createTempProject('is-names-e2e')
	const root = project.root
	type ServerModule = typeof framework_server_tsTypes
	type NodeModule = typeof node_tsTypes
	let server: Server | undefined
	let app: Awaited<ReturnType<ServerModule['createServerApp']>> | undefined
	try {
		const files: Record<string, string> = {
			'package.json': '{"name":"is-names-app","private":true,"type":"module"}\n',
			'meeko.config.mjs': 'export default {};\n',
			'app/components/AppButton.meeko': polymorphicButton,
			'app/pages/about.meeko': '<template><h1 id="about">Acerca</h1></template>\n',
			'app/pages/index.meeko': `<script lang="ts">
const mode = signal<"button" | "route" | "link">("button");
const clicks = signal(0);
</script>
<template><main><AppButton bind:to="mode.value === 'route' ? '/about' : undefined" bind:href="mode.value === 'link' ? 'https://example.com/' : undefined" id="action" label="Ir" on:click="(event) => { if (mode.value === 'button') clicks.value++ }" /><p id="clicks">{clicks.value}</p><button type="button" id="to-route" on:click="() => mode.value = 'route'">ruta</button><button type="button" id="to-link" on:click="() => mode.value = 'link'">enlace</button><button type="button" id="to-button" on:click="() => mode.value = 'button'">botón</button></main></template>
`,
		}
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
		// The server renders the <button> branch, with its type and without href.
		const html = (await (await fetch(`${origin}/`)).text()).replace(/<!--[^>]*-->/g, '')
		assert.match(html, /<button id="action" type="button"[^>]*>\s*Ir\s*<\/button>/)
		assert.doesNotMatch(html, /id="action"[^>]*href/)
		const page = await browser.newPage()
		const errors: string[] = []
		page.on('pageerror', (error) => errors.push(error.message))
		page.on('console', (message) => {
			if (message.type() === 'error') errors.push(message.text())
		})
		await page.goto(`${origin}/`)
		await page.waitForFunction(() => performance.getEntriesByName('meeko-hydration').length > 0)
		await page.evaluate(() => {
			;(window as unknown as { kept: number }).kept = 1
		})
		await page.locator('button#action').click()
		assert.equal(await page.locator('#clicks').innerText(), '1')
		// 'MeekoLink': the <a> of the route, with its href and no type.
		await page.locator('#to-route').click()
		await page.locator('a#action[href="/about"]').waitFor()
		assert.equal(await page.locator('a#action').getAttribute('type'), null)
		// 'a': the external link, with its own href.
		await page.locator('#to-link').click()
		await page.locator('a#action[href="https://example.com/"]').waitFor()
		await page.locator('#to-button').click()
		await page.locator('button#action').waitFor()
		assert.equal(await page.locator('button#action').getAttribute('href'), null)
		await page.locator('#to-route').click()
		await page.locator('a#action[href="/about"]').click()
		await page.locator('#about').waitFor()
		assert.equal(await page.evaluate(() => (window as unknown as { kept?: number }).kept), 1, 'the route branch navigated in the client')
		assert.deepEqual(errors, [])
	} finally {
		await closeServer(server)
		await app?.close()
		await project.remove()
	}
})

/** Builds an app in a temporary project, serves it and gives its origin and a Chrome to `run`. */
async function withServedApp(name: string, files: Record<string, string>, run: (origin: string) => Promise<void>): Promise<void> {
	const project = await createTempProject(name)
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
		// The generated clients autoimport useApi, as meeko build and meeko check prepare them.
		if (Object.keys(files).some((file) => file.startsWith('server/'))) await prepareFrameworkTypes(root)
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
		await closeServer(server)
		await app?.close()
		await project.remove()
	}
}

browserTest('un aria-current propio en <MeekoLink> gana a la ruta en SSR, hidratación y actualizaciones, sin Hydration mismatch', 240_000, async (browser) => {
	await withServedApp(
		'link-current-e2e',
		{
			'package.json': '{"name":"link-current-app","private":true,"type":"module"}\n',
			'meeko.config.mjs': 'export default {};\n',
			'app/layouts/default.meeko': `<script lang="ts">
// The module that resolveComponent("MeekoLink") loads, here on the server as well; in lowercase, a value of is decided at run time.
import * as linkComponent from "@meekojs/meeko/builtins/link";
const values = ["step", false, undefined] as const;
const index = signal(0);
const value = computed(() => values[index.value]);
const attrs = computed(() => ({ "aria-current": value.value }));
const route = useRoute();
</script>
<template><nav>
<MeekoLink id="plain" to="/about">Plain</MeekoLink>
<MeekoLink id="written" to="/about" aria-current="date">Written</MeekoLink>
<MeekoLink id="bound" to="/about" bind:aria-current="value.value">Bound</MeekoLink>
<MeekoLink id="spread" to="/about" bind="attrs.value">Spread</MeekoLink>
<component id="named" is="'MeekoLink'" to="/about" bind:aria-current="value.value">Named</component>
<component id="resolved" is="linkComponent" to="/about" bind:aria-current="value.value">Resolved</component>
<MeekoLink id="home" to="/">Home</MeekoLink>
<button type="button" id="next" on:click="() => index.value = (index.value + 1) % values.length">next</button>
<output id="path">{route.path.value}</output>
</nav><main><MeekoOutlet /></main></template>
`,
			'app/pages/index.meeko': '<template><h1 id="index">Inicio</h1></template>\n',
			'app/pages/about.meeko': '<template><h1 id="about">Acerca</h1></template>\n',
		},
		async (origin) => {
			const html = (await (await fetch(`${origin}/about`)).text()).replace(/<!--[^>]*-->/g, '')
			const opening = (id: string): string => new RegExp(`<a [^>]*id="${id}"[^>]*>|<a id="${id}"[^>]*>`).exec(html)?.[0] ?? ''
			assert.match(opening('plain'), /aria-current="page"/)
			assert.match(opening('written'), /aria-current="date"/)
			for (const id of ['bound', 'spread', 'named', 'resolved']) {
				assert.match(opening(id), /aria-current="step"/, id)
				assert.doesNotMatch(opening(id), /aria-current="[^"]*"[^>]*aria-current=/, id)
			}

			const page = await browser.newPage()
			const errors: string[] = []
			page.on('pageerror', (error) => errors.push(error.message))
			page.on('console', (message) => {
				if (message.type() === 'error') errors.push(message.text())
			})
			await page.goto(`${origin}/about`)
			await page.waitForFunction(() => performance.getEntriesByName('meeko-hydration').length > 0)
			await page.evaluate(() => {
				;(window as unknown as { kept: number }).kept = 1
			})
			const read = () => page.evaluate(() => Object.fromEntries(['plain', 'written', 'bound', 'spread', 'named', 'resolved', 'home'].map((id) => [id, document.querySelector(`#${id}`)!.getAttribute('aria-current')])))
			const forced = (value: string | null) => ({ bound: value, spread: value, named: value, resolved: value })
			// At /about: the signal gives "step", then false, then undefined, which leaves it to the route.
			assert.deepEqual(await read(), { plain: 'page', written: 'date', home: null, ...forced('step') })
			await page.locator('#next').click()
			assert.deepEqual(await read(), { plain: 'page', written: 'date', home: null, ...forced(null) })
			await page.locator('#next').click()
			assert.deepEqual(await read(), { plain: 'page', written: 'date', home: null, ...forced('page') })
			// The value leaves it to the route, so a client navigation moves it; the written one stays.
			await page.locator('#home').click()
			await page.locator('#index').waitFor()
			assert.deepEqual(await read(), { plain: null, written: 'date', home: 'page', ...forced(null) })
			await page.locator('#next').click()
			assert.deepEqual(await read(), { plain: null, written: 'date', home: 'page', ...forced('step') })
			assert.equal(await page.evaluate(() => (window as unknown as { kept?: number }).kept), 1, 'the navigation stayed in the client')
			assert.deepEqual(errors, [])
		},
	)
})

browserTest('un each: con un módulo distinto por fila hidrata, reordena, cambia is y libera estado y escuchadores', 240_000, async (browser) => {
	await withServedApp('component-is-list-e2e', { ...componentIsListFiles }, async (origin) => {
		// SSR: each row with its own component, its props and its snippet.
		const html = (await (await fetch(`${origin}/`)).text()).replace(/<!--[^>]*-->/g, '')
		assert.match(html, /<li[^>]*data-id="role"[^>]*>\s*<div class="select"><label>Rol<select><option[^>]*>admin<\/option>/)
		assert.match(html, /<li[^>]*data-id="name"[^>]*>\s*<div class="input"><input placeholder="Nombre"/)
		assert.match(html, /<b class="slot"[^>]*>role<\/b>/)

		const page = await browser.newPage()
		const errors: string[] = []
		page.on('pageerror', (error) => errors.push(error.message))
		page.on('console', (message) => {
			if (message.type() === 'error' || /mismatch/i.test(message.text())) errors.push(message.text())
		})
		await page.addInitScript(() => {
			;(window as unknown as { lifecycle: string[] }).lifecycle = []
		})
		await page.goto(`${origin}/`)
		await page.waitForFunction(() => performance.getEntriesByName('meeko-hydration').length > 0)
		const log = (): Promise<string[]> => page.evaluate(() => (window as unknown as { lifecycle: string[] }).lifecycle.splice(0))
		const rows = (): Promise<string[]> => page.evaluate(() => [...document.querySelectorAll('li')].map((row) => `${row.dataset['id']}:${row.querySelector('.select') ? 'select' : 'input'}:${row.querySelector('.count')!.textContent}`))
		const touched = (): Promise<string | null> => page.locator('#touched').textContent()
		const row = (id: string) => page.locator(`li[data-id="${id}"]`)
		assert.deepEqual((await log()).sort(), ['mount input', 'mount select'])
		// Hydration claims the elements of SSR: the state and the on: of each row work.
		await row('role').locator('.count').click()
		await row('role').locator('.count').click()
		await row('name').locator('.count').click()
		assert.deepEqual(await rows(), ['role:select:2', 'name:input:1'])
		assert.equal(await touched(), 'select,select,input')

		// Reordering moves each row with its instance: no release, no mount, the state stays.
		await page.evaluate(() => {
			;(window as unknown as { kept: Element | null }).kept = document.querySelector('li[data-id="role"] .select')
		})
		await page.locator('#reverse').click()
		assert.deepEqual(await rows(), ['name:input:1', 'role:select:2'])
		assert.deepEqual(await log(), [])
		assert.equal(await page.evaluate(() => (window as unknown as { kept: Element | null }).kept === document.querySelector('li[data-id="role"] .select')), true)

		// New props reach the same instance.
		await page.locator('#relabel').click()
		assert.match((await row('role').locator('label').textContent()) ?? '', /^Cargo/)
		assert.deepEqual(await rows(), ['name:input:1', 'role:select:2'])
		assert.deepEqual(await log(), [])

		// An added row mounts its component, with its snippet, and renders on the client.
		await page.locator('#add').click()
		assert.deepEqual(await rows(), ['name:input:1', 'role:select:2', 'more:input:0'])
		assert.equal(await row('more').locator('input').getAttribute('placeholder'), 'Otro')
		assert.equal(await row('more').locator('.slot').textContent(), 'more')
		assert.deepEqual(await log(), ['mount input'])
		await row('more').locator('.count').click()
		assert.equal(await touched(), 'select,select,input,input')

		// A row with another module: the previous instance is released and the new one starts in its place.
		await page.locator('#swap').click()
		assert.deepEqual(await rows(), ['name:select:0', 'role:select:2', 'more:input:1'])
		assert.deepEqual(await log(), ['release input', 'mount select'])

		// A removed row releases its instance and its listeners: a kept button no longer reaches the page.
		await page.evaluate(() => {
			;(window as unknown as { kept: Element | null }).kept = document.querySelector('li[data-id="role"] .count')
		})
		const before = await touched()
		await page.locator('#remove').click()
		assert.deepEqual(await rows(), ['name:select:0', 'more:input:1'])
		assert.deepEqual(await log(), ['release select'])
		await page.evaluate(() => (window as unknown as { kept: HTMLElement }).kept.click())
		assert.equal(await touched(), before)

		// A navigation releases every row; back on the client, the page renders them again.
		await page.locator('#about').click()
		await page.locator('#about-title').waitFor()
		assert.deepEqual((await log()).sort(), ['release input', 'release select'])
		await page.locator('#home').click()
		await page.locator('li').first().waitFor()
		assert.deepEqual(await rows(), ['role:select:0', 'name:input:0'])
		assert.deepEqual((await log()).sort(), ['mount input', 'mount select'])
		assert.deepEqual(errors, [])
	})
})

browserTest('un módulo en un signal da 500 en SSR; empezar con undefined y asignarlo en el navegador funciona', 240_000, async (browser) => {
	await withServedApp(
		'module-in-signal-e2e',
		{
			'package.json': '{"name":"module-in-signal-app","private":true,"type":"module"}\n',
			'meeko.config.mjs': 'export default {};\n',
			'app/components/AppCard.meeko': '<script lang="ts">\nconst props = defineProps<{ title: string }>();\n</script>\n<template><h2 id="card">{props.title}</h2></template>\n',
			'app/pages/broken.meeko': '<script lang="ts">\nimport * as AppCard from "../components/AppCard.meeko";\nconst options = signal([{ id: "a", component: AppCard }]);\n</script>\n<template><p>{options.value.length}</p></template>\n',
			'app/pages/chooser.meeko': `<script lang="ts">
const selected = signal<ResolvedComponent<"AppCard"> | undefined>(undefined);
async function choose(): Promise<void> {
	selected.value = await resolveComponent("AppCard", { title: "Hola" });
}
</script>
<template><button type="button" id="choose" on:click="choose">Elegir</button><component if="selected.value" is="selected.value!" /></template>
`,
		},
		async (origin) => {
			assert.equal((await fetch(`${origin}/broken`)).status, 500)
			const response = await fetch(`${origin}/chooser`)
			assert.equal(response.status, 200)
			assert.doesNotMatch(await response.text(), /id="card"/)
			const page = await browser.newPage()
			const errors: string[] = []
			page.on('pageerror', (error) => errors.push(error.message))
			page.on('console', (message) => {
				if (message.type() === 'error') errors.push(message.text())
			})
			await page.goto(`${origin}/chooser`)
			await page.waitForFunction(() => performance.getEntriesByName('meeko-hydration').length > 0)
			await page.locator('#choose').click()
			assert.equal(await page.locator('#card').textContent(), 'Hola')
			assert.deepEqual(errors, [])
		},
	)
})

browserTest('al navegar a un módulo elegido en ejecución, la pasada previa espera su await useApi y no pinta la fila sin datos', 240_000, async (browser) => {
	await withServedApp(
		'is-prepass-e2e',
		{
			'package.json': '{"name":"is-prepass-app","private":true,"type":"module"}\n',
			'meeko.config.mjs': 'export default {};\n',
			'shared/schemas/items.ts': `export type Item = string;
export const items = { "~standard": { version: 1 as const, vendor: "e2e", types: undefined as unknown as { input: Item[]; output: Item[] }, validate: (value: unknown) => ({ value: value as Item[] }) } };
`,
			'server/api/items/index.get.ts': `import { items } from "../../../shared/schemas/items.js";
export default defineApiRoute({
  response: items,
  handler: async () => {
    await new Promise((done) => setTimeout(done, 400));
    return ["uno", "dos"];
  },
});
`,
			'app/components/AppData.meeko': `<script lang="ts">
const props = defineProps<{ label: string }>();
const items = await useApi("/api/items");
</script>
<template><div class="row"><b>{props.label}</b><span class="loaded">{items.data.value.join(",")}</span></div></template>
`,
			'app/components/AppPlain.meeko': '<script lang="ts">\nconst props = defineProps<{ note: string }>();\n</script>\n<template><div class="row"><i>{props.note}</i></div></template>\n',
			'app/pages/index.meeko': '<template><h1 id="home">Inicio</h1><MeekoLink id="to-list" to="/list">Lista</MeekoLink></template>\n',
			'app/pages/list.meeko': `<script lang="ts">
import * as AppData from "../components/AppData.meeko";
import * as AppPlain from "../components/AppPlain.meeko";
const options = [{ id: "plain", component: AppPlain, props: { note: "nota" } }, { id: "data", component: AppData, props: { label: "datos" } }];
</script>
<template><h1 id="list">Lista</h1><component each:of="options" each:as="option" each:key="option.id" is="option.component" bind="option.props" /><MeekoLink id="to-home" to="/">Inicio</MeekoLink></template>
`,
		},
		async (origin) => {
			// The document itself: the data is in the HTML of SSR.
			const html = (await (await fetch(`${origin}/list`)).text()).replace(/<!--[^>]*-->/g, '')
			assert.match(html, /<span class="loaded"[^>]*>uno,dos<\/span>/)

			const page = await browser.newPage()
			const errors: string[] = []
			const requests: string[] = []
			page.on('pageerror', (error) => errors.push(error.message))
			page.on('console', (message) => {
				if (message.type() === 'error') errors.push(message.text())
			})
			page.on('request', (request) => {
				if (request.resourceType() === 'fetch') requests.push(new URL(request.url()).pathname)
			})
			await page.goto(`${origin}/`)
			await page.waitForFunction(() => performance.getEntriesByName('meeko-hydration').length > 0)
			// Every state of the page while it navigates, read as soon as the DOM changes.
			await page.evaluate(() => {
				const seen: string[] = []
				;(window as unknown as { seen: string[] }).seen = seen
				new MutationObserver(() => {
					if (document.querySelector('#list')) seen.push(document.querySelector('.loaded')?.textContent ?? 'sin datos')
				}).observe(document.documentElement, { childList: true, subtree: true, characterData: true })
			})
			await page.locator('#to-list').click()
			// The old page stays until the data is there: the navigation waits for the row of the list.
			assert.equal(await page.locator('#home').count(), 1)
			await page.locator('#list').waitFor()
			assert.equal(await page.locator('.loaded').textContent(), 'uno,dos')
			const seen = await page.evaluate(() => (window as unknown as { seen: string[] }).seen)
			assert.ok(seen.length > 0)
			assert.deepEqual([...new Set(seen)], ['uno,dos'], 'the row never appears without its data')
			// One request: the data of the page brings that of the row, and the commit does not ask for it again.
			assert.deepEqual(requests, ['/list'])
			assert.equal(await page.locator('.row i').textContent(), 'nota')
			assert.deepEqual(errors, [])
		},
	)
})

const richSelectPage = `<script lang="ts">
const value = signal("b");
const label = signal("Beta");
const tone = signal("warm");
const clicks = signal(0);
const rows = signal([{ id: "x", name: "Equis" }]);
const badges = signal(["uno"]);
const show = signal(true);
function change(): void {
  label.value = "Beta 2";
  tone.value = "cold";
  badges.value = ["uno", "dos"];
}
</script>
<template><main><div if="show.value"><select id="rich" model="value"><button type="button" id="open"><selectedcontent id="chosen"></selectedcontent></button><option value="a"><span class="name">Alfa</span></option><option value="b" bind:data-tone="tone.value" on:click="() => clicks.value++"><svg viewBox="0 0 10 10" width="10" height="10"><circle cx="5" cy="5" r="4" /></svg><span class="name" bind:title="tone.value">{label.value}</span><i each:of="badges.value" each:as="badge" each:key="badge" class="badge">{badge}</i></option><option each:of="rows.value" each:as="row" each:key="row.id" bind:value="row.id"><span class="name">{row.name}</span></option></select></div><p id="out">{value.value}|{clicks.value}</p><button type="button" id="change" on:click="change">cambiar</button><button type="button" id="add" on:click="() => rows.value = [...rows.value, { id: 'z', name: 'Zeta' }]">añadir</button><button type="button" id="toggle" on:click="() => show.value = !show.value">mostrar</button></main></template>
<style>
select, select::picker(select) { appearance: base-select; }
</style>
`

browserTest('un <select> con contenido rico hidrata en la opción real, no en el clon de <selectedcontent>, se actualiza y se libera', 240_000, async (browser) => {
	await withServedApp(
		'rich-select-e2e',
		{
			'package.json': '{"name":"rich-select-app","private":true,"type":"module"}\n',
			'meeko.config.mjs': 'export default {};\n',
			'app/pages/index.meeko': richSelectPage,
		},
		async (origin) => {
			const html = await (await fetch(`${origin}/`)).text()
			assert.match(html, /<select id="rich"[^>]*><button type="button" id="open"><selectedcontent id="chosen"><\/selectedcontent><\/button>/)
			assert.match(html, /<option value="a"[^>]*><span class="name">Alfa<\/span><\/option>/)
			assert.match(html, /<svg viewBox="0 0 10 10"/)
			assert.doesNotMatch(html, /&lt;\/?span/)

			const page = await browser.newPage()
			const errors: string[] = []
			page.on('pageerror', (error) => errors.push(error.message))
			page.on('console', (message) => {
				if (message.type() === 'error') errors.push(message.text())
			})
			await page.goto(`${origin}/`)
			await page.waitForFunction(() => performance.getEntriesByName('meeko-hydration').length > 0)
			const read = () =>
				page.evaluate(() => {
					const select = document.querySelector('#rich') as HTMLSelectElement
					const option = select.querySelector('option[value="b"]') as HTMLOptionElement
					const chosen = document.querySelector('#chosen') as HTMLElement
					return {
						value: select.value,
						option: { name: option.querySelector('.name')!.textContent, title: option.querySelector('.name')!.getAttribute('title'), tone: option.getAttribute('data-tone'), badges: option.querySelectorAll('.badge').length },
						chosen: { name: chosen.querySelector('.name')?.textContent, title: chosen.querySelector('.name')?.getAttribute('title'), svg: chosen.querySelectorAll('svg circle').length, badges: chosen.querySelectorAll('.badge').length },
					}
				})
			// The browser copied the chosen static option into <selectedcontent>, with its markers.
			assert.deepEqual(await read(), {
				value: 'b',
				option: { name: 'Beta', title: 'warm', tone: 'warm', badges: 1 },
				chosen: { name: 'Beta', title: 'warm', svg: 1, badges: 1 },
			})

			// Signals, attributes and a list inside the option reach the option, and the copy stays as it was.
			await page.locator('#change').click()
			await page.waitForFunction(() => document.querySelector('#rich option[value="b"] .name')!.textContent === 'Beta 2')
			assert.deepEqual(await read(), {
				value: 'b',
				option: { name: 'Beta 2', title: 'cold', tone: 'cold', badges: 2 },
				chosen: { name: 'Beta', title: 'warm', svg: 1, badges: 1 },
			})
			await page.evaluate(() => {
				const select = document.querySelector('#rich') as HTMLSelectElement
				// The assignment makes the browser copy the option again.
				select.selectedIndex = Number(select.selectedIndex)
			})
			assert.equal((await read()).chosen.name, 'Beta 2')

			// The event is on the real option of the picker, and the model follows the choice.
			await page.locator('#rich').click()
			await page.locator('#rich option[value="b"]').click()
			assert.equal(await page.locator('#out').innerText(), 'b|1')
			await page.locator('#rich').click()
			await page.locator('#rich option[value="a"]').click()
			assert.equal(await page.locator('#out').innerText(), 'a|1')
			assert.equal((await read()).chosen.name, 'Alfa')
			assert.equal((await read()).chosen.svg, 0)

			// A row of each:of added later keeps its rich content in the select.
			await page.locator('#add').click()
			await page.locator('#rich option[value=z] .name').waitFor({ state: 'attached' })
			await page.locator('#rich').click()
			await page.locator('#rich option[value=z]').click()
			assert.equal(await page.locator('#out').innerText(), 'z|1')
			assert.equal((await read()).chosen.name, 'Zeta')

			// Released with its region: no binding runs, and it renders and hydrates again in the client.
			await page.locator('#toggle').click()
			await page.locator('#rich').waitFor({ state: 'detached' })
			await page.locator('#change').click()
			await page.locator('#toggle').click()
			await page.locator('#rich').waitFor()
			assert.equal(await page.evaluate(() => document.querySelectorAll('#rich > button > selectedcontent').length), 1)
			assert.equal(await page.evaluate(() => (document.querySelector('#rich') as HTMLSelectElement).value), 'z')
			await page.locator('#rich').click()
			await page.locator('#rich option[value="b"]').click()
			assert.equal(await page.locator('#out').innerText(), 'b|2')
			assert.equal((await read()).option.name, 'Beta 2')
			assert.deepEqual(errors, [])
			await page.close()
		},
	)
})

browserTest('el router da a su View Transition el tipo meeko-route y funciona sin tipos en los navegadores que no los tienen', 240_000, async (browser) => {
	await withServedApp(
		'route-transition-type-e2e',
		{
			'package.json': '{"name":"route-transition-type-app","private":true,"type":"module"}\n',
			'meeko.config.mjs': 'export default { viewTransitions: true };\n',
			'app/pages/index.meeko': '<template><h1 id="home">Inicio</h1><a id="to-about" href="/about">Acerca</a></template>\n',
			'app/pages/about.meeko': '<template><h1 id="about">Acerca</h1><a id="to-home" href="/">Inicio</a></template>\n',
		},
		async (origin) => {
			type Started = { options: boolean; types: string[] | null; active: boolean | null }
			const spy = (withTypes: boolean): void => {
				const scope = globalThis as unknown as { started: Started[] }
				scope.started = []
				if (!withTypes) delete (ViewTransition.prototype as unknown as { types?: unknown }).types
				const native = Document.prototype.startViewTransition as (this: Document, argument: unknown) => ViewTransition
				;(Document.prototype as unknown as { startViewTransition: unknown }).startViewTransition = function (this: Document, argument: unknown) {
					const entry: Started = { options: typeof argument === 'object', types: (argument as { types?: string[] }).types ?? null, active: null }
					scope.started.push(entry)
					const transition = native.call(this, argument)
					void transition.ready.then(
						() => {
							entry.active = document.documentElement.matches(':active-view-transition-type(meeko-route)')
						},
						() => {},
					)
					return transition
				}
			}
			const open = async (withTypes: boolean) => {
				const page = await browser.newPage()
				const errors: string[] = []
				page.on('pageerror', (error) => errors.push(error.message))
				page.on('console', (message) => {
					if (message.type() === 'error') errors.push(message.text())
				})
				await page.addInitScript(spy, withTypes)
				await page.goto(`${origin}/`)
				await page.waitForFunction(() => performance.getEntriesByName('meeko-hydration').length > 0)
				const started = (): Promise<Started[]> => page.evaluate(() => (globalThis as unknown as { started: Started[] }).started)
				return { page, errors, started }
			}

			const typed = await open(true)
			assert.deepEqual(await typed.started(), [], 'the first load does not animate')
			await typed.page.locator('#to-about').click()
			await typed.page.locator('#about').waitFor()
			await typed.page.waitForFunction(() => (globalThis as unknown as { started: Started[] }).started.at(-1)?.active !== null)
			assert.deepEqual(await typed.started(), [{ options: true, types: ['meeko-route'], active: true }])
			// History navigation has the type too, and a component's own transition does not match it.
			await typed.page.goBack()
			await typed.page.locator('#home').waitFor()
			await typed.page.waitForFunction(() => (globalThis as unknown as { started: Started[] }).started.at(-1)?.active !== null)
			assert.deepEqual((await typed.started())[1], { options: true, types: ['meeko-route'], active: true })
			const own = await typed.page.evaluate(async () => {
				const transition = document.startViewTransition({ update() {}, types: ['ui-tab'] })
				await transition.ready
				return { route: document.documentElement.matches(':active-view-transition-type(meeko-route)'), own: document.documentElement.matches(':active-view-transition-type(ui-tab)') }
			})
			assert.deepEqual(own, { route: false, own: true })
			assert.deepEqual(typed.errors, [])
			await typed.page.close()

			const old = await open(false)
			await old.page.locator('#to-about').click()
			await old.page.locator('#about').waitFor()
			const fallback = await old.started()
			assert.equal(fallback.length, 1)
			assert.equal(fallback[0]!.options, false, 'the browser without types gets the callback')
			assert.equal(fallback[0]!.types, null)
			assert.deepEqual(old.errors, [])
			await old.page.close()
		},
	)
})

browserTest('un clic hecho durante la transición de una navegación llega a su elemento', 240_000, async (browser) => {
	const page = (name: string) => `<template><h1 id="${name}">${name}</h1></template>\n`
	await withServedApp(
		'route-transition-click-e2e',
		{
			'package.json': '{"name":"route-transition-click-app","private":true,"type":"module"}\n',
			'meeko.config.mjs': 'export default { viewTransitions: true };\n',
			'app/layouts/default.meeko': `<script lang="ts">
	import { signal } from '@meekojs/meeko'

	const count = signal(0)
</script>
<template>
	<nav><a id="to-one" href="/one">Uno</a><a id="to-two" href="/two">Dos</a></nav>
	<button id="count" type="button" on:click="() => count.value++">{count.value}</button>
	<button id="off" type="button" disabled on:click="() => (count.value = 100)">No</button>
	<fieldset disabled><legend><button id="legend" type="button" on:click="() => (count.value = 7)">Leyenda</button></legend></fieldset>
	<input id="field" />
	<main><MeekoOutlet /></main>
</template>
`,
			'app/pages/index.meeko': page('home'),
			'app/pages/one.meeko': page('one'),
			'app/pages/two.meeko': page('two'),
			// Long enough for every click below to fall inside the transition.
			'app/styles/main.css': 'nav > a, button, input { display: block; height: 40px }\n::view-transition-group(root) { animation-duration: 30s }\n',
		},
		async (origin) => {
			const open = async () => {
				const tab = await browser.newPage()
				const errors: string[] = []
				tab.on('pageerror', (error) => errors.push(error.message))
				await tab.goto(`${origin}/`)
				await tab.waitForFunction(() => performance.getEntriesByName('meeko-hydration').length > 0)
				const centers = await tab.evaluate(() => {
					const found: Record<string, { x: number; y: number }> = {}
					for (const element of document.querySelectorAll('a, button, input')) {
						const box = element.getBoundingClientRect()
						found[element.id] = { x: box.left + 5, y: box.top + box.height / 2 }
					}
					return found
				})
				const move = (id: string) => tab.mouse.move(centers[id]!.x, centers[id]!.y)
				/** Resolves with the page hit-testing `<html>` everywhere: its transition is running. */
				const running = () => tab.waitForFunction(({ x, y }) => document.elementFromPoint(x, y) === document.documentElement, centers.count!)
				const press = async (id: string) => {
					await move(id)
					await tab.mouse.down()
					await tab.mouse.up()
				}
				/** Goes to /one, with nothing focused before, and leaves its transition running. */
				const start = async () => {
					await tab.evaluate(() => document.querySelector<HTMLAnchorElement>('#to-one')!.click())
					await tab.locator('#one').waitFor()
					await running()
				}
				return { tab, errors, move, press, start }
			}

			// A link: the second click of a quick reader navigates.
			const links = await open()
			await links.start()
			await links.press('to-two')
			await links.tab.locator('#two').waitFor()
			assert.equal(new URL(links.tab.url()).pathname, '/two')
			assert.deepEqual(links.errors, [])
			await links.tab.close()

			const controls = await open()
			const count = () => controls.tab.locator('#count').innerText()
			await controls.start()
			await controls.press('count')
			assert.equal(await count(), '1', 'one click, not two')
			// The transition is over, and the next click is the native one.
			await controls.press('count')
			assert.equal(await count(), '2')
			await controls.tab.close()

			for (const [id, expected] of [
				['off', '0'],
				['legend', '7'],
				['field', '0'],
			] as const) {
				const { tab, start, press } = await open()
				await start()
				await press(id)
				assert.equal(await tab.locator('#count').innerText(), expected)
				if (id === 'field') assert.equal(await tab.evaluate(() => document.activeElement?.id), 'field')
				// The ring is for the keyboard, not for a click.
				if (id === 'legend') assert.equal(await tab.evaluate(() => document.querySelector('#legend')!.matches(':focus:not(:focus-visible)')), true)
				await tab.close()
			}

			// Pressed on one element and released on another: no click for either, as without a transition. A press on the
			// link would start its native drag, which sends no release.
			const drag = await open()
			await drag.start()
			await drag.move('count')
			await drag.tab.mouse.down()
			await drag.move('to-two')
			await drag.tab.mouse.up()
			assert.equal(await drag.tab.locator('#count').innerText(), '0')
			assert.equal(new URL(drag.tab.url()).pathname, '/one')
			await drag.tab.close()

			// The transition starts with the button already down.
			const held = await open()
			await held.move('count')
			await held.tab.mouse.down()
			await held.start()
			await held.tab.mouse.up()
			assert.equal(await held.tab.locator('#count').innerText(), '1')
			assert.deepEqual(held.errors, [])
			await held.tab.close()
		},
	)
})

browserTest('un clic hecho durante una transición que no es de una navegación llega a su elemento', 240_000, async (browser) => {
	await withServedApp(
		'own-transition-click-e2e',
		{
			'package.json': '{"name":"own-transition-click-app","private":true,"type":"module"}\n',
			'app/pages/index.meeko': `<script lang="ts">
	import { signal } from '@meekojs/meeko'

	const count = signal(0)
</script>
<template><main><button id="count" type="button" on:click="() => count.value++">{count.value}</button></main></template>
`,
			'app/styles/main.css': '::view-transition-group(*) { animation-duration: 30s }\nhtml.only-main { view-transition-name: none }\nhtml.only-main main { view-transition-name: main }\nhtml.only-main::view-transition { pointer-events: none }\n',
		},
		async (origin) => {
			// What the transition captures: the whole page, as those of UI do, or only a part of it.
			for (const captured of ['page', 'main']) {
				const page = await browser.newPage()
				const errors: string[] = []
				page.on('pageerror', (error) => errors.push(error.message))
				// Before the listeners of Meeko: that press finds the transition without its first frame.
				await page.addInitScript(() => {
					// No named functions: the init script runs without the helpers of the TypeScript build.
					window.addEventListener(
						'pointerdown',
						() => {
							if (document.documentElement.classList.contains('early')) (globalThis as unknown as { early: ViewTransition }).early = document.startViewTransition(() => {})
						},
						true,
					)
				})
				await page.goto(`${origin}/`)
				await page.waitForFunction(() => performance.getEntriesByName('meeko-hydration').length > 0)
				const box = (await page.locator('#count').boundingBox())!
				const [x, y] = [box.x + box.width / 2, box.y + box.height / 2]
				await page.evaluate(async (onlyMain) => {
					document.documentElement.classList.toggle('only-main', onlyMain)
					await document.startViewTransition(() => {}).ready
				}, captured === 'main')
				assert.notEqual(await page.evaluate(([left, top]) => document.elementFromPoint(left!, top!)?.id, [x, y]), 'count', `${captured}: the transition blocks the button`)
				await page.mouse.move(x, y)
				await page.mouse.down()
				await page.mouse.up()
				assert.equal(await page.locator('#count').innerText(), '1', captured)

				// Pressed before its first frame, a transition whose promises nobody handles leaves no error.
				await page.evaluate(() => document.documentElement.classList.add('early'))
				await page.mouse.down()
				await page.mouse.up()
				await page.evaluate(async () => {
					await (globalThis as unknown as { early: ViewTransition }).early.finished
					await new Promise((resolve) => setTimeout(resolve, 50))
				})
				assert.equal(await page.locator('#count').innerText(), '2', captured)
				assert.deepEqual(errors, [])
				await page.close()
			}
		},
	)
})

browserTest('un elemento con view-transition-name que sólo está en una página se funde con el patrón :only-child de la guía', 240_000, async (browser) => {
	// The documented pattern (docs/routing-navigation-reference.md, View Transitions nativas).
	const onlyChild = [
		'@keyframes app-fade-out { to { opacity: 0 } }',
		'@keyframes app-fade-in { from { opacity: 0 } }',
		'html:active-view-transition-type(meeko-route)::view-transition-old(*):only-child { animation: 150ms ease-out both app-fade-out }',
		'html:active-view-transition-type(meeko-route)::view-transition-new(*):only-child { animation: 150ms ease-in both app-fade-in }',
	].join('\n')
	await withServedApp(
		'route-transition-only-child-e2e',
		{
			'package.json': '{"name":"route-transition-only-child-app","private":true,"type":"module"}\n',
			'meeko.config.mjs': 'export default { viewTransitions: true };\n',
			'app/layouts/site.meeko': '<template><header id="header" class="site-header">Cabecera</header><main><MeekoOutlet /></main></template>\n',
			'app/layouts/bare.meeko': '<template><main id="bare"><MeekoOutlet /></main></template>\n',
			'app/pages/index.meeko': '<script server lang="ts">\nexport const route = definePage({ layout: "site" });\n</script>\n<template><h1 id="home">Inicio</h1><a id="to-plain" href="/plain">Sin cabecera</a></template>\n',
			'app/pages/plain.meeko': '<script server lang="ts">\nexport const route = definePage({ layout: "bare" });\n</script>\n<template><h1 id="plain">Sin cabecera</h1><a id="to-home" href="/">Inicio</a></template>\n',
			// A fixed header whose group does not animate, and a long root cross-fade to look inside the transition.
			'app/styles/main.css': '.site-header { view-transition-name: header }\n::view-transition-group(header) { animation: none }\n::view-transition-group(root) { animation-duration: 10s }\n',
		},
		async (origin) => {
			type Opacity = { old: number; new: number }
			type Frame = { early: Opacity; late: Opacity }
			// Freezes every animation of each route transition halfway through a short fade and then long after it, and reads the header snapshots.
			const freeze = (): void => {
				const scope = globalThis as unknown as { frames: Frame[]; rejected: string[] }
				scope.frames = []
				scope.rejected = []
				const native = Document.prototype.startViewTransition as (this: Document, argument: unknown) => ViewTransition
				;(Document.prototype as unknown as { startViewTransition: unknown }).startViewTransition = function (this: Document, argument: unknown) {
					const transition = native.call(this, argument)
					void transition.ready.then(
						() => {
							// No inner functions: the init script runs as written, without the helpers of the TypeScript build.
							const frame = {} as Frame
							for (const [moment, time] of [
								['early', 75],
								['late', 1000],
							] as const) {
								for (const animation of document.getAnimations()) {
									animation.pause()
									animation.currentTime = time
								}
								frame[moment] = {
									old: Number(getComputedStyle(document.documentElement, '::view-transition-old(header)').opacity),
									new: Number(getComputedStyle(document.documentElement, '::view-transition-new(header)').opacity),
								}
							}
							scope.frames.push(frame)
							transition.skipTransition()
						},
						// A transition skipped before it is ready (hidden page, another transition) never gets a frame.
						(reason: unknown) => {
							scope.rejected.push(String(reason))
						},
					)
					return transition
				}
			}
			const open = async (pattern: boolean) => {
				const page = await browser.newPage()
				const errors: string[] = []
				page.on('pageerror', (error) => errors.push(error.message))
				page.on('console', (message) => {
					if (message.type() === 'error') errors.push(message.text())
				})
				await page.addInitScript(freeze)
				await page.goto(`${origin}/`)
				await page.waitForFunction(() => performance.getEntriesByName('meeko-hydration').length > 0)
				if (pattern) await page.addStyleTag({ content: onlyChild })
				const frames = (): Promise<Frame[]> => page.evaluate(() => (globalThis as unknown as { frames: Frame[] }).frames)
				const navigate = async (link: string, target: string, count: number): Promise<Frame> => {
					await page.locator(link).click()
					await page.locator(target).waitFor()
					// Bounded and explained: a transition that never reports used to leave this waiting until the whole test timed out.
					const reported = await page
						.waitForFunction(
							(length) => {
								const scope = globalThis as unknown as { frames: Frame[]; rejected: string[] }
								return scope.frames.length === length || scope.rejected.length > 0
							},
							count,
							{ timeout: 20_000 },
						)
						.then(() => undefined)
						.catch(async (error: unknown) => {
							const state = await page.evaluate(() => ({ visibility: document.visibilityState, path: location.pathname, frames: (globalThis as unknown as { frames: Frame[] }).frames.length })).catch(() => ({}))
							return `no route transition reported its frames to ${link} (expected ${count}): ${JSON.stringify(state)}; ${String(error)}`
						})
					assert.equal(reported, undefined)
					const rejected = await page.evaluate(() => (globalThis as unknown as { rejected: string[] }).rejected)
					assert.deepEqual(rejected, [], `the route transition of ${link} was skipped before it was ready`)
					return (await frames()).at(-1)!
				}
				return { page, errors, navigate }
			}

			// Without the pattern, the header that only the first layout has stays fully painted over the next page.
			const bare = await open(false)
			assert.equal((await bare.navigate('#to-plain', '#plain', 1)).late.old, 1)
			assert.deepEqual(bare.errors, [])
			await bare.page.close()

			// With it, the leaving header fades out and the arriving one fades in, while the rest of the page still animates.
			const fixed = await open(true)
			const leaving = await fixed.navigate('#to-plain', '#plain', 1)
			assert.ok(leaving.early.old > 0 && leaving.early.old < 1, `fading out at 75 ms: ${leaving.early.old}`)
			assert.equal(leaving.late.old, 0)
			assert.equal(await fixed.page.locator('#header').count(), 0)
			const arriving = await fixed.navigate('#to-home', '#home', 2)
			assert.ok(arriving.early.new > 0 && arriving.early.new < 1, `fading in at 75 ms: ${arriving.early.new}`)
			assert.equal(arriving.late.new, 1)
			assert.deepEqual(fixed.errors, [])
			await fixed.page.close()

			// Reduced motion keeps navigation without a transition, so the pattern needs no media query of its own.
			const reduced = await browser.newPage({ reducedMotion: 'reduce' })
			await reduced.addInitScript(freeze)
			await reduced.goto(`${origin}/`)
			await reduced.waitForFunction(() => performance.getEntriesByName('meeko-hydration').length > 0)
			await reduced.locator('#to-plain').click()
			await reduced.locator('#plain').waitFor()
			assert.deepEqual(await reduced.evaluate(() => (globalThis as unknown as { frames: Frame[] }).frames), [])
			await reduced.close()
		},
	)
})
