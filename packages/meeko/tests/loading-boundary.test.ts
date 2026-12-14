import { Window as HappyWindow } from 'happy-dom'
import assert from 'node:assert/strict'
import { writeFile } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import test from 'node:test'
import { pathToFileURL } from 'node:url'

import { compile } from '../src/compiler.ts'
import { createTempProject } from './helpers/temp-project.ts'

interface TestComponent {
	renderToString(props: Record<string, unknown>): string
	hydrate(root: Element, props: Record<string, unknown>): () => void
}

const globals = globalThis as unknown as { meekoBoundaryFetch?: typeof fetch; meekoBoundaryTrack?: (promise: Promise<unknown>) => Promise<unknown> }

/** Answers `/api/notes?q=…`; `hold` keeps every answer until `open`, and `failures` answers 500 that many times. */
function installDataServer() {
	let gate: Promise<void> | undefined
	let release = (): void => {}
	const server = {
		calls: [] as string[],
		failures: 0,
		hold(): void {
			gate = new Promise((done) => {
				release = done
			})
		},
		open(): void {
			gate = undefined
			release()
		},
	}
	globals.meekoBoundaryFetch = (async (input: RequestInfo | URL) => {
		const q = new URL(String(input)).searchParams.get('q') ?? ''
		server.calls.push(q)
		if (gate) await gate
		if (server.failures > 0) {
			server.failures--
			return Response.json({ code: 'BOOM' }, { status: 500 })
		}
		return Response.json([`${q}1`, `${q}2`])
	}) as typeof fetch
	return server
}

const components = {
	// A child that waits for its data before it mounts.
	Notes: `<script lang="ts">
import { useApi } from "./data.ts";
const props = defineProps<{ q: string }>();
const notes = await useApi("/api/notes", { query: { q: props.q } });
</script>
<template><span class="notes">{notes.data.value.join(",")}</span></template>`,
	// A child that mounts at once and paints its own loading state.
	Live: `<script lang="ts">
import { useApi } from "./data.ts";
import { useBoundary } from "@meekojs/meeko/framework";
const items = useApi("/api/notes", { query: { q: "live" } });
(globalThis as any).meekoBoundaryTrack = useBoundary().track;
</script>
<template><span class="live">{items.data.value?.join(",") ?? "none"}</span><button class="refresh" on:click="() => items.refresh()">r</button></template>`,
	Host: `<script lang="ts">
import { provideErrorHandler, signal } from "@meekojs/meeko";
import * as Live from "./Live.meeko";
import * as Notes from "./Notes.meeko";
const props = defineProps<{ errors: string[]; delay?: number }>();
provideErrorHandler((error) => { props.errors.push(error instanceof Error ? error.message : String(error)); });
const show = signal(false);
const more = signal(false);
const live = signal(false);
const view = signal<"notes" | "other">("notes");
</script>
<template><MeekoBoundary class="zone" bind:delay="props.delay"><snippet name="pending"><i class="skeleton">…</i></snippet><snippet name="default" params="ready"><b class="state">{ready ? "ready" : "waiting"}</b><template if:when="show.value"><Notes if:when="view.value === 'notes'" bind:q="'a'" /></template><Notes if:when="more.value" bind:q="'late'" /><Live if:when="live.value" /></snippet></MeekoBoundary><button class="show" on:click="() => show.value = !show.value">s</button><button class="more" on:click="() => more.value = true">m</button><button class="go-live" on:click="() => live.value = true">l</button></template>`,
	// The content is written here, and two boundaries nest: the outer one waits for the inner one.
	Nested: `<script lang="ts">
import { signal } from "@meekojs/meeko";
import * as Notes from "./Notes.meeko";
const show = signal(false);
</script>
<template><button class="show" on:click="() => show.value = true">s</button><div if:when="show.value"><MeekoBoundary class="outer"><snippet name="pending"><i class="outer-skeleton">…</i></snippet><snippet name="default" params="ready"><b class="outer-state">{ready ? "ready" : "waiting"}</b><MeekoBoundary class="inner"><snippet name="pending"><i class="inner-skeleton">…</i></snippet><Notes bind:q="'a'" /></MeekoBoundary></snippet></MeekoBoundary></div></template>`,
	// A child of the page that registers a promise as its script runs, in SSR too.
	Upload: `<script lang="ts">
import { useBoundary } from "@meekojs/meeko/framework";
void useBoundary().track(new Promise((done) => setTimeout(done, 0)));
</script>
<template><span class="upload">u</span></template>`,
	Tracking: `<script lang="ts">
import * as Upload from "./Upload.meeko";
</script>
<template><MeekoBoundary class="zone"><snippet name="default" params="ready"><Upload /><b class="state">{ready ? "ready" : "waiting"}</b></snippet></MeekoBoundary></template>`,
	// The whole content arrives with the zone.
	Fresh: `<script lang="ts">
import { signal } from "@meekojs/meeko";
import * as Notes from "./Notes.meeko";
const props = defineProps<{ delay?: number }>();
const show = signal(false);
const q = signal("a");
</script>
<template><button class="show" on:click="() => show.value = !show.value">s</button><button class="change" on:click="() => q.value = 'b'">c</button><div if:when="show.value"><MeekoBoundary class="zone" bind:delay="props.delay"><snippet name="pending"><i class="skeleton">…</i></snippet><Notes bind:q="q.value" /></MeekoBoundary></div></template>`,
}

