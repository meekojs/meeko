import { randomUUID } from 'node:crypto'
import { existsSync } from 'node:fs'
import { join } from 'node:path'

import type { PwaConfig, WebManifest } from './options'

import { matchRoute } from '../../app/runtime/router'
import { serviceWorkerPath, webManifestPath } from '../../shared/pwa'
import { defineMeekoModule } from '../define-meeko-module'
import { serviceWorkerSource, uninstallServiceWorkerSource } from './service-worker'

const homePath = '/'
/** Sizes that Chrome asks for before it offers to install the application. */
const installSizes = [192, 512]

function iconSize(sizes: string | undefined): number {
	return Math.max(0, ...(sizes ?? '').split(/\s+/).map((size) => (size === 'any' ? Infinity : Number.parseInt(size, 10) || 0)))
}

/** The icon of a notification: the biggest bitmap of the manifest, since Android does not draw an SVG. */
function notificationIcon(manifest: WebManifest | undefined): string | undefined {
	const bitmaps = (manifest?.icons ?? []).filter((icon) => icon.type !== 'image/svg+xml' && !/\.svg$/i.test(icon.src))
	return bitmaps.sort((left, right) => iconSize(right.sizes) - iconSize(left.sizes))[0]?.src
}

/** The module behind the `pwa` option: Meeko adds it by itself, it is not listed in `modules`. */
export default defineMeekoModule({
	meta: { name: '@meekojs/meeko/pwa' },
	setup(_options, meeko) {
		const { manifest, offline, serviceWorker = true } = (meeko.config as { readonly pwa?: PwaConfig }).pwa ?? {}
		if (manifest) {
			const sizes = (manifest.icons ?? []).map((icon) => iconSize(icon.sizes))
			const missing = installSizes.filter((size) => !sizes.some((value) => value >= size))
			if (missing.length) meeko.warn(`pwa.manifest.icons no tiene ningún icono de ${missing.join(' ni de ')} px: Chrome no ofrecerá instalar la aplicación`)
			meeko.addPublicFile(webManifestPath, JSON.stringify({ id: homePath, start_url: homePath, scope: homePath, display: 'standalone', ...manifest } satisfies WebManifest))
			meeko.addHead({
				link: [{ rel: 'manifest', href: webManifestPath }],
				...(manifest.theme_color ? { meta: [{ name: 'theme-color', content: manifest.theme_color }] } : {}),
			})
		}
		if (serviceWorker === false) return
		const headers = { 'cache-control': 'no-cache' }
		if (serviceWorker === 'uninstall') {
			meeko.addPublicFile(serviceWorkerPath, uninstallServiceWorkerSource(), { headers })
			return
		}
		// `meeko dev` serves the worker for the notifications, but neither registers it nor gives it the
		// offline page: it would stay in localhost and answer for the next project on the port.
		const offlinePage = meeko.dev || !offline ? undefined : { path: offline, version: randomUUID().slice(0, 8) }
		meeko.addPublicFile(serviceWorkerPath, serviceWorkerSource({ name: manifest?.name ?? 'Notificación', startUrl: manifest?.start_url ?? homePath, icon: notificationIcon(manifest), offline: offlinePage }), { headers })
		if (!meeko.dev) meeko.addPlugin(new URL(`./register.client${import.meta.url.endsWith('.ts') ? '.ts' : '.js'}`, import.meta.url))
		if (offline) {
			meeko.hooks.hook('routes:resolved', ({ routes }) => {
				// Without the page the worker never installs, and nothing would say why.
				if (!existsSync(join(meeko.rootDir, 'public', ...decodeURI(offline).split('/'))) && !matchRoute(routes, offline)) throw new Error(`pwa.offline: ${offline} no es un archivo de public/ ni una ruta de la aplicación`)
			})
		}
	},
})
