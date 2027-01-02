import { Window as HappyWindow } from 'happy-dom'
import assert from 'node:assert/strict'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import test from 'node:test'
import { pathToFileURL } from 'node:url'

import type { ClientComponent } from '../src/app/runtime/client.ts'
import type * as client_tsTypes from '../src/app/runtime/client.ts'
import type * as hmr_tsTypes from '../src/app/runtime/hmr.ts'
import type { RouteRecord } from '../src/app/runtime/router.ts'
import type * as suspense_tsTypes from '../src/app/runtime/suspense.ts'
import type * as framework_render_tsTypes from '../src/server/runtime/framework-render.ts'

import { createRouteManifest } from '../src/app/runtime/router.ts'
import { compile } from '../src/compiler.ts'

const fileUrl = (path: string): string => pathToFileURL(resolve(path)).href

/** The runtime as the compiled components import it, by file URL: one instance of every module. */
const runtime = async () => ({
	...((await import(fileUrl('src/server/runtime/framework-render.ts'))) as typeof framework_render_tsTypes),
	...((await import(fileUrl('src/app/runtime/client.ts'))) as typeof client_tsTypes),
	...((await import(fileUrl('src/app/runtime/suspense.ts'))) as typeof suspense_tsTypes),
})

interface TestComponent extends ClientComponent {
	renderToString(props: Record<string, unknown>): string
	hydrate(root: Element, props: Record<string, unknown>): () => void
	readonly __hotId?: string
}

interface DataServer {
	calls: string[]
	signals: AbortSignal[]
	gate: Promise<void> | undefined
	/** Suffix of every answer, so a test can tell new data from a copy. */
	version: string
}

const globals = globalThis as unknown as {
	meekoLateData?: DataServer
	meekoLateFetch?: typeof fetch
	meekoLog?: string[]
	meekoSocketFactory?: (url: string) => WebSocket
	window?: unknown
}

function installDataServer(): DataServer {
	const server: DataServer = { calls: [], signals: [], gate: undefined, version: '' }
	globals.meekoLateData = server
	globals.meekoLateFetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
		const url = new URL(String(input))
		server.calls.push(`${init?.method ?? 'GET'} ${url.pathname}${url.search}`)
		if (init?.signal) server.signals.push(init.signal)
		if (server.gate) await server.gate
		const q = url.searchParams.get('q') ?? ''
		if (q === 'boom') return Response.json({ code: 'BOOM' }, { status: 500 })
		return Response.json([`${q}1${server.version}`, `${q}2${server.version}`])
	}) as typeof fetch
	return server
}

const dataModule = (framework: string): string => `import { createUseApi } from ${framework};
const manifest = { api: [{ clientKey: "notes", pathname: "/api/notes", method: "GET" }], rpc: [] } as const;
const globals = globalThis as unknown as { meekoLateFetch: typeof fetch };
export const useApi = createUseApi(manifest, { baseUrl: "https://example.test", fetch: ((input, init) => globals.meekoLateFetch(input, init)) as typeof fetch });
`

/** A state of the application that a component reads and writes without declaring it. */
const filterModule = (meeko: string): string => `import { effect, signal } from ${meeko};
export const filter = signal("a");
export const setFilter = (next: string): void => { filter.value = next; };
export const useFolderFilter = (read: () => string): void => { effect(() => { filter.value = read(); }); };
`

const notes = `<script lang="ts">
import { onMounted } from "@meekojs/meeko";
import { useApi } from "./data.ts";
const props = defineProps<{ q: string; log: string[] }>();
const notes = await useApi("/api/notes", { query: { q: props.q } });
onMounted(() => { props.log.push(\`mounted:\${props.q}\`); });
</script>
<template><span class="notes">{notes.data.value.join(",")}</span></template>`

const host = `<script lang="ts">
import { provideErrorHandler, signal } from "@meekojs/meeko";
import * as Notes from "./Notes.meeko";
const props = defineProps<{ log: string[]; errors: string[] }>();
provideErrorHandler((error, source) => { props.errors.push(\`\${source}:\${error instanceof Error ? error.message : String(error)}\`); });
const show = signal(false);
const q = signal("a");
const rows = signal<string[]>([]);
</script>
<template><section><div class="shown" if="show.value"><Notes bind:q="q.value" bind:log="props.log" /></div><ul><li each:of="rows.value" each:as="row" each:key="row"><Notes bind:q="row" bind:log="props.log" /></li></ul><button class="toggle" on:click="() => show.value = !show.value">t</button><button class="add" on:click="() => rows.value = [...rows.value, 'r' + rows.value.length]">a</button><button class="boom" on:click="() => q.value = 'boom'">b</button></section></template>`

const ready = `<script lang="ts">
import { onMounted } from "@meekojs/meeko";
const emit = defineEmits<{ ready: [] }>();
onMounted(() => emit("ready"));
</script>
<template><span>hijo</span></template>`

const readyParent = `<script lang="ts">
import { signal } from "@meekojs/meeko";
import * as Ready from "./Ready.meeko";
const log = signal<string[]>([]);
const more = signal(false);
</script>
<template><ol><li each:of="log.value" each:as="entry">{entry}</li></ol><Ready on:ready="() => log.value = [...log.value, 'x']" /><p class="summary">{log.value.join(", ") || "vacío"}</p><div if="more.value"><Ready on:ready="() => log.value = [...log.value, 'y']" /></div><p class="tail">{log.value.length}</p><button class="more" on:click="() => more.value = true">m</button></template>`

const plainChild = `<script lang="ts">
const props = defineProps<{ label: string }>();
</script>
<template><b>{props.label}</b></template>`

const unexposedRef = `<script lang="ts">
import { provideErrorHandler } from "@meekojs/meeko";
import * as Plain from "./Plain.meeko";
const props = defineProps<{ errors: string[] }>();
provideErrorHandler((error, source) => { props.errors.push(\`\${source}:\${error instanceof Error ? error.message : String(error)}\`); });
const kid = await useElementRef("kid");
props.errors.push(\`resolved:\${String(kid)}\`);
</script>
<template><Plain ref:kid bind:label="'k'" /></template>`