async function mount(name: keyof typeof components, props: Record<string, unknown> = {}) {
	const project = await createTempProject('boundary-test')
	const target = (path: string): string => JSON.stringify(pathToFileURL(resolve(path)).href)
	await writeFile(
		join(project.root, 'data.ts'),
		`import { createUseApi } from ${target('src/framework.ts')};
const manifest = { api: [{ clientKey: "notes", pathname: "/api/notes", method: "GET" }], rpc: [] } as const;
export const useApi = createUseApi(manifest, { baseUrl: "https://example.test", fetch: ((input, init) => (globalThis as any).meekoBoundaryFetch(input, init)) as typeof fetch });
`,
	)
	for (const [component, source] of Object.entries(components)) {
		const { code } = compile(source, join(project.root, `${component}.meeko`))
		await writeFile(
			join(project.root, `${component}.ts`),
			code
				.replaceAll('from "@meekojs/meeko/internal"', `from ${target('src/internal.ts')}`)
				.replaceAll('from "@meekojs/meeko/builtins/boundary"', `from ${target('src/builtins/boundary.compiled.ts')}`)
				.replaceAll('from "@meekojs/meeko/framework"', `from ${target('src/framework.ts')}`)
				.replaceAll('from "@meekojs/meeko"', `from ${target('src/index.ts')}`)
				.replaceAll(/from "\.\/(\w+)\.meeko"/g, 'from "./$1.ts"'),
		)
	}
	const module = (await import(pathToFileURL(join(project.root, `${name}.ts`)).href)) as TestComponent
	const window = new HappyWindow()
	const root = window.document.createElement('main')
	root.innerHTML = module.renderToString(props)
	const ssr = root.innerHTML
	const release = module.hydrate(root as unknown as Element, props)
	return {
		root,
		ssr,
		text: (selector: string): string | undefined => root.querySelector(selector)?.textContent,
		click: (selector: string): void => (root.querySelector(selector) as unknown as HTMLElement).click(),
		state: (selector = '.zone'): string | null | undefined => root.querySelector(selector)?.getAttribute('data-meeko-boundary'),
		/** Whether the content of a zone is hidden. */
		covered: (selector = '.zone'): boolean => root.querySelector(selector)!.firstElementChild!.hasAttribute('hidden'),
		async close(): Promise<void> {
			release()
			window.happyDOM.abort()
			await project.remove()
		},
	}
}

const flush = async (): Promise<void> => {
	for (let index = 0; index < 10; index++) await new Promise((done) => setTimeout(done, 0))
}

test('a zone shows its pending snippet while a child written by its parent loads, then the child', async () => {
	const server = installDataServer()
	const page = await mount('Fresh')
	try {
		server.hold()
		page.click('.show')
		assert.equal(page.state(), 'pending', 'in the same task: nothing paints without the loading state')
		assert.equal(page.text('.skeleton'), '…')
		assert.equal(page.covered(), true)
		assert.equal(page.root.querySelector('.zone')?.getAttribute('aria-busy'), 'true')
		server.open()
		await flush()
		assert.equal(page.state(), 'ready')
		assert.equal(page.text('.notes'), 'a1,a2')
		assert.equal(page.root.querySelector('.skeleton'), null)
		assert.equal(page.covered(), false)

		// Other data empties the region: the loading state comes back.
		server.hold()
		page.click('.change')
		assert.equal(page.text('.skeleton'), '…')
		server.open()
		await flush()
		assert.equal(page.text('.notes'), 'b1,b2')
	} finally {
		await page.close()
	}
})

test('what loads later inside visible content leaves it in sight and only turns ready off', async () => {
	const server = installDataServer()
	const page = await mount('Host', { errors: [] })
	try {
		assert.match(page.ssr, /data-meeko-boundary="ready"/)
		assert.equal(page.text('.state'), 'ready')
		server.hold()
		page.click('.more')
		assert.equal(page.text('.state'), 'waiting')
		assert.equal(page.root.querySelector('.skeleton'), null)
		assert.equal(page.covered(), false)
		server.open()
		await flush()
		assert.equal(page.text('.state'), 'ready')
		assert.equal(page.text('.notes'), 'late1,late2')
	} finally {
		await page.close()
	}
})

