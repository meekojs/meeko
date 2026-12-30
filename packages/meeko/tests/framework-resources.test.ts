import { Window as HappyWindow } from 'happy-dom'
import assert from 'node:assert/strict'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import test from 'node:test'
import { pathToFileURL } from 'node:url'

import type { PluginRegistration } from '../src/app/definitions/define-plugin.ts'
import type { ClientComponent, ClientRoute } from '../src/app/runtime/client.ts'
import type * as client_tsTypes from '../src/app/runtime/client.ts'
import type { RouteRecord } from '../src/app/runtime/router.ts'
import type * as suspense_tsTypes from '../src/app/runtime/suspense.ts'
import type { ContextKey } from '../src/core/reactivity.ts'
import type * as framework_render_tsTypes from '../src/server/runtime/framework-render.ts'

import { createRouteManifest } from '../src/app/runtime/router.ts'
import { compile } from '../src/compiler.ts'

const fileUrl = (path: string): string => pathToFileURL(resolve(path)).href

/**
 * The framework runtime as the compiled pages import it, by file URL: one instance of the
 * reactivity, lifecycle and resource modules for the pages, the server and the browser app.
 */
const runtime = async () => ({
	...((await import(fileUrl('src/server/runtime/framework-render.ts'))) as typeof framework_render_tsTypes),
	...((await import(fileUrl('src/app/runtime/client.ts'))) as typeof client_tsTypes),
	...((await import(fileUrl('src/app/runtime/suspense.ts'))) as typeof suspense_tsTypes),
})

/** HTML without the hydration markers of text bindings. */
const visible = (html: string): string => html.replace(/<!--[\s\S]*?-->/g, '')

interface DataServer {
	calls: string[]
	headers: Headers[]
	gate: Promise<void> | undefined
	/** Whether /api/notes?q=private answers its data instead of a 403. */
	granted: boolean
	csrf: string | undefined
}

const globals = globalThis as unknown as { meekoData?: DataServer; meekoDataFetch?: typeof fetch; meekoCsrf?: () => string | undefined; meekoContextKeys?: { name: ContextKey<unknown> }; meekoSharedTitle?: { value: string }; meekoContextTrace?: string[] }

/** Answers the endpoints of the test application and records every request. */
function installDataServer(): DataServer {
	const server: DataServer = { calls: [], headers: [], gate: undefined, granted: false, csrf: undefined }
	globals.meekoData = server
	globals.meekoCsrf = () => server.csrf
	globals.meekoDataFetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
		const url = new URL(String(input))
		server.calls.push(`${init?.method ?? 'GET'} ${url.pathname}${url.search}${init?.body ? ` ${String(init.body)}` : ''}`)
		server.headers.push(new Headers(init?.headers))
		if (server.gate) await server.gate
		if (url.pathname === '/api/notes') {
			const q = url.searchParams.get('q') ?? ''
			if (q === 'boom') return Response.json({ code: 'BOOM' }, { status: 500 })
			if (q === 'limited') return Response.json({ code: 'RATE_LIMITED', status: 429, requestId: 'r2' }, { status: 429 })
			if (q === 'private' && !server.granted) return Response.json({ code: 'FORBIDDEN', status: 403, requestId: 'r1' }, { status: 403 })
			return Response.json([`${q}1`, `${q}2`])
		}
		if (url.pathname === '/_meeko/rpc/auth.me') return Response.json({ name: init?.body === undefined ? 'Ada' : 'sent a body' })
		if (url.pathname === '/_meeko/rpc/users.get') return Response.json({ name: `User ${(JSON.parse(String(init!.body)) as { id: number }).id}` })
		if (url.pathname === '/_meeko/rpc/notes.add') {
			const text = (JSON.parse(String(init!.body)) as { text: string }).text
			if (!text) return Response.json({ code: 'INVALID_INPUT', status: 400, requestId: 'r', issues: [{ path: 'text', message: 'Escribe una nota.' }] }, { status: 400 })
			return Response.json({ saved: text })
		}
		return new Response(null, { status: 404 })
	}) as typeof fetch
	return server
}

const dataModule = (framework: string): string => `import { createUseApi, createUseRpcMutation, createUseRpcQuery } from ${framework};
const manifest = {
  api: [{ clientKey: "notes", pathname: "/api/notes", method: "GET" }],
  rpc: [{ id: "users.get", pathname: "/_meeko/rpc/users.get" }, { id: "notes.add", pathname: "/_meeko/rpc/notes.add" }, { id: "auth.me", pathname: "/_meeko/rpc/auth.me", input: false }],
} as const;
const globals = globalThis as unknown as { meekoDataFetch: typeof fetch; meekoCsrf: () => string | undefined };
const options = { baseUrl: "https://example.test", fetch: ((input, init) => globals.meekoDataFetch(input, init)) as typeof fetch, csrfToken: () => globals.meekoCsrf() };
export const useApi = createUseApi(manifest, options);
export const useRpcQuery = createUseRpcQuery(manifest, options);
export const useRpcMutation = createUseRpcMutation(manifest, options);
export const useNotes = (q) => useApi("/api/notes", { query: { q } });
export const useUser = (id) => useRpcQuery("users.get", { id });
`

const notesPage = `<script lang="ts">
import { signal } from "@meekojs/meeko";
import { useApi, useRpcQuery } from "./data.ts";
const q = signal("a");
const notes = await useApi("/api/notes", { query: { q } });
const user = await useRpcQuery("users.get", { id: 7 });
const later = useApi("/api/notes", { query: { q: "later" } });
</script>
<template><p class="notes">{notes.data.value.join(",")}</p><p class="user">{user.data.value.name}</p><p class="later">{later.data.value ? later.data.value.join(",") : (later.pending.value ? "pending" : "none")}</p><button class="next" on:click="() => q.value = 'b'">n</button><button class="refresh" on:click="() => notes.refresh()">r</button></template>`

/** The same page, reading through composables of the project instead of `useApi` and `useRpcQuery`. */
const composedPage = notesPage.replace('import { useApi, useRpcQuery }', 'import { useNotes, useUser }').replace('await useApi("/api/notes", { query: { q } })', 'await useNotes(q)').replace('await useRpcQuery("users.get", { id: 7 })', 'await useUser(7)').replace('useApi("/api/notes", { query: { q: "later" } })', 'useNotes("later")')

/** Reads that do not depend on each other, requested together. */
const groupedPage = (second: string): string => `<script lang="ts">
import { useNotes, useApi, useRpcQuery } from "./data.ts";
const [notes, others, user] = await Promise.all([
  useApi("/api/notes", { query: { q: "a" } }),
  useNotes("${second}"),
  useRpcQuery("users.get", { id: 7 }),
]);
</script>
<template><p class="grouped">{notes.data.value.join(",")}/{others.data.value.join(",")}/{user.data.value.name}</p></template>`

