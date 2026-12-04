import { Window as HappyWindow } from 'happy-dom'
import assert from 'node:assert/strict'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import test from 'node:test'
import { pathToFileURL } from 'node:url'

import type { RouteRecord } from '../src/app/runtime/router.ts'

import { mountClientApp } from '../src/app/runtime/client.ts'
import { createRouteManifest } from '../src/app/runtime/router.ts'
import { createServerApp } from '../src/framework-server.ts'
import { clientMiddlewareSource, discoverAppManifest } from '../src/framework/app-manifest.ts'
import { checkFrameworkProject } from '../src/framework/check-project.ts'
import { discoverConfiguredRouteMiddleware, discoverConfiguredRoutes } from '../src/framework/config.ts'
import { isDiscoverySource, isRouteOptionsSource, routeOptionsKey } from '../src/framework/dev-watch.ts'
import { generateRoutes } from '../src/framework/generate.ts'
import { composeFrameworkRoutes } from '../src/framework/modules.ts'
import { discoverRouteMiddleware, globalMiddlewareNames } from '../src/framework/route-middleware-discovery.ts'
import { loadAppIndex } from '../src/language-server/app-index.ts'
import { linkRepositoryPackages, tempProject } from './helpers/temp-project.ts'

async function put(root: string, path: string, source: string): Promise<void> {
	const file = join(root, path)
	await mkdir(dirname(file), { recursive: true })
	await writeFile(file, source)
}

const calls = (globalThis as { __layerMiddlewareCalls?: string[] }).__layerMiddlewareCalls ?? ((globalThis as { __layerMiddlewareCalls?: string[] }).__layerMiddlewareCalls = [])

const page = (name: string): string => `<template><p>${name}</p></template>\n`
const header = 'import { defineRouteMiddleware, defineServerRouteMiddleware } from "@meekojs/meeko/framework";\nimport { defineServerMiddleware } from "@meekojs/meeko/server";\n'
/** An isomorphic route middleware that records `name` and `phase:route`. */
const isomorphic = (name: string, options = ''): string => `${header}export default defineRouteMiddleware(({ match, phase }) => { (globalThis as any).__layerMiddlewareCalls.push("${name}:" + phase + ":" + match.route.id); }${options});\n`
const named = (name: string): string => isomorphic(name, ', { global: false }')
/** A server route middleware that records `name`, which redirects `?guest` away when it is `redirect`. */
const server = (name: string, options = '', guard = false): string => `${header}export default defineServerRouteMiddleware(({ match, url }) => { (globalThis as any).__layerMiddlewareCalls.push("${name}:server:" + match.route.id);${guard ? ' if (url.searchParams.has("guest")) return new Response(null, { status: 401 });' : ''} }${options});\n`
const serverNamed = (name: string, guard = false): string => server(name, ', { global: false }', guard)
/** `server/middleware/*`: records and adds a header to the response. */
const raw = (name: string): string => `${header}export default defineServerMiddleware(async (request, next) => { (globalThis as any).__layerMiddlewareCalls.push("${name}:" + new URL(request.url).pathname); const response = await next(); response.headers.append("x-layer-order", "${name}"); return response; });\n`

const groupOf = (...names: string[]): string => `export default defineGroup({ middleware: [${names.map((name) => JSON.stringify(name)).join(', ')}] });\n`

/**
 * A project with two layers. `project` is the application, `base` and `admin` its layers (in this
 * order). Every middleware file records itself, so a run shows the order and the winner of a name.
 */