/** Optional data requested as a generated project does, or with a `fetch` of its own. */
const optionalNotes = (options: string): string => `<script lang="ts">
import { createBrowserClientOptions, createUseApi } from "@meekojs/meeko/framework";
const useApi = createUseApi({ api: [{ clientKey: "notes", pathname: "/api/notes", method: "GET" }], rpc: [] }, ${options});
const props = defineProps<{ q: string; log: string[] }>();
const notes = await useApi("/api/notes", {}, { optional: true });
</script>
<template><span class="notes">{notes.data.value ? "data" : "none"}:{notes.error.value?.message}</span></template>`

/** Compiles components inside the repository against the source runtime. */
async function load(sources: Record<string, string>, hot = false): Promise<{ modules: Record<string, TestComponent>; cleanup: () => Promise<void> }> {
	await mkdir(resolve('.meeko'), { recursive: true })
	const directory = await mkdtemp(resolve('.meeko', 'late-mount-test-'))
	const target = (path: string): string => JSON.stringify(pathToFileURL(resolve(path)).href)
	await writeFile(join(directory, 'data.ts'), dataModule(target('src/framework.ts')))
	await writeFile(join(directory, 'filter.ts'), filterModule(target('src/index.ts')))
	for (const [name, source] of Object.entries(sources)) {
		const code = compile(source, join(directory, `${name}.meeko`), { hot })
			.code.replace(`from "@meekojs/meeko/internal"`, `from ${target('src/internal.ts')}`)
			.replace(`from "@meekojs/meeko/framework"`, `from ${target('src/framework.ts')}`)
			.replace(`from "@meekojs/meeko"`, `from ${target('src/index.ts')}`)
			.replaceAll(/from "\.\/(\w+)\.meeko"/g, `from "./$1.ts"`)
		await writeFile(join(directory, `${name}.ts`), code)
	}
	const modules: Record<string, TestComponent> = {}
	for (const name of Object.keys(sources)) modules[name] = (await import(pathToFileURL(join(directory, `${name}.ts`)).href)) as TestComponent
	return { modules, cleanup: () => rm(directory, { recursive: true, force: true }) }
}

const flush = async (): Promise<void> => {
	for (let index = 0; index < 10; index++) await new Promise((resolve) => setTimeout(resolve, 0))
}

type Root = { querySelector(selector: string): { textContent: string | null; click?: () => void } | null; querySelectorAll(selector: string): ArrayLike<{ textContent: string | null }> }

function click(root: Root, selector: string): void {
	;(root.querySelector(selector) as unknown as HTMLElement).click()
}

/** Opens a gate that holds every request until the returned function runs. */
function hold(data: DataServer): () => void {
	let open!: () => void
	data.gate = new Promise((resolve) => {
		open = resolve
	})
	return () => {
		data.gate = undefined
		open()
	}
}

async function hydrateHost(modules: Record<string, TestComponent>, window: HappyWindow) {
	const log: string[] = []
	const errors: string[] = []
	const root = window.document.createElement('main')
	root.innerHTML = modules['Host']!.renderToString({ log, errors })
	const release = modules['Host']!.hydrate(root as unknown as Element, { log, errors })
	return { log, errors, root: root as unknown as Root, release }
}

test('a component that an if: shows later waits for its awaited data in an empty region, then renders and mounts', async () => {
	const data = installDataServer()
	const { modules, cleanup } = await load({ Notes: notes, Host: host })
	const window = new HappyWindow()
	try {
		const { log, errors, root, release } = await hydrateHost(modules, window)
		const open = hold(data)
		click(root, '.toggle')
		assert.equal(root.querySelector('.shown')?.textContent, '', 'the region stays empty while the data loads')
		await flush()
		assert.deepEqual(data.calls, ['GET /api/notes?q=a'])
		assert.equal(root.querySelector('.notes'), null)
		assert.deepEqual(log, [], 'nothing mounts before the data arrives')
		open()
		await flush()
		assert.equal(root.querySelector('.notes')?.textContent, 'a1,a2')
		assert.deepEqual(log.splice(0), ['mounted:a'])
		assert.deepEqual(data.calls.splice(0), ['GET /api/notes?q=a'], 'the mount reads the loaded data instead of requesting it again')
		assert.deepEqual(errors, [])

		// Shown again: a new instance loads again (there is no application cache outside mountClientApp).
		click(root, '.toggle')
		click(root, '.toggle')
		await flush()
		assert.equal(root.querySelector('.notes')?.textContent, 'a1,a2')
		assert.deepEqual(log.splice(0), ['mounted:a'])
		release()
	} finally {
		window.happyDOM.abort()
		await cleanup()
	}
})

test('new props mount again a component that awaits data, and development says it once; without await it stays mounted', async () => {
	installDataServer()
	const list = (request: string): string => notes.replace('await useApi("/api/notes", { query: { q: props.q } })', request).replace('<span', '<input class="field"><span').replace('notes.data.value.join(",")', '(notes.data.value ?? []).join(",")')
	const parent = `<script lang="ts">
import { signal } from "@meekojs/meeko";
import * as Awaited from "./Awaited.meeko";
import * as Plain from "./Plain.meeko";
const props = defineProps<{ log: string[]; plainLog: string[] }>();
const show = signal(false);
const q = signal("a");
</script>
<template><div if="show.value"><p class="awaited"><Awaited bind:q="q.value" bind:log="props.log" /></p><p class="plain"><Plain bind:q="q.value" bind:log="props.plainLog" /></p></div><button class="show" on:click="() => show.value = true">s</button><button class="next" on:click="() => q.value += '-'">n</button></template>`
	const request = 'useApi("/api/notes", () => ({ query: { q: props.q } }))'
	const { modules, cleanup } = await load({ Awaited: list(`await ${request}`), Plain: list(request), Parent: parent })
	const window = new HappyWindow()
	const warned: string[] = []
	const original = console.warn
	const mode = process.env.NODE_ENV
	console.warn = (message: string) => void warned.push(message)
	try {
		const props = { log: [] as string[], plainLog: [] as string[] }
		const root = window.document.createElement('main')
		root.innerHTML = modules['Parent']!.renderToString(props)
		const release = modules['Parent']!.hydrate(root as unknown as Element, props)
		click(root as unknown as Root, '.show')
		await flush()
		const fields = (): unknown[] => ['.awaited .field', '.plain .field'].map((selector) => root.querySelector(selector))
		const [awaited, plain] = fields()
		assert.deepEqual(warned, [], 'the first mount says nothing')
		for (const [text, environment, warnings] of [
			['a-1,a-2', 'production', 0],
			['a--1,a--2', 'development', 1],
			['a---1,a---2', 'development', 1],
		] as const) {
			process.env.NODE_ENV = environment
			click(root as unknown as Root, '.next')
			await flush()
			assert.deepEqual([root.querySelector('.awaited')?.textContent, root.querySelector('.plain')?.textContent], [text, text])
			assert.equal(warned.length, warnings, environment)
		}
		assert.notEqual(fields()[0], awaited)
		assert.equal(fields()[1], plain)
		assert.deepEqual([props.log, props.plainLog], [['mounted:a', 'mounted:a-', 'mounted:a--', 'mounted:a---'], ['mounted:a']])
		assert.match(warned[0]!, /^\[meeko\] Parent\.meeko:\d+:\d+.*: new props \(q\) mounted this component again because its script awaits data\./)
		assert.match(warned[0]!, /add keep-mounted to its <script>/)
		release()
	} finally {
		console.warn = original
		if (mode === undefined) delete process.env.NODE_ENV
		else process.env.NODE_ENV = mode
		window.happyDOM.abort()
		await cleanup()
	}
})

