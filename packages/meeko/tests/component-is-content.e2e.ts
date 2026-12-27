import type { Server } from 'node:http'
import type { AddressInfo } from 'node:net'

import assert from 'node:assert/strict'
import { mkdir, writeFile } from 'node:fs/promises'
import { createServer } from 'node:http'
import { dirname, join, resolve } from 'node:path'
import test from 'node:test'
import { pathToFileURL } from 'node:url'
import { chromium } from 'playwright-core'

import type * as framework_server_tsTypes from '../src/framework-server.ts'
import type * as node_tsTypes from '../src/node.ts'

import { buildProject } from '../src/framework/project.ts'
import { withBrowserSession } from '../src/testing/browser-session.ts'
import { createTempProject, linkRepositoryPackages } from './helpers/temp-project.ts'

const testTimeoutMs = 240_000

test('Chrome: <component is> with content hydrates it, keeps it reactive and recreates it when is changes', { timeout: testTimeoutMs }, async () => {
	const project = await createTempProject('component-is-content-e2e')
	type ServerModule = typeof framework_server_tsTypes
	type NodeModule = typeof node_tsTypes
	let server: Server | undefined
	let app: Awaited<ReturnType<ServerModule['createServerApp']>> | undefined
	try {
		const view = (tag: string, kind: string, step: number) => `<script lang="ts">
const props = defineProps<{ title: string }>();
const snippets = defineSnippets<{ default: []; actions?: [close: () => void] }>();
const closed = signal(0);
</script>
<template><${tag} class="${kind}"><h2>{props.title}</h2><render snippet="snippets.default" /><render snippet="snippets.actions" args="() => closed.value += ${step}" /><em class="closed">{closed.value}</em></${tag}></template>`
		const files = {
			'meeko.config.ts': 'export default {};\n',
			'app/components/Panel.meeko': view('aside', 'panel', 1),
			'app/components/Sheet.meeko': view('section', 'sheet', 10),
			// Counts the releases of the instances that were mounted, not of a render pass.
			'app/components/Probe.meeko': `<script lang="ts">
const props = defineProps<{ n: number }>();
let mounted = false;
onMounted(() => { mounted = true; });
onCleanup(() => {
  if (mounted) {
    const state = globalThis as typeof globalThis & { __contentReleases?: number };
    state.__contentReleases = (state.__contentReleases ?? 0) + 1;
  }
});
</script>
<template><i class="probe">{props.n}</i></template>`,
			'app/pages/index.meeko': `<script lang="ts">
import type { Component } from "@meekojs/meeko";
import * as Panel from "../components/Panel.meeko";
import * as Sheet from "../components/Sheet.meeko";
const views: Record<"panel" | "sheet", Component<{ title: string }, { default: []; actions?: [close: () => void] }>> = { panel: Panel, sheet: Sheet };
const kind = signal<"panel" | "sheet">("panel");
const count = signal(0);
</script>
<template><main><component is="views[kind.value]" bind:title="'T' + count.value"><p class="body">Cuenta {count.value}</p><Probe bind:n="count.value" /><snippet name="actions" params="close"><button type="button" class="close" on:click="close">Cerrar</button></snippet></component><button type="button" id="inc" on:click="() => count.value++">+</button><button type="button" id="swap" on:click="() => kind.value = kind.value === 'panel' ? 'sheet' : 'panel'">swap</button></main></template>`,
		}
		for (const [file, contents] of Object.entries(files)) {
			await mkdir(dirname(join(project.root, file)), { recursive: true })
			await writeFile(join(project.root, file), contents)
		}
		await linkRepositoryPackages(project.root, ['@meekojs/meeko', 'vite'])
		const built = await buildProject(project.root)
		const { createServerApp } = (await import(pathToFileURL(resolve('dist/framework-server.js')).href)) as ServerModule
		const { createNodeAssetReader, toNodeListener } = (await import(pathToFileURL(resolve('dist/node.js')).href)) as NodeModule
		const output = (await import(pathToFileURL(join(built.output, 'index.mjs')).href)) as Pick<Parameters<ServerModule['createServerApp']>[0], 'load' | 'manifest'>
		app = await createServerApp({ manifest: output.manifest, load: output.load, production: false, assets: createNodeAssetReader({ root: join(built.output, 'client'), assets: output.manifest.assets ?? {} }) })
		const running = app
		server = createServer(toNodeListener((request) => running.fetch(request)))
		await new Promise<void>((ready) => server!.listen(0, '127.0.0.1', ready))
		const origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
		const html = await (await fetch(origin)).text()
		assert.match(html, /<aside class="panel"/)
		assert.match(html, /class="body"/)
		assert.match(html, /class="close"/)
		const browser = await chromium.launch({ ...(process.env.MEEKO_CHROME_PATH ? { executablePath: process.env.MEEKO_CHROME_PATH } : { channel: 'chrome' as const }), headless: true })
		try {
			await withBrowserSession(
				'chromium-component-is-content',
				async () => browser,
				async (session) => {
					const page = await session.newPage()
					const errors: string[] = []
					page.on('pageerror', (error) => errors.push(error.message))
					page.on('console', (message) => {
						if (message.type() === 'error') errors.push(message.text())
					})
					await page.goto(origin, { waitUntil: 'domcontentloaded' })
					await page.waitForFunction(() => performance.getEntriesByName('meeko-hydration').length > 0)
					// The SSR nodes of the content stay and react to the parent's state.
					await page.evaluate(() => ((globalThis as typeof globalThis & { __body?: Element | null }).__body = document.querySelector('p.body')))
					await page.locator('#inc').click()
					assert.equal(await page.locator('p.body').textContent(), 'Cuenta 1')
					assert.equal(await page.locator('aside h2').textContent(), 'T1')
					assert.equal(await page.evaluate(() => (globalThis as typeof globalThis & { __body?: Element | null }).__body === document.querySelector('p.body')), true)
					// The named snippet receives the child's function.
					await page.locator('button.close').click()
					assert.equal(await page.locator('aside em.closed').textContent(), '1')
					// Changing is releases the old content and renders it again in the new component.
					await page.locator('#swap').click()
					assert.equal(await page.locator('aside').count(), 0)
					assert.equal(await page.locator('section.sheet p.body').textContent(), 'Cuenta 1')
					assert.equal(await page.evaluate(() => (globalThis as typeof globalThis & { __contentReleases?: number }).__contentReleases), 1)
					await page.locator('button.close').click()
					assert.equal(await page.locator('section.sheet em.closed').textContent(), '10')
					await page.locator('#inc').click()
					assert.equal(await page.locator('i.probe').textContent(), '2')
					assert.deepEqual(errors, [])
				},
				{ timeout: testTimeoutMs },
			)
		} finally {
			await browser.close()
		}
	} finally {
		if (server) await new Promise<void>((done) => server!.close(() => done()))
		await app?.close()
		await project.remove()
	}
})