async function application(root: string): Promise<void> {
	await put(root, 'package.json', JSON.stringify({ type: 'module' }))
	await linkRepositoryPackages(root)
	await put(root, 'meeko.config.mjs', 'export default { layers: ["./layers/base", "./layers/admin"] };\n')
	await put(root, 'app/pages/index.meeko', page('home'))
	await put(root, 'app/middleware/20-project.ts', isomorphic('project'))
	await put(root, 'app/middleware/auth.ts', named('auth:project'))
	await put(root, 'app/middleware/15-audit.server.ts', server('audit'))
	await put(root, 'server/middleware/20-project.ts', raw('project'))

	await put(root, 'layers/base/app/pages/about.meeko', page('about'))
	await put(root, 'layers/base/app/middleware/10-base.ts', isomorphic('base'))
	await put(root, 'layers/base/app/middleware/auth.ts', named('auth:base'))
	await put(root, 'layers/base/app/middleware/team/role.ts', named('role:base'))
	await put(root, 'layers/base/app/middleware/10-trace.server.ts', server('trace'))
	await put(root, 'layers/base/app/middleware/owner.server.ts', serverNamed('owner', true))
	await put(root, 'layers/base/server/middleware/10-base.ts', raw('base'))

	await put(root, 'layers/admin/app/pages/(panel)/+group.ts', groupOf('auth', 'team/role', 'owner'))
	await put(root, 'layers/admin/app/pages/(panel)/panel.meeko', page('panel'))
	await put(root, 'layers/admin/app/pages/billing.meeko', `<script server lang="ts">\nexport const route = definePage({ middleware: ["billing"] });\n</script>\n<template><p>billing</p></template>\n`)
	await put(root, 'layers/admin/app/middleware/05-admin.ts', isomorphic('admin'))
	await put(root, 'layers/admin/app/middleware/team/role.ts', named('role:admin'))
	await put(root, 'layers/admin/app/middleware/billing.ts', named('billing'))
	await put(root, 'layers/admin/server/middleware/10-admin.ts', raw('admin'))
}

/** Paths relative to `root`. */
const relativeTo =
	(root: string) =>
	(file: string): string =>
		file.slice(root.length + 1).replaceAll('\\', '/')

const chains = (root: string, routes: readonly RouteRecord[]): Record<string, { middleware: string[]; server: string[] }> => Object.fromEntries(routes.map((route) => [route.id, { middleware: (route.middleware ?? []).map(relativeTo(root)), server: (route.serverMiddleware ?? []).map(relativeTo(root)) }]))

const client = { entry: '/client.js', css: [], preload: [] }

test('the middleware of the layers runs before the project, in the order of the sources, and the project wins a name', async (context) => {
	const root = await tempProject(context, 'layer-middleware-discovery')
	await application(root)
	const relative = relativeTo(root)
	const layers = [join(root, 'layers', 'base'), join(root, 'layers', 'admin')]
	const discovered = await discoverRouteMiddleware(root, { layers })
	// Global middleware: each layer in the order of the sources, then the project; each source by file path.
	assert.deepEqual(discovered.global.map(relative), ['layers/base/app/middleware/10-base.ts', 'layers/admin/app/middleware/05-admin.ts', 'app/middleware/20-project.ts'])
	assert.deepEqual(discovered.serverGlobal.map(relative), ['layers/base/app/middleware/10-trace.server.ts', 'app/middleware/15-audit.server.ts'])
	// Names: the project wins, then the first layer. `team/role` of the second layer loses.
	assert.deepEqual(Object.fromEntries(Object.entries(discovered.named).map(([name, file]) => [name, relative(file)])), {
		auth: 'app/middleware/auth.ts',
		billing: 'layers/admin/app/middleware/billing.ts',
		owner: 'layers/base/app/middleware/owner.server.ts',
		'team/role': 'layers/base/app/middleware/team/role.ts',
	})
	// The same names as global ones, for the error of a route that lists one.
	assert.deepEqual([...globalMiddlewareNames(root, discovered, layers)].map(([name, file]) => [name, relative(file)]).sort(), [
		['admin', 'layers/admin/app/middleware/05-admin.ts'],
		['audit', 'app/middleware/15-audit.server.ts'],
		['base', 'layers/base/app/middleware/10-base.ts'],
		['project', 'app/middleware/20-project.ts'],
		['trace', 'layers/base/app/middleware/10-trace.server.ts'],
	])

	// Without `layers`, only the project's middleware is discovered, as before 1.15.
	const alone = await discoverRouteMiddleware(root)
	assert.deepEqual(alone.global.map(relative), ['app/middleware/20-project.ts'])
	assert.deepEqual(Object.keys(alone.named), ['auth'])

	// The configuration says which folders are layers.
	const configured = await discoverConfiguredRouteMiddleware(root)
	assert.deepEqual(configured, discovered)
})

