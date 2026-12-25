import { Window as HappyWindow } from 'happy-dom'
import assert from 'node:assert/strict'
import { writeFile } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import test, { after, before, mock } from 'node:test'
import { pathToFileURL } from 'node:url'

import type { ClientComponent } from '../src/app/runtime/client.ts'
import type * as client_tsTypes from '../src/app/runtime/client.ts'
import type { RouteRecord } from '../src/app/runtime/router.ts'
import type * as framework_render_tsTypes from '../src/server/runtime/framework-render.ts'

import { createRouteManifest } from '../src/app/runtime/router.ts'
import { compile } from '../src/compiler.ts'
import { createTempProject } from './helpers/temp-project.ts'

const fileUrl = (path: string): string => pathToFileURL(resolve(path)).href

/** The runtime as the compiled pages import it, by file URL: one instance for pages, server and browser. */
const runtime = async () => ({
	...((await import(fileUrl('src/server/runtime/framework-render.ts'))) as typeof framework_render_tsTypes),
	...((await import(fileUrl('src/app/runtime/client.ts'))) as typeof client_tsTypes),
})

const SERVER_NOW = Date.UTC(2026, 11, 24, 12)
const SECOND = 1_000
const MINUTE = 60 * SECOND

const setupLog = (): string[] => (globalThis as unknown as { timeLog: string[] }).timeLog

const page = `<script lang="ts">
import { signal } from "@meekojs/meeko";
import { useRelativeTime } from "@meekojs/meeko/framework";
import * as Child from "./child.meeko";
const date = signal(${SERVER_NOW - 5 * SECOND});
const recent = useRelativeTime(date);
const older = useRelativeTime(() => new Date(${SERVER_NOW - 5 * MINUTE}), { locale: "en" });
const invalid = useRelativeTime("not a date");
const shown = signal(true);
(globalThis as unknown as { timeLog: string[] }).timeLog.push(recent.value + "|" + older.value);
</script>
<template><p class="recent">{recent.value}</p><p class="older">{older.value}</p><p class="invalid">{invalid.value}</p><div if="shown.value"><Child /></div><button class="touch" on:click="() => { date.value = Date.now(); }">t</button><button class="hide" on:click="() => { shown.value = false; }">h</button></template>`

const child = `<script lang="ts">
import { useRelativeTime } from "@meekojs/meeko/framework";
const when = useRelativeTime("${new Date(SERVER_NOW - 10 * MINUTE).toISOString()}");
</script>
<template><span class="child">{when.value}</span></template>`

const routes: readonly RouteRecord[] = createRouteManifest([{ id: '/', file: 'page.meeko', layouts: [] }])

const modules: Record<string, ClientComponent> = {}
let removeProject = async (): Promise<void> => {}

before(async () => {
	const project = await createTempProject('relative-time-test')
	removeProject = () => project.remove()
	const runtimePath = (path: string): string => JSON.stringify(fileUrl(path))
	// The child first, so the page imports a written module.
	for (const [file, source] of [
		['child.meeko', child],
		['page.meeko', page],
	] as const) {
		const code = compile(source, join(project.root, file))
			.code.replace(`from "@meekojs/meeko/internal"`, `from ${runtimePath('src/internal.ts')}`)
			.replace(`from "@meekojs/meeko/framework"`, `from ${runtimePath('src/framework.ts')}`)
			.replace(`from "@meekojs/meeko"`, `from ${runtimePath('src/index.ts')}`)
			.replace(/from "\.\/(\w+)\.meeko"/g, 'from "./$1.ts"')
		const target = join(project.root, file.replace(/\.meeko$/, '.ts'))
		await writeFile(target, code)
		modules[file] = (await import(pathToFileURL(target).href)) as ClientComponent
	}
})

after(() => removeProject())

/** Fake clock that also knows the delays of the timers of the relative times still pending. */
function fakeClock(): { pending(): number[]; restore(): void } {
	mock.timers.enable({ apis: ['setTimeout', 'Date'], now: SERVER_NOW })
	const { setTimeout: set, clearTimeout: clear } = globalThis
	const timers = new Map<unknown, number>()
	globalThis.setTimeout = ((run: () => void, delay: number) => {
		const id: unknown = set(() => {
			timers.delete(id)
			run()
		}, delay)
		if (delay === SECOND || delay === MINUTE) timers.set(id, delay)
		return id
	}) as typeof globalThis.setTimeout
	globalThis.clearTimeout = ((id: Parameters<typeof clear>[0]) => {
		timers.delete(id)
		clear(id)
	}) as typeof clear
	return {
		pending: () => [...timers.values()],
		restore: () => {
			globalThis.setTimeout = set
			globalThis.clearTimeout = clear
			mock.timers.reset()
		},
	}
}

