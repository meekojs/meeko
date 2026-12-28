import { Window as HappyWindow } from 'happy-dom'
import assert from 'node:assert/strict'
import { mkdir, mkdtemp, readFile, rm, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import test from 'node:test'
import { pathToFileURL } from 'node:url'

import type { PageSchema } from '../src/app/definitions/define-page.ts'
import type { PluginRegistration } from '../src/app/definitions/define-plugin.ts'
import type { ClientComponent, ClientRoute } from '../src/app/runtime/client.ts'
import type * as client_tsTypes from '../src/app/runtime/client.ts'
import type { RouteState } from '../src/app/runtime/navigation.ts'
import type { ErrorPageRecord, RouteRecord } from '../src/app/runtime/router.ts'
import type * as prerender_tsTypes from '../src/framework/prerender.ts'
import type * as framework_render_tsTypes from '../src/server/runtime/framework-render.ts'

import { definePlugin } from '../src/app/definitions/define-plugin.ts'
import { createRouteManifest } from '../src/app/runtime/router.ts'
import { discoverAutoImports } from '../src/autoimports/registry.ts'
import { applyAutoImports } from '../src/autoimports/transform.ts'
import { compile } from '../src/compiler.ts'
import { checkApp } from '../src/framework/check-app.ts'
import { prepareFrameworkTypeDeclarations } from '../src/framework/type-declarations.ts'
import { createTempProject } from './helpers/temp-project.ts'

const fileUrl = (path: string): string => pathToFileURL(resolve(path)).href

/** The runtime as the compiled components import it, by file URL: one instance for pages, server and browser. */
const runtime = async () => ({
	...((await import(fileUrl('src/server/runtime/framework-render.ts'))) as typeof framework_render_tsTypes),
	...((await import(fileUrl('src/app/runtime/client.ts'))) as typeof client_tsTypes),
	...((await import(fileUrl('src/framework/prerender.ts'))) as typeof prerender_tsTypes),
})

const globals = globalThis as unknown as { meekoRouteCalls?: string[] }

const dataModule = (framework: string): string => `import { createUseApi } from ${framework};
const manifest = { api: [{ clientKey: "notes", pathname: "/api/notes", method: "GET" }], rpc: [] } as const;
const globals = globalThis as unknown as { meekoRouteCalls: string[] };
export const useApi = createUseApi(manifest, {
  baseUrl: "https://example.test",
  fetch: (async (input: RequestInfo | URL) => {
    const url = new URL(String(input));
    globals.meekoRouteCalls.push(url.pathname + url.search);
    return Response.json([url.searchParams.get("q") ?? ""]);
  }) as typeof fetch,
});
`

const appShell = `<script lang="ts">
import type { Component } from "@meekojs/meeko";
import { useRoute } from "@meekojs/meeko/framework";
const props = defineProps<{ outlet: Component<Record<string, unknown>> }>();
const route = useRoute();
</script>
<template><div class="app" bind:data-path="route.path.value"><component is="props.outlet"></component></div></template>`

const shell = `<script lang="ts">
import type { Component } from "@meekojs/meeko";
import { useRoute } from "@meekojs/meeko/framework";
const props = defineProps<{ outlet: Component<Record<string, unknown>> }>();
const route = useRoute();
const current = (path: string) => route.path.value === path ? "page" : null;
</script>
<template><nav><a class="home" href="/" bind:aria-current="current('/')">Inicio</a><a class="user" href="/users/7" bind:aria-current="current('/users/7')">Usuario</a></nav><p class="route">{route.id.value ?? "none"}|{route.url.value}|{JSON.stringify(route.params.value)}|{JSON.stringify(route.search.value)}</p><main><component is="props.outlet"></component></main></template>`

const homePage = `<template><p class="home-page">home</p></template>`

// Reads a parameter only the user route has: a re-run with another route's values would throw.
const userPage = `<script lang="ts">
import { useRoute } from "@meekojs/meeko/framework";
const route = useRoute();
</script>
<template><p class="user-page">{(route.params.value as { id: string }).id.toUpperCase()}</p></template>`

const notePage = `<script lang="ts">
const props = defineProps<{ data: { text: string } }>();
</script>
<template><p class="note">{props.data.text}</p></template>`

// The dry pass of a navigation must see the target route to request its data.
const dataPage = `<script lang="ts">
import { useRoute } from "@meekojs/meeko/framework";
import { useApi } from "./data.ts";
const route = useRoute();
const notes = await useApi("/api/notes", { query: { q: String((route.params.value as { id: string }).id) } });
</script>
<template><p class="data">{notes.data.value.join(",")}</p></template>`

const barePage = `<script lang="ts">
import { useRoute } from "@meekojs/meeko/framework";
const route = useRoute();
</script>
<template><p class="bare">{route.id.value}|{route.url.value}</p></template>`

const errorPage = `<script lang="ts">
import { useRoute } from "@meekojs/meeko/framework";
const props = defineProps<{ status: number; message: string }>();
const route = useRoute();
</script>
<template><p class="error">{props.status}:{route.id.value ?? "none"}:{route.url.value}:{JSON.stringify(route.search.value)}</p></template>`

// A section menu: <MeekoLink match> and useRoute().isActive, kept between the pages of /dashboard.
const sections = `<script lang="ts">
import { signal, type Component } from "@meekojs/meeko";
import { useRoute } from "@meekojs/meeko/framework";
const props = defineProps<{ outlet: Component<Record<string, unknown>> }>();
const route = useRoute();
const mode = signal<"exact" | "prefix">("prefix");
</script>
<template><nav><MeekoLink class="root" to="/" match="prefix">Inicio</MeekoLink><MeekoLink class="dash" to="/dashboard" match="prefix">Panel</MeekoLink><MeekoLink class="dash-exact" to="/dashboard">Panel</MeekoLink><MeekoLink class="dash-bound" to="/dashboard" bind:match="mode.value">Panel</MeekoLink><MeekoLink class="report" to="/dashboard/[id]" bind:params="{ id: 'r 1' }" match="prefix">Informe</MeekoLink><a class="custom" href="/dashboard" bind:aria-current="route.isActive('/dashboard', { prefix: true })">Panel</a></nav><button class="mode" on:click="() => mode.value = mode.value === 'prefix' ? 'exact' : 'prefix'">{mode.value}</button><p class="active">{String(route.isActive("/dashboard/[id]", { params: { id: "r 1" } }))}</p><main><component is="props.outlet"></component></main></template>`

const sources: Record<string, string> = {
	'app.meeko': appShell,
	'shell.meeko': shell,
	'home.meeko': homePage,
	'user.meeko': userPage,
	'note.meeko': notePage,
	'data-page.meeko': dataPage,
	'bare.meeko': barePage,
	'error.meeko': errorPage,
	'sections.meeko': sections,
}

/** Compiles the components against the source runtime, so the test does not depend on dist/. */
async function loadModules(): Promise<{ modules: Record<string, ClientComponent>; cleanup: () => Promise<void> }> {
	// An ES module package, like the repository: the components load as ES modules and share one
	// instance of the runtime modules with the test, instead of a CommonJS copy.
	const project = await createTempProject('route-test')
	const directory = project.root
	await writeFile(join(directory, 'package.json'), '{"private":true,"type":"module"}\n')
	const runtimePath = (path: string): string => JSON.stringify(pathToFileURL(resolve(path)).href)
	await writeFile(join(directory, 'data.ts'), dataModule(runtimePath('src/framework.ts')))
	const modules: Record<string, ClientComponent> = {}
	for (const [file, source] of Object.entries(sources)) {
		const code = compile(source, join(directory, file))
			.code.replaceAll(`from "@meekojs/meeko/internal"`, `from ${runtimePath('src/internal.ts')}`)
			.replaceAll(`from "@meekojs/meeko/framework"`, `from ${runtimePath('src/framework.ts')}`)
			.replaceAll(`from "@meekojs/meeko"`, `from ${runtimePath('src/index.ts')}`)
		const target = join(directory, file.replace(/\.meeko$/, '.ts'))
		await writeFile(target, code)
		modules[file] = (await import(pathToFileURL(target).href)) as ClientComponent
	}
	return { modules, cleanup: () => project.remove() }
}

const numericId: PageSchema<unknown, { id: string }> = {
	'~standard': {
		version: 1,
		validate: (value) => (typeof value === 'object' && value !== null && 'id' in value && /^\d+$/.test(String(value.id)) ? { value: { id: String(value.id) } } : { issues: [{ message: 'invalid id' }] }),
	},
}

const layouts = ['app.meeko', 'shell.meeko']
const routes: readonly RouteRecord[] = createRouteManifest([
	{ id: '/', file: 'home.meeko', layouts },
	{ id: '/users/[id]', file: 'user.meeko', layouts, sidecar: 'user.route.ts' },
	{ id: '/notes/[id]', file: 'note.meeko', layouts, sidecar: 'note.route.ts', render: 'client' },
	{ id: '/data/[id]', file: 'data-page.meeko', layouts },
	{ id: '/about', file: 'home.meeko', layouts, sidecar: 'about.route.ts', render: 'prerender' },
	{ id: '/bare', file: 'bare.meeko', layouts: [] },
	{ id: '/dashboard', file: 'home.meeko', layouts: ['app.meeko', 'sections.meeko'] },
	{ id: '/dashboard/[id]', file: 'home.meeko', layouts: ['app.meeko', 'sections.meeko'] },
	{ id: '/dashboards', file: 'home.meeko', layouts: ['app.meeko', 'sections.meeko'] },
	{ id: '/en/dashboard', file: 'home.meeko', layouts: ['app.meeko', 'sections.meeko'] },
	{ id: '/en/dashboard/[id]', file: 'home.meeko', layouts: ['app.meeko', 'sections.meeko'] },
])
const appError: ErrorPageRecord = { file: 'error.meeko', layouts: ['app.meeko'] }

interface Gate {
	promise: Promise<void> | undefined
}

function sidecars(gate: Gate): Record<string, ClientRoute> {
	return {
		'user.route.ts': { params: numericId },
		'note.route.ts': {
			render: 'client',
			load: async ({ params }: { params: Readonly<Record<string, unknown>> }) => {
				if (gate.promise) await gate.promise
				return { text: `Note ${String(params.id)}` }
			},
		} as ClientRoute,
		'about.route.ts': { render: 'prerender' } as ClientRoute,
	}
}

const flush = async (): Promise<void> => {
	for (let index = 0; index < 10; index++) await new Promise((done) => setTimeout(done, 0))
}

type Root = { querySelector(selector: string): { textContent: string | null; getAttribute(name: string): string | null; click?(): void } | null }
const text = (root: Root, selector: string): string | null | undefined => root.querySelector(selector)?.textContent
const current = (root: Root, selector: string): string | null | undefined => root.querySelector(selector)?.getAttribute('aria-current')

async function serve(modules: Record<string, ClientComponent>, gate: Gate, plugins: readonly PluginRegistration[] = []) {
	const { createFrameworkHandler } = await runtime()
	const routeFiles = sidecars(gate)
	return createFrameworkHandler({
		routes,
		errorPage: appError,
		plugins,
		loadPage: async (file) => modules[file]!,
		loadRoute: async (file) => routeFiles[file]! as never,
	})
}

/** Apps and windows that a test opened; `closeAll` releases them even after a failed assertion. */
const opened: (() => void)[] = []
function closeAll(): void {
	for (const close of opened.splice(0).reverse()) {
		try {
			close()
		} catch {
			/* Already released by the test. */
		}
	}
}

/** Renders `url` on the server (without its fragment, which browsers never send) and hydrates it. */
async function boot(modules: Record<string, ClientComponent>, url: string, options: { serverData?: boolean; document?: string; gate?: Gate; plugins?: readonly PluginRegistration[] } = {}) {
	const { mountClientApp } = await runtime()
	const gate = options.gate ?? { promise: undefined }
	const server = await serve(modules, gate, options.plugins)
	const browser = new HappyWindow({ url })
	const requested = new URL(url)
	requested.hash = ''
	const response = await server(new Request(requested, { headers: { accept: 'text/html' } }))
	browser.document.write(options.document ?? (await response.text()))
	const root = browser.document.getElementById('app')!
	const ssr = { route: text(root as unknown as Root, '.route'), user: current(root as unknown as Root, '.user'), path: root.querySelector('.app')?.getAttribute('data-path') }
	const routeFiles = sidecars(gate)
	const serverData = options.serverData ?? true
	const errors: unknown[] = []
	const app = await mountClientApp({
		routes,
		errorPage: appError,
		...(options.plugins ? { plugins: options.plugins } : {}),
		root: root as unknown as Element,
		payload: browser.document.getElementById('meeko-payload')!.textContent!,
		loadPage: async (file) => modules[file]!,
		loadClientRoute: async (file) => routeFiles[file]!,
		...(serverData ? { serverData: true, fetch: ((input: RequestInfo | URL, init?: RequestInit) => server(new Request(input, init))) as typeof fetch } : { loadRoute: async (file: string) => routeFiles[file]! }),
		onNavigationError: (error) => {
			errors.push(error)
		},
		browser: browser as unknown as Window,
	})
	opened.push(
		() => browser.happyDOM.abort(),
		() => app.dispose(),
	)
	return { app, browser, root: root as unknown as Root, response, ssr, errors }
}

test('SSR gives layouts and app.meeko the route of the request, and hydration keeps it', { timeout: 30_000 }, async () => {
	globals.meekoRouteCalls = []
	const { modules, cleanup } = await loadModules()
	try {
		const { root, response, ssr, errors } = await boot(modules, 'https://example.test/users/7?tab=a')
		assert.equal(response.status, 200)
		// The SSR document, before hydration.
		assert.equal(ssr.route, '/users/[id]|/users/7?tab=a|{"id":"7"}|{"tab":"a"}')
		assert.equal(ssr.user, 'page')
		assert.equal(ssr.path, '/users/7')
		// Hydration checks every text and attribute binding: it did not throw, so the values matched.
		assert.equal(text(root, '.route'), '/users/[id]|/users/7?tab=a|{"id":"7"}|{"tab":"a"}')
		assert.equal(current(root, '.home'), null)
		assert.equal(text(root, '.user-page'), '7')
		assert.deepEqual(errors, [])
	} finally {
		closeAll()
		await cleanup()
	}
})

test('<MeekoLink match> and isActive mark the page and its section in SSR, hydration and a kept layout', { timeout: 30_000 }, async () => {
	globals.meekoRouteCalls = []
	const { modules, cleanup } = await loadModules()
	try {
		const { app, browser, root, errors } = await boot(modules, 'https://example.test/dashboard/r 1?tab=a')
		const links = ['.root', '.dash', '.dash-exact', '.dash-bound', '.report', '.custom']
		const state = () => [...links.map((selector) => current(root, selector) ?? null), text(root, '.active')]
		// The SSR document, before hydration: /dashboard/r%201 is below /dashboard and is the report itself.
		const document = new HappyWindow({ url: 'https://example.test/' })
		document.document.write(await (await (await serve(modules, { promise: undefined }))(new Request('https://example.test/dashboard/r%201?tab=a', { headers: { accept: 'text/html' } }))).text())
		const ssr = document.document.getElementById('app') as unknown as Root
		const expected = [null, 'true', null, 'true', 'page', 'true', 'page']
		assert.deepEqual([...links.map((selector) => current(ssr, selector) ?? null), text(ssr, '.active')], expected)
		document.happyDOM.abort()
		// Hydration checks every attribute binding: it did not throw, so the values matched.
		assert.deepEqual(state(), expected)
		const kept = root.querySelector('.dash')

		// The layout is kept: the same link moves from the section to the page and then to nothing.
		assert.equal(await app.navigate('/dashboard?tab=b#top'), true)
		assert.equal(root.querySelector('.dash'), kept, 'the layout was kept, not rendered again')
		assert.deepEqual(state(), [null, 'page', 'page', 'page', null, 'page', 'false'])
		assert.equal(await app.navigate('/dashboards'), true)
		assert.equal(root.querySelector('.dash'), kept)
		assert.deepEqual(state(), [null, null, null, null, null, null, 'false'], '/dashboard does not cover /dashboards')
		assert.equal(await app.navigate('/dashboard/stats'), true)
		assert.deepEqual(state(), [null, 'true', null, 'true', null, 'true', 'false'])
		// bind:match follows its signal.
		root.querySelector('.mode')!.click!()
		await flush()
		assert.equal(current(root, '.dash-bound'), null)
		root.querySelector('.mode')!.click!()
		await flush()
		assert.equal(current(root, '.dash-bound'), 'true')
		// Back through the history, to the report.
		const popped = new Promise<void>((done) => browser.addEventListener('popstate', () => done(), { once: true }))
		browser.history.go(-3)
		await popped
		await flush()
		assert.equal(browser.location.pathname, '/dashboard/r%201')
		assert.deepEqual(state(), expected)
		assert.deepEqual(errors, [])
	} finally {
		closeAll()
		await cleanup()
	}
})

test('isActive follows app.resolveLink in SSR, hydration, navigation and the route of the plugins', { timeout: 30_000 }, async () => {
	globals.meekoRouteCalls = []
	const { modules, cleanup } = await loadModules()
	// Prefixes the links with the language of the URL, as @meekojs/i18n does, once per application start.
	const seen: RouteState[] = []
	const plugins: readonly PluginRegistration[] = [
		{
			plugin: definePlugin((app) => {
				seen.push(app.route)
				const prefix = app.route.path.value.startsWith('/en/') ? '/en' : ''
				app.resolveLink(({ href }) => `${prefix}${href}`)
				app.addHead(() => ({ meta: [{ name: 'section', content: String(app.route.isActive('/dashboard', { prefix: true })) }] }))
			}),
		},
	]
	const links = ['.dash', '.dash-exact', '.dash-bound', '.report', '.custom']
	const state = (root: Root) => [...links.map((selector) => current(root, selector) ?? null), text(root, '.active')]
	const report = ['true', null, 'true', 'page', 'true', 'page']
	try {
		// Two languages rendered at once by one server: each request resolves with its own resolver.
		const server = await serve(modules, { promise: undefined }, plugins)
		const paths = ['/en/dashboard/r%201', '/dashboard/r%201']
		const documents = await Promise.all(paths.map(async (path) => (await server(new Request(`https://example.test${path}`, { headers: { accept: 'text/html' } }))).text()))
		for (const [index, html] of documents.entries()) {
			const window = new HappyWindow({ url: 'https://example.test/' })
			window.document.write(html)
			assert.deepEqual(state(window.document.getElementById('app') as unknown as Root), report, paths[index])
			assert.equal(window.document.querySelector('meta[name="section"]')?.getAttribute('content'), 'true', `${paths[index]}: the route of the plugins`)
			window.happyDOM.abort()
		}

		const { app, root, errors } = await boot(modules, 'https://example.test/en/dashboard/r 1', { plugins })
		const plugin = seen.at(-1)!
		assert.deepEqual(state(root), report, 'hydration')
		assert.equal(plugin.isActive('/dashboard', { prefix: true }), 'true')
		assert.equal(plugin.isActive('/', { prefix: true }), false, '/ stays exact under a prefix')
		assert.equal(await app.navigate('/en/dashboard'), true)
		assert.deepEqual(state(root), ['page', 'page', 'page', null, 'page', 'false'], 'kept layout')
		assert.equal(plugin.isActive('/dashboard'), 'page')
		// A new tree has a route of its own.
		assert.equal(await app.navigate('/bare'), true)
		assert.equal(await app.navigate('/en/dashboard/r 1'), true)
		assert.deepEqual(state(root), report, 'replaced tree')
		assert.deepEqual(errors, [])
	} finally {
		closeAll()
		await cleanup()
	}
})

test('useRoute updates on commit, not while the navigation is pending, and survives history', { timeout: 30_000 }, async () => {
	globals.meekoRouteCalls = []
	const { modules, cleanup } = await loadModules()
	const gate: Gate = { promise: undefined }
	try {
		const { app, browser, root, errors } = await boot(modules, 'https://example.test/users/7', { gate })
		// To a route with fewer parameters: the user page is released before it could read them.
		assert.equal(await app.navigate('/?q=1'), true)
		assert.equal(text(root, '.route'), '/|/?q=1|{}|{"q":"1"}')
		assert.equal(current(root, '.home'), 'page')
		assert.equal(current(root, '.user'), null)
		assert.equal(root.querySelector('.app')?.getAttribute('data-path'), '/')

		let open!: () => void
		gate.promise = new Promise((done) => {
			open = done
		})
		const navigation = app.navigate('/notes/5')
		await flush()
		assert.equal(text(root, '.route'), '/|/?q=1|{}|{"q":"1"}', 'the route changes only when the navigation commits')
		assert.equal(current(root, '.home'), 'page')
		open()
		gate.promise = undefined
		assert.equal(await navigation, true)
		assert.equal(text(root, '.note'), 'Note 5')
		assert.equal(text(root, '.route'), '/notes/[id]|/notes/5|{"id":"5"}|{}')
		assert.equal(current(root, '.home'), null)

		// Back to "/?q=1" through the browser history.
		const popped = new Promise<void>((done) => browser.addEventListener('popstate', () => done(), { once: true }))
		browser.history.back()
		await popped
		await flush()
		assert.equal(browser.location.pathname, '/')
		assert.equal(text(root, '.route'), '/|/?q=1|{}|{"q":"1"}')
		assert.equal(current(root, '.home'), 'page')
		// Forward again. happy-dom drops the forward entry when the navigator replaces the current
		// one, so the traversal is replayed as the browser performs it: new URL, then popstate.
		browser.history.replaceState(null, '', '/notes/5')
		browser.dispatchEvent(new browser.PopStateEvent('popstate'))
		await flush()
		assert.equal(text(root, '.route'), '/notes/[id]|/notes/5|{"id":"5"}|{}')
		assert.equal(current(root, '.home'), null)
		assert.deepEqual(errors, [])
	} finally {
		closeAll()
		await cleanup()
	}
})

test('a fragment-only navigation changes url but not path', { timeout: 30_000 }, async () => {
	globals.meekoRouteCalls = []
	const { modules, cleanup } = await loadModules()
	try {
		// The server never sees the fragment: hydration uses the server values, then applies it.
		const { app, browser, root, ssr, errors } = await boot(modules, 'https://example.test/users/7#bio')
		assert.equal(ssr.route, '/users/[id]|/users/7|{"id":"7"}|{}')
		assert.equal(text(root, '.route'), '/users/[id]|/users/7#bio|{"id":"7"}|{}')
		assert.equal(await app.navigate('#posts'), true)
		assert.equal(text(root, '.route'), '/users/[id]|/users/7#posts|{"id":"7"}|{}')
		assert.equal(current(root, '.user'), 'page')
		const popped = new Promise<void>((done) => browser.addEventListener('popstate', () => done(), { once: true }))
		browser.history.back()
		await popped
		await flush()
		assert.equal(browser.location.hash, '#bio')
		assert.equal(text(root, '.route'), '/users/[id]|/users/7#bio|{"id":"7"}|{}')
		assert.equal(text(root, '.user-page'), '7')
		assert.deepEqual(errors, [])
	} finally {
		closeAll()
		await cleanup()
	}
})

test('the dry pass of a navigation and a replaced tree read the target route', { timeout: 30_000 }, async () => {
	globals.meekoRouteCalls = []
	const { modules, cleanup } = await loadModules()
	try {
		const { app, root, errors } = await boot(modules, 'https://example.test/', { serverData: false })
		assert.equal(await app.navigate('/data/42'), true)
		assert.equal(text(root, '.data'), '42')
		await flush()
		assert.deepEqual(globals.meekoRouteCalls, ['/api/notes?q=42'], "the dry pass requested the target's data and the commit reused it")
		assert.equal(text(root, '.route'), '/data/[id]|/data/42|{"id":"42"}|{}')
		// A route without the shared layouts replaces the whole tree.
		assert.equal(await app.navigate('/bare?x=1#top'), true)
		assert.equal(text(root, '.bare'), '/bare|/bare?x=1#top')
		assert.equal(root.querySelector('.route'), null)
		assert.equal(await app.navigate('/users/7'), true)
		assert.equal(text(root, '.route'), '/users/[id]|/users/7|{"id":"7"}|{}')
		assert.deepEqual(errors, [])
	} finally {
		closeAll()
		await cleanup()
	}
})

test('the 404 page of app/error.meeko has a null route id in SSR and after hydration', { timeout: 30_000 }, async () => {
	globals.meekoRouteCalls = []
	const { modules, cleanup } = await loadModules()
	try {
		const { app, root, response, errors } = await boot(modules, 'https://example.test/missing?x=1')
		assert.equal(response.status, 404)
		assert.equal(text(root, '.error'), '404:none:/missing?x=1:{"x":"1"}')
		assert.equal(root.querySelector('.app')?.getAttribute('data-path'), '/missing')
		assert.equal(await app.navigate('/'), true)
		assert.equal(root.querySelector('.app')?.getAttribute('data-path'), '/')
		assert.equal(text(root, '.route'), '/|/|{}|{}')
		assert.deepEqual(errors, [])
	} finally {
		closeAll()
		await cleanup()
	}
})

test('render: client and prerendered pages hydrate with the route of their URL', { timeout: 30_000 }, async () => {
	globals.meekoRouteCalls = []
	const { modules, cleanup } = await loadModules()
	const output = await mkdtemp(join(tmpdir(), 'meeko-route-prerender-'))
	try {
		const client = await boot(modules, 'https://example.test/notes/3')
		await flush()
		assert.equal(client.ssr.route, '/notes/[id]|/notes/3|{"id":"3"}|{}')
		assert.equal(text(client.root, '.note'), 'Note 3')
		assert.equal(text(client.root, '.route'), '/notes/[id]|/notes/3|{"id":"3"}|{}')
		assert.deepEqual(client.errors, [])
		closeAll()

		// Prerendered on another origin at build time: the route has no origin, so it still matches.
		const { prerenderRoutes } = await runtime()
		const server = await serve(modules, { promise: undefined })
		await prerenderRoutes({ routes, handler: server, loadRoute: async (file) => sidecars({ promise: undefined })[file]! as never, outputRoot: output })
		const index = JSON.parse(await readFile(join(output, 'manifest.json'), 'utf8')) as { pages: Record<string, { file: string }> }
		const document = await readFile(join(output, index.pages['/about']!.file), 'utf8')
		const prerendered = await boot(modules, 'https://example.test/about', { document })
		assert.equal(prerendered.ssr.route, '/about|/about|{}|{}')
		assert.equal(text(prerendered.root, '.route'), '/about|/about|{}|{}')
		assert.deepEqual(prerendered.errors, [])
	} finally {
		closeAll()
		await rm(output, { recursive: true, force: true })
		await cleanup()
	}
})

test('useRoute fails clearly outside a Meeko application', { timeout: 30_000 }, async () => {
	const { useRoute } = await runtime()
	assert.throws(() => useRoute(), /useRoute\(\) necesita una aplicación de Meeko en ejecución/)
})

test('useRoute is a framework autoimport that a project composable of the same name replaces', { timeout: 30_000 }, async () => {
	const project = await createTempProject('route-autoimport')
	const root = project.root
	try {
		await writeFile(join(root, 'package.json'), '{"private":true,"type":"module"}\n')
		const filename = join(root, 'app', 'layouts', 'default.meeko')
		const registry = await discoverAutoImports(root)
		assert.match(applyAutoImports('const route = useRoute();', filename, registry, 'client'), /import \{ useRoute as useRoute \} from "@meekojs\/meeko\/framework"/)
		assert.match(applyAutoImports('const resolve = useLinkHref();', filename, registry, 'client'), /import \{ useLinkHref as useLinkHref \} from "@meekojs\/meeko\/framework"/)
		await mkdir(join(root, 'app', 'composables'), { recursive: true })
		await writeFile(join(root, 'app', 'composables', 'route.ts'), 'export function useRoute() { return 1; }\n')
		const own = await discoverAutoImports(root)
		assert.equal(own.filter((entry) => entry.name === 'useRoute').length, 1)
		assert.match(applyAutoImports('const route = useRoute();', filename, own, 'client'), /composables\/route\.js/)
	} finally {
		await project.remove()
	}
})

const sidebarLayout = (active: string) => `<script lang="ts">
import type { Component } from "@meekojs/meeko";

const props = defineProps<{ outlet: Component<Record<string, unknown>> }>();
const route = useRoute();
const links = [{ href: "/", label: "Inicio" }, { href: "/users", label: "Usuarios" }];
const isActive = (href: string): boolean => ${active};
</script>
<template><nav><a each:of="links" each:as="link" each:key="link.href" bind:href="link.href" bind:aria-current="isActive(link.href) ? 'page' : null">{link.label}</a></nav><main><component is="props.outlet"></component></main></template>
`

test('meeko check types the useRoute autoimport in a layout', { timeout: 120_000 }, async () => {
	const project = await createTempProject('route-check')
	const root = project.root
	try {
		await writeFile(join(root, 'package.json'), '{"private":true,"type":"module"}\n')
		await mkdir(join(root, 'node_modules', '@meekojs'), { recursive: true })
		await symlink(resolve('.'), join(root, 'node_modules', '@meekojs', 'meeko'), 'junction')
		await mkdir(join(root, 'app', 'layouts'), { recursive: true })
		await mkdir(join(root, 'app', 'pages'), { recursive: true })
		await writeFile(join(root, 'app', 'pages', 'index.meeko'), '<template><h1>Inicio</h1></template>\n')
		const layout = join(root, 'app', 'layouts', 'default.meeko')
		await writeFile(layout, sidebarLayout('href === "/" ? route.path.value === "/" : route.path.value.startsWith(href)'))
		await prepareFrameworkTypeDeclarations(root)
		assert.deepEqual(
			(await checkApp(root)).map((item) => `${item.filename}:${item.code}: ${item.message}`),
			[],
		)
		// `id` is null on the 404 page, and the signals are read-only.
		await writeFile(layout, sidebarLayout('route.id.value.startsWith(href) || (route.path.value = href) === href'))
		const invalid = await checkApp(root)
		assert.ok(
			invalid.some((item) => item.filename === layout && /TS18047/.test(item.code)),
			JSON.stringify(invalid),
		)
		assert.ok(
			invalid.some((item) => item.filename === layout && /TS2540/.test(item.code)),
			JSON.stringify(invalid),
		)
	} finally {
		await project.remove()
	}
})

const sectionsLayout = (nav: string) => `<script lang="ts">
const route = useRoute();
const mode = signal<"exact" | "prefix">("prefix");
const resolve = useLinkHref();
const inUsers = computed(() => route.isActive("/users/[id]", { params: { id: "1" }, prefix: true }) !== false);
const links = [{ to: "/", label: "Inicio" }, { to: "/settings", label: "Ajustes" }] as const;
</script>
<template><nav>${nav}</nav><p if="inUsers.value">Usuarios</p><main><MeekoOutlet /></main></template>
`

test('meeko check types match of <MeekoLink>, the route and params of isActive and the target of useLinkHref', { timeout: 180_000 }, async () => {
	const project = await createTempProject('route-active-check')
	const root = project.root
	try {
		await writeFile(join(root, 'package.json'), '{"private":true,"type":"module"}\n')
		await mkdir(join(root, 'node_modules', '@meekojs'), { recursive: true })
		await symlink(resolve('.'), join(root, 'node_modules', '@meekojs', 'meeko'), 'junction')
		await mkdir(join(root, 'app', 'layouts'), { recursive: true })
		await mkdir(join(root, 'app', 'pages', 'users'), { recursive: true })
		await writeFile(join(root, 'app', 'pages', 'index.meeko'), '<template><h1>Inicio</h1></template>\n')
		await writeFile(join(root, 'app', 'pages', 'users', '[id].meeko'), '<template><h1>Usuario</h1></template>\n')
		await writeFile(join(root, 'app', 'pages', 'settings.meeko'), '<template><h1>Ajustes</h1></template>\n')
		const layout = join(root, 'app', 'layouts', 'default.meeko')
		const check = async (nav: string) => {
			await writeFile(layout, sectionsLayout(nav))
			return (await checkApp(root)).map((item) => `${item.code}: ${item.message}`)
		}
		await prepareFrameworkTypeDeclarations(root)
		const valid =
			'<MeekoLink to="/" match="prefix">Inicio</MeekoLink>' +
			'<MeekoLink to="/users/[id]" bind:params="{ id: \'1\' }" bind:match="mode.value">Usuario</MeekoLink>' +
			'<MeekoLink to="/" match="exact">Inicio</MeekoLink>' +
			'<a href="/" bind:aria-current="route.isActive(\'/\')">Inicio</a>' +
			"<a bind:href=\"resolve({ to: '/settings', search: { q: 1 }, hash: 'a', hreflang: 'en', resolve: false })\">Ajustes</a>" +
			"<a bind:href=\"resolve({ to: '/users/[id]', params: { id: '1' } })\">Usuario</a>" +
			// The list of docs/framework.md: a union of static routes.
			'<a each:of="links" each:as="link" each:key="link.to" bind:href="href(link.to)" bind:aria-current="route.isActive(link.to, { prefix: true })">{link.label}</a>'
		assert.deepEqual(await check(valid), [])
		const wrong: Array<[string, RegExp]> = [
			['<MeekoLink to="/" bind:match="\'partial\'">x</MeekoLink>', /partial/],
			['<MeekoLink to="/" match="partial">x</MeekoLink>', /^MEEK105: match de <MeekoLink>/],
			['<a bind:aria-current="route.isActive(\'/users/[id]\')">x</a>', /^TS2554:/],
			['<a bind:aria-current="route.isActive(\'/missing\')">x</a>', /\/missing/],
			["<a bind:aria-current=\"route.isActive('/', { params: { id: '1' } })\">x</a>", /^TS2322:/],
			["<a bind:aria-current=\"route.isActive('/', { prefix: 'yes' })\">x</a>", /^TS2322:/],
			['<a bind:href="resolve({ to: \'/users/[id]\' })">x</a>', /^TS2345:/],
			['<a bind:href="resolve({ to: \'/missing\' })">x</a>', /\/missing/],
			["<a bind:href=\"resolve({ to: '/', params: { id: '1' } })\">x</a>", /^TS2322:/],
		]
		for (const [nav, message] of wrong) {
			const diagnostics = await check(nav)
			assert.ok(
				diagnostics.some((item) => message.test(item)),
				`${nav}: ${JSON.stringify(diagnostics)}`,
			)
		}
	} finally {
		await project.remove()
	}
})

// The polymorphic button of docs/api.md: a route (MeekoLink), an external href (<a>) or a <button>.
const polymorphicButton = `<script lang="ts">
import { computed } from '@meekojs/meeko'
import type { ElementAttributes } from '@meekojs/meeko'

/** Los params de la ruta K: \`{ id: string }\` en \`/users/[id]\`, \`{}\` en una ruta estática. */
type RouteParamsOf<K extends RouteId> = NonNullable<MeekoLinkProps<K>['params']>
/** Una ruta con sus params correlacionados: obligatorios si la ruta los tiene, prohibidos si no. */
type LinkTarget = {
	[K in RouteId]: { to: K; search?: MeekoLinkProps['search'] } & (keyof RouteParamsOf<K> extends never ? { params?: never } : { params: RouteParamsOf<K> })
}[RouteId]
type LinkProps = LinkTarget & { href?: never; target?: never; rel?: never; download?: never; type?: never; disabled?: never }
type AnchorProps = {
	href: string
	target?: '_self' | '_blank' | '_parent' | '_top'
	rel?: string
	download?: string | boolean
	to?: never
	params?: never
	search?: never
	type?: never
	disabled?: never
}
type ButtonProps = {
	type?: 'button' | 'submit' | 'reset'
	disabled?: boolean
	to?: never
	params?: never
	search?: never
	href?: never
	target?: never
	rel?: never
	download?: never
}
/** Atributos que se reenvían tal cual, comunes a \`<a>\` y \`<button>\`: \`id\`, \`title\`, \`aria-*\`, \`data-*\`… */
type SharedAttributes = Pick<ElementAttributes<'a'>, keyof ElementAttributes<'a'> & keyof ElementAttributes<'button'>>
type ForwardedAttributes = Omit<SharedAttributes, 'class' | 'type'>

const props = defineProps<(LinkProps | AnchorProps | ButtonProps) & ForwardedAttributes & { label?: string; class?: string }>()
const emit = defineEmits<{ click: [event: MouseEvent] }>()
const snippets = defineSnippets<{ default?: [] }>()

const linkRel = computed(() => props.rel ?? (props.target === '_blank' ? 'noopener noreferrer' : undefined))
/** Las props propias van a su rama; el resto (\`id\`, \`title\`, \`aria-*\`, \`data-*\`…) se reenvía con \`bind\`. */
const attributes = computed((): ForwardedAttributes => {
	const { to, params, search, href, target, rel, download, type, disabled, label, class: className, ...rest } = props
	return rest
})
</script>
<template>
	<MeekoLink
		if="props.to !== undefined"
		bind:to="props.to"
		bind:params="props.params"
		bind:search="props.search"
		bind:class="props.class"
		bind="attributes.value"
		on:click="(event) => emit('click', event)"
	>
		<render snippet="snippets.default" />{props.label ?? ''}
	</MeekoLink>
	<component
		if="props.to === undefined"
		is="props.href !== undefined ? 'a' : 'button'"
		bind:class="props.class"
		bind="attributes.value"
		bind:href="props.href"
		bind:target="props.target"
		bind:rel="linkRel.value"
		bind:download="props.download"
		bind:type="props.type ?? 'button'"
		bind:disabled="props.disabled"
		on:click="(event) => emit('click', event)"
	>
		<render snippet="snippets.default" />{props.label ?? ''}
	</component>
</template>
`

// The same button with destructured props (1.8): defaults in the pattern, a renamed prop and a rest view.
const destructuredButton = polymorphicButton
	.replace('const props = defineProps<', "const { to, params, search, href, target, rel, download, type = 'button', disabled = false, label = '', class: className, ...rest } = defineProps<")
	.replace(/const linkRel = [\s\S]*?\n\}\)\n/, "const linkRel = computed(() => rel ?? (target === '_blank' ? 'noopener noreferrer' : undefined))\n")
	.replaceAll('props.to', 'to')
	.replaceAll('props.params', 'params')
	.replaceAll('props.search', 'search')
	.replaceAll('props.class', 'className')
	.replaceAll('props.href', 'href')
	.replaceAll('props.target', 'target')
	.replaceAll('props.download', 'download')
	.replaceAll("props.type ?? 'button'", 'type')
	.replaceAll('props.disabled', 'disabled')
	.replaceAll("props.label ?? ''", 'label')
	.replaceAll('attributes.value', 'rest')