for (const { name, attribute, kept, copy } of [
	{ name: 'new props mount again a component that awaits data its request does not take from them, with its children', attribute: '', kept: false, copy: 'a-' },
	{ name: 'with keep-mounted the same component stays, and a child keeps the prop it copied', attribute: ' keep-mounted', kept: true, copy: 'a' },
]) {
	test(name, async () => {
		installDataServer()
		const copied = `<script lang="ts">
import { signal } from "@meekojs/meeko";
const props = defineProps<{ text: string }>();
const text = signal(props.text);
</script>
<template><u class="copy">{text.value}</u></template>`
		const child = `<script lang="ts"${attribute}>
import { signal } from "@meekojs/meeko";
import * as Copy from "./Copy.meeko";
import { useApi } from "./data.ts";
const props = defineProps<{ label: string }>();
const notes = await useApi("/api/notes", { query: { q: "fixed" } });
const own = signal(0);
</script>
<template><div class="child"><input class="field"><b class="label">{props.label}</b><Copy bind:text="props.label" /><i class="own">{own.value}</i><s class="data">{notes.data.value.join(",")}</s><button class="own-add" on:click="() => own.value++">o</button></div></template>`
		const parent = `<script lang="ts">
import { signal } from "@meekojs/meeko";
import * as Child from "./Child.meeko";
const label = signal("a");
const show = signal(false);
</script>
<template><div if="show.value"><Child bind:label="label.value" /></div><button class="show" on:click="() => show.value = true">s</button><button class="next" on:click="() => label.value += '-'">n</button></template>`
		const { modules, cleanup } = await load({ Copy: copied, Child: child, Parent: parent })
		const window = new HappyWindow()
		try {
			const root = window.document.createElement('main')
			root.innerHTML = modules['Parent']!.renderToString({})
			const release = modules['Parent']!.hydrate(root as unknown as Element, {})
			const view = root as unknown as Root
			click(view, '.show')
			await flush()
			assert.equal(view.querySelector('.label')?.textContent, 'a')
			const field = root.querySelector('.field')
			click(view, '.own-add')
			click(view, '.next')
			await flush()
			assert.equal(view.querySelector('.label')?.textContent, 'a-', 'the new prop reaches the binding')
			assert.equal(root.querySelector('.field') === field, kept, 'the nodes')
			assert.equal(view.querySelector('.copy')?.textContent, copy)
			assert.equal(view.querySelector('.own')?.textContent, '1')
			assert.equal(view.querySelector('.data')?.textContent, 'fixed1,fixed2')
			release()
		} finally {
			window.happyDOM.abort()
			await cleanup()
		}
	})
}

test('a new each: row with an awaited component mounts once its data loads', async () => {
	const data = installDataServer()
	const { modules, cleanup } = await load({ Notes: notes, Host: host })
	const window = new HappyWindow()
	try {
		const { log, errors, root, release } = await hydrateHost(modules, window)
		const open = hold(data)
		click(root, '.add')
		await flush()
		assert.equal(root.querySelectorAll('li').length, 1)
		assert.equal(root.querySelectorAll('li')[0]!.textContent, '')
		open()
		await flush()
		assert.equal(root.querySelectorAll('li')[0]!.textContent, 'r01,r02')
		click(root, '.add')
		await flush()
		assert.deepEqual(
			[...Array.from(root.querySelectorAll('li'))].map((row) => row.textContent),
			['r01,r02', 'r11,r12'],
		)
		assert.deepEqual(log, ['mounted:r0', 'mounted:r1'])
		assert.deepEqual(data.calls, ['GET /api/notes?q=r0', 'GET /api/notes?q=r1'])
		assert.deepEqual(errors, [])
		release()
	} finally {
		window.happyDOM.abort()
		await cleanup()
	}
})

test('a failed load of a component that mounts later reaches the nearest provideErrorHandler and leaves the page working', async () => {
	installDataServer()
	const { modules, cleanup } = await load({ Notes: notes, Host: host })
	const window = new HappyWindow()
	try {
		const { log, errors, root, release } = await hydrateHost(modules, window)
		click(root, '.toggle')
		await flush()
		assert.equal(root.querySelector('.notes')?.textContent, 'a1,a2')
		// New props that need other data: the child is released and mounts again once they load.
		click(root, '.boom')
		await flush()
		assert.equal(errors.length, 1, errors.join('\n'))
		assert.match(errors[0]!, /^mounted:/)
		assert.equal(root.querySelector('.notes'), null, 'the failed child leaves its region empty')
		click(root, '.add')
		await flush()
		assert.equal(root.querySelectorAll('li')[0]!.textContent, 'r01,r02', 'the rest of the page keeps working')
		assert.deepEqual(log, ['mounted:a', 'mounted:r0'])
		release()
	} finally {
		window.happyDOM.abort()
		await cleanup()
	}
})

