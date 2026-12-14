import type { Server } from 'node:http'
import type { AddressInfo } from 'node:net'

import assert from 'node:assert/strict'
import { mkdir, writeFile } from 'node:fs/promises'
import { createServer as createHttpServer } from 'node:http'
import { dirname, join, resolve } from 'node:path'
import test from 'node:test'
import { pathToFileURL } from 'node:url'

import type * as framework_server_tsTypes from '../src/framework-server.ts'
import type * as node_tsTypes from '../src/node.ts'

import { buildProject } from '../src/framework/project.ts'
import { uninstallServiceWorkerSource } from '../src/modules/pwa/service-worker.ts'
import { launchEngine } from './helpers/e2e-engines.ts'
import { createTempProject, linkRepositoryPackages } from './helpers/temp-project.ts'

const files: Record<string, string> = {
	'package.json': '{"name":"pwa-app","private":true,"type":"module"}\n',
	'meeko.config.mjs': `export default {
  pwa: { manifest: { name: "Pedidos", theme_color: "#111827", icons: [{ src: "/icon.svg", sizes: "any", type: "image/svg+xml" }] }, offline: "/offline.html" },
  server: { adapter: "node", contentSecurityPolicy: { "default-src": ["'self'"] } },
};
`,
	'app/pages/index.meeko': '<template><h1>inicio</h1></template>\n',
	'app/pages/panel.meeko': '<template><h1>panel</h1></template>\n',
	'public/icon.svg': '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1 1"/>\n',
	'public/offline.html': '<!doctype html><title>Sin conexión</title><h1>sin conexión</h1>\n',
}

/** The scope of the worker, with a promise that settles when its first notification is shown. */
interface ShownWorker {
	readonly registration: ServiceWorkerRegistration
	shown: Promise<void>
}

// Chromium only: it is the engine whose protocol delivers a push message without a push service.
test('an application with pwa installs its worker, shows a push, works offline and uninstalls', { timeout: 180_000 }, async () => {
	const project = await createTempProject('pwa-e2e')
	const browser = await launchEngine('chromium')
	let server: Server | undefined
	let app: framework_server_tsTypes.ServerApp | undefined
	let connected = true
	let worker: string | undefined
	try {
		for (const [file, contents] of Object.entries(files)) {
			await mkdir(dirname(join(project.root, file)), { recursive: true })
			await writeFile(join(project.root, file), contents)
		}
		await linkRepositoryPackages(project.root, ['@meekojs/meeko', 'vite'])
		const built = await buildProject(project.root)
		const { createServerApp } = (await import(pathToFileURL(resolve('dist/framework-server.js')).href)) as typeof framework_server_tsTypes
		const { createNodeAssetReader, toNodeListener } = (await import(pathToFileURL(resolve('dist/node.js')).href)) as typeof node_tsTypes
		const output = (await import(pathToFileURL(join(built.output, 'index.mjs')).href)) as Pick<Parameters<typeof createServerApp>[0], 'load' | 'manifest'>
		app = await createServerApp({ manifest: output.manifest, load: output.load, production: false, assets: createNodeAssetReader({ root: join(built.output, 'client'), assets: output.manifest.assets ?? {} }) })
		const running = app
		const listener = toNodeListener((request) => running.fetch(request))
		server = createHttpServer((request, response) => {
			if (!connected) request.socket.destroy()
			else if (worker !== undefined && request.url === '/sw.js') response.writeHead(200, { 'content-type': 'text/javascript' }).end(worker)
			else listener(request, response)
		})
		await new Promise<void>((done) => server!.listen(0, '127.0.0.1', done))
		const origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`

		assert.equal((await fetch(`${origin}/sw.js`)).headers.get('cache-control'), 'no-cache')
		assert.match((await fetch(`${origin}/manifest.webmanifest`)).headers.get('content-type') ?? '', /^application\/manifest\+json/)

		const context = await browser.newContext({ permissions: ['notifications'] })
		const page = await context.newPage()
		await page.goto(origin)
		assert.equal(await page.locator('link[rel="manifest"]').getAttribute('href'), '/manifest.webmanifest')
		await page.evaluate(() => navigator.serviceWorker.ready.then(() => {}))
		await page.waitForFunction(() => navigator.serviceWorker.controller !== null)

		// What a signed-in user visits stays out of the caches.
		await page.goto(`${origin}/panel`)
		await page.evaluate(() => fetch('/icon.svg').then((response) => response.text()))
		const cached = await page.evaluate(async () => (await Promise.all((await caches.keys()).map(async (name) => (await (await caches.open(name)).keys()).map((request) => new URL(request.url).pathname)))).flat())
		assert.deepEqual(cached, ['/offline.html'])

		const serviceWorker = context.serviceWorkers()[0]!
		await serviceWorker.evaluate(() => {
			const scope = globalThis as unknown as ShownWorker
			const show = scope.registration.showNotification.bind(scope.registration)
			scope.shown = new Promise((resolve, reject) => {
				scope.registration.showNotification = (...message) => {
					const showing = show(...message)
					showing.then(resolve, reject)
					return showing
				}
			})
		})

		const protocol = await context.newCDPSession(page)
		const registrationId = new Promise<string>((done) => {
			protocol.on('ServiceWorker.workerRegistrationUpdated', ({ registrations }) => {
				if (registrations[0]) done(registrations[0].registrationId)
			})
		})
		await protocol.send('ServiceWorker.enable')
		await protocol.send('ServiceWorker.deliverPushMessage', { origin, registrationId: await registrationId, data: JSON.stringify({ title: 'Mensaje nuevo', body: 'Hola', url: '/panel' }) })
		// Chrome drops a notification that it is still showing when something lists them: the list is read once it is shown.
		await serviceWorker.evaluate(() => (globalThis as unknown as ShownWorker).shown)
		const notification = await page.evaluate(async () => {
			const [shown] = await (await navigator.serviceWorker.ready).getNotifications()
			return shown && { title: shown.title, body: shown.body, data: shown.data as unknown }
		})
		assert.deepEqual(notification, { title: 'Mensaje nuevo', body: 'Hola', data: { url: '/panel' } })

		connected = false
		await page.goto(`${origin}/panel?again`)
		assert.equal(await page.locator('h1').textContent(), 'sin conexión')
		assert.equal(
			await page.evaluate(() =>
				fetch('/icon.svg').then(
					() => 'answered',
					() => 'failed',
				),
			),
			'failed',
		)

		connected = true
		worker = uninstallServiceWorkerSource()
		await page.goto(origin)
		await page.waitForFunction(async () => (await caches.keys()).length === 0)
		assert.equal(await page.locator('h1').textContent(), 'inicio')
	} finally {
		await browser.close()
		server?.closeAllConnections()
		await new Promise<void>((done) => (server ? server.close(() => done()) : done()))
		await app?.close()
		await project.remove()
	}
})
