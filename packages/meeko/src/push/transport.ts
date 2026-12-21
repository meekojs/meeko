import { safeFetch } from '../server/safe-fetch/safe-fetch'

/** The `fetch` that sends a message; `setWebPushTransport` replaces it in tests, because the real one connects to a push service. */
export const pushTransport: { fetch: typeof safeFetch } = { fetch: safeFetch }

/**
 * Sustituye el envío de {@link webPushSend} para simular el servicio push en las pruebas, sin
 * resolver DNS ni abrir sockets. Desde 2.4.0 el envío usa `safeFetch`, así que sustituir
 * `globalThis.fetch` ya no lo intercepta.
 *
 * Es un cambio global del proceso: restáuralo al terminar la prueba. Con `NODE_ENV=production`
 * lanza un error, porque sustituirlo saltaría la protección contra SSRF de `safeFetch`.
 *
 * @param transport Función que recibe lo mismo que `fetch` (la URL ya validada y la petición cifrada) y devuelve la respuesta del servicio simulado.
 * @returns Función que devuelve el envío original.
 * @throws {Error} Si `NODE_ENV` es `production`.
 * @since 2.6.0
 * @example
 * ```ts
 * import test from "node:test";
 * import { setWebPushTransport, webPushSend } from "@meekojs/meeko/push";
 *
 * test("avisa al usuario", async (context) => {
 *   const sent: string[] = [];
 *   context.after(setWebPushTransport(async (url) => (sent.push(String(url)), new Response(null, { status: 201 }))));
 *   await webPushSend(subscription, "hola", pushConfig);
 * });
 * ```
 */
export function setWebPushTransport(transport: (url: URL, init: RequestInit) => Promise<Response>): () => void {
	if (typeof process !== 'undefined' && process.env.NODE_ENV === 'production') throw new Error('Web Push: setWebPushTransport no se puede usar con NODE_ENV=production')
	const previous = pushTransport.fetch
	pushTransport.fetch = transport as typeof safeFetch
	return () => {
		pushTransport.fetch = previous
	}
}