for (const { name, options = '{ ...createBrowserClientOptions(), baseUrl: "https://example.test" }', failure = new TypeError('Failed to fetch'), browser = true, shown, reported } of [
	{ name: 'a request without an answer leaves data empty and the component mounts', shown: 'none:Failed to fetch', reported: [] },
	{ name: 'a cancelled request still fails', failure: new DOMException('Cancelled', 'AbortError'), shown: undefined, reported: ['mounted:Cancelled'] },
	{ name: 'an error of the project in its own fetch still fails', options: '{ baseUrl: "https://example.test", fetch: async () => undefined.missing }', shown: undefined, reported: [/^mounted:.*undefined/] },
	{ name: 'a request without an answer on the server still fails', browser: false, shown: undefined, reported: ['mounted:Failed to fetch'] },
] as { name: string; options?: string; failure?: Error; browser?: boolean; shown: string | undefined; reported: (string | RegExp)[] }[]) {
	test(`optional: ${name}`, async (t) => {
		const { modules, cleanup } = await load({ Notes: optionalNotes(options), Host: host })
		const window = new HappyWindow()
		t.mock.method(globalThis, 'fetch', () => Promise.reject(failure))
		if (browser) Object.defineProperty(globalThis, 'document', { configurable: true, value: window.document })
		try {
			const { errors, root, release } = await hydrateHost(modules, window)
			click(root, '.toggle')
			await flush()
			assert.equal(root.querySelector('.notes')?.textContent, shown)
			assert.equal(errors.length, reported.length)
			for (const [index, expected] of reported.entries()) {
				if (typeof expected === 'string') assert.equal(errors[index], expected)
				else assert.match(errors[index]!, expected)
			}
			release()
		} finally {
			Reflect.deleteProperty(globalThis, 'document')
			await window.happyDOM.close()
			await cleanup()
		}
	})
}

test('a component released before its data arrives is cancelled without effects', async () => {
	const data = installDataServer()
	const { modules, cleanup } = await load({ Notes: notes, Host: host })
	const window = new HappyWindow()
	try {
		const { log, errors, root, release } = await hydrateHost(modules, window)
		const open = hold(data)
		click(root, '.toggle')
		await flush()
		assert.equal(data.calls.length, 1)
		click(root, '.toggle')
		assert.equal(root.querySelector('.shown'), null)
		assert.equal(data.signals[0]!.aborted, true, 'the request is aborted')
		open()
		await flush()
		assert.equal(root.querySelector('.notes'), null)
		assert.deepEqual(log, [])
		assert.deepEqual(errors, [])
		release()
	} finally {
		window.happyDOM.abort()
		await cleanup()
	}
})

test('renderToString outside the framework still throws MEEKO_SUSPENDED for a component without its data', async () => {
	installDataServer()
	const { modules, cleanup } = await load({ Notes: notes })
	try {
		const { SuspendedRenderError } = await runtime()
		assert.throws(
			() => modules['Notes']!.renderToString({ q: 'a', log: [] }),
			(error: unknown) => error instanceof SuspendedRenderError && error.code === 'MEEKO_SUSPENDED',
		)
	} finally {
		await cleanup()
	}
})

test("a child's onMounted runs once its parent has hydrated, so writing parent state never breaks the hydration", async () => {
	const { modules, cleanup } = await load({ Ready: ready, Parent: readyParent })
	const window = new HappyWindow()
	try {
		const root = window.document.createElement('main')
		root.innerHTML = modules['Parent']!.renderToString({})
		const release = modules['Parent']!.hydrate(root as unknown as Element, {})
		const view = root as unknown as Root
		assert.deepEqual(
			Array.from(view.querySelectorAll('li')).map((row) => row.textContent),
			['x'],
		)
		assert.equal(view.querySelector('.summary')?.textContent, 'x')
		assert.equal(view.querySelector('.tail')?.textContent, '1')
		// A later mount defers its callbacks until it has finished too.
		click(view, '.more')
		assert.deepEqual(
			Array.from(view.querySelectorAll('li')).map((row) => row.textContent),
			['x', 'y'],
		)
		assert.equal(view.querySelector('.summary')?.textContent, 'x, y')
		release()
	} finally {
		window.happyDOM.abort()
		await cleanup()
	}
})

test('await useElementRef on a component without defineExpose rejects with MEEK080 at run time', async () => {
	const { modules, cleanup } = await load({ Plain: plainChild, Unexposed: unexposedRef })
	const window = new HappyWindow()
	try {
		const errors: string[] = []
		const root = window.document.createElement('main')
		root.innerHTML = modules['Unexposed']!.renderToString({ errors })
		const release = modules['Unexposed']!.hydrate(root as unknown as Element, { errors })
		await flush()
		assert.equal(errors.length, 1, errors.join('\n'))
		assert.match(errors[0]!, /^mounted:MEEK080: await useElementRef\("kid"\)/)
		release()
	} finally {
		window.happyDOM.abort()
		await cleanup()
	}
})

test('the compiler marks data awaits and the components a template renders', () => {
	const marks = (source: string): string => /export const hasDataAwait[^\n]*\nexport const __meekoChildren[^\n]*/.exec(compile(source, 'Marks.meeko').code)![0]
	assert.match(marks(notes), /hasDataAwait: boolean = true;\nexport const __meekoChildren: \(\(\) => readonly unknown\[\]\) \| null = \(\) => \[\];/)
	assert.match(marks(host), /hasDataAwait: boolean = false;[\s\S]*= \(\) => \[Notes\];/)
	const layout = `<script lang="ts">\nconst props = defineProps<{ outlet: unknown }>();\n</script><template><main><component is="props.outlet"></component></main></template>`
	assert.match(marks(layout), /= \(\) => \[\];/, "a layout's outlet is not a dynamic child")
	const dynamic = `<script lang="ts">\nimport * as A from "./A.meeko";\nconst pick = A;\n</script><template><component is="pick"></component></template>`
	assert.match(marks(dynamic), /= null;/)
	const browserOnly = `<script lang="ts">\nconst field = await useElementRef("field");\n</script><template><input ref:field></template>`
	assert.match(marks(browserOnly), /hasDataAwait: boolean = false;/, 'a browser await is not a data await')
})