/** A chain longer than the bound of passes that load nothing new. */
const longPage = `<script lang="ts">
import { useNotes } from "./data.ts";
${Array.from({ length: 12 }, (_, index) => `const notes${index} = await useNotes("${index}-");`).join('\n')}
</script>
<template><p class="long">{notes0.data.value[0]}:{notes11.data.value[0]}</p></template>`

const brokenPage = `<script lang="ts">
import { useApi } from "./data.ts";
const notes = await useApi("/api/notes", { query: { q: "boom" } });
</script>
<template><p class="notes">{notes.data.value.join(",")}</p></template>`

/** A page whose data is optional: an error answer leaves `data` empty and the page goes on. */
const optionalPage = (q: string): string => `<script lang="ts">
import { ClientError } from "@meekojs/meeko/framework";
import { useApi } from "./data.ts";
const notes = await useApi("/api/notes", { query: { q: "${q}" } }, { optional: true });
const status = () => notes.error.value instanceof ClientError ? notes.error.value.code + ":" + notes.error.value.status + ":" + notes.error.value.requestId : "ok";
</script>
<template><p class="notes">{notes.data.value ? notes.data.value.join(",") : "none"}</p><p class="status">{status()}</p><button class="refresh" on:click="() => notes.refresh()">r</button></template>`

/** Optional data requested with the options of a generated project, which send the global `fetch`. */
const offlinePage = `<script lang="ts">
import { createBrowserClientOptions, createUseApi } from "@meekojs/meeko/framework";
const useApi = createUseApi({ api: [{ clientKey: "notes", pathname: "/api/notes", method: "GET" }], rpc: [] }, { ...createBrowserClientOptions(), baseUrl: "https://example.test" });
const notes = await useApi("/api/notes", {}, { optional: true });
</script>
<template><p class="notes">{notes.data.value ? "data" : "none"}:{notes.error.value?.message}</p></template>`

const homePage = `<script lang="ts">
import { useNavigation } from "@meekojs/meeko/framework";
const navigation = useNavigation();
</script>
<template><p class="home">home:{String(navigation.pending.value)}</p></template>`

const errorPage = `<script lang="ts">
const props = defineProps<{ status: number; message: string }>();
</script>
<template><p class="error">{props.status}:{props.message}</p></template>`

const mutationPage = `<script lang="ts">
import { ClientError } from "@meekojs/meeko/framework";
import { useRpcMutation } from "./data.ts";
const add = useRpcMutation("notes.add");
const issue = () => add.error.value instanceof ClientError ? add.error.value.issues?.map((item) => item.path + ":" + item.message).join(",") ?? "" : "";
</script>
<template><p class="state">{add.pending.value ? "saving" : add.data.value ? add.data.value.saved : "idle"}</p><p class="issue">{issue()}</p><button class="add" on:click="() => { void add.mutate({ text: 'hi' }); }">a</button><button class="empty" on:click="() => { add.mutate({ text: '' }).catch(() => {}); }">e</button></template>`

const mePage = `<script lang="ts">
import { useRpcQuery } from "./data.ts";
const me = await useRpcQuery("auth.me");
</script>
<template><p class="me">{me.data.value.name}</p></template>`

/** The contexts of the layouts below, in a module of their own as a project writes them. */
const contextModule = (runtime: string): string => `import { createContext, inject, provide, signal } from ${runtime};
const { name, team } = (globalThis.meekoContextKeys ??= { name: createContext("name"), team: createContext("team") });
export const sharedTitle = globalThis.meekoSharedTitle ??= signal("");
export const provideName = (value) => provide(name, value);
export const useName = () => inject(name);
export const provideTeam = (value) => provide(team, value);
export const useTeam = () => inject(team);
export const trace = globalThis.meekoContextTrace ??= [];
`

const outletLayout = (setup: string): string => `<script lang="ts">
import type { Component } from "@meekojs/meeko";
import { provideName, provideTeam } from "./context.ts";
const props = defineProps<{ outlet: Component<Record<string, unknown>> }>();
${setup}
</script>
<template><section><component is="props.outlet"></component></section></template>`

/** A page that reads what its layouts provide next to the data it awaits. */
const contextPage = (read: string, q = 'a'): string => `<script lang="ts">
import { effect, onCleanup } from "@meekojs/meeko";
import { trace, useName, useTeam } from "./context.ts";
import { useApi } from "./data.ts";
const context = ${read};
trace.push(context);
onCleanup(() => { trace.push("cleanup") });
effect(() => { trace.push("effect") });
const notes = await useApi("/api/notes", { query: { q: "${q}" } });
</script>
<template><p class="context">{context}:{notes.data.value.join(",")}</p></template>`

/** A layout that paints the title its pages write. The tests load its data in the browser: a server in this process would write the same signals. */
const titleLayout = (title: string): string => `<script lang="ts">
import { signal, type Component } from "@meekojs/meeko";
import { provideName, sharedTitle } from "./context.ts";
const props = defineProps<{ outlet: Component<Record<string, unknown>> }>();
const title = ${title};
provideName(title);
</script>
<template><h1 if="title.value" class="title">{title.value}</h1><component is="props.outlet"></component></template>`

const titledPage = `<script lang="ts">
import { useName } from "./context.ts";
import { useApi } from "./data.ts";
const title = useName();
title.value = "Notes";
const notes = await useApi("/api/notes", { query: { q: "a" } });
</script>
<template><p class="notes">{notes.data.value.join(",")}</p><button class="rename" on:click="() => { title.value = 'Renamed' }">r</button></template>`

const personLayout = `<script lang="ts">
import { computed, effect, type Component } from "@meekojs/meeko";
import { useRoute } from "@meekojs/meeko/framework";
import { provideName, trace } from "./context.ts";
const props = defineProps<{ outlet: Component<Record<string, unknown>> }>();
const route = useRoute();
const id = computed(() => String(route.params.value.id));
provideName(id);
effect(() => { trace.push("layout " + id.value) });
</script>
<template><h1 class="person">{id.value}</h1><component is="props.outlet"></component></template>`

const personNotesPage = `<script lang="ts">
import { useName } from "./context.ts";
import { useApi } from "./data.ts";
const id = useName();
const notes = await useApi("/api/notes", () => ({ query: { q: id.value } }));
</script>
<template><p class="notes">{notes.data.value.join(",")}</p></template>`