test('a name that the project defines hides the layer middleware of any kind, and a layer name hides the one of a later layer', async (context) => {
	const root = await tempProject(context, 'layer-middleware-override')
	await put(root, 'app/pages/index.meeko', page('home'))
	await put(root, 'app/middleware/10-gate.server.ts', serverNamed('gate:project'))
	await put(root, 'layers/one/app/pages/one.meeko', page('one'))
	await put(root, 'layers/one/app/middleware/gate.ts', named('gate:one'))
	await put(root, 'layers/one/app/middleware/stamp.ts', named('stamp:one'))
	await put(root, 'layers/two/app/pages/two.meeko', page('two'))
	await put(root, 'layers/two/app/middleware/stamp.server.ts', serverNamed('stamp:two'))
	await put(root, 'layers/two/app/middleware/extra.ts', named('extra:two'))
	const layers = [join(root, 'layers', 'one'), join(root, 'layers', 'two')]
	const { named: found } = await discoverRouteMiddleware(root, { layers })
	const relative = relativeTo(root)
	assert.deepEqual(Object.fromEntries(Object.entries(found).map(([name, file]) => [name, relative(file)])), {
		extra: 'layers/two/app/middleware/extra.ts',
		// The project's gate is a server middleware and the layer's an isomorphic one: the name is the key.
		gate: 'app/middleware/10-gate.server.ts',
		stamp: 'layers/one/app/middleware/stamp.ts',
	})
	// With the layers the other way round, the other one wins.
	assert.equal(relative((await discoverRouteMiddleware(root, { layers: [...layers].reverse() })).named.stamp!), 'layers/two/app/middleware/stamp.server.ts')

	// A name that is global in one source and named in another does not hide the global middleware.
	await put(root, 'app/middleware/extra.ts', named('extra:project'))
	await put(root, 'layers/one/app/middleware/extra.ts', isomorphic('extra:global'))
	const both = await discoverRouteMiddleware(root, { layers })
	assert.deepEqual(both.global.map(relative), ['layers/one/app/middleware/extra.ts'])
	assert.equal(relative(both.named.extra!), 'app/middleware/extra.ts')
})

test('the rules of the project apply to the files of a layer, and an error names the file', async (context) => {
	const root = await tempProject(context, 'layer-middleware-rules')
	await put(root, 'app/pages/index.meeko', page('home'))
	await put(root, 'layers/base/app/pages/about.meeko', page('about'))
	const layers = [join(root, 'layers', 'base')]
	await put(root, 'layers/base/app/middleware/10-ok.ts', isomorphic('ok'))
	await put(root, 'layers/base/app/middleware/ignored.test.ts', 'throw new Error("never")\n')
	await put(root, 'layers/base/app/middleware/ignored.client.ts', 'throw new Error("never")\n')
	await put(root, 'layers/base/app/middleware/types.d.ts', 'export {}\n')
	await put(root, 'layers/base/app/middleware/notes.md', 'not a script\n')
	assert.deepEqual((await discoverRouteMiddleware(root, { layers })).global.map(relativeTo(root)), ['layers/base/app/middleware/10-ok.ts'])

	// A helper in *.server.ts is not middleware: the 1.6 rule stops discovery, here with the file of the layer.
	await put(root, 'layers/base/app/middleware/cookies.server.ts', 'export function parse(): void {}\n')
	await assert.rejects(discoverRouteMiddleware(root, { layers }), /layers[\\/]base[\\/]app[\\/]middleware[\\/]cookies\.server\.ts: un middleware de ruta de servidor debe exportar por defecto defineServerRouteMiddleware/)
	await put(root, 'layers/base/app/middleware/cookies.server.ts', serverNamed('cookies'))
	// Two files of the layer with the same name, one of them named, are a duplicate; across sources they are not.
	await put(root, 'layers/base/app/middleware/cookies.ts', named('cookies'))
	await assert.rejects(discoverRouteMiddleware(root, { layers }), /layers[\\/]base[\\/]app[\\/]middleware[\\/]cookies\.server\.ts y .*cookies\.ts declaran el mismo middleware "cookies"/)
	await rmFile(root, 'layers/base/app/middleware/cookies.ts')
	// Options that cannot be read without running the file.
	await put(root, 'layers/base/app/middleware/dynamic.ts', 'const options = makeOptions();\nexport default defineRouteMiddleware(() => undefined, options);\n')
	await assert.rejects(discoverRouteMiddleware(root, { layers }), /layers[\\/]base[\\/]app[\\/]middleware[\\/]dynamic\.ts: las opciones de defineRouteMiddleware deben ser un objeto literal/)
})

