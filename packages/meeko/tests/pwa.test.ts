import assert from 'node:assert/strict'
import { mkdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import test, { describe } from 'node:test'
import { createContext, runInContext } from 'node:vm'

import type { MeekoConfig, PwaConfig, PwaPrecache } from '../src/framework.ts'

import { activateAppNavigation } from '../src/app/runtime/navigate.ts'
import { loadMeekoConfig } from '../src/framework/config.ts'
import { resolveMeekoModules } from '../src/framework/module-loader.ts'
import { resolvePrecache } from '../src/modules/pwa/module.ts'
import { followNotificationClicks } from '../src/modules/pwa/notification-clicks.ts'
import { serviceWorkerSource, uninstallServiceWorkerSource } from '../src/modules/pwa/service-worker.ts'
import { tempProject } from './helpers/temp-project.ts'

const origin = 'https://example.com'

interface FakePort {
	postMessage(data: unknown): void
}

interface FakeClient {
	readonly url: string
	readonly visibilityState?: 'hidden' | 'visible'
	focused?: boolean
	focus(): void
	postMessage?(message: unknown, ports: readonly FakePort[]): void
	navigate?(url: string): Promise<unknown>
}

/**
 * A window of the application that records what the worker does with it. `answer` is what the
 * page replies to each message; without it, the page never answers.
 */
function appWindow(url: string, options: { readonly visible?: boolean; readonly answer?: (message: unknown) => unknown; readonly navigate?: (url: string) => Promise<unknown> } = {}) {
	const log: unknown[] = []
	const client: FakeClient = {
		url,
		visibilityState: options.visible === false ? 'hidden' : 'visible',
		focus: () => void log.push('focus'),
		postMessage(message, [port]) {
			log.push(JSON.parse(JSON.stringify(message)))
			if (options.answer) port?.postMessage(options.answer(message))
		},
		navigate: async (to) => {
			log.push(`navigate ${to}`)
			return options.navigate ? options.navigate(to) : client
		},
	}
	return { client, log }
}

/** A `MessageChannel` whose ports deliver at once, so the tests decide every answer. */
class FakeMessageChannel {
	readonly port1 = { onmessage: null as ((event: { data: unknown }) => void) | null, close() {} }
	readonly port2: FakePort = { postMessage: (data) => this.port1.onmessage?.({ data }) }
}

/** Runs the source of a worker against fake globals; `dispatch` sends an event and waits for it. */
function runWorker(source: string, options: { readonly caches?: readonly string[]; readonly clients?: readonly FakeClient[]; readonly fetch?: () => Promise<unknown> } = {}) {
	const listeners = new Map<string, ((event: object) => void)[]>()
	const cacheNames = new Set(options.caches)
	const stored: { cache: string; url: string; init: unknown }[] = []
	const state = { opened: [] as string[], notifications: [] as { title: string; options: Record<string, unknown> }[], unregistered: false, preload: undefined as boolean | undefined }
	const self = {
		location: { origin },
		addEventListener: (type: string, listener: (event: object) => void) => void listeners.set(type, [...(listeners.get(type) ?? []), listener]),
		skipWaiting: async () => {},
		clients: { claim: async () => {}, matchAll: async () => options.clients ?? [], openWindow: async (url: string) => void state.opened.push(url) },
		registration: {
			showNotification: async (title: string, shown: Record<string, unknown>) => void state.notifications.push({ title, options: shown }),
			unregister: async () => (state.unregistered = true),
			navigationPreload: { enable: async () => void (state.preload = true), disable: async () => void (state.preload = false) },
		},
	}
	const caches = {
		keys: async () => [...cacheNames],
		delete: async (name: string) => cacheNames.delete(name),
		open: async (cache: string) => {
			cacheNames.add(cache)
			return { add: async (request: { url: string; init: unknown }) => void stored.push({ cache, ...request }) }
		},
		match: async (url: string, { cacheName }: { cacheName: string }) => stored.find((entry) => entry.url === url && entry.cache === cacheName) && `cached ${url}`,
	}
	class Request {
		constructor(
			readonly url: string,
			readonly init: unknown,
		) {}
	}
	// The deadline for the pages ends once the answers already sent have arrived: no test waits for it.
	const timers = { setTimeout: (callback: () => void) => setImmediate(callback), clearTimeout: (timer: NodeJS.Immediate) => clearImmediate(timer) }
	runInContext(source, createContext({ self, caches, Request, URL, MessageChannel: FakeMessageChannel, ...timers, Response: { error: () => 'network error' }, fetch: options.fetch ?? (async () => 'network') }))
	return {
		state,
		stored,
		cacheNames,
		/** The answer of the worker, or `undefined` when it leaves the event alone. */
		async dispatch(type: string, event: object = {}): Promise<unknown> {
			const waiting: Promise<unknown>[] = []
			let answer: Promise<unknown> | undefined
			for (const listener of listeners.get(type) ?? []) listener({ ...event, waitUntil: (work: Promise<unknown>) => waiting.push(work), respondWith: (work: Promise<unknown>) => (answer = work) })
			await Promise.all(waiting)
			return answer
		},
	}
}

const application = { name: 'Pedidos', startUrl: '/panel', icon: '/icon.png' }
const offline = { path: '/offline.html', version: 'b2' }
const pushed = (text: string) => ({ data: { json: () => JSON.parse(text) as unknown, text: () => text } })

describe('the generated service worker', () => {
	for (const [name, event, title, options] of [
		['every field', pushed('{"title":"Hola","body":"Ana","url":"/m/7","tag":"m7","renotify":true,"icon":"/ana.png","actions":[1]}'), 'Hola', { data: { url: '/m/7' }, body: 'Ana', tag: 'm7', renotify: true, icon: '/ana.png' }],
		['plain text', pushed('hola'), 'Pedidos', { data: { url: undefined }, body: 'hola', icon: '/icon.png' }],
		['wrong types', pushed('{"title":3,"body":{},"renotify":true}'), 'Pedidos', { data: { url: undefined }, icon: '/icon.png' }],
		['no data', { data: null }, 'Pedidos', { data: { url: undefined }, icon: '/icon.png' }],
	] as const) {
		test(`shows a notification for a message with ${name}`, async () => {
			const worker = runWorker(serviceWorkerSource(application))
			await worker.dispatch('push', event)
			const [shown] = worker.state.notifications
			assert.equal(shown?.title, title)
			// The worker runs in another realm, whose objects have other prototypes.
			assert.deepEqual(JSON.parse(JSON.stringify(shown.options)), JSON.parse(JSON.stringify(options)))
		})
	}

	for (const [name, url, expected] of [
		['its page', '/m/7?x=1', `${origin}/m/7?x=1`],
		['no page', undefined, `${origin}/panel`],
		['another site', 'https://evil.example/', `${origin}/panel`],
		['another site without scheme', '//evil.example/', `${origin}/panel`],
		['a script', 'javascript:alert(1)', `${origin}/panel`],
	] as const) {
		test(`a click on a notification with ${name} opens ${expected}`, async () => {
			const worker = runWorker(serviceWorkerSource(application))
			let closed = false
			await worker.dispatch('notificationclick', { notification: { close: () => (closed = true), data: { url } } })
			assert.deepEqual([closed, worker.state.opened], [true, [expected]])
		})
	}

	test('a click focuses the window that already shows the page', async () => {
		const client: FakeClient = { url: `${origin}/m/7`, focus: () => void (client.focused = true) }
		const worker = runWorker(serviceWorkerSource(application), { clients: [client] })
		await worker.dispatch('notificationclick', { notification: { close() {}, data: { url: '/m/7' } } })
		assert.deepEqual([client.focused, worker.state.opened], [true, []])
	})

	const click = (url: string | undefined) => ({ notification: { close() {}, data: { url } } })
	const navigated = () => ({ navigated: true })

	for (const [name, url, expected] of [
		['its page', '/m/7', `${origin}/m/7`],
		['another site', 'https://evil.example/', `${origin}/panel`],
	] as const) {
		test(`a click on a notification with ${name} takes the open window of the application to ${expected}`, async () => {
			const open = appWindow(`${origin}/a`, { answer: navigated })
			const worker = runWorker(serviceWorkerSource(application), { clients: [open.client] })
			await worker.dispatch('notificationclick', click(url))
			assert.deepEqual([open.log, worker.state.opened], [['focus', { type: 'meeko:notificationclick', url: expected }], []])
		})
	}

	test('a click takes the focused window before a visible one, and a visible one before a hidden one', async () => {
		const hidden = appWindow(`${origin}/a`, { visible: false, answer: navigated })
		const visible = appWindow(`${origin}/b`, { answer: navigated })
		const focused = appWindow(`${origin}/c`, { answer: navigated })
		focused.client.focused = true
		await runWorker(serviceWorkerSource(application), { clients: [hidden.client, visible.client, focused.client] }).dispatch('notificationclick', click('/m/7'))
		assert.deepEqual([hidden.log, visible.log, focused.log.length], [[], [], 2])
		const second = appWindow(`${origin}/b`, { answer: navigated })
		await runWorker(serviceWorkerSource(application), { clients: [hidden.client, second.client] }).dispatch('notificationclick', click('/m/7'))
		assert.deepEqual([hidden.log, second.log.length], [[], 2])
	})

	for (const [name, navigate, log, opened] of [
		['navigates it as a document', undefined, ['focus', 'message', `navigate ${origin}/m/7`], []],
		['opens another when it cannot navigate it', () => Promise.reject(new TypeError('not controlled')), ['focus', 'message', `navigate ${origin}/m/7`], [`${origin}/m/7`]],
		['opens another when the browser loses it', async () => null, ['focus', 'message', `navigate ${origin}/m/7`], [`${origin}/m/7`]],
	] as const) {
		test(`a click on a window that does not answer ${name}`, async () => {
			const open = appWindow(`${origin}/a`, navigate ? { navigate } : {})
			const worker = runWorker(serviceWorkerSource(application), { clients: [open.client] })
			await worker.dispatch('notificationclick', click('/m/7'))
			assert.deepEqual([open.log.map((entry) => (typeof entry === 'string' ? entry : 'message')), worker.state.opened], [log, opened])
		})
	}

	test('a push asks the visible windows, sends them the message and stays silent if one asks', async () => {
		const quiet = appWindow(`${origin}/a`, { answer: () => ({ silent: true }) })
		const loud = appWindow(`${origin}/b`, { answer: () => ({ silent: false }) })
		const hidden = appWindow(`${origin}/c`, { visible: false, answer: () => ({ silent: false }) })
		const worker = runWorker(serviceWorkerSource(application), { clients: [quiet.client, loud.client, hidden.client] })
		await worker.dispatch('push', pushed('{"title":"Hola","url":"/m/7","data":{"sound":"ding"}}'))
		const message = { type: 'meeko:push', message: { title: 'Hola', url: '/m/7', data: { sound: 'ding' } } }
		assert.deepEqual([quiet.log, loud.log, hidden.log], [[message], [message], []])
		assert.equal(worker.state.notifications[0]?.options.silent, true)
	})

	for (const [name, clients] of [
		['no page answers', [appWindow(`${origin}/a`).client]],
		['every page lets it sound', [appWindow(`${origin}/a`, { answer: () => ({ silent: false }) }).client]],
		['the page answers something else', [appWindow(`${origin}/a`, { answer: () => 'silent' }).client]],
		['no window is visible', [appWindow(`${origin}/a`, { visible: false, answer: () => ({ silent: true }) }).client]],
	] as const) {
		test(`a push shows the notification as it came when ${name}`, async () => {
			const worker = runWorker(serviceWorkerSource(application), { clients })
			await worker.dispatch('push', pushed('{"title":"Hola"}'))
			assert.deepEqual(JSON.parse(JSON.stringify(worker.state.notifications)), [{ title: 'Hola', options: { data: {}, icon: '/icon.png' } }])
		})
	}

	test('stores only the offline page, without cookies, and drops the copy of an earlier build', async () => {
		const worker = runWorker(serviceWorkerSource({ ...application, offline }), { caches: ['meeko-offline-b1', 'own-cache'] })
		await worker.dispatch('install')
		await worker.dispatch('activate')
		assert.deepEqual([...worker.cacheNames], ['own-cache', 'meeko-offline-b2'])
		assert.equal(JSON.stringify(worker.stored), JSON.stringify([{ cache: 'meeko-offline-b2', url: offline.path, init: { cache: 'reload', credentials: 'omit', redirect: 'error' } }]))
		assert.equal(worker.state.preload, true)
	})

	for (const [name, request, network, expected] of [
		['an API request', { mode: 'cors', method: 'GET' }, false, undefined],
		['a form sent by navigation', { mode: 'navigate', method: 'POST' }, false, undefined],
		['a navigation with connection', { mode: 'navigate', method: 'GET' }, true, 'network'],
		['a navigation without connection', { mode: 'navigate', method: 'GET' }, false, 'cached /offline.html'],
	] as const) {
		test(`answers ${name} with ${expected ?? 'nothing of its own'}`, async () => {
			const worker = runWorker(serviceWorkerSource({ ...application, offline }), { fetch: async () => (network ? 'network' : Promise.reject(new TypeError('offline'))) })
			await worker.dispatch('install')
			assert.equal(await worker.dispatch('fetch', { request, preloadResponse: Promise.resolve(undefined) }), expected)
			assert.equal(worker.stored.length, 1, 'no response is stored')
		})
	}

	describe('with precache', () => {
		const precache = { routes: ['/'], assets: ['/assets/app-1.js', '/assets/app-1.css'], version: 'c3' }
		const source = serviceWorkerSource({ ...application, offline, precache })
		const get = (path: string, mode = 'cors') => ({ request: { mode, method: 'GET', url: `${origin}${path}` }, preloadResponse: Promise.resolve(undefined) })

		test('stores the pages, their files and the offline page in one cache, without cookies, and drops the earlier build', async () => {
			const worker = runWorker(source, { caches: ['meeko-offline-c2', 'own-cache'] })
			await worker.dispatch('install')
			await worker.dispatch('activate')
			assert.deepEqual([...worker.cacheNames], ['own-cache', 'meeko-offline-c3'])
			assert.deepEqual(
				worker.stored.map(({ cache, url, init }) => [cache, url, JSON.stringify(init)]),
				['/', '/assets/app-1.js', '/assets/app-1.css', '/offline.html'].map((url) => ['meeko-offline-c3', url, '{"cache":"reload","credentials":"omit","redirect":"error"}']),
			)
		})

		test('answers a stored file from the copy and leaves any other request alone', async () => {
			const worker = runWorker(source)
			await worker.dispatch('install')
			assert.equal(await worker.dispatch('fetch', get('/assets/app-1.js')), 'cached /assets/app-1.js')
			assert.equal(await worker.dispatch('fetch', get('/api/orders')), undefined)
			assert.equal(await worker.dispatch('fetch', { request: { mode: 'cors', method: 'POST', url: `${origin}/assets/app-1.js` } }), undefined)
		})

		test('a navigation tries the network first, then the stored page, then the offline page', async () => {
			const online = runWorker(source, { fetch: async () => 'network' })
			await online.dispatch('install')
			assert.equal(await online.dispatch('fetch', get('/', 'navigate')), 'network')
			const worker = runWorker(source, { fetch: () => Promise.reject(new TypeError('offline')) })
			await worker.dispatch('install')
			assert.equal(await worker.dispatch('fetch', get('/', 'navigate')), 'cached /')
			assert.equal(await worker.dispatch('fetch', get('/elsewhere', 'navigate')), 'cached /offline.html')
		})

		test('without an offline page an unknown navigation fails like the network', async () => {
			const worker = runWorker(serviceWorkerSource({ ...application, precache }), { fetch: () => Promise.reject(new TypeError('offline')) })
			await worker.dispatch('install')
			assert.equal(await worker.dispatch('fetch', get('/elsewhere', 'navigate')), 'network error')
		})
	})

	test('without an offline page it listens to no request', () => {
		assert.doesNotMatch(serviceWorkerSource(application), /'fetch'/)
	})

	test('the uninstaller deletes what Meeko stored and unregisters', async () => {
		const worker = runWorker(uninstallServiceWorkerSource(), { caches: ['meeko-offline-b1', 'own-cache'] })
		await worker.dispatch('activate')
		assert.deepEqual([[...worker.cacheNames], worker.state.unregistered], [['own-cache'], true])
	})
})

describe('the page of a clicked notification', () => {
	/** A mounted application at `/a` that hears its worker; `click` sends what the worker sends. */
	function page(context: test.TestContext, mounted = true) {
		const navigations: string[] = []
		const routes = [{ id: '/m/[id]', file: 'm', layouts: [] }] as never
		if (mounted) {
			const release = activateAppNavigation({ routes, browser: { location: { href: `${origin}/a`, origin } } as never, navigate: async (url) => Boolean(navigations.push(url)), report: () => {} })
			context.after(release)
		}
		let listener: ((event: object) => void) | undefined
		followNotificationClicks({ addEventListener: (_type: string, received: (event: object) => void) => void (listener = received) } as never, origin)
		return {
			navigations,
			/** The answer of the page, or `undefined` when it leaves the message alone. */
			click(data: unknown): Promise<unknown> {
				return new Promise((resolve) => {
					listener?.({ data, ports: [{ postMessage: resolve }] })
					setImmediate(() => resolve(undefined))
				})
			},
		}
	}

	test('goes through the client router and tells the worker', async (context) => {
		const { click, navigations } = page(context)
		assert.deepEqual(await click({ type: 'meeko:notificationclick', url: `${origin}/m/7` }), { navigated: true })
		assert.deepEqual(navigations, [`${origin}/m/7`])
	})

	for (const [name, data, mounted] of [
		['a URL of another site', { type: 'meeko:notificationclick', url: 'https://evil.example/m/7' }, true],
		['a URL that does not parse', { type: 'meeko:notificationclick', url: 'nada' }, true],
		['another message', { type: 'meeko:push', url: `${origin}/m/7` }, true],
		['a click before the application mounts', { type: 'meeko:notificationclick', url: `${origin}/m/7` }, false],
	] as const) {
		test(`leaves ${name} to the worker`, async (context) => {
			const { click, navigations } = page(context, mounted)
			assert.deepEqual([await click(data), navigations], [undefined, []])
		})
	}
})

describe('the pwa option', () => {
	const icons = [
		{ src: '/icon-192.png', sizes: '192x192', type: 'image/png' },
		{ src: '/icon-512.png', sizes: '512x512', type: 'image/png' },
		{ src: '/icon.svg', sizes: 'any', type: 'image/svg+xml' },
	]
	const manifest = { name: 'Pedidos', theme_color: '#111827', icons }
	const resolve = (pwa: PwaConfig | undefined, dev = false) => resolveMeekoModules(process.cwd(), { ...(pwa ? { pwa } : {}) } as MeekoConfig, { dev })

	test('publishes and links the manifest, and registers the worker', async () => {
		const modules = await resolve({ manifest })
		assert.deepEqual(JSON.parse(modules.publicFiles.get('manifest.webmanifest') as string), { id: '/', start_url: '/', scope: '/', display: 'standalone', ...manifest })
		assert.deepEqual(modules.head?.link, [{ rel: 'manifest', href: '/manifest.webmanifest' }])
		assert.deepEqual(modules.head?.meta, [{ name: 'theme-color', content: '#111827' }])
		assert.match(modules.publicFiles.get('sw.js') as string, /"icon":"\/icon-512\.png"/)
		assert.deepEqual(modules.publicFileHeaders.get('sw.js'), { 'cache-control': 'no-cache' })
		assert.deepEqual(
			modules.plugins.map(({ mode }) => mode),
			['client'],
		)
	})

	for (const [name, pwa, dev, files, plugins] of [
		['nothing without the option', undefined, false, [], 0],
		['only the manifest without a worker', { manifest, serviceWorker: false }, false, ['manifest.webmanifest'], 0],
		['an uninstaller that no page registers', { serviceWorker: 'uninstall' }, false, ['sw.js'], 0],
		['a worker that no page registers in dev', { offline: '/offline.html' }, true, ['sw.js'], 0],
	] as const) {
		test(`adds ${name}`, async () => {
			const modules = await resolve(pwa, dev)
			assert.deepEqual([[...modules.publicFiles.keys()], modules.plugins.length], [files, plugins])
			if (dev) assert.doesNotMatch(modules.publicFiles.get('sw.js') as string, /offline\.html/)
		})
	}

	test('each build renews the offline page', async () => {
		const worker = async () => (await resolve({ offline: '/offline.html' })).publicFiles.get('sw.js')
		assert.notEqual(await worker(), await worker())
	})

	test('an offline page that does not exist stops the build', async (context) => {
		const root = await tempProject(context, 'pwa-offline')
		const modules = await resolveMeekoModules(root, { pwa: { offline: '/offline.html' } })
		await assert.rejects(modules.callHook('routes:resolved', { routes: [] }), /pwa\.offline: \/offline\.html/)
		await mkdir(join(root, 'public'))
		await writeFile(join(root, 'public/offline.html'), 'x')
		await modules.callHook('routes:resolved', { routes: [] })
	})

	describe('precache', () => {
		const build = async (context: test.TestContext, files: Record<string, string>) => {
			const root = await tempProject(context, 'pwa-precache')
			for (const [path, contents] of Object.entries(files)) {
				await mkdir(join(root, path, '..'), { recursive: true })
				await writeFile(join(root, path), contents)
			}
			return root
		}

		test('lists the matching files of the build, not the worker nor Vite, with a version from their contents', async (context) => {
			const files = { 'a/assets/app-1.js': 'one', 'a/assets/nested/x.css': 'x', 'a/sw.js': 'old', 'a/fonts/f.woff2': 'f', 'a/.vite/manifest.json': '{}', 'a/index.html': 'h' }
			const root = await build(context, files)
			const first = await resolvePrecache(join(root, 'a'), ['/assets/**', '/fonts/*.woff2', '/sw.js'], ['/'])
			assert.deepEqual(first.assets, ['/assets/app-1.js', '/assets/nested/x.css', '/fonts/f.woff2'])
			assert.deepEqual(await resolvePrecache(join(root, 'a'), ['/assets/**', '/fonts/*.woff2'], ['/']), first)
			await writeFile(join(root, 'a/assets/app-1.js'), 'two')
			assert.notEqual((await resolvePrecache(join(root, 'a'), ['/assets/**', '/fonts/*.woff2'], ['/'])).version, first.version)
			assert.notEqual((await resolvePrecache(join(root, 'a'), ['/assets/**', '/fonts/*.woff2'], ['/', '/x'])).version, first.version)
		})

		test('the worker of the build carries the files and a version that names the offline cache too', async (context) => {
			const root = await tempProject(context, 'pwa-precache-worker')
			await mkdir(join(root, '.meeko/output/client/assets'), { recursive: true })
			await writeFile(join(root, '.meeko/output/client/assets/app-1.js'), 'x')
			const modules = await resolveMeekoModules(root, { pwa: { precache: true, offline: '/offline.html' } })
			const contents = modules.publicFiles.get('sw.js') as () => Promise<string>
			const worker = await contents()
			assert.match(worker, /"assets":\["\/assets\/app-1\.js"\]/)
			assert.match(worker, /"routes":\["\/"\]/)
			assert.equal(worker, await contents(), 'the same build gives the same worker')
		})

		test('only client and prerender pages can be stored, and they must exist', async (context) => {
			const root = await tempProject(context, 'pwa-precache-routes')
			const routes = [
				{ id: '/', file: 'a', layouts: [], render: 'client' },
				{ id: '/panel', file: 'b', layouts: [], render: 'ssr' },
			] as never
			const check = async (precache: PwaPrecache) => (await resolveMeekoModules(root, { pwa: { precache } })).callHook('routes:resolved', { routes })
			await check({ routes: ['/'] })
			await assert.rejects(check({ routes: ['/panel'] }), /se renderiza con ssr/)
			await assert.rejects(check({ routes: ['/nada'] }), /no es una ruta/)
		})

		test('is not stored in dev', async () => {
			const modules = await resolve({ precache: true }, true)
			assert.equal(typeof modules.publicFiles.get('sw.js'), 'string')
		})
	})

	for (const [pwa, message] of [
		['{ precache: true, serviceWorker: false }', /pwa\.precache necesita el service worker/],
		['{ precache: { rutas: [] } }', /precache: campo desconocido rutas/],
		['{ precache: { routes: ["https://evil.example"] } }', /precache\.routes/],
		['{ precache: { include: "/assets/**" } }', /precache\.include/],
		['true', /pwa debe ser un objeto/],
		['{ cache: true }', /campo desconocido cache/],
		['{ manifest: {} }', /pwa\.manifest\.name/],
		['{ manifest: { name: "x", start_url: "https://evil.example" } }', /start_url debe ser una ruta/],
		['{ offline: "//evil.example" }', /pwa\.offline debe ser una ruta/],
		['{ offline: "/x", serviceWorker: false }', /pwa\.offline necesita el service worker/],
		['{ serviceWorker: "off" }', /pwa\.serviceWorker/],
	] as const) {
		test(`rejects ${pwa}`, async (context) => {
			const root = await tempProject(context, 'pwa-config')
			await writeFile(join(root, 'meeko.config.mjs'), `export default { pwa: ${pwa} };\n`)
			await assert.rejects(loadMeekoConfig(root), message)
		})
	}
})
