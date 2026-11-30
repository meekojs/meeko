import type { Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import type { Page } from 'playwright-core'

import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { mkdir, readdir, readFile, writeFile } from 'node:fs/promises'
import { createServer as createHttpServer } from 'node:http'
import { createServer as createNetServer } from 'node:net'
import { dirname, join, resolve } from 'node:path'
import test from 'node:test'
import { pathToFileURL } from 'node:url'

import type * as framework_server_tsTypes from '../src/framework-server.ts'
import type * as node_tsTypes from '../src/node.ts'

import { buildProject } from '../src/framework/project.ts'
import { e2eEngines, launchEngine } from './helpers/e2e-engines.ts'
import { createTempProject, linkRepositoryPackages, repositoryRoot } from './helpers/temp-project.ts'

/** A counter that a `load:lazy` tag mounts in the browser; `marker` is its template text, the one that names its chunk. */
const counter = (name: string, marker: string): string => `<script lang="ts">
import { signal } from "@meekojs/meeko";
const count = signal(0);
</script>
<template><div class="${marker}"><button type="button" id="${name}-count" on:click="() => count.value++">${name} {count.value}</button></div></template>
`

/** The components of the page and their `load:lazy` attribute. */
const modes = [
	['LazyMount', ''],
	['LazyIdle', '="idle"'],
	['LazyVisible', '="visible"'],
	['LazyInteraction', '="interaction"'],
] as const

/** Collects what the error handler of the page receives in `window.__lazyErrors`. */
const errorHandler = `import { provideErrorHandler } from "@meekojs/meeko";

provideErrorHandler((error, source) => {
  const log = ((window as unknown as { __lazyErrors?: string[] }).__lazyErrors ??= []);
  log.push(source + ": " + (error instanceof Error ? error.message : String(error)));
});`

const slot = 'min-height: 40px'

const page = `<script lang="ts">
${errorHandler}
</script>
<template>
  <h1 id="home">Home</h1>
  <section id="mount-slot" style="${slot}"><LazyMount load:lazy /></section>
  <section id="idle-slot" style="${slot}"><LazyIdle load:lazy="idle" /></section>
  <section id="interaction-slot" style="${slot}"><LazyInteraction load:lazy="interaction" /></section>
  <div style="height: 4000px"></div>
  <section id="visible-slot" style="${slot}"><LazyVisible load:lazy="visible" /></section>
  <MeekoLink to="/broken" id="to-broken">Broken</MeekoLink>
</template>
`

const brokenPage = `<script lang="ts">
import { signal } from "@meekojs/meeko";
${errorHandler}
const count = signal(0);
</script>
<template>
  <h1 id="broken">Broken</h1>
  <section id="broken-slot"><LazyBroken load:lazy /></section>
  <button type="button" id="after" on:click="() => count.value++">after {count.value}</button>
</template>
`

const broken = `<script lang="ts">
if (typeof document !== "undefined") throw new Error("lazy-setup-failed");
</script>
<template><p class="lazy-broken-marker">never</p></template>
`

async function writeApp(root: string): Promise<void> {
	const files: Record<string, string> = {
		'package.json': '{"name":"lazy-app","private":true,"type":"module"}\n',
		'meeko.config.mjs': 'export default {};\n',
		'app/layouts/default.meeko': '<template><main><MeekoOutlet /></main></template>\n',
		'app/pages/index.meeko': page,
		'app/pages/broken.meeko': brokenPage,
		...Object.fromEntries(modes.map(([name]) => [`app/components/${name}.meeko`, counter(name, `${name.toLowerCase()}-marker`)])),
		'app/components/LazyBroken.meeko': broken,
	}
	for (const [file, contents] of Object.entries(files)) {
		await mkdir(dirname(join(root, file)), { recursive: true })
		await writeFile(join(root, file), contents)
	}
	await linkRepositoryPackages(root, ['@meekojs/meeko', 'vite'])
}

const sleep = (ms: number): Promise<void> => new Promise((done) => setTimeout(done, ms))

/** The JavaScript file of `assets` whose code holds `marker`: the chunk that a lazy component lives in. */
async function chunkOf(assets: string, marker: string): Promise<string> {
	const found: string[] = []
	for (const file of await readdir(assets)) if (file.endsWith('.js') && (await readFile(join(assets, file), 'utf8')).includes(marker)) found.push(file)
	assert.equal(found.length, 1, `${marker} is in one chunk: ${found.join(', ')}`)
	return found[0]!
}

/** Collects the console errors, the uncaught errors and the JavaScript files that the page requests. */
function watch(tab: Page): { errors: string[]; requested: string[] } {
	const errors: string[] = []
	const requested: string[] = []
	tab.on('pageerror', (error) => errors.push(error.message))
	tab.on('console', (message) => {
		if (message.type() === 'error' || message.type() === 'warning') errors.push(`${message.type()}: ${message.text()}`)
	})
	tab.on('request', (request) => {
		const path = new URL(request.url()).pathname
		if (path.endsWith('.js')) requested.push(path.slice(path.lastIndexOf('/') + 1))
	})
	return { errors, requested }
}

const handled = (tab: Page): Promise<string[]> => tab.evaluate(() => (window as unknown as { __lazyErrors?: string[] }).__lazyErrors ?? [])

test('load:lazy carga cada componente en su chunk según el modo, sin errores, y un hijo que falla no rompe la página', { timeout: 420_000 }, async (context) => {
	const project = await createTempProject('lazy-load-e2e')
	type ServerModule = typeof framework_server_tsTypes
	type NodeModule = typeof node_tsTypes
	let server: Server | undefined
	let app: Awaited<ReturnType<ServerModule['createServerApp']>> | undefined
	try {
		await writeApp(project.root)
		const built = await buildProject(project.root)
		const assets = join(built.output, 'client', 'assets')
		const chunks = new Map<string, string>()
		for (const [name] of modes) chunks.set(name, await chunkOf(assets, `${name.toLowerCase()}-marker`))
		chunks.set('LazyBroken', await chunkOf(assets, 'lazy-broken-marker'))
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

		// The server leaves every slot empty, whatever the mode, and does not even preload the chunks.
		const html = await (await fetch(`${origin}/`)).text()
		for (const [name] of modes) {
			assert.ok(!html.includes(`${name.toLowerCase()}-marker`) && !html.includes(`${name}-count`), `SSR does not render ${name}`)
			assert.ok(!html.includes(chunks.get(name)!), `the HTML does not preload the chunk of ${name}`)
		}
		assert.match(html, /<section id="mount-slot"[^>]*><!--mi\d+--><!--\/m--><\/section>/)
		assert.match(html, /<section id="visible-slot"[^>]*><!--mi\d+--><!--\/m--><\/section>/)

		for (const engine of e2eEngines) {
			await context.test(engine, async () => {
				const browser = await launchEngine(engine)
				try {
					const tab = await browser.newPage({ viewport: { width: 800, height: 600 } })
					const { errors, requested } = watch(tab)
					const loaded = (name: string): boolean => requested.includes(chunks.get(name)!)
					await tab.goto(`${origin}/`)
					await tab.waitForFunction(() => performance.getEntriesByName('meeko-hydration').length > 0)

					// Default mode: it mounts with the page, from its own chunk, and responds.
					await tab.locator('#LazyMount-count').waitFor()
					assert.ok(loaded('LazyMount'), 'LazyMount asked for its own chunk')
					await tab.locator('#LazyMount-count').click()
					assert.equal(await tab.locator('#LazyMount-count').innerText(), 'LazyMount 1')

					// idle: without any interaction.
					await tab.locator('#LazyIdle-count').waitFor()
					assert.ok(loaded('LazyIdle'))
					await tab.locator('#LazyIdle-count').click()
					assert.equal(await tab.locator('#LazyIdle-count').innerText(), 'LazyIdle 1')

					// interaction and visible: nothing is requested while the user does nothing.
					await sleep(700)
					assert.equal(await tab.locator('#LazyInteraction-count').count(), 0)
					assert.ok(!loaded('LazyInteraction'), 'interaction waits for the user')
					assert.equal(await tab.locator('#LazyVisible-count').count(), 0)
					assert.ok(!loaded('LazyVisible'), 'visible waits for the slot to enter the window')

					// interaction: a click inside the slot loads it.
					const box = (await tab.locator('#interaction-slot').boundingBox())!
					await tab.mouse.click(box.x + 5, box.y + 5)
					await tab.locator('#LazyInteraction-count').waitFor()
					assert.ok(loaded('LazyInteraction'))
					assert.ok(!loaded('LazyVisible'), 'the other modes did not move')
					await tab.locator('#LazyInteraction-count').click()
					assert.equal(await tab.locator('#LazyInteraction-count').innerText(), 'LazyInteraction 1')

					// visible: scrolling the slot into the window loads it.
					await tab.locator('#visible-slot').scrollIntoViewIfNeeded()
					await tab.locator('#LazyVisible-count').waitFor()
					assert.ok(loaded('LazyVisible'))
					await tab.locator('#LazyVisible-count').click()
					assert.equal(await tab.locator('#LazyVisible-count').innerText(), 'LazyVisible 1')

					// Each chunk was requested once, each component appears once and the earlier ones kept their state.
					for (const [name] of modes) assert.equal(requested.filter((file) => file === chunks.get(name)).length, 1, `${name} chunk requested once`)
					assert.equal(await tab.locator('[id$="-count"]').count(), 4, 'each lazy component appears once')
					assert.equal(await tab.locator('#LazyMount-count').innerText(), 'LazyMount 1')
					assert.deepEqual(await handled(tab), [])
					assert.deepEqual(errors, [], 'no hydration or console errors')

					// A child whose setup throws: the error reaches the handler and the rest of the page works.
					await tab.locator('#to-broken').scrollIntoViewIfNeeded()
					await tab.locator('#to-broken').click()
					await tab.locator('#broken').waitFor()
					await tab.waitForFunction(() => ((window as unknown as { __lazyErrors?: string[] }).__lazyErrors ?? []).length > 0)
					const log = await handled(tab)
					assert.equal(log.length, 1, JSON.stringify(log))
					assert.match(log[0]!, /lazy-setup-failed/)
					assert.ok(loaded('LazyBroken'))
					await tab.locator('#after').click()
					assert.equal(await tab.locator('#after').innerText(), 'after 1', 'the page still responds')
					assert.equal(await tab.locator('.lazy-broken-marker').count(), 0)
				} finally {
					await browser.close()
				}
			})
		}
	} finally {
		if (server) await new Promise<void>((done) => server!.close(() => done()))
		await app?.close()
		await project.remove()
	}
})

async function freePort(): Promise<number> {
	const server = createNetServer()
	server.listen(0, '127.0.0.1')
	await once(server, 'listening')
	const address = server.address()
	assert.ok(address && typeof address !== 'string')
	server.close()
	await once(server, 'close')
	return address.port
}

async function until(condition: () => boolean | Promise<boolean>, message: () => string, timeout = 30_000): Promise<void> {
	const start = Date.now()
	while (!(await condition())) {
		if (Date.now() - start > timeout) throw new Error(message())
		await sleep(50)
	}
}

test('meeko dev actualiza por HMR un hijo load:lazy ya cargado, sin recargar la página y sin duplicarlo', { timeout: 420_000 }, async (context) => {
	const project = await createTempProject('lazy-load-hmr-e2e')
	await writeApp(project.root)
	const port = await freePort()
	const child = spawn(process.execPath, [join(repositoryRoot, 'dist', 'cli.js'), 'dev', project.root], {
		cwd: project.root,
		env: { ...process.env, PORT: String(port), MEEKO_HMR_PORT: String(await freePort()), MEEKO_LINK_WATCH: '0', MEEKO_EDITOR_BRIDGE: '0' },
		stdio: ['ignore', 'pipe', 'pipe'],
		windowsHide: true,
	})
	let logs = ''
	for (const stream of [child.stdout, child.stderr]) {
		stream?.on('data', (chunk: Buffer) => {
			logs += chunk.toString()
		})
	}
	context.after(async () => {
		if (child.exitCode === null && child.signalCode === null) {
			const exited = once(child, 'exit')
			child.kill('SIGINT')
			await exited
		}
		await project.remove()
	})
	await until(
		() => logs.includes(`http://localhost:${port}\n`) || child.exitCode !== null,
		() => `meeko dev did not listen: ${logs}`,
	)
	assert.equal(child.exitCode, null, logs)

	for (const engine of e2eEngines) {
		await context.test(engine, async () => {
			const browser = await launchEngine(engine)
			try {
				const tab = await browser.newPage()
				let navigations = 0
				tab.on('framenavigated', (frame) => {
					if (frame === tab.mainFrame()) navigations++
				})
				await tab.goto(`http://127.0.0.1:${port}/`)
				await tab.locator('#LazyMount-count').waitFor()
				// Without requestIdleCallback (WebKit) the idle child mounts after the 200 ms fallback.
				await tab.locator('#LazyIdle-count').waitFor()
				await tab.locator('#LazyMount-count').click()
				assert.equal(await tab.locator('#LazyMount-count').innerText(), 'LazyMount 1')
				const before = navigations
				await tab.evaluate(() => {
					;(window as unknown as { __kept: number }).__kept = 1
				})
				await writeFile(join(project.root, 'app', 'components', 'LazyMount.meeko'), counter('LazyMount', 'lazymount-marker').replace('{count.value}', `{count.value} edited-${engine}`))
				await until(
					async () => (await tab.locator('#LazyMount-count').allInnerTexts()).some((text) => text.includes(`edited-${engine}`)),
					() => `the lazy child did not update: ${logs}`,
				)
				assert.equal(await tab.locator('[id="LazyMount-count"]').count(), 1, 'the child is not duplicated')
				assert.equal(await tab.evaluate(() => (window as unknown as { __kept?: number }).__kept), 1, 'the page was not reloaded')
				assert.equal(navigations, before)
				assert.equal(await tab.locator('#LazyIdle-count').count(), 1, 'the other lazy children stay')
				await tab.locator('#LazyMount-count').click()
				assert.match(await tab.locator('#LazyMount-count').innerText(), new RegExp(`edited-${engine}`), 'the new child responds')
			} finally {
				await browser.close()
				// The next engine starts from the original component.
				await writeFile(join(project.root, 'app', 'components', 'LazyMount.meeko'), counter('LazyMount', 'lazymount-marker'))
			}
		})
	}
})
