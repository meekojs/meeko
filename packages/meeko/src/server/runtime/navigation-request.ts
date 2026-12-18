/** Media type of the page data that the browser client asks for when it navigates. */
const NAVIGATION_MEDIA_TYPE = 'application/meeko+json'

/**
 * Indica si una petición es la petición de datos de una navegación del cliente de Meeko, en lugar
 * de la carga completa de un documento: el cliente la distingue con `Accept: application/meeko+json`,
 * la misma señal con la que el servidor decide responder con datos o con HTML.
 *
 * Es sólo información para adaptar la respuesta (una animación de entrada, métricas de
 * aterrizaje): cualquier cliente puede enviar esa cabecera, así que no es una decisión de
 * seguridad y nunca debe dar acceso a nada.
 *
 * @param request Petición HTTP.
 * @returns `true` si pide los datos de la página para una navegación; `false` en una carga completa.
 * @since 2.4.0
 * @example
 * ```ts
 * import { isNavigationRequest } from "@meekojs/meeko/server";
 *
 * export function landingMetrics(request: Request): string {
 *   return isNavigationRequest(request) ? "in-app" : "landing";
 * }
 * ```
 */
export function isNavigationRequest(request: Request): boolean {
	return (
		request.headers
			.get('accept')
			?.split(',')
			.some((value) => value.trim().startsWith(NAVIGATION_MEDIA_TYPE)) ?? false
	)
}
