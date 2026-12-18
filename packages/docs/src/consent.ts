import { signal } from '@meekojs/meeko'

/** La función global de Clarity: encola las llamadas hasta que carga su script. */
export type ClarityCommand = (...args: unknown[]) => void

/** La decisión del visitante sobre las cookies de Clarity. */
export type ClarityConsent = 'denied' | 'granted'

/** Lo que `loadClarity` y `setClarityConsent` usan de `window`, `document`, `navigator` y `location`, para probarlos sin navegador. */
export interface ClarityHost {
	readonly window: { clarity?: ClarityCommand & { q?: unknown[][] } }
	readonly document: Pick<Document, 'cookie' | 'createElement' | 'documentElement' | 'head'>
	readonly navigator: { readonly webdriver?: boolean }
	readonly location: Pick<Location, 'hostname' | 'protocol'>
}

/** Cookie propia con la decisión del visitante, compartida por los subdominios de `consentDomain`. */
export const consentCookieName = 'meeko_consent'

/** Dominio cuyas webs comparten la decisión: se decide una vez para meekojs.com, UI e i18n. */
export const consentDomain = 'meekojs.com'

/**
 * Si un host es `consentDomain` o uno de sus subdominios: las webs reales, donde carga Clarity y se
 * comparte la decisión.
 *
 * @param hostname `location.hostname`.
 * @returns `true` en meekojs.com, ui.meekojs.com o i18n.meekojs.com; `false` en `localhost` o una IP.
 */
export function onConsentDomain(hostname: string): boolean {
	return hostname === consentDomain || hostname.endsWith('.' + consentDomain)
}

/** Vigencia de la decisión: 180 días, tras los que el aviso vuelve a preguntar. */
const consentMaxAge = 60 * 60 * 24 * 180

/** Si el aviso de cookies está abierto; el botón «Cookies» del pie lo vuelve a abrir. */
export const consentOpen = signal(false)

/**
 * La decisión guardada en la cookie `consentCookieName`.
 *
 * @param cookies `document.cookie`.
 * @returns `granted`, `denied` o `undefined` si el visitante aún no ha decidido.
 * @example
 * ```ts
 * readConsent('theme=dark; meeko_consent=granted') // 'granted'
 * ```
 */
export function readConsent(cookies: string): ClarityConsent | undefined {
	const value = cookies
		.split(';')
		.map((part) => part.trim().split('='))
		.find(([name]) => name === consentCookieName)?.[1]
	return value === 'granted' || value === 'denied' ? value : undefined
}

/**
 * La cookie que guarda una decisión, para `document.cookie`: en `consentDomain` y sus subdominios,
 * compartida por todos; en otro host (`localhost`), sólo en él.
 *
 * @param choice La decisión.
 * @param location `hostname` y `protocol` de la página.
 * @returns El valor que se asigna a `document.cookie`.
 */
export function consentCookie(choice: ClarityConsent, location: ClarityHost['location']): string {
	return [`${consentCookieName}=${choice}`, 'Path=/', `Max-Age=${consentMaxAge}`, 'SameSite=Lax', ...(onConsentDomain(location.hostname) ? [`Domain=${consentDomain}`] : []), ...(location.protocol === 'https:' ? ['Secure'] : [])].join('; ')
}

/** El argumento de `consentv2`: la analítica según la decisión; el almacenamiento publicitario, nunca. */
export function consentSignal(choice: ClarityConsent | undefined): { ad_Storage: 'denied'; analytics_Storage: ClarityConsent } {
	return { ad_Storage: 'denied', analytics_Storage: choice === 'granted' ? 'granted' : 'denied' }
}

/**
 * Guarda la decisión del visitante y se la envía a Clarity. Rechazar borra las cookies que Clarity
 * ya hubiera guardado.
 *
 * @param choice La decisión.
 * @param host `window`, `document` y `location` de la página.
 */
export function setClarityConsent(choice: ClarityConsent, host: Pick<ClarityHost, 'document' | 'location' | 'window'>): void {
	host.document.cookie = consentCookie(choice, host.location)
	host.window.clarity?.('consentv2', consentSignal(choice))
	host.window.clarity?.('set', 'consent', choice)
}

/**
 * Los eventos propios que las webs envían a Clarity, para filtrar grabaciones y mapas de calor
 * (Filters → Custom events). Nunca llevan el texto buscado ni otro dato del visitante.
 */
export type ClarityEvent = 'docs_search' | 'docs_search_empty' | 'feedback_helpful' | 'feedback_not_helpful'

/**
 * Envía un evento a Clarity; no hace nada si Clarity no está cargado (desarrollo, e2e, dashboard).
 *
 * @param name El evento.
 * @param target El `window` de la página; por defecto, el del navegador.
 * @example
 * ```ts
 * clarityEvent(results ? 'docs_search' : 'docs_search_empty')
 * ```
 */
export function clarityEvent(name: ClarityEvent, target: ClarityHost['window'] | undefined = typeof window === 'undefined' ? undefined : (window as ClarityHost['window'])): void {
	target?.clarity?.('event', name)
}

/**
 * Si Clarity está cargado en esta página: sólo entonces hay aviso y botón «Cookies».
 *
 * @returns `true` en el navegador con Clarity.
 */
export function clarityLoaded(): boolean {
	return typeof window !== 'undefined' && typeof (window as ClarityHost['window']).clarity === 'function'
}

/**
 * `window`, `document`, `navigator` y `location` del navegador, con el tipo de `ClarityHost`.
 *
 * @returns El host de la página.
 */
export function browserHost(): ClarityHost {
	return { window: window as ClarityHost['window'], document, navigator, location }
}
