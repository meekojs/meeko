import { notificationClickMessageType, pushMessageType } from '../../shared/pwa'

/** What the generated worker needs to know of the application. */
export interface ServiceWorkerOptions {
	/** Title of a notification that arrives without one. */
	readonly name: string
	/** Page of a notification without `url`. */
	readonly startUrl: string
	/** Icon of a notification that arrives without one. */
	readonly icon?: string | undefined
	/** The page for navigations without connection, and what tells its copy apart from another build's. */
	readonly offline?: { readonly path: string; readonly version: string } | undefined
	/**
	 * The whole application: the pages that are stored and the files they need, and what tells this
	 * build's copy apart from another's. It replaces the cache of `offline`, which goes in it.
	 */
	readonly precache?: { readonly routes: readonly string[]; readonly assets: readonly string[]; readonly version: string } | undefined
}

/** Caches of the worker: nothing else of the origin's storage is touched. */
const cachePrefix = 'meeko-offline-'

/** Deletes the caches of the worker but `keep`, if there is one. */
const deleteCaches = (keep: string): string => `for (const key of await caches.keys()) if (key.startsWith(${JSON.stringify(cachePrefix)})${keep && ` && key !== ${keep}`}) await caches.delete(key)`

/** Milliseconds a push waits for the visible windows: the notification is never later than that. */
const pushAnswerTimeout = 300
/** Milliseconds a click waits for the open window to take the page before it loads it as a document. */
const clickAnswerTimeout = 1000

const pushSource = `
const text = (value) => (typeof value === 'string' && value ? value : undefined)

self.addEventListener('push', (event) => {
	let message
	try {
		message = event.data?.json()
	} catch {
		message = { body: event.data.text() }
	}
	if (typeof message !== 'object' || message === null) message = { body: String(message ?? '') }
	event.waitUntil(notify(message))
})

// The visible windows hear of the message first; any of them can keep the notification silent,
// as when the page plays its own sound.
async function notify(message) {
	const options = { data: { url: text(message.url) } }
	for (const key of ['body', 'badge', 'image', 'tag', 'lang', 'dir']) if (text(message[key])) options[key] = message[key]
	for (const key of ['requireInteraction', 'silent']) if (typeof message[key] === 'boolean') options[key] = message[key]
	if (options.tag && message.renotify === true) options.renotify = true
	if (Number.isFinite(message.timestamp)) options.timestamp = message.timestamp
	const icon = text(message.icon) ?? app.icon
	if (icon) options.icon = icon
	const visible = (await windows()).filter((client) => client.visibilityState === 'visible')
	const answers = await Promise.all(visible.map((client) => ask(client, { type: messages.push, message }, messages.pushTimeout)))
	if (answers.some((answer) => answer?.silent === true)) options.silent = true
	return self.registration.showNotification(text(message.title) ?? app.name, options)
}

self.addEventListener('notificationclick', (event) => {
	event.notification.close()
	event.waitUntil(open(event.notification.data?.url))
})

function windows() {
	return self.clients.matchAll({ type: 'window', includeUncontrolled: true })
}

// Sends message to a window and waits up to timeout ms for its answer; a window that does not answer gives undefined.
function ask(client, message, timeout) {
	return new Promise((resolve) => {
		const channel = new MessageChannel()
		const timer = setTimeout(() => done(undefined), timeout)
		function done(answer) {
			clearTimeout(timer)
			channel.port1.onmessage = null
			channel.port1.close()
			resolve(answer)
		}
		channel.port1.onmessage = (event) => done(event.data)
		try {
			client.postMessage(message, [channel.port2])
		} catch {
			done(undefined)
		}
	})
}

// A message only opens pages of this site, and in the window of the application that is already open.
async function open(target) {
	let url = new URL(app.startUrl, self.location.origin)
	if (target && URL.canParse(target, self.location.origin)) {
		const asked = new URL(target, self.location.origin)
		if (asked.origin === self.location.origin) url = asked
	}
	const all = await windows()
	const shown = all.find((client) => client.url === url.href)
	if (shown) return shown.focus()
	const current = all.find((client) => client.focused) ?? all.find((client) => client.visibilityState === 'visible') ?? all[0]
	if (!current) return self.clients.openWindow(url.href)
	try {
		await current.focus()
	} catch {}
	// The page goes through its router, without loading again; an older page or one without Meeko does not answer.
	const answer = await ask(current, { type: messages.click, url: url.href }, messages.clickTimeout)
	if (answer?.navigated === true) return
	try {
		if (await current.navigate(url.href)) return
	} catch {}
	return self.clients.openWindow(url.href)
}
`