/** Renders on the server in Spanish and hydrates `later`, as a page that took that long to start. */
async function boot(later: number, pending: () => number[]) {
	;(globalThis as unknown as { timeLog: string[] }).timeLog = []
	const { createFrameworkHandler, mountClientApp } = await runtime()
	const errors: unknown[] = []
	const server = createFrameworkHandler({ routes, loadPage: async (file) => modules[file]!, document: { config: { lang: 'es' } }, onError: (error) => void errors.push(error) })
	const url = 'https://example.test/'
	const response = await server(new Request(url, { headers: { accept: 'text/html' } }))
	const html = await response.text()
	assert.equal(response.status, 200)
	const serverTimers = pending()
	const browser = new HappyWindow({ url })
	browser.document.write(html)
	const root = browser.document.getElementById('app')! as unknown as Element
	mock.timers.tick(later)
	const app = await mountClientApp({
		routes,
		root,
		payload: browser.document.getElementById('meeko-payload')!.textContent!,
		loadPage: async (file) => modules[file]!,
		onNavigationError: () => {},
		onError: (error) => void errors.push(error),
		browser: browser as unknown as Window,
	})
	const text = (selector: string): string | null | undefined => root.querySelector(selector)?.textContent
	const click = (selector: string): void => (root.querySelector(selector) as unknown as HTMLButtonElement).click()
	const setHidden = (hidden: boolean): void => {
		Object.defineProperty(browser.document, 'hidden', { configurable: true, get: () => hidden })
		browser.document.dispatchEvent(new browser.Event('visibilitychange'))
	}
	return { app, browser, errors, text, click, setHidden, serverTimers }
}

test('the server creates no timer, hydration paints its text and then catches up', async () => {
	const clock = fakeClock()
	try {
		const { app, browser, errors, text, serverTimers } = await boot(2 * MINUTE, clock.pending)

		assert.deepEqual(serverTimers, [])
		assert.deepEqual(setupLog(), ['ahora|5 minutes ago', 'ahora|5 minutes ago'])
		assert.equal(text('.recent'), 'hace 2 minutos')
		assert.equal(text('.older'), '7 minutes ago')
		assert.equal(text('.child'), 'hace 12 minutos')
		assert.equal(text('.invalid'), '')
		assert.deepEqual(errors, [])
		app.dispose()
		browser.happyDOM.abort()
	} finally {
		clock.restore()
	}
})

test('one shared timer ticks every second near a date and every minute otherwise', async () => {
	const clock = fakeClock()
	try {
		const { app, browser, text, click } = await boot(2 * MINUTE, clock.pending)
		assert.deepEqual(clock.pending(), [MINUTE])

		// A new date from the source changes the text at once and speeds the timer up.
		click('.touch')
		assert.equal(text('.recent'), 'ahora')
		assert.deepEqual(clock.pending(), [SECOND])

		for (let second = 0; second < 60; second++) mock.timers.tick(SECOND)
		assert.equal(text('.recent'), 'hace 1 minuto')
		assert.deepEqual(clock.pending(), [MINUTE])

		mock.timers.tick(MINUTE)
		assert.equal(text('.recent'), 'hace 2 minutos')
		assert.equal(text('.older'), '9 minutes ago')
		app.dispose()
		browser.happyDOM.abort()
	} finally {
		clock.restore()
	}
})

test('a hidden page has no timer and catches up when it is shown; unmounting every instance leaves none', async () => {
	const clock = fakeClock()
	try {
		const { app, browser, text, click, setHidden } = await boot(0, clock.pending)

		setHidden(true)
		assert.deepEqual(clock.pending(), [])
		mock.timers.tick(3 * MINUTE)
		setHidden(false)
		assert.equal(text('.recent'), 'hace 3 minutos')
		assert.deepEqual(clock.pending(), [MINUTE])

		click('.hide')
		assert.deepEqual(clock.pending(), [MINUTE], 'the other instances keep the timer')
		app.dispose()
		assert.deepEqual(clock.pending(), [])
		browser.happyDOM.abort()
	} finally {
		clock.restore()
	}
})
