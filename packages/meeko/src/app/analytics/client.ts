import type { EventParams } from '../../shared/analytics'
import type { MeekoPlugin } from '../definitions/define-plugin'

import { effect } from '../../core/reactivity'
import { ANALYTICS_PATH } from '../../shared/analytics'
import { definePlugin } from '../definitions/define-plugin'

/**
 * Opciones de {@link analyticsPlugin}.
 *
 * @since 2.0.0
 * @example
 * ```ts
 * import type { AnalyticsPluginOptions } from "@meekojs/meeko/analytics";
 *
 * const options: AnalyticsPluginOptions = { endpoint: "/api/visits", enabled: import.meta.env.PROD };
 * ```
 */
export interface AnalyticsPluginOptions {
	/**
	 * Ruta de la aplicación que recibe los datos.
	 *
	 * @defaultValue `"/api/analytics"`
	 */
	readonly endpoint?: string
	/**
	 * Con `false` no se envía nada.
	 *
	 * @defaultValue `true`
	 */
	readonly enabled?: boolean
	/**
	 * Cuenta también los navegadores automatizados (`navigator.webdriver`), como el de una prueba.
	 *
	 * @defaultValue `false`
	 */
	readonly automated?: boolean
}

/** Where this page sends its analytics; `undefined` until the plugin starts them. */
let activeEndpoint: string | undefined

/**
 * Sends `body` with a `keepalive` fetch, which survives the page being closed. Not a beacon: a
 * request with a session needs its CSRF token in a header.
 */
async function send(body: Readonly<Record<string, unknown>>): Promise<boolean> {
	if (activeEndpoint === undefined) return false
	try {
		const token = document.querySelector('meta[name="meeko-csrf-token"]')?.getAttribute('content')
		const response = await fetch(activeEndpoint, { method: 'POST', keepalive: true, credentials: 'same-origin', headers: { 'content-type': 'application/json', ...(token ? { 'x-meeko-csrf': token } : {}) }, body: JSON.stringify(body) })
		return response.ok
	} catch {
		return false
	}
}

/**
 * Plugin que cuenta una vista por cada página que llega a mostrarse: la primera y cada navegación
 * interna que cambia la ruta, no la query ni el fragmento. No usa cookies, almacenamiento ni
 * identificadores: sólo envía la ruta. También activa {@link trackEvent} y {@link sendFeedback}.
 *
 * @param options Adónde se envía y cuándo.
 * @returns El plugin, para exportarlo en `app/plugins`.
 * @since 2.0.0
 * @example
 * ```ts
 * // app/plugins/analytics.client.ts
 * import { analyticsPlugin } from "@meekojs/meeko/analytics";
 *
 * export default analyticsPlugin();
 * ```
 */
export function analyticsPlugin(options: AnalyticsPluginOptions = {}): MeekoPlugin {
	return definePlugin((app) => {
		if (app.side !== 'client' || options.enabled === false || (navigator.webdriver && !options.automated)) return
		activeEndpoint = options.endpoint ?? ANALYTICS_PATH
		const trackViews = (): void => {
			let last: string | undefined
			effect(() => {
				const path = app.route.path.value
				if (path === last) return
				last = path
				void send({ kind: 'view', path })
			})
		}
		// A page the browser prerenders counts when somebody sees it, if ever.
		if ((document as Document & { readonly prerendering?: boolean }).prerendering) document.addEventListener('prerenderingchange', trackViews, { once: true })
		else trackViews()
	})
}

/**
 * Cuenta un evento, como el uso de una herramienta, con sus parámetros. Se guarda el total por día de
 * cada combinación, así que los parámetros deben tener pocos valores: los números van por tramos
 * ({@link valueRange}). No hace nada en el servidor ni sin {@link analyticsPlugin}, y nunca lanza.
 *
 * @param name Nombre del evento: minúscula inicial y hasta 64 letras, números, `_`, `.`, `:` o `-`.
 * @param params Hasta 8 parámetros.
 * @since 2.0.0
 * @example
 * ```ts
 * import { trackEvent, valueRange } from "@meekojs/meeko/analytics";
 *
 * trackEvent("image_resize", { format: "webp", width: valueRange(1280, [640, 1920]) });
 * ```
 */
export function trackEvent(name: string, params: EventParams = {}): void {
	void send({ kind: 'event', name, params })
}

/**
 * Respuesta de «¿Te ha sido útil?» que envía {@link sendFeedback}.
 *
 * @since 2.0.0
 * @example
 * ```ts
 * import type { AnalyticsFeedback } from "@meekojs/meeko/analytics";
 *
 * const answer: AnalyticsFeedback = { helpful: false, comment: "Falta un ejemplo" };
 * ```
 */
export interface AnalyticsFeedback {
	/** Si la página ayudó. */
	readonly helpful: boolean
	/** Comentario opcional, de hasta 2000 caracteres. No se guarda si parece un dato personal. */
	readonly comment?: string | undefined
}

/**
 * Envía la respuesta a «¿Te ha sido útil?» de la página actual.
 *
 * @param feedback La respuesta.
 * @returns `true` si el servidor la recibió; `false` sin {@link analyticsPlugin} o si falló. Nunca lanza.
 * @since 2.0.0
 * @example
 * ```ts
 * import { sendFeedback } from "@meekojs/meeko/analytics";
 *
 * const received = await sendFeedback({ helpful: true });
 * if (!received) console.warn("No se pudo enviar la respuesta");
 * ```
 */
export function sendFeedback(feedback: AnalyticsFeedback): Promise<boolean> {
	return typeof location === 'undefined' ? Promise.resolve(false) : send({ kind: 'feedback', path: location.pathname, helpful: feedback.helpful, ...(feedback.comment?.trim() ? { comment: feedback.comment.trim() } : {}) })
}