test('meeko check types a button that is a MeekoLink with a union of routes, an <a> or a <button>', { timeout: 180_000 }, async () => {
	const project = await createTempProject('route-polymorphic-check')
	const root = project.root
	try {
		await writeFile(join(root, 'package.json'), '{"private":true,"type":"module"}\n')
		await mkdir(join(root, 'node_modules', '@meekojs'), { recursive: true })
		await symlink(resolve('.'), join(root, 'node_modules', '@meekojs', 'meeko'), 'junction')
		await mkdir(join(root, 'app', 'components'), { recursive: true })
		await mkdir(join(root, 'app', 'pages', 'users'), { recursive: true })
		await writeFile(join(root, 'app', 'pages', 'about.meeko'), '<template><h1>Acerca</h1></template>\n')
		await writeFile(join(root, 'app', 'pages', 'users', '[id].meeko'), '<template><h1>Usuario</h1></template>\n')
		await writeFile(join(root, 'app', 'components', 'AppButton.meeko'), polymorphicButton)
		await writeFile(join(root, 'app', 'components', 'DestructuredButton.meeko'), destructuredButton)
		const page = join(root, 'app', 'pages', 'index.meeko')
		const check = async (uses: string) => {
			await writeFile(page, `<script lang="ts">\nconst id = signal("7");\nconst busy = signal(false);\n</script>\n<template>${uses}</template>\n`)
			return (await checkApp(root)).map((item) => `${item.code}: ${item.message}`)
		}
		await prepareFrameworkTypeDeclarations(root)
		// Before 1.8, bind:params="props.params" with a union of routes was TS2412 inside the component,
		// and aria-* and data-* on <AppButton> were MEEK032.
		const valid = '<AppButton to="/about" label="Acerca" title="Ir" data-kind="internal" />' + '<AppButton bind:to="\'/users/[id]\'" bind:params="{ id: id.value }" bind:search="{ tab: \'x\' }" aria-label="Perfil">Perfil</AppButton>' + '<AppButton href="https://example.com" target="_blank" label="Externo" id="ext" />' + '<AppButton href="/file.pdf" download="file.pdf" label="Bajar" />' + '<AppButton type="submit" label="Enviar" bind:aria-busy="busy.value" />' + '<AppButton bind:disabled="true" on:click="(event) => console.log(event.button)">Off</AppButton>'
		assert.deepEqual(await check(valid), [])
		const wrong: Array<[string, RegExp]> = [
			['<AppButton to="/nowhere" />', /^TS2322:.*\/nowhere/],
			['<AppButton bind:to="\'/users/[id]\'" />', /^TS2345:/],
			['<AppButton bind:to="\'/users/[id]\'" bind:params="{ nope: \'1\' }" />', /^TS2353:.*nope/],
			['<AppButton to="/about" bind:params="{ id: \'1\' }" />', /^TS2345:/],
			['<AppButton to="/about" href="/x" />', /^TS2345:/],
			['<AppButton to="/about" type="submit" />', /^TS2322:/],
			['<AppButton href="/x" type="submit" />', /^TS2322:/],
			['<AppButton href="/x" bind:disabled="true" />', /^TS2345:/],
			['<AppButton type="submit" target="_blank" />', /^TS2345:|^TS2322:/],
		]
		for (const [uses, message] of wrong) {
			const diagnostics = await check(uses)
			assert.ok(
				diagnostics.some((item) => message.test(item)),
				`${uses}: ${JSON.stringify(diagnostics)}`,
			)
		}
		// Destructured, the union still narrows (to !== undefined correlates params) and the defaults
		// of the pattern keep each branch exclusive for the parent.
		assert.doesNotMatch(destructuredButton, /props\./)
		assert.deepEqual(await check(valid.replaceAll('AppButton', 'DestructuredButton')), [])
		for (const [uses, message] of wrong) {
			const diagnostics = await check(uses.replaceAll('AppButton', 'DestructuredButton'))
			assert.ok(
				diagnostics.some((item) => message.test(item)),
				`destructured ${uses}: ${JSON.stringify(diagnostics)}`,
			)
		}
	} finally {
		await project.remove()
	}
})