/** A menu that marks the selected element while its page is open, and a page that clears the selection. */
const menuLayout = `<script lang="ts">
import { computed, signal, type Component } from "@meekojs/meeko";
import { useRoute } from "@meekojs/meeko/framework";
import { provideName } from "./context.ts";
const props = defineProps<{ outlet: Component<Record<string, unknown>> }>();
const route = useRoute();
const selected = signal<string | null>("1");
const active = computed(() => selected.value === route.params.value.id);
provideName(selected);
</script>
<template><p class="active">{active.value ? "active" : "none"}</p><component is="props.outlet"></component></template>`

const menuNotesPage = `<script lang="ts">
import { useName } from "./context.ts";
import { useApi } from "./data.ts";
useName().value = null;
const notes = await useApi("/api/notes", { query: { q: "a" } });
</script>
<template><p class="notes">{notes.data.value.join(",")}</p></template>`

const pages: Record<string, string> = {
	'menu.meeko': menuLayout,
	'menu-notes.meeko': menuNotesPage,
	'title.meeko': titleLayout('signal("")'),
	'shared-title.meeko': titleLayout('sharedTitle'),
	'titled.meeko': titledPage,
	'person.meeko': personLayout,
	'person-notes.meeko': personNotesPage,
	'outer.meeko': outletLayout('provideName("Ana");'),
	'team.meeko': outletLayout('provideTeam("Core");'),
	'renamed.meeko': outletLayout('provideName("Eva");'),
	'member.meeko': contextPage('useName() + "/" + useTeam()'),
	'named.meeko': contextPage('useName()', 'n'),
	'notes.meeko': notesPage,
	'composed.meeko': composedPage,
	'grouped.meeko': groupedPage('b'),
	'grouped-broken.meeko': groupedPage('boom'),
	'long.meeko': longPage,
	'me.meeko': mePage,
	'broken.meeko': brokenPage,
	'private.meeko': optionalPage('private'),
	'offline.meeko': offlinePage,
	'optional-broken.meeko': optionalPage('boom'),
	'optional-limited.meeko': optionalPage('limited'),
	'home.meeko': homePage,
	'error.meeko': errorPage,
	'mutation.meeko': mutationPage,
}

/** Compiles the pages against the source runtime, so the test does not depend on dist/. */
async function loadPages(): Promise<{ modules: Record<string, ClientComponent>; cleanup: () => Promise<void> }> {
	// Inside the repository, so the pages and the test share one instance of the runtime modules.
	await mkdir(resolve('.meeko'), { recursive: true })
	const directory = await mkdtemp(resolve('.meeko', 'resources-test-'))
	const runtime = (path: string): string => JSON.stringify(pathToFileURL(resolve(path)).href)
	await writeFile(join(directory, 'data.ts'), dataModule(runtime('src/framework.ts')))
	await writeFile(join(directory, 'context.ts'), contextModule(runtime('src/index.ts')))
	const modules: Record<string, ClientComponent> = {}
	for (const [file, source] of Object.entries(pages)) {
		const code = compile(source, join(directory, file))
			.code.replace(`from "@meekojs/meeko/internal"`, `from ${runtime('src/internal.ts')}`)
			.replace(`from "@meekojs/meeko/framework"`, `from ${runtime('src/framework.ts')}`)
			.replace(`from "@meekojs/meeko"`, `from ${runtime('src/index.ts')}`)
		const target = join(directory, file.replace(/\.meeko$/, '.ts'))
		await writeFile(target, code)
		modules[file] = (await import(pathToFileURL(target).href)) as ClientComponent
	}
	return { modules, cleanup: () => rm(directory, { recursive: true, force: true }) }
}

const flush = async (): Promise<void> => {
	for (let index = 0; index < 10; index++) await new Promise((resolve) => setTimeout(resolve, 0))
}

const routes: readonly RouteRecord[] = createRouteManifest([
	{ id: '/', file: 'home.meeko', layouts: [] },
	{ id: '/notes', file: 'notes.meeko', layouts: [], error: 'error.meeko' },
	{ id: '/composed', file: 'composed.meeko', layouts: [], error: 'error.meeko' },
	{ id: '/grouped', file: 'grouped.meeko', layouts: [], error: 'error.meeko' },
	{ id: '/grouped-broken', file: 'grouped-broken.meeko', layouts: [], error: 'error.meeko' },
	{ id: '/long', file: 'long.meeko', layouts: [], error: 'error.meeko' },
	{ id: '/broken', file: 'broken.meeko', layouts: [], error: 'error.meeko' },
	{ id: '/stream', file: 'notes.meeko', layouts: [], sidecar: 'stream.route.ts', render: 'stream' },
	{ id: '/spa', file: 'notes.meeko', layouts: [], sidecar: 'client.route.ts', render: 'client', error: 'error.meeko' },
	{ id: '/spa-broken', file: 'broken.meeko', layouts: [], sidecar: 'client.route.ts', render: 'client', error: 'error.meeko' },
	{ id: '/private', file: 'private.meeko', layouts: [], error: 'error.meeko' },
	{ id: '/private-cached', file: 'private.meeko', layouts: [], sidecar: 'cached.route.ts' },
	{ id: '/offline', file: 'offline.meeko', layouts: [] },
	{ id: '/broken-cached', file: 'optional-broken.meeko', layouts: [], sidecar: 'cached.route.ts' },
	{ id: '/limited-cached', file: 'optional-limited.meeko', layouts: [], sidecar: 'cached.route.ts' },
	{ id: '/mutation', file: 'mutation.meeko', layouts: [] },
	{ id: '/me', file: 'me.meeko', layouts: [] },
	{ id: '/team', file: 'home.meeko', layouts: ['outer.meeko', 'team.meeko'], error: 'error.meeko' },
	{ id: '/team/member', file: 'member.meeko', layouts: ['outer.meeko', 'team.meeko'], error: 'error.meeko' },
	{ id: '/team/name', file: 'named.meeko', layouts: ['outer.meeko', 'team.meeko'], sidecar: 'client.route.ts', render: 'client', error: 'error.meeko' },
	{ id: '/title', file: 'home.meeko', layouts: ['title.meeko'] },
	{ id: '/title/notes', file: 'titled.meeko', layouts: ['title.meeko'] },
	{ id: '/shared-title', file: 'home.meeko', layouts: ['shared-title.meeko'] },
	{ id: '/shared-title/notes', file: 'titled.meeko', layouts: ['shared-title.meeko'] },
	{ id: '/people/[id]', file: 'home.meeko', layouts: ['person.meeko'] },
	{ id: '/people/[id]/notes', file: 'person-notes.meeko', layouts: ['person.meeko'], error: 'error.meeko' },
	{ id: '/menu/[id]', file: 'home.meeko', layouts: ['menu.meeko'] },
	{ id: '/menu/[id]/notes', file: 'menu-notes.meeko', layouts: ['menu.meeko'] },
	{ id: '/renamed', file: 'named.meeko', layouts: ['outer.meeko', 'renamed.meeko'], error: 'error.meeko' },
	{ id: '/renamed/team', file: 'member.meeko', layouts: ['outer.meeko', 'renamed.meeko'], sidecar: 'client.route.ts', render: 'client', error: 'error.meeko' },
])