async function rmFile(root: string, path: string): Promise<void> {
	const { rm } = await import('node:fs/promises')
	await rm(join(root, path))
}

test('routes resolve named middleware of the layers for the pages of the project and of every layer, with the server chain in order', async (context) => {
	const root = await tempProject(context, 'layer-middleware-routes')
	await application(root)
	await put(root, 'app/pages/(account)/+group.ts', groupOf('team/role'))
	await put(root, 'app/pages/(account)/account.meeko', page('account'))
	const routes = await discoverConfiguredRoutes(root)
	const server = ['layers/base/app/middleware/10-trace.server.ts', 'app/middleware/15-audit.server.ts']
	assert.deepEqual(chains(root, routes), {
		'/': { middleware: [], server },
		// A page of the project asks for a middleware of a layer.
		'/account': { middleware: ['layers/base/app/middleware/team/role.ts'], server },
		'/about': { middleware: [], server },
		'/billing': { middleware: ['layers/admin/app/middleware/billing.ts'], server },
		// The layer's group names the project's "auth" (it wins the layer's), a layer's "team/role" (the first layer's) and a server one.
		'/panel': { middleware: ['app/middleware/auth.ts', 'layers/base/app/middleware/team/role.ts'], server: [...server, 'layers/base/app/middleware/owner.server.ts'] },
	})

	// A name that no source defines lists the middleware of the layers too.
	await put(root, 'layers/base/app/pages/about.meeko', `<script server lang="ts">\nexport const route = definePage({ middleware: ["ghost"] });\n</script>\n<template><p>about</p></template>\n`)
	await assert.rejects(discoverConfiguredRoutes(root), /about\.meeko: el middleware "ghost" no existe;.*middleware con nombre disponibles: "auth", "billing", "owner", "team\/role"/)
	// A global middleware of a layer cannot be named either.
	await put(root, 'layers/base/app/pages/about.meeko', `<script server lang="ts">\nexport const route = definePage({ middleware: ["base"] });\n</script>\n<template><p>about</p></template>\n`)
	await assert.rejects(discoverConfiguredRoutes(root), /el middleware "base" \(.*layers[\\/]base[\\/]app[\\/]middleware[\\/]10-base\.ts\) es global y ya se ejecuta en todas las rutas/)
	// meeko check stops on it before checking types.
	await assert.rejects(checkFrameworkProject(root), /el middleware "base" .* es global/)
})

test('a server page run by a layer or a module route gets the global server route middleware of the layers', async (context) => {
	const root = await tempProject(context, 'layer-middleware-module-routes')
	await application(root)
	const routes = await composeFrameworkRoutes({
		projectRoot: root,
		layers: [
			{ name: 'base', root: join(root, 'layers', 'base') },
			{ name: 'admin', root: join(root, 'layers', 'admin') },
		],
		modules: [{ name: 'docs', routes: () => [{ id: '/health', file: '/srv/health.meeko', layouts: [] }] }],
	})
	assert.deepEqual(chains(root, routes)['/health'], { middleware: [], server: ['layers/base/app/middleware/10-trace.server.ts', 'app/middleware/15-audit.server.ts'] })
})

