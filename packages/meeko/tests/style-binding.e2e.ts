import type { Server } from 'node:http'
import type { AddressInfo } from 'node:net'

import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { mkdir, writeFile } from 'node:fs/promises'
import { createServer } from 'node:http'
import { dirname, join, resolve } from 'node:path'
import test from 'node:test'
import { pathToFileURL } from 'node:url'
import { chromium } from 'playwright-core'

import type * as framework_server_tsTypes from '../src/framework-server.ts'
import type * as node_tsTypes from '../src/node.ts'

import { buildProject } from '../src/framework/project.ts'
import { createTempProject, linkRepositoryPackages } from './helpers/temp-project.ts'

const page = `<script lang="ts">
const tone = signal("rgb(124, 58, 237)");
const on = signal(true);
const gap = signal("1px");
const attrs = signal<Record<string, string>>({ style: "padding: 3px", title: "a" });
</script>
<template><main>
<p id="fixed" style="color: rgb(1, 2, 3)">fixed</p>
<p id="text" style="margin: 0" bind:style="\`color: \${tone.value}; --tone: \${tone.value}\`">text</p>
<p id="object" bind:style="{ backgroundColor: tone.value, '--space': on.value ? '8px' : undefined }">object</p>
<p id="spread" bind="attrs.value">spread</p>
<p id="gap" style="display: grid" bind:style="\`gap: \${gap.value}; row-gap: 5px\`">gap</p>
<component is="on.value ? 'em' : 'strong'" id="tag" bind:style="\`color: \${tone.value}\`">tag</component>
<button id="recolor" type="button" on:click="() => { tone.value = 'rgb(14, 116, 144)'; gap.value = '2px'; on.value = !on.value; attrs.value = { style: 'padding: 5px', title: 'b' } }">recolor</button>
</main></template>`

interface Probe {
	color: string
	background: string
	padding: string
	margin: string
	tone: string
	space: string
	imperative: string
}

