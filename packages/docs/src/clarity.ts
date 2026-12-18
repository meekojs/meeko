import type { MeekoPlugin } from '@meekojs/meeko/framework'

import { definePlugin } from '@meekojs/meeko/framework'

import type { ClarityHost } from './consent'

import { browserHost, consentOpen, consentSignal, onConsentDomain, readConsent } from './consent'

export * from './consent'

/** Origen del script de Clarity; la CSP de una web que lo cargue admite `https://*.clarity.ms`. */
export const clarityTagUrl = 'https://www.clarity.ms/tag/'

/**
 * Carga Microsoft Clarity con la decisión guardada del visitante: es la etiqueta oficial, con
 * `consentv2` y las etiquetas `locale` y `consent` antes de que llegue el script. Sin decisión, o si rechazó, Clarity no guarda cookies
 * y trata cada vista como una sesión. Sólo carga en `consentDomain` y sus subdominios, así que un
 * build servido en local no envía datos a los proyectos reales, y nunca en un navegador automatizado
 * (`navigator.webdriver`, el de las e2e).
 *
 * @param projectId El ID del proyecto en Clarity (Settings → Overview), que es público.
 * @param host `window`, `document`, `navigator` y `location` de la página.
 * @returns `true` si insertó el script.
 * @example
 * ```ts
 * loadClarity('abcdefghij', { window, document, navigator, location })
 * ```
 */
export function loadClarity(projectId: string, host: ClarityHost): boolean {
	if (host.navigator.webdriver === true || !onConsentDomain(host.location.hostname) || host.window.clarity) return false
	const queue: unknown[][] = []
	host.window.clarity = Object.assign((...args: unknown[]) => void queue.push(args), { q: queue })
	const consent = readConsent(host.document.cookie)
	host.window.clarity('consentv2', consentSignal(consent))
	// Tags to filter recordings and heatmaps: the language of the page and the reader's decision.
	host.window.clarity('set', 'locale', host.document.documentElement.lang || 'unknown')
	host.window.clarity('set', 'consent', consent ?? 'pending')
	const script = host.document.createElement('script')
	script.async = true
	script.src = clarityTagUrl + encodeURIComponent(projectId)
	host.document.head.append(script)
	return true
}

/**
 * Plugin de cliente que carga Clarity en producción (`import.meta.env.PROD`) y abre el aviso de
 * cookies si el visitante aún no ha decidido. Cada web lo exporta en `app/plugins/clarity.client.ts`
 * con el ID de su proyecto.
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
		if (!import.meta.env.PROD) return
		if (loadClarity(projectId, browserHost()) && readConsent(document.cookie) === undefined) consentOpen.value = true
	})
}