const sidecars: Record<string, ClientRoute> = {
	'stream.route.ts': { render: 'stream', load: () => ({}) } as ClientRoute,
	'cached.route.ts': { cache: { maxAge: 60 } } as unknown as ClientRoute,
	'client.route.ts': { render: 'client' } as ClientRoute,
}

async function boot(modules: Record<string, ClientComponent>, url: string, serverData = true, plugins: readonly PluginRegistration[] = []) {
	const { createFrameworkHandler, mountClientApp } = await runtime()
	const server = createFrameworkHandler({ routes, loadPage: async (file) => modules[file]!, loadRoute: async (file) => sidecars[file]! as never })
	const browser = new HappyWindow({ url })
	const response = await server(new Request(url, { headers: { accept: 'text/html' } }))
	const document = await response.text()
	browser.document.write(document)
	const root = browser.document.getElementById('app')!
	const payload = browser.document.getElementById('meeko-payload')!.textContent!
	const app = await mountClientApp({
		routes,
		root: root as unknown as Element,
		payload,
		loadPage: async (file) => modules[file]!,
		loadClientRoute: async (file) => sidecars[file]!,
		...(serverData ? { serverData: true, fetch: ((input: RequestInfo | URL, init?: RequestInit) => server(new Request(input, init))) as typeof fetch } : {}),
		onNavigationError: () => {},
		plugins,
		browser: browser as unknown as Window,
	})
	return { app, browser, root, html: visible(document), payload: JSON.parse(payload) as Record<string, unknown>, response }
}

const text = (root: { querySelector(selector: string): { textContent: string | null } | null }, selector: string): string | null | undefined => root.querySelector(selector)?.textContent

for (const path of ['/notes', '/composed']) {
	test(`SSR loads awaited data into the HTML and the payload, and hydration reads it without requesting it again: ${path}`, async () => {
		const data = installDataServer()
		const { modules, cleanup } = await loadPages()
		try {
			const { app, browser, root, html, payload, response } = await boot(modules, `https://example.test${path}`)
			assert.equal(response.status, 200)
			assert.match(html, /<p class="notes"(?: data-meeko="\d+")?>a1,a2<\/p>/)
			assert.match(html, /<p class="user"(?: data-meeko="\d+")?>User 7<\/p>/)
			assert.match(html, /<p class="later"(?: data-meeko="\d+")?>pending<\/p>/, 'a composable without await does not load in SSR')
			assert.deepEqual(payload.resources, {
				'GET /api/notes {"query":{"q":"a"}}': ['a1', 'a2'],
				'RPC users.get {"id":7}': { name: 'User 7' },
			})
			await flush()
			// SSR requested the awaited data once; hydration requests only the data that was not awaited.
			assert.deepEqual(data.calls.splice(0), ['GET /api/notes?q=a', 'POST /_meeko/rpc/users.get {"id":7}', 'GET /api/notes?q=later'])
			assert.equal(text(root, '.notes'), 'a1,a2')
			assert.equal(text(root, '.later'), 'later1,later2')

			;(root.querySelector('.next') as unknown as HTMLButtonElement).click()
			await flush()
			assert.deepEqual(data.calls.splice(0), ['GET /api/notes?q=b'], 'a signal of the input loads the data again')
			assert.equal(text(root, '.notes'), 'b1,b2')

			;(root.querySelector('.refresh') as unknown as HTMLButtonElement).click()
			await flush()
			assert.deepEqual(data.calls.splice(0), ['GET /api/notes?q=b'], 'refresh() loads the current input again')
			app.dispose()
			browser.happyDOM.abort()
		} finally {
			await cleanup()
		}
	})
}