test('useApi without await, its reloads and a tracked promise turn ready off without hiding anything', async () => {
	const server = installDataServer()
	const page = await mount('Host', { errors: [] })
	try {
		server.hold()
		page.click('.go-live')
		assert.equal(page.text('.state'), 'waiting')
		assert.equal(page.text('.live'), 'none')
		server.open()
		await flush()
		assert.equal(page.text('.state'), 'ready')
		server.hold()
		page.click('.refresh')
		assert.equal(page.text('.state'), 'waiting')
		assert.equal(page.covered(), false)
		server.open()
		await flush()
		assert.equal(page.text('.state'), 'ready')

		const failed = Promise.reject(new Error('upload'))
		const tracked = globals.meekoBoundaryTrack!(failed)
		assert.equal(page.text('.state'), 'waiting')
		await assert.rejects(tracked, /upload/, 'the rejection belongs to the caller')
		await flush()
		assert.equal(page.text('.state'), 'ready')
	} finally {
		await page.close()
	}
})

test('a promise tracked in a script leaves the HTML of SSR ready, and is waited for in the browser', async () => {
	const page = await mount('Tracking')
	try {
		assert.match(page.ssr, /data-meeko-boundary="ready"/)
		assert.match(page.ssr, /class="state"[^>]*>(<!--[^>]*-->)*ready/)
		assert.equal(page.text('.state'), 'waiting')
		await flush()
		assert.equal(page.text('.state'), 'ready')
	} finally {
		await page.close()
	}
})

test('a child that fails shows the notice, still reaches the error handler, and retry loads it again', async () => {
	const server = installDataServer()
	const errors: string[] = []
	const page = await mount('Host', { errors })
	try {
		server.failures = 1
		page.click('.show')
		await flush()
		assert.equal(page.state(), 'error')
		assert.equal(page.text('.state'), 'waiting')
		assert.match(page.text('[role="alert"]') ?? '', /No se pudo cargar el contenido/)
		assert.equal(errors.length, 1)
		page.click('[role="alert"] button')
		await flush()
		assert.equal(page.state(), 'ready')
		assert.equal(page.text('.notes'), 'a1,a2')
		assert.equal(page.root.querySelector('[role="alert"]'), null)
		assert.deepEqual(server.calls, ['a', 'a'])

		// A failed child that leaves takes its notice with it.
		page.click('.show')
		server.failures = 1
		page.click('.show')
		await flush()
		assert.equal(page.state(), 'error')
		page.click('.show')
		assert.equal(page.state(), 'ready')
	} finally {
		await page.close()
	}
})

test('closing the region while it loads leaves the boundary ready', async () => {
	const server = installDataServer()
	const page = await mount('Host', { errors: [] })
	try {
		server.hold()
		page.click('.show')
		assert.equal(page.state(), 'pending')
		page.click('.show')
		assert.equal(page.state(), 'ready')
		server.open()
		await flush()
		assert.equal(page.state(), 'ready')
		assert.equal(page.root.querySelector('.notes'), null)
	} finally {
		await page.close()
	}
})

test('an outer boundary is not ready while an inner one loads, and only the inner one shows it', async () => {
	const server = installDataServer()
	const page = await mount('Nested')
	try {
		server.hold()
		page.click('.show')
		assert.equal(page.text('.outer-state'), 'waiting')
		assert.equal(page.covered('.outer'), false)
		assert.equal(page.root.querySelector('.outer-skeleton'), null)
		assert.equal(page.text('.inner-skeleton'), '…')
		server.open()
		await flush()
		assert.equal(page.text('.outer-state'), 'ready')
		assert.equal(page.state('.inner'), 'ready')
	} finally {
		await page.close()
	}
})

test('delay: a load that ends before it never shows the pending snippet', async (context) => {
	const server = installDataServer()
	const page = await mount('Fresh', { delay: 200 })
	const settle = async (): Promise<void> => {
		for (let index = 0; index < 10; index++) await new Promise((done) => setImmediate(done))
	}
	context.mock.timers.enable({ apis: ['setTimeout'] })
	try {
		server.hold()
		page.click('.show')
		context.mock.timers.tick(199)
		assert.equal(page.root.querySelector('.skeleton'), null)
		assert.equal(page.state(), 'pending')
		context.mock.timers.tick(1)
		assert.equal(page.text('.skeleton'), '…')
		server.open()
		await settle()
		assert.equal(page.text('.notes'), 'a1,a2')

		server.hold()
		page.click('.change')
		server.open()
		await settle()
		context.mock.timers.tick(1_000)
		assert.equal(page.root.querySelector('.skeleton'), null)
		assert.equal(page.text('.notes'), 'b1,b2')
	} finally {
		context.mock.timers.reset()
		await page.close()
	}
})
