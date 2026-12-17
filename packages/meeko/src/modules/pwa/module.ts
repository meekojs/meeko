import { createHash, randomUUID } from 'node:crypto'
import { existsSync } from 'node:fs'
import { readdir, readFile } from 'node:fs/promises'
import { join } from 'node:path'

import type { PwaConfig, WebManifest } from './options'

import { matchRoute } from '../../app/runtime/router'
import { clientOutput } from '../../framework/build-outputs'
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

/** What `precache: true` stores: the hashed resources of the build. */
const precacheDefaultInclude = ['/assets/**']

/** Regular expression of a path pattern: `*` is one segment (or part of it) and `**` any number of them. */
function patternToRegExp(pattern: string): RegExp {
	const source = pattern
		.split('**')
		.map((part) =>
			part
				.replace(/[.+^${}()|[\]\\]/g, '\\$&')
				.replace(/\*/g, '[^/]*')
				.replace(/\?/g, '[^/]'),
		)
		.join('.*')
	return new RegExp(`^${source}$`)
}

async function listFiles(directory: string, prefix = ''): Promise<string[]> {
	const files: string[] = []
	for (const entry of await readdir(directory, { withFileTypes: true })) {
		if (prefix === '' && entry.name === '.vite') continue
		if (entry.isDirectory()) files.push(...(await listFiles(join(directory, entry.name), `${prefix}${entry.name}/`)))
		else if (entry.isFile()) files.push(`/${prefix}${entry.name}`)
	}
	return files
}

/** The files `precache` stores and the version that comes from their contents, read from the client build. */
export async function resolvePrecache(directory: string, include: readonly string[], routes: readonly string[]): Promise<{ readonly routes: readonly string[]; readonly assets: readonly string[]; readonly version: string }> {
	const patterns = include.map(patternToRegExp)
	const assets = (await listFiles(directory)).filter((path) => path !== serviceWorkerPath && patterns.some((pattern) => pattern.test(path))).sort()
	const hash = createHash('sha256')
	for (const path of assets)
		hash
			.update(path)
			.update('\0')
			.update(await readFile(join(directory, ...path.split('/').slice(1))))
			.update('\0')
	for (const route of routes) hash.update(`route:${route}\0`)
	return { routes, assets, version: hash.digest('hex').slice(0, 12) }
}

/** The module behind the `pwa` option: Meeko adds it by itself, it is not listed in `modules`. */
export default defineMeekoModule({
	meta: { name: '@meekojs/meeko/pwa' },
	setup(_options, meeko) {
		const { manifest, offline, precache, serviceWorker = true } = (meeko.config as { readonly pwa?: PwaConfig }).pwa ?? {}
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
		const worker = { name: manifest?.name ?? 'Notificación', startUrl: manifest?.start_url ?? homePath, icon: notificationIcon(manifest), offline: offlinePage }
		const stored = meeko.dev || !precache ? undefined : { include: precache === true ? precacheDefaultInclude : (precache.include ?? precacheDefaultInclude), routes: precache === true ? [worker.startUrl.split(/[?#]/)[0]!] : (precache.routes ?? [worker.startUrl.split(/[?#]/)[0]!]) }
		// The files are known once the client build has written them: the worker is produced then.
		if (stored) {
			meeko.addPublicFile(
				serviceWorkerPath,
				async () => {
					const everything = await resolvePrecache(join(meeko.rootDir, clientOutput), stored.include, stored.routes)
					return serviceWorkerSource({ ...worker, offline: offline ? { path: offline, version: everything.version } : undefined, precache: everything })
				},
				{ headers },
			)
		} else meeko.addPublicFile(serviceWorkerPath, serviceWorkerSource(worker), { headers })
		if (!meeko.dev) meeko.addPlugin(new URL(`./register.client${import.meta.url.endsWith('.ts') ? '.ts' : '.js'}`, import.meta.url))
		if (stored) {
			meeko.hooks.hook('routes:resolved', ({ routes }) => {
				for (const route of stored.routes) {
					const match = matchRoute(routes, route)
					if (!match) throw new Error(`pwa.precache.routes: ${route} no es una ruta de la aplicación`)
					if (match.route.render !== 'client' && match.route.render !== 'prerender') throw new Error(`pwa.precache.routes: ${route} se renderiza con ${match.route.render ?? 'ssr'}; sólo se pueden guardar las páginas client y prerender`)
				}
			})
		}
		if (offline) {
			meeko.hooks.hook('routes:resolved', ({ routes }) => {
				// Without the page the worker never installs, and nothing would say why.
				if (!existsSync(join(meeko.rootDir, 'public', ...decodeURI(offline).split('/'))) && !matchRoute(routes, offline)) throw new Error(`pwa.offline: ${offline} no es un archivo de public/ ni una ruta de la aplicación`)
			})
		}
	},
})