test('Chrome: bind:style applies and updates its declarations through CSSOM under a strict CSP and keeps the properties of other scripts', { timeout: 240_000 }, async () => {
	const project = await createTempProject('style-binding-e2e')
	type ServerModule = typeof framework_server_tsTypes
	type NodeModule = typeof node_tsTypes
	let server: Server | undefined
	let app: Awaited<ReturnType<ServerModule['createServerApp']>> | undefined
	try {
		const files = { 'meeko.config.ts': 'export default {};\n', 'app/pages/index.meeko': page }
		for (const [file, contents] of Object.entries(files)) {
			await mkdir(dirname(join(project.root, file)), { recursive: true })
			await writeFile(join(project.root, file), contents)
		}
		await linkRepositoryPackages(project.root, ['@meekojs/meeko', 'vite'])
		const built = await buildProject(project.root)
		const { createServerApp } = (await import(pathToFileURL(resolve('dist/framework-server.js')).href)) as ServerModule
		const { createNodeAssetReader, toNodeListener } = (await import(pathToFileURL(resolve('dist/node.js')).href)) as NodeModule
		const output = (await import(pathToFileURL(join(built.output, 'index.mjs')).href)) as Pick<Parameters<ServerModule['createServerApp']>[0], 'load' | 'manifest'>
		const nonce = randomUUID().replaceAll('-', '')
		// No 'unsafe-inline': the browser keeps every style="…" attribute without applying it.
		const policy = `default-src 'self'; script-src 'self' 'nonce-${nonce}'; style-src 'self' 'nonce-${nonce}'; img-src 'self' data:; connect-src 'self'; object-src 'none'; base-uri 'none'`
		app = await createServerApp({
			manifest: output.manifest,
			load: output.load,
			production: false,
			assets: createNodeAssetReader({ root: join(built.output, 'client'), assets: output.manifest.assets ?? {} }),
			document: { nonce: () => nonce },
		})
		const running = app
		server = createServer(
			toNodeListener(async (request) => {
				const response = await running.fetch(request)
				const headers = new Headers(response.headers)
				headers.set('content-security-policy', policy)
				return new Response(response.body, { status: response.status, statusText: response.statusText, headers })
			}),
		)
		await new Promise<void>((ready) => server!.listen(0, '127.0.0.1', ready))
		const origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
		const html = await (await fetch(origin)).text()
		// SSR is unchanged: one attribute with the static and the dynamic declarations.
		assert.match(html, /<p id="text" style="margin: 0; color: rgb\(124, 58, 237\); --tone: rgb\(124, 58, 237\)"/)
		assert.match(html, /<p id="spread" style="padding: 3px" title="a"/)
		const browser = await chromium.launch({ ...(process.env.MEEKO_CHROME_PATH ? { executablePath: process.env.MEEKO_CHROME_PATH } : { channel: 'chrome' as const }), headless: true })
		try {
			const tab = await browser.newPage()
			const errors: string[] = []
			tab.on('pageerror', (error) => errors.push(error.message))
			tab.on('console', (message) => {
				if (message.type() === 'error' && !/Content Security Policy/.test(message.text())) errors.push(message.text())
			})
			await tab.addInitScript(() => {
				const violations: string[] = []
				Object.assign(window, { __cspViolations: violations })
				document.addEventListener('securitypolicyviolation', (event) => violations.push(event.effectiveDirective))
			})
			await tab.goto(origin, { waitUntil: 'domcontentloaded' })
			await tab.waitForFunction(() => performance.getEntriesByName('meeko-hydration').length > 0)
			const probe = (selector: string): Promise<Probe> =>
				tab.locator(selector).evaluate((element: HTMLElement) => {
					const computed = getComputedStyle(element)
					return {
						color: computed.color,
						background: computed.backgroundColor,
						padding: computed.paddingTop,
						margin: computed.marginTop,
						tone: computed.getPropertyValue('--tone').trim(),
						space: computed.getPropertyValue('--space').trim(),
						imperative: element.style.getPropertyValue('--imperative'),
					}
				})
			// The policy works: a static attribute with no binding stays unapplied.
			assert.notEqual((await probe('#fixed')).color, 'rgb(1, 2, 3)')
			// Hydration applied the dynamic declarations, and the static ones written beside them.
			const hydrated = await probe('#text')
			assert.deepEqual([hydrated.color, hydrated.margin, hydrated.tone], ['rgb(124, 58, 237)', '0px', 'rgb(124, 58, 237)'])
			assert.equal((await probe('#object')).background, 'rgb(124, 58, 237)')
			assert.equal((await probe('#object')).space, '8px')
			assert.equal((await probe('#spread')).padding, '3px')
			assert.equal((await probe('#tag')).color, 'rgb(124, 58, 237)')
			const blockedOnLoad = await tab.evaluate(() => (window as unknown as { __cspViolations: string[] }).__cspViolations.length)
			assert.ok(blockedOnLoad > 0, 'the policy did not block the style attributes')

			// Another script writes on the same elements, as a popover writes its offset.
			await tab.evaluate(() => {
				for (const id of ['text', 'object', 'spread', 'tag']) document.getElementById(id)!.style.setProperty('--imperative', '7px')
			})
			await tab.locator('#recolor').click()
			await tab.locator('strong#tag').waitFor()
			const text = await probe('#text')
			assert.deepEqual([text.color, text.margin, text.tone, text.imperative], ['rgb(14, 116, 144)', '0px', 'rgb(14, 116, 144)', '7px'])
			const object = await probe('#object')
			assert.deepEqual([object.background, object.space, object.imperative], ['rgb(14, 116, 144)', '', '7px'])
			const spread = await probe('#spread')
			assert.deepEqual([spread.padding, spread.imperative], ['5px', '7px'])
			assert.equal(await tab.locator('#spread').getAttribute('title'), 'b')
			// `gap` resets `row-gap`, which shares no prefix with it: the longhand after it keeps the value of the text.
			assert.deepEqual(await tab.locator('#gap').evaluate((element: HTMLElement) => [getComputedStyle(element).columnGap, getComputedStyle(element).rowGap]), ['2px', '5px'])
			// A new tag is a new element parsed from HTML: hydration applies its declarations again.
			assert.equal((await probe('strong#tag')).color, 'rgb(14, 116, 144)')

			// Only the parser's style attributes were blocked: CSSOM writes are not violations.
			const violations = await tab.evaluate(() => (window as unknown as { __cspViolations: string[] }).__cspViolations)
			assert.deepEqual([...new Set(violations)], ['style-src-attr'])
			assert.deepEqual(errors, [])
		} finally {
			await browser.close()
		}
	} finally {
		if (server) await new Promise<void>((done) => server!.close(() => done()))
		await app?.close()
		await project.remove()
	}
})