const routes: readonly RouteRecord[] = createRouteManifest([
	{ id: '/', file: 'Home.meeko', layouts: [] },
	{ id: '/live', file: 'Live.meeko', layouts: [] },
	{ id: '/plain', file: 'Plain.meeko', layouts: [] },
])

const home = `<script lang="ts">
</script>
<template><p class="home">home</p></template>`

const live = `<script lang="ts">
import { effect, onMounted } from "@meekojs/meeko";
import { useSocketClient } from "@meekojs/meeko/framework";
import { useApi } from "./data.ts";
const g = globalThis as unknown as { meekoLog: string[]; meekoSocketFactory: (url: string) => WebSocket };
g.meekoLog.push("setup");
const chat = typeof window === "undefined" ? undefined : useSocketClient("ws://example.test/chat", { clientToServer: {}, serverToClient: {} }, { webSocketFactory: g.meekoSocketFactory });
effect(() => { g.meekoLog.push("effect"); });
onMounted(() => { g.meekoLog.push("mounted"); });
const notes = await useApi("/api/notes", { query: { q: "live" } });
</script>
<template><p class="live">{notes.data.value.join(",")}:{chat ? chat.state.value : "ssr"}</p></template>`

const plainPage = `<script lang="ts">
const g = globalThis as unknown as { meekoLog: string[] };
g.meekoLog.push("plain");
</script>
<template><p class="plain">plain</p></template>`

/** Renders `/` in the server and hydrates it as the framework does, with its resource cache. */
async function mountApp(modules: Record<string, TestComponent>, browser: HappyWindow) {
	const { createFrameworkHandler, mountClientApp } = await runtime()
	const loadPage = async (file: string): Promise<TestComponent> => modules[file.replace(/\.meeko$/, '')]!
	const server = createFrameworkHandler({ routes, loadPage })
	browser.document.write(await (await server(new Request('https://example.test/', { headers: { accept: 'text/html' } }))).text())
	globals.window = browser
	const root = browser.document.getElementById('app')! as unknown as Element
	const app = await mountClientApp({
		routes,
		root,
		payload: browser.document.getElementById('meeko-payload')!.textContent!,
		loadPage,
		onNavigationError: (error) => {
			throw error
		},
		browser: browser as unknown as Window,
	})
	return { app, root: root as unknown as Root }
}

for (const { name, attribute, mounted, kept, typed, warnings } of [
	{ name: 'keep-mounted updates in place a component whose awaited request reads a prop', attribute: ' keep-mounted', mounted: ['mounted'], kept: true, typed: 'draft', warnings: 0 },
	{ name: 'without keep-mounted the same component mounts again', attribute: '', mounted: ['mounted', 'mounted'], kept: false, typed: '', warnings: 1 },
]) {
	test(`${name}, after SSR and hydration`, async (t) => {
		const data = installDataServer()
		const list = `<script lang="ts"${attribute}>
import { onMounted, signal } from "@meekojs/meeko";
import { useApi } from "./data.ts";
const props = defineProps<{ folder: string }>();
const list = await useApi("/api/notes", () => ({ query: { q: props.folder } }));
const clicks = signal(0);
onMounted(() => { (globalThis as unknown as { meekoLog: string[] }).meekoLog.push("mounted"); });
</script>
<template><input class="field"><button class="own" on:click="() => clicks.value++">{clicks.value}</button><p class="list">{props.folder}:{list.data.value.join(",")}</p></template>`
		const page = `<script lang="ts">
import { signal } from "@meekojs/meeko";
import * as List from "./List.meeko";
const folder = signal("a");
</script>
<template><button class="next" on:click="() => folder.value = 'b'">b</button><List bind:folder="folder.value" /></template>`
		const { modules, cleanup } = await load({ List: list, Home: page })
		const warn = t.mock.method(console, 'warn', () => {})
		const mode = process.env.NODE_ENV
		process.env.NODE_ENV = 'development'
		globals.meekoLog = []
		const browser = new HappyWindow({ url: 'https://example.test/' })
		try {
			const { app, root } = await mountApp(modules, browser)
			assert.equal(root.querySelector('.list')?.textContent, 'a:a1,a2')
			assert.deepEqual(data.calls.splice(0), ['GET /api/notes?q=a'], 'the hydration reads the data of the HTML')
			const field = root.querySelector('.field') as unknown as HTMLInputElement
			field.value = 'draft'
			click(root, '.own')

			const open = hold(data)
			click(root, '.next')
			await flush()
			if (kept) assert.equal(root.querySelector('.list')?.textContent, 'b:a1,a2', 'the previous data stays until the new one arrives')
			open()
			await flush()

			assert.equal(root.querySelector('.list')?.textContent, 'b:b1,b2')
			assert.deepEqual(data.calls, ['GET /api/notes?q=b'], 'one request for the new prop')
			assert.deepEqual(globals.meekoLog, mounted)
			assert.equal(root.querySelector('.own')?.textContent, '1')
			const current = root.querySelector('.field') as unknown as HTMLInputElement
			assert.equal(current === field, kept)
			assert.equal(current.value, typed)
			assert.equal(warn.mock.callCount(), warnings)
			app.dispose()
		} finally {
			if (mode === undefined) delete process.env.NODE_ENV
			else process.env.NODE_ENV = mode
			delete globals.window
			await browser.happyDOM.close()
			await cleanup()
		}
	})
}