test('a stream route loads awaited data before the first byte', async () => {
	const data = installDataServer()
	const { modules, cleanup } = await loadPages()
	try {
		const { createFrameworkHandler } = await runtime()
		const server = createFrameworkHandler({ routes, loadPage: async (file) => modules[file]!, loadRoute: async (file) => sidecars[file]! as never })
		const response = await server(new Request('https://example.test/stream', { headers: { accept: 'text/html' } }))
		const html = visible(await response.text())
		assert.match(html, /<p class="notes"(?: data-meeko="\d+")?>a1,a2<\/p>/)
		assert.match(html, /"resources":\{"GET \/api\/notes/)
		assert.equal(data.calls.length, 2)
	} finally {
		await cleanup()
	}
})

test('a failed awaited request in SSR renders the route error page', async () => {
	installDataServer()
	const { modules, cleanup } = await loadPages()
	try {
		const { createFrameworkHandler } = await runtime()
		const server = createFrameworkHandler({ routes, loadPage: async (file) => modules[file]!, loadRoute: async (file) => sidecars[file]! as never })
		const response = await server(new Request('https://example.test/broken', { headers: { accept: 'text/html' } }))
		assert.equal(response.status, 500)
		assert.match(visible(await response.text()), /<p class="error"(?: data-meeko="\d+")?>500:Internal Server Error<\/p>/)
	} finally {
		await cleanup()
	}
})

test('optional: an awaited request that answers an error leaves data empty and the page goes on, without repeating it while hydrating', async () => {
	const data = installDataServer()
	const { modules, cleanup } = await loadPages()
	try {
		const { app, browser, root, html, payload, response } = await boot(modules, 'https://example.test/private')
		assert.equal(response.status, 200)
		assert.match(html, /<p class="notes"(?: data-meeko="\d+")?>none<\/p>/)
		assert.match(html, /<p class="status"(?: data-meeko="\d+")?>FORBIDDEN:403:r1<\/p>/)
		assert.equal(payload.resources, undefined)
		assert.deepEqual(payload.resourceErrors, { 'GET /api/notes {"query":{"q":"private"}}': { code: 'FORBIDDEN', status: 403, requestId: 'r1' } })
		await flush()
		assert.equal(text(root, '.status'), 'FORBIDDEN:403:r1')
		assert.deepEqual(data.calls.splice(0), ['GET /api/notes?q=private'])

		data.granted = true
		;(root.querySelector('.refresh') as unknown as HTMLButtonElement).click()
		await flush()
		assert.equal(text(root, '.notes'), 'private1,private2')
		assert.equal(text(root, '.status'), 'ok')
		app.dispose()
		browser.happyDOM.abort()
	} finally {
		await cleanup()
	}
})

for (const serverData of [true, false]) {
	test(`optional: a navigation ${serverData ? 'with the server payload' : 'that loads in the browser'} commits the page with its error`, async () => {
		const data = installDataServer()
		const { modules, cleanup } = await loadPages()
		try {
			const { app, browser, root } = await boot(modules, 'https://example.test/', serverData)
			assert.equal(await app.navigate('/private'), true)
			await flush()
			assert.equal(text(root, '.notes'), 'none')
			assert.equal(text(root, '.status'), 'FORBIDDEN:403:r1')
			assert.deepEqual(data.calls.splice(0), ['GET /api/notes?q=private'])
			app.dispose()
			browser.happyDOM.abort()
		} finally {
			await cleanup()
		}
	})
}

test('optional: a navigation without connection commits the page with the network error', async (t) => {
	installDataServer()
	const { modules, cleanup } = await loadPages()
	try {
		const { app, browser, root } = await boot(modules, 'https://example.test/', false)
		t.mock.method(globalThis, 'fetch', () => Promise.reject(new TypeError('Failed to fetch')))
		Object.defineProperty(globalThis, 'document', { configurable: true, value: browser.document })
		assert.equal(await app.navigate('/offline'), true)
		await flush()
		assert.equal(text(root, '.notes'), 'none:Failed to fetch')
		app.dispose()
		browser.happyDOM.abort()
	} finally {
		Reflect.deleteProperty(globalThis, 'document')
		await cleanup()
	}
})

test('optional: a cached page keeps an answer such as 403 but never a failure of the server nor the rate limit of one visitor', async () => {
	installDataServer()
	const { modules, cleanup } = await loadPages()
	try {
		const { createFrameworkHandler } = await runtime()
		const server = createFrameworkHandler({ routes, loadPage: async (file) => modules[file]!, loadRoute: async (file) => sidecars[file]! as never })
		const policy = async (path: string): Promise<string | null> => {
			const response = await server(new Request(`https://example.test${path}`, { headers: { accept: 'text/html' } }))
			assert.equal(response.status, 200)
			return response.headers.get('cache-control')
		}
		assert.match((await policy('/private-cached')) ?? '', /max-age=60/)
		assert.equal(await policy('/broken-cached'), 'no-store')
		assert.equal(await policy('/limited-cached'), 'no-store')
	} finally {
		await cleanup()
	}
})

test('renderToString stays synchronous and fails clearly when a component awaits data', async () => {
	installDataServer()
	const { modules, cleanup } = await loadPages()
	try {
		const { SuspendedRenderError } = await runtime()
		const page = modules['notes.meeko'] as unknown as { renderToString(props: Record<string, unknown>): string }
		assert.throws(
			() => page.renderToString({}),
			(error: unknown) => {
				assert.ok(error instanceof SuspendedRenderError, String(error))
				assert.equal(error.code, 'MEEKO_SUSPENDED')
				assert.match(error.message, /useApi\("\/api\/notes"\)/)
				return true
			},
		)
	} finally {
		await cleanup()
	}
})

for (const path of ['/notes', '/composed']) {
	test(`client navigation loads the next page's data before the commit, with pending navigation and the error page on failure: ${path}`, async () => {
		const data = installDataServer()
		const { modules, cleanup } = await loadPages()
		try {
			const { app, browser, root } = await boot(modules, 'https://example.test/', false)
			assert.equal(text(root, '.home'), 'home:false')
			let open!: () => void
			data.gate = new Promise((resolve) => {
				open = resolve
			})
			const navigation = app.navigate(path)
			await flush()
			assert.equal(text(root, '.home'), 'home:true', 'the previous page stays visible while the data loads')
			assert.equal(root.querySelector('.notes'), null)
			data.gate = undefined
			open()
			assert.equal(await navigation, true)
			assert.equal(text(root, '.notes'), 'a1,a2')
			assert.equal(text(root, '.user'), 'User 7')
			await flush()
			assert.deepEqual(data.calls.splice(0), ['GET /api/notes?q=a', 'POST /_meeko/rpc/users.get {"id":7}', 'GET /api/notes?q=later'], 'the commit reads the loaded data instead of requesting it again')

			assert.equal(await app.navigate('/broken'), true)
			assert.equal(text(root, '.error'), '500:Internal Server Error')
			app.dispose()
			browser.happyDOM.abort()
		} finally {
			await cleanup()
		}
	})
}

test('navigation to an SSR route reuses the data of the server payload', async () => {
	const data = installDataServer()
	const { modules, cleanup } = await loadPages()
	try {
		const { app, browser, root } = await boot(modules, 'https://example.test/')
		assert.equal(await app.navigate('/notes'), true)
		assert.equal(text(root, '.notes'), 'a1,a2')
		await flush()
		assert.deepEqual(data.calls.splice(0), ['GET /api/notes?q=a', 'POST /_meeko/rpc/users.get {"id":7}', 'GET /api/notes?q=later'])
		app.dispose()
		browser.happyDOM.abort()
	} finally {
		await cleanup()
	}
})

test('a page that awaits data reads on navigation the contexts of the layouts that stay, and none of those that leave', async () => {
	installDataServer()
	const { modules, cleanup } = await loadPages()
	try {
		const { app, browser, root } = await boot(modules, 'https://example.test/team')
		assert.equal(await app.navigate('/team/member'), true)
		assert.equal(text(root, '.context'), 'Ana/Core:a1,a2')
		assert.equal(await app.navigate('/renamed'), true)
		assert.equal(text(root, '.context'), 'Eva:n1,n2', 'the nearest layout wins, though only the outer one stayed')
		assert.equal(await app.navigate('/team'), true)
		assert.equal(await app.navigate('/renamed/team'), true)
		assert.equal(text(root, '.error'), '500:Internal Server Error', 'the layout that left provides nothing')
		app.dispose()
		browser.happyDOM.abort()
	} finally {
		await cleanup()
	}
})

test('a kept layout provides its value over the one a plugin gives with the same key', async () => {
	installDataServer()
	const { modules, cleanup } = await loadPages()
	try {
		const { definePlugin } = await import('../src/app/definitions/define-plugin.ts')
		const plugin = definePlugin((app) => app.provide(globals.meekoContextKeys!.name, 'Plugin'))
		const { app, browser } = await boot(modules, 'https://example.test/team', true, [{ plugin }])
		globals.meekoContextTrace!.length = 0
		assert.equal(await app.navigate('/team/member'), true)
		assert.deepEqual(
			[...new Set(globals.meekoContextTrace)].filter((entry) => entry.includes('/')),
			['Ana/Core'],
			'every render of the page, also the one that loads its data, reads the same value',
		)
		app.dispose()
		browser.happyDOM.abort()
	} finally {
		await cleanup()
	}
})

test('a cancelled navigation leaves nothing of its data pass in the kept layout, and the next one requests its data again', async () => {
	const data = installDataServer()
	const trace = (globals.meekoContextTrace ??= [])
	const { modules, cleanup } = await loadPages()
	try {
		const { app, browser, root } = await boot(modules, 'https://example.test/team')
		trace.length = 0
		let open = (): void => {}
		data.gate = new Promise((resolve) => (open = resolve))
		const cancelled = app.navigate('/team/name')
		await flush()
		assert.deepEqual(data.calls.splice(0), ['GET /api/notes?q=n'])
		assert.equal(await app.navigate('/team', { replace: true }), true)
		data.gate = undefined
		open()
		assert.equal(await cancelled, false)
		await flush()
		assert.deepEqual(trace.splice(0), ['Ana', 'cleanup'], 'the pass released what it created and ran no effect')
		assert.ok(root.querySelector('.home'))

		assert.equal(await app.navigate('/team/name'), true)
		assert.equal(text(root, '.context'), 'Ana:n1,n2')
		assert.equal(await app.navigate('/team'), true)
		assert.equal(await app.navigate('/team/name'), true)
		assert.deepEqual(data.calls.splice(0), ['GET /api/notes?q=n', 'GET /api/notes?q=n'], 'each navigation loads its data, not what the application cached')
		app.dispose()
		assert.equal(trace.filter((entry) => entry === 'Ana').length, trace.filter((entry) => entry === 'cleanup').length)
		browser.happyDOM.abort()
	} finally {
		await cleanup()
	}
})

for (const [name, path] of [
	['that its layout provides', '/title'],
	['of the whole application', '/shared-title'],
] as const) {
	test(`a page that awaits data and writes a signal ${name} leaves the layout live`, async () => {
		installDataServer()
		const { modules, cleanup } = await loadPages()
		try {
			if (globals.meekoSharedTitle) globals.meekoSharedTitle.value = ''
			const { app, browser, root } = await boot(modules, `https://example.test${path}`, false)
			assert.equal(text(root, '.title'), undefined)
			assert.equal(await app.navigate(`${path}/notes`), true)
			assert.equal(text(root, '.title'), 'Notes')
			;(root.querySelector('.rename') as unknown as { click(): void }).click()
			assert.equal(text(root, '.title'), 'Renamed', 'the region that appeared while the data loaded still updates')
			app.dispose()
			browser.happyDOM.abort()
		} finally {
			await cleanup()
		}
	})
}

test('a page that awaits data reads what its kept layout derives from the route with the route it goes to', async () => {
	const data = installDataServer()
	const trace = (globals.meekoContextTrace ??= [])
	const { modules, cleanup } = await loadPages()
	try {
		const { app, browser, root } = await boot(modules, 'https://example.test/people/1', false)
		data.calls.length = 0
		trace.length = 0
		let open = (): void => {}
		data.gate = new Promise((resolve) => (open = resolve))
		const navigation = app.navigate('/people/2/notes')
		await flush()
		assert.deepEqual([text(root, '.person'), trace], ['1', []], 'nothing of the layout changes while the data loads')
		data.gate = undefined
		open()
		assert.equal(await navigation, true)
		assert.deepEqual(data.calls, ['GET /api/notes?q=2'])
		assert.deepEqual([text(root, '.person'), text(root, '.notes'), trace], ['2', '21,22', ['layout 2']])
		app.dispose()
		browser.happyDOM.abort()
	} finally {
		await cleanup()
	}
})

test('a page that awaits data and changes what its kept layout derives from the route updates the layout', async () => {
	installDataServer()
	const { modules, cleanup } = await loadPages()
	try {
		const { app, browser, root } = await boot(modules, 'https://example.test/menu/1', false)
		assert.equal(text(root, '.active'), 'active')
		assert.equal(await app.navigate('/menu/2/notes'), true)
		assert.equal(text(root, '.active'), 'none')
		app.dispose()
		browser.happyDOM.abort()
	} finally {
		await cleanup()
	}
})

test('render: client routes load awaited data in the browser before the commit', async () => {
	const data = installDataServer()
	const { modules, cleanup } = await loadPages()
	try {
		const { app, browser, root, html } = await boot(modules, 'https://example.test/spa')
		assert.doesNotMatch(html, /a1,a2/)
		await flush()
		assert.equal(text(root, '.notes'), 'a1,a2')
		assert.deepEqual(data.calls.splice(0), ['GET /api/notes?q=a', 'POST /_meeko/rpc/users.get {"id":7}', 'GET /api/notes?q=later'])
		assert.equal(await app.navigate('/spa-broken'), true)
		assert.equal(text(root, '.error'), '500:Internal Server Error')
		app.dispose()
		browser.happyDOM.abort()
	} finally {
		await cleanup()
	}
})

test('app.observeLoads follows each navigation and each request of the browser to its end', async () => {
	const data = installDataServer()
	const { modules, cleanup } = await loadPages()
	try {
		const { definePlugin } = await import('../src/app/definitions/define-plugin.ts')
		const log: string[] = []
		const observer = definePlugin((plugin) =>
			plugin.observeLoads((load) => {
				const name = `${load.key}${load.refreshing ? ' (refreshing)' : ''}`
				log.push(`start ${name}`)
				return (result) => log.push(`${result} ${name}`)
			}),
		)
		const { app, browser, root } = await boot(modules, 'https://example.test/', true, [{ plugin: observer }])
		await flush()
		assert.deepEqual(log.splice(0), [], 'hydration loads nothing')
		// The server loads the awaited data: the browser requests the page, then what it did not wait for.
		await app.navigate('/notes')
		await flush()
		assert.deepEqual(log.splice(0).sort(), ['done /notes', 'done GET /api/notes', 'start /notes', 'start GET /api/notes'])
		root.querySelector('.refresh')!.dispatchEvent(new browser.Event('click', { bubbles: true }) as never)
		await flush()
		assert.deepEqual(log.splice(0), ['start GET /api/notes (refreshing)', 'done GET /api/notes (refreshing)'])
		// A page whose data fails ends with an error, although its error page commits.
		await app.navigate('/spa-broken')
		await flush()
		assert.deepEqual(log.splice(0), ['start /spa-broken', 'start GET /api/notes', 'error GET /api/notes', 'error /spa-broken'])
		app.dispose()
		browser.happyDOM.abort()
	} finally {
		data.gate = undefined
		await cleanup()
	}
})

test('useRpcMutation never runs in SSR and sends the CSRF token when mutate is called', async () => {
	const data = installDataServer()
	const { modules, cleanup } = await loadPages()
	try {
		data.csrf = 'token-1'
		const { app, browser, root, html } = await boot(modules, 'https://example.test/mutation')
		assert.match(html, /<p class="state"(?: data-meeko="\d+")?>idle<\/p>/)
		assert.deepEqual(data.calls, [])
		;(root.querySelector('.add') as unknown as HTMLButtonElement).click()
		assert.equal(text(root, '.state'), 'saving')
		await flush()
		assert.equal(text(root, '.state'), 'hi')
		assert.deepEqual(data.calls.splice(0), ['POST /_meeko/rpc/notes.add {"text":"hi"}'])
		assert.equal(data.headers[0]!.get('x-meeko-csrf'), 'token-1')
		// Schema messages of a rejected input reach the form through the mutation's error.
		assert.equal(text(root, '.issue'), '')
		;(root.querySelector('.empty') as unknown as HTMLButtonElement).click()
		await flush()
		assert.equal(text(root, '.issue'), 'text:Escribe una nota.')
		app.dispose()
		browser.happyDOM.abort()
	} finally {
		await cleanup()
	}
})

test('useRpcQuery calls a procedure without input with no body', async () => {
	const data = installDataServer()
	const { modules, cleanup } = await loadPages()
	try {
		const { app, browser, html } = await boot(modules, 'https://example.test/me')
		assert.match(html, /<p class="me"(?: data-meeko="\d+")?>Ada<\/p>/)
		assert.deepEqual(data.calls, ['POST /_meeko/rpc/auth.me'])
		app.dispose()
		browser.happyDOM.abort()
	} finally {
		await cleanup()
	}
})

test('hydration fails clearly when the payload lacks awaited data', async () => {
	installDataServer()
	const { modules, cleanup } = await loadPages()
	try {
		const { createFrameworkHandler, mountClientApp } = await runtime()
		const server = createFrameworkHandler({ routes, loadPage: async (file) => modules[file]! })
		const browser = new HappyWindow({ url: 'https://example.test/notes' })
		browser.document.write(await (await server(new Request('https://example.test/notes', { headers: { accept: 'text/html' } }))).text())
		const payload = JSON.parse(browser.document.getElementById('meeko-payload')!.textContent!) as Record<string, unknown>
		delete payload.resources
		await assert.rejects(
			mountClientApp({
				routes,
				root: browser.document.getElementById('app') as unknown as Element,
				payload: JSON.stringify(payload),
				loadPage: async (file) => modules[file]!,
				browser: browser as unknown as Window,
			}),
			/MEEKO_RESOURCE_MISSING: useApi\("\/api\/notes"\)/,
		)
		browser.happyDOM.abort()
	} finally {
		await cleanup()
	}
})

test('await Promise.all requests its reads at the same time, in SSR and in a navigation, and hydration requests none', async () => {
	const data = installDataServer()
	const { modules, cleanup } = await loadPages()
	const calls = ['GET /api/notes?q=a', 'GET /api/notes?q=b', 'POST /_meeko/rpc/users.get {"id":7}']
	/** What was requested before anything answered. */
	const together = async (load: () => Promise<unknown>): Promise<unknown> => {
		data.calls.length = 0
		let open = (): void => {}
		data.gate = new Promise((resolve) => (open = resolve))
		const loading = load()
		await flush()
		const requested = [...data.calls]
		data.gate = undefined
		open()
		const result = await loading
		assert.deepEqual([requested, data.calls], [calls, calls])
		return result
	}
	try {
		const { app, browser, root, html } = (await together(() => boot(modules, 'https://example.test/grouped', false))) as Awaited<ReturnType<typeof boot>>
		assert.match(html, /<p class="grouped"[^>]*>a1,a2\/b1,b2\/User 7<\/p>/)
		assert.equal(await app.navigate('/me'), true)
		assert.equal(await together(() => app.navigate('/grouped')), true)
		assert.equal(text(root, '.grouped'), 'a1,a2/b1,b2/User 7')
		assert.equal(await app.navigate('/grouped-broken'), true)
		assert.equal(text(root, '.error'), '500:Internal Server Error', 'one that fails fails the page, as a single await does')
		app.dispose()
		browser.happyDOM.abort()
	} finally {
		await cleanup()
	}
})

test('a script may await more reads one after another than the passes that load nothing new', async () => {
	const data = installDataServer()
	const { modules, cleanup } = await loadPages()
	try {
		const { app, browser, html } = await boot(modules, 'https://example.test/long')
		assert.match(html, /<p class="long"[^>]*>0-1:11-1<\/p>/)
		assert.equal(data.calls.length, 12)
		app.dispose()
		browser.happyDOM.abort()
	} finally {
		await cleanup()
	}
})

test('renderWithSuspense stops after a bounded number of passes', async () => {
	const { renderWithSuspense, suspend } = await runtime()
	let passes = 0
	await assert.rejects(
		renderWithSuspense(
			() => {
				passes++
				suspend(Promise.resolve(), `request ${passes}`)
			},
			{ maxPasses: 3 },
		),
		/still suspended after 3 passes/,
	)
	assert.equal(passes, 3)
})

test('meeko check types useApi, useRpcQuery and useRpcMutation from the contracts and narrows awaited data', { timeout: 90_000 }, async () => {
	const { checkSource } = await import('../src/check.ts')
	await mkdir(resolve('.meeko'), { recursive: true })
	const root = await mkdtemp(resolve('.meeko', 'resources-check-'))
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
	await writeFile(
		join(root, 'data.ts'),
		`import { createUseApi, createUseRpcMutation, createUseRpcQuery } from "@meekojs/meeko/framework";
import type { ApiOperation, RpcOperation } from "@meekojs/meeko/framework";
const manifest = {
  api: [{ clientKey: "notes", pathname: "/api/notes", method: "GET" }, { clientKey: "notes", pathname: "/api/notes", method: "POST" }, { clientKey: "notes.item", pathname: "/api/notes/[id]", method: "GET" }],
  rpc: [{ id: "users.get", pathname: "/_meeko/rpc/users.get" }],
} as const;
type ApiContract = {
  notes: { get: ApiOperation<undefined, { q: string }, undefined, string[]>; post: ApiOperation<undefined, undefined, { text: string }, { id: number }> };
  "notes.item": { get: ApiOperation<{ id: string }, undefined, undefined, { text: string }> };
};
type RpcContract = { "users.get": RpcOperation<{ id: number }, { name: string }>; "notes.add": RpcOperation<{ text: string }, { saved: string }> };
export const useApi = createUseApi<ApiContract, typeof manifest>(manifest);
export const useRpcQuery = createUseRpcQuery<RpcContract>(manifest);
export const useRpcMutation = createUseRpcMutation<RpcContract>(manifest);
export const useNotes = (q: string) => useApi("/api/notes", { query: { q } });
export const useMaybeNotes = (q: string) => useApi("/api/notes", { query: { q } }, { optional: true });
export const useUser = (id: number) => useRpcQuery("users.get", { id });
export const useAdd = () => useRpcMutation("notes.add");
export const useLatest = async (): Promise<string[]> => [];
`,
	)
	const head = `<script lang="ts">\nimport { signal } from "@meekojs/meeko";\nimport { useAdd, useApi, useLatest, useMaybeNotes, useNotes, useRpcMutation, useRpcQuery, useUser } from "./data.js";\nconst q = signal("a");\n`
	const cases = [
		{ name: 'Typed', source: `${head}const notes = await useApi("/api/notes", { query: { q } });\nconst first: string | undefined = notes.data.value[0];\nconst note = await useApi("/api/notes/[id]", () => ({ params: { id: q.value } }));\nconst text: string = note.data.value.text;\nconst user = await useRpcQuery("users.get", { id: 1 });\nconst name: string = user.data.value.name;\nconst lazy = useApi("/api/notes", { query: { q: "x" } });\nconst maybe: string[] | null = lazy.data.value;\nconst add = useRpcMutation("notes.add");\nconst save = (): Promise<{ saved: string }> => add.mutate({ text: "x" });\nconst saved: { saved: string } | null = add.data.value;\n</script><template><p on:click="save">{first}{text}{name}{String(maybe)}{String(saved)}</p></template>`, codes: [] as string[] },
		{ name: 'Nullable', source: `${head}const lazy = useApi("/api/notes", { query: { q } });\nconst size: number = lazy.data.value.length;\n</script><template><p>{size}</p></template>`, codes: ['TS18047'], at: 'lazy.data.value.length' },
		{ name: 'Optional', source: `${head}const notes = await useApi("/api/notes", { query: { q } }, { optional: true });\nconst first: string | undefined = notes.data.value?.[0];\nconst user = await useRpcQuery("users.get", { id: 1 }, { optional: true });\nconst name: string | undefined = user.data.value?.name;\nconst plain = await useApi("/api/notes", { query: { q } }, { keepPrevious: false, fresh: "mount" });\nconst size: number = plain.data.value.length;\n</script><template><p>{first}{name}{size}</p></template>`, codes: [] as string[] },
		{ name: 'OptionalNullable', source: `${head}const notes = await useApi("/api/notes", { query: { q } }, { optional: true });\nconst size: number = notes.data.value.length;\n</script><template><p>{size}</p></template>`, codes: ['TS18047'], at: 'notes.data.value.length' },
		{ name: 'UnknownPath', source: `${head}const notes = await useApi("/api/missing", { query: { q } });\n</script><template><p>{String(notes)}</p></template>`, codes: ['TS2345'], at: '"/api/missing"' },
		{ name: 'WrongQuery', source: `${head}const notes = await useApi("/api/notes", { query: { q: 1 } });\n</script><template><p>{String(notes)}</p></template>`, codes: ['TS2322'] },
		{ name: 'WrongInput', source: `${head}const user = await useRpcQuery("users.get", { id: "1" });\n</script><template><p>{String(user)}</p></template>`, codes: ['TS2322'] },
		{ name: 'Nested', source: `${head}const load = () => useApi("/api/notes", { query: { q } });\n</script><template><p on:click="load">x</p></template>`, codes: ['MEEK054'], at: 'useApi("/api/notes", { query: { q } })' },
		{ name: 'AwaitedMutation', source: `${head}const add = await useRpcMutation("notes.add");\n</script><template><p>{String(add)}</p></template>`, codes: ['MEEK055'], at: 'await useRpcMutation' },
		{ name: 'Composed', source: `${head}const notes = await useNotes("a");\nconst size: number = notes.data.value.length;\nconst user = await useUser(1);\nconst name: string = user.data.value.name;\nconst { data } = await useNotes("b");\nconst lazy: string[] | null = useNotes("c").data.value;\n</script><template><p>{size}{name}{data.value.length}{String(lazy)}</p></template>`, codes: [] as string[] },
		{ name: 'ComposedOptional', source: `${head}const notes = await useMaybeNotes("a");\nconst size: number = notes.data.value.length;\n</script><template><p>{size}</p></template>`, codes: ['TS18047'], at: 'notes.data.value.length' },
		{ name: 'Grouped', source: `${head}const [notes, user, maybe] = await Promise.all([useApi("/api/notes", { query: { q } }), useUser(1), useMaybeNotes("a")]);\nconst size: number = notes.data.value.length;\nconst name: string = user.data.value.name;\nconst first: string | undefined = maybe.data.value?.[0];\n</script><template><p>{size}{name}{first}</p></template>`, codes: [] as string[] },
		{ name: 'GroupedAfterBrowserAwait', source: `${head}const field = await useElementRef("field");\nconst [notes, user] = await Promise.all([useNotes(field.id), useUser(1)]);\nconst size: number = notes.data.value.length + user.data.value.name.length;\n</script><template><p ref:field>x</p></template>`, codes: [] as string[] },
		{ name: 'GroupedPromise', source: `${head}const [notes, latest] = await Promise.all([useNotes("a"), useLatest()]);\n</script><template><p>{notes.data.value.length}{String(latest)}</p></template>`, codes: ['MEEK055'], at: 'useLatest()' },
		{ name: 'ComposedPromise', source: `${head}const latest = await useLatest();\n</script><template><p>{String(latest)}</p></template>`, codes: ['MEEK055'], at: 'useLatest()' },
		{ name: 'ComposedMutation', source: `${head}const add = await useAdd();\n</script><template><p>{String(add)}</p></template>`, codes: ['MEEK055'], at: 'useAdd()' },
		{ name: 'ComposedAfterBrowserAwait', source: `${head}const field = await useElementRef("field");\nconst notes = await useNotes(field.id);\nconst size: number = notes.data.value.length;\nconst latest = await useLatest();\n</script><template><p ref:field>x</p></template>`, codes: ['MEEK055'], at: 'useLatest()' },
		{ name: 'WrongMutation', source: `${head}const add = useRpcMutation("notes.add");\nconst run = () => add.mutate({ body: 1 });\n</script><template><p on:click="run">x</p></template>`, codes: ['TS2353'] },
	]
	try {
		for (const item of cases) {
			const diagnostics = await checkSource(item.source, join(root, `${item.name}.meeko`))
			const messages = JSON.stringify(diagnostics)
			const codes = new Set(diagnostics.map((diagnostic) => diagnostic.code))
			if (item.codes.length === 0) assert.deepEqual([...codes], [], `${item.name}: ${messages}`)
			for (const code of item.codes) assert.ok(codes.has(code), `${item.name}: ${messages}`)
			if (item.at)
				assert.ok(
					diagnostics.some((diagnostic) => diagnostic.location.offset === item.source.indexOf(item.at!)),
					`${item.name}: ${messages}`,
				)
		}
	} finally {
		await rm(root, { recursive: true, force: true })
	}
})
