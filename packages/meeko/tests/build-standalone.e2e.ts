import assert from 'node:assert/strict'
import { writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import test from 'node:test'
import { chromium } from 'playwright-core'

import { buildStandalone } from '../src/build.ts'
import { stylesheetReferences } from '../src/framework/inline-code.ts'
import { hostileText, writeStandaloneApp } from './helpers/standalone-app.ts'
import { tempProject } from './helpers/temp-project.ts'

test('Node: a stylesheet with megabytes of data keeps its other URLs readable', () => {
	const data = `data:font/woff2;base64,${'A'.repeat(10_000_000)}`
	assert.deepEqual(stylesheetReferences(`a{src:url(${data})}b{src:url("${data}")}c{content:'${data}'}d{src:url(/last.png)}`), ['/last.png'])
})

test('Chrome: a standalone component paints and answers a click inside a sandboxed srcdoc without network', { timeout: 240_000 }, async (context) => {
	const root = await tempProject(context, 'standalone-e2e')
	await writeStandaloneApp(root)
	await writeFile(join(root, 'meeko.config.ts'), 'export default { theme: { default: "dark" } };\n')
	await writeFile(join(root, 'app', 'styles', 'main.css'), '#note { color: rgb(7, 8, 9); }\n')
	const { html } = await buildStandalone({ root, entry: 'app/views/Panel.meeko', props: { start: 3, note: hostileText }, ui: true })

	const browser = await chromium.launch({ ...(process.env.MEEKO_CHROME_PATH ? { executablePath: process.env.MEEKO_CHROME_PATH } : { channel: 'chrome' as const }), headless: true })
	try {
		const browserContext = await browser.newContext({ offline: true })
		const page = await browserContext.newPage()
		const errors: string[] = []
		const requests: string[] = []
		page.on('pageerror', (error) => errors.push(error.message))
		page.on('console', (message) => {
			if (message.type() === 'error' || message.type() === 'warning') errors.push(message.text())
		})
		page.on('request', (request) => {
			if (!request.url().startsWith('data:')) requests.push(request.url())
		})
		// The page that hosts the view, which a route answers: there is no server.
		const host = 'http://host.test/'
		await page.route(host, (route) => route.fulfill({ contentType: 'text/html', body: '<!doctype html><title>host</title>' }))
		await page.goto(host)
		await page.evaluate((source) => {
			const frame = document.createElement('iframe')
			frame.sandbox.add('allow-scripts')
			frame.srcdoc = source
			document.body.append(frame)
		}, html)
		const frame = page.frameLocator('iframe')
		await frame.locator('#add').click()
		await frame.getByText('cargado').waitFor()
		assert.equal(await frame.locator('#add').innerText(), 'Pedidos: 4')
		assert.equal(await frame.locator('#note').innerText(), hostileText)
		assert.equal(await frame.locator('#hostile').innerText(), hostileText)
		const colors = await Promise.all(['#add', '#badge', '#note'].map((selector) => frame.locator(selector).evaluate((element) => getComputedStyle(element).color)))
		assert.deepEqual(colors, ['rgb(1, 2, 3)', 'rgb(4, 5, 6)', 'rgb(7, 8, 9)'])
		assert.equal(await frame.locator('#logo').evaluate((image) => (image as HTMLImageElement).naturalWidth), 8)
		assert.equal(await frame.locator('html').getAttribute('data-theme'), 'dark')
		assert.deepEqual([errors, requests.filter((url) => url !== host && url !== 'about:srcdoc')], [[], []])
	} finally {
		await browser.close()
	}
})