const folderProps = 'const props = defineProps<{ folder: string }>();'
for (const { name, script } of [
	{ name: 'a computed', script: `${folderProps}\nconst q = computed(() => props.folder);\nconst list = await useApi("/api/notes", { query: { q: q.value } });` },
	{ name: 'a computed in a template literal', script: `${folderProps}\nconst q = computed(() => props.folder);\nconst list = await useApi("/api/notes", { query: { q: \`\${q.value}\` } });` },
	{ name: 'a function', script: `${folderProps}\nfunction query() { return { q: props.folder }; }\nconst list = await useApi("/api/notes", { query: query() });` },
	{ name: 'an arrow function', script: `${folderProps}\nconst query = () => ({ q: props.folder });\nconst list = await useApi("/api/notes", { query: query() });` },
	{ name: 'a helper that takes the props', script: `${folderProps}\nconst pick = (from: { folder: string }) => ({ q: from.folder });\nconst query = pick(props);\nconst list = await useApi("/api/notes", { query });` },
	{ name: 'Promise.all', script: `${folderProps}\nconst q = computed(() => props.folder);\nconst [list] = await Promise.all([useApi("/api/notes", { query: { q: q.value } })]);` },
	{ name: 'destructured props', script: `const { folder } = defineProps<{ folder: string }>();\nconst q = computed(() => folder);\nconst list = await useApi("/api/notes", { query: { q: q.value } });` },
	{ name: 'a state of a module that an effect writes from a computed', script: `import { filter, setFilter } from "./filter.ts";\n${folderProps}\nconst q = computed(() => props.folder);\neffect(() => { setFilter(q.value); });\nconst list = await useApi("/api/notes", { query: { q: filter.value } });` },
	{ name: 'a composable that writes a shared state', script: `import { filter, useFolderFilter } from "./filter.ts";\n${folderProps}\nconst q = computed(() => props.folder);\nuseFolderFilter(() => q.value);\nconst list = await useApi("/api/notes", { query: { q: filter.value } });` },
	{ name: 'a model that the parent gives as a prop', script: `const { folder } = defineProps<{ folder: string }>();\nconst model = defineModel<string>("q", { default: "a" });\nconst list = await useApi("/api/notes", { query: { q: model.value } });` },
]) {
	test(`a request that depends on a prop through ${name} shows the data of the new prop, after SSR and hydration`, async () => {
		const data = installDataServer()
		const list = `<script lang="ts">\nimport { computed, effect } from "@meekojs/meeko";\nimport { useApi } from "./data.ts";\n${script}\n</script>\n<template><p class="list">{${script.includes(folderProps) ? 'props.folder' : 'folder'}}:{list.data.value.join(",")}</p></template>`
		const page = `<script lang="ts">
import { signal } from "@meekojs/meeko";
import * as List from "./List.meeko";
const folder = signal("a");
</script>
<template><button class="next" on:click="() => folder.value = 'b'">b</button><List bind:folder="folder.value"${script.includes('defineModel') ? ' bind:q="folder.value"' : ''} /></template>`
		const { modules, cleanup } = await load({ List: list, Home: page })
		const browser = new HappyWindow({ url: 'https://example.test/' })
		try {
			const { app, root } = await mountApp(modules, browser)
			assert.equal(root.querySelector('.list')?.textContent, 'a:a1,a2')
			data.calls.length = 0
			click(root, '.next')
			await flush()
			assert.equal(root.querySelector('.list')?.textContent, 'b:b1,b2')
			assert.deepEqual(data.calls, ['GET /api/notes?q=b'])
			app.dispose()
		} finally {
			delete globals.window
			await browser.happyDOM.close()
			await cleanup()
		}
	})
}

for (const { name, setup, value } of [
	{ name: 'a signal that starts with it', setup: 'const user = signal(props.folder);', value: 'user.value' },
	{ name: 'a variable of the effect that writes the signal', setup: 'const user = signal("");\neffect(() => { const next = props.folder.trim(); user.value = next; });', value: 'user.value' },
	{ name: 'a variable that an effect writes', setup: 'let user = "";\neffect(() => { user = props.folder; });', value: 'user' },
	{ name: 'a state of a module that an effect writes', setup: 'effect(() => { setFilter(props.folder); });', value: 'filter.value' },
	{ name: 'a compound assignment', setup: 'let user = "";\neffect(() => { user += props.folder; });', value: 'user' },
	{ name: 'an assignment by key', setup: 'const user = signal("");\neffect(() => { user["value"] = props.folder; });', value: 'user.value' },
	{ name: 'push', setup: 'const users: string[] = [];\neffect(() => { users.push(props.folder); });', value: 'users.at(-1) ?? ""' },
	{ name: 'map.set', setup: 'const users = new Map<string, string>();\neffect(() => { users.set("q", props.folder); });', value: 'users.get("q") ?? ""' },
	{ name: 'Object.assign', setup: 'const user = { q: "" };\neffect(() => { Object.assign(user, { q: props.folder }); });', value: 'user.q' },
	{ name: 'a function inside onMounted', setup: 'const user = signal("");\nonMounted(() => { const go = async () => { user.value = props.folder; }; void go(); });', value: 'user.value' },
]) {
	test(`a request without await next to an awaited one follows a prop through ${name}`, async () => {
		installDataServer()
		// The signal of the last case is written after the setup, so its request reads it in a function.
		const input = setup.includes('onMounted') ? `() => ({ query: { q: ${value} } })` : `{ query: { q: ${value} } }`
		const list = `<script lang="ts">\nimport { effect, onMounted, signal } from "@meekojs/meeko";\nimport { useApi } from "./data.ts";\nimport { filter, setFilter } from "./filter.ts";\n${folderProps}\nconst cats = await useApi("/api/notes", { query: { q: "cats" } });\n${setup}\nconst list = useApi("/api/notes", ${input});\n</script>\n<template><p class="list">{props.folder}:{list.data.value?.join(",")}:{cats.data.value.length}</p></template>`
		const page = `<script lang="ts">
import { signal } from "@meekojs/meeko";
import * as List from "./List.meeko";
const folder = signal("a");
</script>
<template><button class="next" on:click="() => folder.value = 'b'">b</button><List bind:folder="folder.value" /></template>`
		const { modules, cleanup } = await load({ List: list, Home: page })
		const browser = new HappyWindow({ url: 'https://example.test/' })
		try {
			const { app, root } = await mountApp(modules, browser)
			await flush()
			assert.equal(root.querySelector('.list')?.textContent, 'a:a1,a2:2')
			click(root, '.next')
			await flush()
			assert.equal(root.querySelector('.list')?.textContent, 'b:b1,b2:2')
			app.dispose()
		} finally {
			delete globals.window
			await browser.happyDOM.close()
			await cleanup()
		}
	})
}

