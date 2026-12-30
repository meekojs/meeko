import type { Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import type { Page } from 'playwright-core'

import assert from 'node:assert/strict'
import { readFile, stat } from 'node:fs/promises'
import { createServer } from 'node:http'
import { extname, join, resolve, sep } from 'node:path'
import test from 'node:test'
import { chromium } from 'playwright-core'

import { buildProject } from '../src/framework/project.ts'
import { staticClientAppConfig, writeStaticClientApp } from './helpers/static-app.ts'
import { createTempProject } from './helpers/temp-project.ts'

const types: Record<string, string> = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8' }

/**
 * A static host in a few lines, like Netlify: the file or the `index.html` of the folder, then the
 * first rule of `_redirects` that matches (`:name` is one segment, `*` the rest), then `404.html`
 * with status 404, always with the headers of the `/*` block of `_headers`.
 */
async function serveStatic(output: string, extraRules: readonly { pattern: RegExp; to: string; status: number }[] = []): Promise<Server> {
	const headers = Object.fromEntries(
		(await readFile(join(output, '_headers'), 'utf8'))
			.split('\n')
			.filter((line) => line.startsWith('  '))
			.map((line) => {
				const at = line.indexOf(':')
				return [line.slice(0, at).trim(), line.slice(at + 1).trim()]
			}),
	)
	const rules = [
		...extraRules,
		...(await readFile(join(output, '_redirects'), 'utf8'))
			.split('\n')
			.filter((line) => line.startsWith('/'))
			.map((line) => {
				const [from, to, status] = line.split(/\s+/) as [string, string, string]
				const pattern = from
					.split('/')
					.map((part) => (part === '*' ? '.+' : part.startsWith(':') ? '[^/]+' : part.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')))
					.join('/')
				return { pattern: new RegExp(`^${pattern}/?$`), to, status: Number(status) }
			}),
	]
	const file = async (path: string): Promise<string | undefined> => {
		const target = resolve(output, ...path.split('/').filter(Boolean).map(decodeURIComponent))
		if (target !== output && !target.startsWith(`${output}${sep}`)) return undefined
		const info = await stat(target).catch(() => undefined)
		if (info?.isFile()) return target
		if (info?.isDirectory() && (await stat(join(target, 'index.html')).catch(() => undefined))?.isFile()) return join(target, 'index.html')
		return undefined
	}
	const server = createServer((request, response) => {
		void (async () => {
			const pathname = new URL(request.url ?? '/', 'http://localhost').pathname
			let status = 200
			let found = await file(pathname)
			if (!found) {
				const rule = rules.find((candidate) => candidate.pattern.test(pathname))
				status = rule?.status ?? 404
				found = await file(rule && rule.status === 200 ? rule.to : '/404.html')
			}
			const body = found ? await readFile(found) : Buffer.from('Not Found')
			response.writeHead(found ? status : 404, { ...headers, 'content-type': found ? (types[extname(found)] ?? 'application/octet-stream') : 'text/plain' })
			response.end(body)
		})().catch((error: unknown) => {
			response.writeHead(500)
			response.end(String(error))
		})
	})
	await new Promise<void>((ready) => server.listen(0, '127.0.0.1', ready))
	return server
}

test('Chrome: una aplicación sólo render: "client" se sirve como archivos estáticos y navega en el cliente', { timeout: 240_000 }, async () => {
	const project = await createTempProject('static-spa-e2e')
	let server: Server | undefined
	const browser = await chromium.launch({
		...(process.env.MEEKO_CHROME_PATH ? { executablePath: process.env.MEEKO_CHROME_PATH } : { channel: 'chrome' as const }),
		headless: true,
	})
	try {
		await writeStaticClientApp(project.root, staticClientAppConfig)
		const built = await buildProject(project.root)
		// A stale rule of the host sends a URL of another route to the shell of /users/[id].
		server = await serveStatic(built.output, [{ pattern: /^\/files\/stale$/, to: '/users/%5Bid%5D/index.html', status: 200 }])
		const origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
		const page: Page = await browser.newPage()
		const errors: string[] = []
		page.on('pageerror', (error) => errors.push(error.message))
		// A CSP violation is a console error: the shell's inline scripts must run under the policy.
		page.on('console', (message) => {
			if (message.type() === 'error' || message.type() === 'warning') errors.push(`${message.type()}: ${message.text()}`)
		})
		// The layout that the HTML parser created, before any script runs.
		await page.addInitScript(() => {
			document.addEventListener('DOMContentLoaded', () => {
				;(window as unknown as { __shellNav: Element | null }).__shellNav = document.getElementById('nav')
			})
		})

		// A dynamic client route loaded by its URL: the host rewrites it to the route's shell.
		const first = await page.goto(`${origin}/users/42`)
		assert.equal(first?.status(), 200)
		assert.ok(first?.headers()['content-security-policy']?.includes("'sha256-"), 'the host sends the CSP of the build')
		await page.locator('#user').waitFor()
		assert.equal(await page.locator('#user').innerText(), 'Usuario 42')
		assert.equal(await page.title(), 'Usuario 42 · SPA')
		assert.equal(await page.evaluate(() => document.getElementById('nav') === (window as unknown as { __shellNav: Element | null }).__shellNav), true, 'hydration keeps the layout of the shell')
		await page.evaluate(() => {
			;(window as unknown as { marker: number }).marker = 1
		})

		// Between client pages, with the loaders in the browser and the layout kept.
		await page.locator('#to-next').click()
		await page.waitForFunction(() => document.getElementById('user')?.textContent === 'Usuario 8')
		assert.equal(new URL(page.url()).pathname, '/users/8')
		await page.locator('#nav-home').click()
		await page.waitForFunction(() => document.getElementById('home')?.textContent === 'Hola desde el navegador')
		assert.equal(await page.title(), 'Inicio · SPA')
		// To a prerendered page, whose payload is a file, and to the catch-all client route.
		await page.locator('#nav-doc').click()
		await page.waitForFunction(() => document.getElementById('doc')?.textContent === 'a')
		await page.locator('#nav-file').click()
		await page.waitForFunction(() => document.getElementById('file')?.textContent === 'a/b')
		await page.goBack()
		await page.waitForFunction(() => document.getElementById('doc')?.textContent === 'a')
		assert.equal(await page.evaluate(() => (window as unknown as { marker?: number }).marker), 1, 'every navigation stayed in the client')
		assert.equal(await page.evaluate(() => document.getElementById('nav') === (window as unknown as { __shellNav: Element | null }).__shellNav), true, 'the layout stayed mounted')

		// The route middleware of a client page runs in the browser on its first load too.
		await page.goto(`${origin}/users/blocked`)
		await page.waitForFunction(() => document.getElementById('home')?.textContent === 'Hola desde el navegador')
		assert.equal(new URL(page.url()).pathname, '/')
		assert.equal(await page.locator('#user').count(), 0)

		// The shell of another route hydrates as its own and then loads the route of the URL.
		await page.goto(`${origin}/files/stale`)
		await page.waitForFunction(() => document.getElementById('file')?.textContent === 'stale')
		assert.equal(await page.locator('#user').count(), 0)
		assert.deepEqual(errors, [])

		// A URL of a prerendered route without its page is still the host's 404; Chrome logs its status.
		const missing = await page.goto(`${origin}/docs/zz`)
		assert.equal(missing?.status(), 404)
		await page.waitForFunction(() => performance.getEntriesByName('meeko-hydration').length > 0)
		assert.equal(await page.locator('#error').innerText(), '404')
		assert.deepEqual(errors, ['error: Failed to load resource: the server responded with a status of 404 (Not Found)'])
	} finally {
		await browser.close()
		if (server) await new Promise<void>((done) => server!.close(() => done()))
		await project.remove()
	}
})

test("Chrome: with inlineScripts: false, a page under script-src 'self' applies the stored theme before it hydrates and blocks nothing", { timeout: 240_000 }, async () => {
	const project = await createTempProject('static-inline-scripts-e2e')
	let server: Server | undefined
	const browser = await chromium.launch({
		...(process.env.MEEKO_CHROME_PATH ? { executablePath: process.env.MEEKO_CHROME_PATH } : { channel: 'chrome' as const }),
		headless: true,
	})
	try {
		await writeStaticClientApp(project.root, `{ theme: true, document: { head: { script: [{ children: "window.boot = 1" }] } }, server: { adapter: "static", inlineScripts: false, headerFiles: ["_headers"], contentSecurityPolicy: { "script-src": ["'self'"] } } }`)
		const { output } = await buildProject(project.root)
		server = await serveStatic(output)
		const origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
		const page = await browser.newPage()
		const errors: string[] = []
		page.on('pageerror', (error) => errors.push(error.message))
		page.on('console', (message) => {
			if (message.type() === 'error' || message.type() === 'warning') errors.push(`${message.type()}: ${message.text()}`)
		})
		await page.addInitScript(() => {
			localStorage.setItem('meeko-theme', 'dark')
			// The first element of the body, before the module of the entry runs.
			new MutationObserver((_, observer) => {
				if (!document.body) return
				observer.disconnect()
				;(window as unknown as { __early: string }).__early = String(document.documentElement.getAttribute('data-theme'))
			}).observe(document, { childList: true, subtree: true })
		})
		for (const [path, selector] of [
			['/docs/a', '#doc'],
			['/users/42', '#user'],
		] as const) {
			const response = await page.goto(`${origin}${path}`)
			assert.equal(response?.headers()['content-security-policy'], "script-src 'self'")
			await page.waitForFunction(() => performance.getEntriesByName('meeko-hydration').length > 0)
			await page.locator(selector).waitFor()
			const state = await page.evaluate(() => ({
				early: (window as unknown as { __early: string }).__early,
				boot: (window as unknown as { boot?: number }).boot,
				inline: [...document.scripts].filter((script) => !script.src && script.type !== 'application/json').length,
				theme: document.querySelectorAll('script[src^="/assets/theme-"]').length,
			}))
			assert.deepEqual(state, { early: 'dark', boot: 1, inline: 0, theme: 1 }, path)
		}
		await page.locator('#nav-home').click()
		await page.locator('#home').waitFor()
		assert.deepEqual(errors, [])
	} finally {
		await browser.close()
		await new Promise<void>((done) => (server ? server.close(() => done()) : done()))
		await project.remove()
	}
})
