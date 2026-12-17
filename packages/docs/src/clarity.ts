import type { MeekoPlugin } from '@meekojs/meeko/framework'

import { definePlugin } from '@meekojs/meeko/framework'

/** La función global de Clarity: encola las llamadas hasta que carga su script. */
type ClarityCommand = (...args: unknown[]) => void

/** Lo que `loadClarity` usa de `window` y `document`, para probarlo sin navegador. */
export interface ClarityHost {
	readonly window: { clarity?: ClarityCommand & { q?: unknown[][] } }
	readonly document: Pick<Document, 'createElement' | 'head'>
	readonly navigator: { readonly webdriver?: boolean }
}

/** Origen del script de Clarity; la CSP de una web que lo cargue admite `https://*.clarity.ms`. */
export const clarityTagUrl = 'https://www.clarity.ms/tag/'

/**
 * Carga Microsoft Clarity sin cookies: es la etiqueta oficial, con `consentv2` denegado antes de que
 * llegue el script, así que Clarity trata cada vista como una sesión sin cookies aunque el proyecto
 * las tuviera activadas. Un navegador automatizado (`navigator.webdriver`, el de las e2e) no la carga.
 *
 * @param projectId El ID del proyecto en Clarity (Settings → Overview), que es público.
 * @param host `window`, `document` y `navigator` de la página.
 * @returns `true` si insertó el script.
 * @example
 * ```ts
 * loadClarity('abcdefghij', { window, document, navigator })
 * ```
 */
export function loadClarity(projectId: string, host: ClarityHost): boolean {
	if (host.navigator.webdriver === true || host.window.clarity) return false
	const queue: unknown[][] = []
	host.window.clarity = Object.assign((...args: unknown[]) => void queue.push(args), { q: queue })
	host.window.clarity('consentv2', { ad_Storage: 'denied', analytics_Storage: 'denied' })
	const script = host.document.createElement('script')
	script.async = true
	script.src = clarityTagUrl + encodeURIComponent(projectId)
	host.document.head.append(script)
	return true
}

/**
 * Plugin de cliente que carga Clarity sin cookies en producción (`import.meta.env.PROD`). Cada web
 * lo exporta en `app/plugins/clarity.client.ts` con el ID de su proyecto.
 *
 * @param projectId El ID del proyecto en Clarity.
 * @returns El plugin.
 * @example
 * ```ts
 * // app/plugins/clarity.client.ts
 * export default clarityPlugin('abcdefghij')
 * ```
 */
export function clarityPlugin(projectId: string): MeekoPlugin {
	return definePlugin(() => {
		if (import.meta.env.PROD) loadClarity(projectId, { window: window as ClarityHost['window'], document, navigator })
	})
}