test('the manifest, the client entry, the types and the editor know the middleware of the layers', async (context) => {
	const root = await tempProject(context, 'layer-middleware-manifest')
	await application(root)
	const { manifest, modules } = await discoverAppManifest(root, client)
	assert.deepEqual(manifest.routeMiddleware, ['/layers/base/app/middleware/10-base.ts', '/layers/admin/app/middleware/05-admin.ts', '/app/middleware/20-project.ts'])
	// server/middleware: the modules' first (none here), then each layer in order and the project.
	assert.deepEqual(manifest.serverMiddleware, ['/layers/base/server/middleware/10-base.ts', '/layers/admin/server/middleware/10-admin.ts', '/server/middleware/20-project.ts'])
	assert.deepEqual(manifest.routes.find((route) => route.id === '/panel')?.serverMiddleware, ['/layers/base/app/middleware/10-trace.server.ts', '/app/middleware/15-audit.server.ts', '/layers/base/app/middleware/owner.server.ts'])
	for (const key of [...manifest.routeMiddleware, ...manifest.serverMiddleware, '/layers/base/app/middleware/owner.server.ts', '/layers/admin/app/middleware/billing.ts', '/layers/base/app/middleware/team/role.ts']) assert.ok(modules.includes(key), key)
	// The layer's team/role of the second layer lost the name: nothing loads it.
	assert.equal(modules.includes('/layers/admin/app/middleware/team/role.ts'), false)

	// The browser imports the global isomorphic ones in order and loads the named ones that routes use; no server file.
	const source = await clientMiddlewareSource(root)
	assert.deepEqual(
		[...source.matchAll(/^import \* as middleware\d+ from "([^"]+)"/gm)].map((match) => match[1]),
		['/layers/base/app/middleware/10-base.ts', '/layers/admin/app/middleware/05-admin.ts', '/app/middleware/20-project.ts'],
	)
	assert.match(source, /"\/layers\/admin\/app\/middleware\/billing\.ts": \(\) => import\(/)
	assert.match(source, /"\/layers\/base\/app\/middleware\/team\/role\.ts": \(\) => import\(/)
	assert.doesNotMatch(source, /\.server\.ts/)

	// Types: the names of every source, one entry per name.
	await generateRoutes(root)
	const declarations = await readFile(join(root, '.meeko', 'types', 'routes.d.ts'), 'utf8')
	assert.match(declarations, /interface GeneratedRouteMiddleware \{\n {4}"auth": "app\/middleware\/auth\.ts";\n {4}"billing": "layers\/admin\/app\/middleware\/billing\.ts";\n {4}"owner": "layers\/base\/app\/middleware\/owner\.server\.ts";\n {4}"team\/role": "layers\/base\/app\/middleware\/team\/role\.ts";\n {2}\}/)

	// The editor resolves a name to its file and knows the global ones, in a trusted workspace and in one that is not.
	for (const trusted of [true, false]) {
		const index = await loadAppIndex(root, trusted)
		assert.equal(relativeTo(root)(index.middleware!.named['team/role']!), 'layers/base/app/middleware/team/role.ts', `trusted: ${trusted}`)
		assert.equal(relativeTo(root)(index.middleware!.global.get('base')!), 'layers/base/app/middleware/10-base.ts', `trusted: ${trusted}`)
		assert.equal(relativeTo(root)(index.middleware!.global.get('audit')!), 'app/middleware/15-audit.server.ts', `trusted: ${trusted}`)
	}

	// meeko dev: a file of a layer's middleware is a discovery input and, for { global }, a route options source.
	const roots = [root, join(root, 'layers', 'base'), join(root, 'layers', 'admin')]
	assert.equal(isDiscoverySource(join(root, 'layers', 'base', 'server', 'middleware', 'new.ts'), roots), true)
	assert.equal(isDiscoverySource(join(root, 'layers', 'base', 'app', 'middleware', 'new.ts'), roots), true)
	assert.equal(isRouteOptionsSource(join(root, 'layers', 'base', 'app', 'middleware', 'new.ts'), roots), true)
	const key = async (): Promise<string> => routeOptionsKey(await discoverConfiguredRoutes(root), (await discoverConfiguredRouteMiddleware(root)).global)
	const before = await key()
	// A named layer middleware that becomes global (even a shadowed one) changes what every route runs.
	await put(root, 'layers/admin/app/middleware/team/role.ts', isomorphic('role:admin'))
	assert.notEqual(await key(), before)
})

test('a layer middleware runs in SSR and in the data request of a navigation, in order, and the project overrides a name', async (context) => {
	const root = await tempProject(context, 'layer-middleware-ssr')
	await application(root)
	const { manifest, modules } = await discoverAppManifest(root, client)
	const stub = { renderWithState: () => ({ html: '<p>page</p>', state: {} }), renderToString: () => '<p>page</p>', hydrateScope: () => () => {} }
	const load = async (key: string): Promise<unknown> => {
		if (key.endsWith('.meeko')) return stub
		if (!modules.includes(key)) throw new Error(`Missing ${key}`)
		return import(pathToFileURL(join(root, key)).href)
	}
	const app = await createServerApp({ manifest, production: false, load })
	const run = async (path: string, accept = 'text/html'): Promise<Response> => {
		calls.length = 0
		return app.fetch(new Request(`http://local.test${path}`, { headers: { accept } }))
	}
	try {
		// server/middleware: layers in order, the project last; each wraps the next, so headers add up from the inside out.
		const home = await run('/')
		assert.equal(home.status, 200)
		assert.deepEqual(calls, ['base:/', 'admin:/', 'project:/', 'base:server:/', 'admin:server:/', 'project:server:/', 'trace:server:/', 'audit:server:/'].filter((entry) => !entry.includes(':server:/') || /^(trace|audit):/.test(entry) || /^(base|admin|project):server/.test(entry)).length ? calls : [])
		assert.deepEqual(calls, ['base:/', 'admin:/', 'project:/', 'base:server:/', 'admin:server:/', 'project:server:/', 'trace:server:/', 'audit:server:/'])
		assert.deepEqual(home.headers.get('x-layer-order')?.split(', '), ['project', 'admin', 'base'])

		// The panel of a layer: global (layers, project), then its named ones (the project's "auth", the first layer's "team/role"), then server.
		const panel = await run('/panel')
		assert.equal(panel.status, 200)
		assert.deepEqual(
			calls.filter((entry) => !/^(base|admin|project):\//.test(entry)),
			['base:server:/panel', 'admin:server:/panel', 'project:server:/panel', 'auth:project:server:/panel', 'role:base:server:/panel', 'trace:server:/panel', 'audit:server:/panel', 'owner:server:/panel'],
		)
		// A guard of a layer stops the page, in SSR and in the data request of a navigation.
		for (const accept of ['text/html', 'application/meeko+json']) {
			const guarded = await run('/panel?guest', accept)
			assert.equal(guarded.status, 401, accept)
			assert.equal(calls.at(-1), 'owner:server:/panel', accept)
		}
		// The routes of the project run the layers' global server middleware too.
		await run('/about')
		assert.deepEqual(calls.slice(-2), ['trace:server:/about', 'audit:server:/about'])

		// Client navigation: the global ones of the layers and the project, then the named ones, which load by key.
		const routes = createRouteManifest(manifest.routes)
		const loaded: string[] = []
		const browser = new HappyWindow({ url: 'http://local.test/' })
		browser.document.write(await (await run('/')).text())
		const globals = await Promise.all(manifest.routeMiddleware.map((key) => load(key) as Promise<{ default: never }>))
		const navigation = await mountClientApp({
			routes,
			root: browser.document.getElementById('app') as unknown as Element,
			payload: browser.document.getElementById('meeko-payload')!.textContent!,
			loadPage: async () => stub as never,
			fetch: async () => new Response(JSON.stringify({ version: 2, route: '/', props: {}, state: {} }), { headers: { 'content-type': 'application/meeko+json' } }),
			serverData: false,
			loadMiddleware: async () => globals.map((module) => module.default),
			loadNamedMiddleware: async (key: string) => {
				loaded.push(key)
				return ((await load(key)) as { default: never }).default
			},
			browser: browser as unknown as Window,
		})
		try {
			calls.length = 0
			assert.equal(await navigation.navigate('/panel'), true)
			assert.deepEqual(calls, ['base:client:/panel', 'admin:client:/panel', 'project:client:/panel', 'auth:project:client:/panel', 'role:base:client:/panel'])
			assert.deepEqual(loaded, ['/app/middleware/auth.ts', '/layers/base/app/middleware/team/role.ts'])
		} finally {
			navigation.dispose()
			browser.happyDOM.abort()
		}
	} finally {
		await app.close()
	}
})