test('client navigation loads data in a dry pass: no socket, effect, onMounted or continuation runs there, and a page without data awaits skips it', async () => {
	const data = installDataServer()
	const { modules, cleanup } = await load({ Home: home, Live: live, Plain: plainPage })
	const sockets: EventTarget[] = []
	globals.meekoLog = []
	globals.meekoSocketFactory = () => {
		const socket = new EventTarget() as EventTarget & { close(): void; readyState: number }
		socket.readyState = 0
		socket.close = () => {}
		sockets.push(socket)
		return socket as unknown as WebSocket
	}
	const browser = new HappyWindow({ url: 'https://example.test/' })
	try {
		const { app, root } = await mountApp(modules, browser)
		assert.equal(await app.navigate('/live'), true)
		await flush()
		assert.equal(root.querySelector('.live')?.textContent, 'live1,live2:connecting')
		assert.equal(sockets.length, 1, 'only the mounted page connects')
		const counts = (name: string): number => globals.meekoLog!.filter((entry) => entry === name).length
		assert.equal(counts('setup'), 4, 'two dry passes, the commit render and the hydration')
		assert.equal(counts('effect'), 2, 'effects run in the commit render and the hydration, never in a dry pass')
		assert.equal(counts('mounted'), 1)
		assert.deepEqual(data.calls, ['GET /api/notes?q=live'])

		globals.meekoLog.splice(0)
		assert.equal(await app.navigate('/plain'), true)
		assert.equal(root.querySelector('.plain')?.textContent, 'plain')
		assert.equal(counts('plain'), 2, 'no data await: the commit render and the hydration, without a dry pass')
		app.dispose()
	} finally {
		delete globals.window
		browser.happyDOM.abort()
		await cleanup()
	}
})

/** A component like the content of a dialog, with the last argument of `useApi`. */
const panel = (resource: string): string => `<script lang="ts">
import { useApi } from "./data.ts";
import * as Total from "./Total.meeko";
const notes = await useApi("/api/notes", { query: { q: "a" } }${resource});
</script>
<template><p class="panel">{notes.data.value.join(",")}</p><Total /></template>`

/** A child of the panel that reads the same data. */
const total = (resource: string): string => `<script lang="ts">
import { useApi } from "./data.ts";
const notes = await useApi("/api/notes", { query: { q: "a" } }${resource});
</script>
<template><b class="total">{notes.data.value.length}</b></template>`

const panelPage = `<script lang="ts">
import { signal } from "@meekojs/meeko";
import * as Panel from "./Panel.meeko";
const open = signal(true);
</script>
<template><div class="region" if="open.value"><Panel /></div><button class="toggle" on:click="() => open.value = !open.value">t</button></template>`

/** Loads the page with the panel open: its data comes from the SSR. */
async function mountPanel(resource: string, hot = false) {
	const data = installDataServer()
	const { modules, cleanup } = await load({ Total: total(resource), Panel: panel(resource), Home: panelPage }, hot)
	const { enableHotModule } = (await import(fileUrl('src/app/runtime/hmr.ts'))) as typeof hmr_tsTypes
	if (hot) enableHotModule(modules['Panel']!.__hotId!)
	const browser = new HappyWindow({ url: 'https://example.test/' })
	const { app, root } = await mountApp(modules, browser)
	const release = async (): Promise<void> => {
		app.dispose()
		delete globals.window
		browser.happyDOM.abort()
		await cleanup()
	}
	await flush()
	return { data, modules, root, release }
}

test("fresh: 'mount' requests the data again each time a component mounts, once for the whole component, and never shows the copy", async () => {
	const { data, root, release } = await mountPanel(', { fresh: "mount" }')
	try {
		assert.deepEqual(data.calls.splice(0), ['GET /api/notes?q=a'], 'the SSR requests it and the hydration does not repeat it')
		assert.equal(root.querySelector('.panel')?.textContent, 'a1,a2')
		for (const version of ['!', '?']) {
			data.version = version
			click(root, '.toggle')
			const open = hold(data)
			click(root, '.toggle')
			await flush()
			assert.equal(root.querySelector('.region')?.textContent, '', 'it waits instead of showing the copy')
			open()
			await flush()
			assert.equal(root.querySelector('.panel')?.textContent, `a1${version},a2${version}`)
			assert.equal(root.querySelector('.total')?.textContent, '2')
			assert.deepEqual(data.calls.splice(0), ['GET /api/notes?q=a'])
		}
	} finally {
		await release()
	}
})

test('without fresh, a component that mounts again reads the loaded data without a request', async () => {
	const { data, root, release } = await mountPanel('')
	try {
		data.calls.splice(0)
		data.version = '!'
		click(root, '.toggle')
		click(root, '.toggle')
		assert.equal(root.querySelector('.panel')?.textContent, 'a1,a2')
		assert.deepEqual(data.calls, [])
	} finally {
		await release()
	}
})

test("fresh: 'mount' aborts its request when the component is released before the data arrives", async () => {
	const { data, root, release } = await mountPanel(', { fresh: "mount" }')
	try {
		data.signals.splice(0)
		click(root, '.toggle')
		const open = hold(data)
		click(root, '.toggle')
		await flush()
		click(root, '.toggle')
		assert.deepEqual(
			data.signals.map((signal) => signal.aborted),
			[true],
		)
		open()
		await flush()
		assert.equal(root.querySelector('.region'), null)
	} finally {
		await release()
	}
})

test("a hot update of a mounted component keeps its data, also with fresh: 'mount'", async () => {
	const { data, modules, root, release } = await mountPanel(', { fresh: "mount" }', true)
	const { replaceHotModule } = (await import(fileUrl('src/app/runtime/hmr.ts'))) as typeof hmr_tsTypes
	try {
		data.calls.splice(0)
		const previous = root.querySelector('.panel')
		replaceHotModule(modules['Panel']!.__hotId!, modules['Panel'])
		assert.notEqual(root.querySelector('.panel'), previous, 'the component is mounted again')
		assert.equal(root.querySelector('.panel')?.textContent, 'a1,a2')
		assert.deepEqual(data.calls, [])
	} finally {
		await release()
	}
})