const offlineSource = `
// The only thing this worker stores: one page, asked for without cookies.
self.addEventListener('install', (event) => {
	event.waitUntil(caches.open(offline.cache).then((cache) => cache.add(new Request(offline.path, { cache: 'reload', credentials: 'omit', redirect: 'error' }))))
})

self.addEventListener('fetch', (event) => {
	if (event.request.mode === 'navigate' && event.request.method === 'GET') event.respondWith(navigate(event))
})

async function navigate(event) {
	try {
		return (await event.preloadResponse) ?? (await fetch(event.request))
	} catch {
		return (await caches.match(offline.path, { cacheName: offline.cache })) ?? Response.error()
	}
}
`

const precacheSource = `
// The whole application, asked for without cookies: files first from the copy, pages first from the network.
self.addEventListener('install', (event) => {
	const urls = [...precache.routes, ...precache.assets, ...(precache.offline ? [precache.offline] : [])]
	event.waitUntil(caches.open(precache.cache).then((cache) => Promise.all(urls.map((url) => cache.add(new Request(url, { cache: 'reload', credentials: 'omit', redirect: 'error' }))))))
})

const files = new Set(precache.assets)

self.addEventListener('fetch', (event) => {
	const { request } = event
	if (request.method !== 'GET') return
	if (request.mode === 'navigate') return event.respondWith(navigate(event))
	const { origin, pathname } = new URL(request.url)
	if (origin === self.location.origin && files.has(pathname)) event.respondWith(stored(request, pathname))
})

async function stored(request, pathname) {
	return (await caches.match(pathname, { cacheName: precache.cache })) ?? fetch(request)
}

async function navigate(event) {
	try {
		return (await event.preloadResponse) ?? (await fetch(event.request))
	} catch {
		const { pathname } = new URL(event.request.url)
		const page = (await caches.match(pathname, { cacheName: precache.cache, ignoreSearch: true })) ?? (precache.offline && (await caches.match(precache.offline, { cacheName: precache.cache })))
		return page || Response.error()
	}
}
`

/**
 * Source of `/sw.js`. It shows the notifications and, with `offline`, one page when a navigation
 * has no connection; every other request goes to the network as if it did not exist. With
 * `precache` it also stores the application and answers its files from the copy. A new version
 * takes over at once and deletes the copy of the earlier one.
 */
export function serviceWorkerSource({ icon, name, offline, precache, startUrl }: ServiceWorkerOptions): string {
	const cache = precache ? `${cachePrefix}${precache.version}` : offline ? `${cachePrefix}${offline.version}` : ''
	const constants = [
		`const app = ${JSON.stringify({ name, startUrl, icon })}`,
		`const messages = ${JSON.stringify({ push: pushMessageType, click: notificationClickMessageType, pushTimeout: pushAnswerTimeout, clickTimeout: clickAnswerTimeout })}`,
		...(precache ? [`const precache = ${JSON.stringify({ cache, routes: precache.routes, assets: precache.assets, offline: offline?.path })}`] : offline ? [`const offline = ${JSON.stringify({ path: offline.path, cache })}`] : []),
	]
	const stores = Boolean(precache || offline)
	return `// Generated by Meeko from pwa of meeko.config.*.
${constants.join('\n')}

self.addEventListener('install', () => self.skipWaiting())

self.addEventListener('activate', (event) => event.waitUntil(activate()))

async function activate() {
	${deleteCaches(precache ? 'precache.cache' : offline ? 'offline.cache' : '')}
	await self.registration.navigationPreload?.${stores ? 'enable' : 'disable'}()
	await self.clients.claim()
}
${precache ? precacheSource : offline ? offlineSource : ''}${pushSource}`
}

/** Source of the `/sw.js` that removes an earlier worker, what it stored and its push subscription. */
export function uninstallServiceWorkerSource(): string {
	return `// Generated by Meeko from pwa of meeko.config.*: removes the service worker of an earlier version.
self.addEventListener('install', () => self.skipWaiting())

self.addEventListener('activate', (event) => event.waitUntil(uninstall()))

async function uninstall() {
	${deleteCaches('')}
	await self.registration.unregister()
}
`
}