test('meeko check: await useElementRef on a component without defineExpose is a type error, and an optional query or input may be left out', { timeout: 120_000 }, async () => {
	const { checkSource } = await import('../src/check.ts')
	await mkdir(resolve('.meeko'), { recursive: true })
	const root = await mkdtemp(resolve('.meeko', 'late-mount-check-'))
	await writeFile(join(root, 'package.json'), '{"private":true,"type":"module"}\n')
	await writeFile(
		join(root, 'tsconfig.json'),
		`${JSON.stringify({
			compilerOptions: {
				types: ['node'],
				paths: { '@meekojs/meeko/internal': ['../../src/internal.ts'], '@meekojs/meeko/framework': ['../../src/framework.ts'], '@meekojs/meeko': ['../../src/index.ts'] },
			},
		})}\n`,
	)
	await writeFile(join(root, 'Plain.meeko'), plainChild)
	await writeFile(
		join(root, 'data.ts'),
		`import { createApiClient, createUseApi, createUseRpcQuery } from "@meekojs/meeko/framework";
import type { ApiOperation, RpcOperation } from "@meekojs/meeko/framework";
const manifest = {
  api: [{ clientKey: "search", pathname: "/api/search", method: "GET" }, { clientKey: "notes", pathname: "/api/notes", method: "GET" }],
  rpc: [{ id: "stats.get", pathname: "/_meeko/rpc/stats.get" }, { id: "users.get", pathname: "/_meeko/rpc/users.get" }],
} as const;
type ApiContract = {
  search: { get: ApiOperation<undefined, { scope?: string }, undefined, string[]> };
  notes: { get: ApiOperation<undefined, { q: string }, undefined, string[]> };
};
type RpcContract = { "stats.get": RpcOperation<{ scope?: string }, number>; "users.get": RpcOperation<{ id: number }, { name: string }> };
export const api = createApiClient<ApiContract>(manifest);
export const useApi = createUseApi<ApiContract, typeof manifest>(manifest);
export const useRpcQuery = createUseRpcQuery<RpcContract>(manifest);
`,
	)
	const head = `<script lang="ts">\nimport * as Plain from "./Plain.meeko";\nimport { api, useApi, useRpcQuery } from "./data.js";\n`
	const template = `<template><Plain ref:kid bind:label="'k'" /></template>`
	const cases = [
		{ name: 'Optional', source: `${head}const search = await useApi("/api/search");\nconst scoped = useApi("/api/search", { query: { scope: "a" } });\nconst stats = await useRpcQuery("stats.get");\nconst all: Promise<string[]> = api.search.get();\nconst value: number = stats.data.value;\nconst kid = useElementRef("kid");\nconst none: null = kid.value;\n</script>${template.replace('</template>', '<p>{search.data.value.length}{String(scoped)}{value}{String(all)}{String(none)}</p></template>')}`, codes: [] as string[] },
		{ name: 'Required', source: `${head}const notes = useApi("/api/notes");\nconst user = useRpcQuery("users.get");\nconst sent = api.notes.get();\n</script>${template.replace('</template>', '<p>{String(notes)}{String(user)}{String(sent)}</p></template>')}`, codes: ['TS2554'] },
		{ name: 'Unexposed', source: `${head}const kid = await useElementRef("kid");\n</script>${template}`, codes: ['MEEK080'], message: /await useElementRef\(\\"kid\\"\) espera el valor del defineExpose de un componente/ },
	]
	try {
		for (const item of cases) {
			const diagnostics = await checkSource(item.source, join(root, `${item.name}.meeko`))
			const messages = JSON.stringify(diagnostics)
			const codes = new Set(diagnostics.map((diagnostic) => diagnostic.code))
			if (item.codes.length === 0) assert.deepEqual([...codes], [], `${item.name}: ${messages}`)
			for (const code of item.codes) assert.ok(codes.has(code), `${item.name}: ${messages}`)
			if (item.message) assert.match(messages, item.message)
		}
		const required = await checkSource(cases[1]!.source, join(root, 'Required.meeko'))
		assert.equal(required.filter((diagnostic) => diagnostic.code === 'TS2554').length, 3, JSON.stringify(required))
		// MEEK080 replaces the TypeScript error and points at the `useElementRef` call.
		const unexposed = await checkSource(cases[2]!.source, join(root, 'Unexposed.meeko'))
		assert.deepEqual(
			unexposed.map((diagnostic) => diagnostic.code),
			['MEEK080'],
			JSON.stringify(unexposed),
		)
		assert.equal(unexposed[0]!.location.offset, cases[2]!.source.indexOf('useElementRef("kid")'))
		assert.equal(unexposed[0]!.location.line, 4)
		assert.equal(unexposed[0]!.location.column, 'const kid = await '.length + 1)
		assert.doesNotMatch(unexposed[0]!.message, /^MEEK080|not assignable/)
		// `meeko check --json` and the text output report the same code and position.
		const { spawnSync } = await import('node:child_process')
		const file = join(root, 'Unexposed.meeko')
		await writeFile(file, cases[2]!.source)
		const cli = (...args: string[]) => spawnSync(process.execPath, ['--import', 'tsx', resolve('src/cli.ts'), 'check', file, ...args], { encoding: 'utf8' })
		const json = cli('--json')
		assert.equal(json.status, 1, json.stderr)
		assert.deepEqual(JSON.parse(json.stdout), unexposed)
		const text = cli()
		assert.equal(text.status, 1)
		assert.equal(text.stderr, `${file}:4:${'const kid = await '.length + 1} MEEK080: ${unexposed[0]!.message}\n`)
	} finally {
		await rm(root, { recursive: true, force: true })
	}
})

test('the editor rejects await useElementRef on a component without defineExpose', async () => {
	const { createEditorModel } = await import('../src/language-server/model.ts')
	const { default: ts } = await import('@typescript/typescript6')
	const source = `<script lang="ts">
const Plain = { hydrateScope: (() => () => {}) as (scope: object, props: object) => () => void, renderToString: (props: object): string => String(props), renderWithState: (props: object) => ({ html: String(props), state: {} }) };
const value = useElementRef("kid").value;
const kid = await useElementRef("kid");
</script>
<template><Plain ref:kid /><p>{String(value)}{String(kid)}</p></template>`
	const model = createEditorModel(source, resolve('tests/fixtures/UnexposedModel.meeko'))
	try {
		const diagnostics = model.service.getSemanticDiagnostics(model.virtualFilename).filter((item) => item.code === 1320)
		assert.equal(diagnostics.length, 1)
		assert.equal(model.toSource(diagnostics[0]!.start!), source.indexOf('await useElementRef'))
		assert.equal(diagnostics[0]!.category, ts.DiagnosticCategory.Error)
	} finally {
		model.dispose()
	}
})
