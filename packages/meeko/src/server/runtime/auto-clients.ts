import type { ClientOptions, LocalReply } from '../../shared/clients'
import type { ActiveRequest } from './request-context'

import { setLocalTransport } from '../../shared/clients'
import { localDispatchOf } from './discovery'
import { currentRequest, sessionOf } from './request-context'

/**
 * Opciones de cliente para el servidor: leen la URL, las cookies, `authorization`, el token CSRF y
 * el despacho local de la petición en curso en cada llamada, así que un cliente creado a nivel de
 * módulo nunca retiene credenciales de otro usuario. Es lo que usan los clientes `api` y `rpc`
 * generados para SSR.
 *
 * Desde `2.0`, cada llamada hereda la señal de la petición en curso (`context.request.signal`), junto con
 * la `signal` que pase quien llama: si el cliente cierra la página, la llamada se aborta, su handler
 * lo ve en su `context.signal` y el cliente rechaza con el motivo. Un trabajo que deba
 * terminar aunque el cliente se vaya no debe pasar por estos clientes: llame a la función del
 * servidor, con `context.platform.waitUntil`.
 *
 * @returns Opciones dinámicas ligadas a la petición activa.
 * @throws {Error} Desde cada llamada del cliente, fuera de una petición de Meeko.
 * @example
 * ```ts
 * import { createApiClient } from "@meekojs/meeko/framework";
 * import { createServerClientOptions } from "@meekojs/meeko/server";
 *
 * export const api = createApiClient<ApiContract>(manifest, createServerClientOptions());
 * ```
 */
export function createServerClientOptions(): ClientOptions {
	const options: ClientOptions = {
		baseUrl: () => currentRequest().context.request.url,
		headers: () => {
			const request = currentRequest().context.request
			const headers = new Headers()
			for (const name of ['cookie', 'authorization']) {
				const value = request.headers.get(name)
				if (value !== null) headers.set(name, value)
			}
			headers.set('origin', new URL(request.url).origin)
			return headers
		},
		csrfToken: () => sessionOf(currentRequest().context).current?.csrfToken,
		fetch: (input, init) => callInRequest(input, init, (request, { serverFetch, context }) => (serverFetch ? serverFetch(request, context) : fetch(request))),
	}
	// The application's own dispatch hands a successful JSON answer over as its value, without a
	// Response or JSON text. The Request stays: the handler reads `context.request` and the guards
	// check its method and headers as over HTTP.
	return setLocalTransport(options, (input, init) =>
		callInRequest(input, init, (request, { serverFetch, context }) => {
			const local = serverFetch && localDispatchOf(serverFetch)
			return local ? local(request, context) : serverFetch ? serverFetch(request, context) : fetch(request)
		}),
	)
}

/**
 * Sends a call with the signal of the request that makes it, aborted when its client leaves, besides
 * the one the caller passes. As with a network `fetch`, an aborted call rejects
 * with the reason of the abort: one that did not start never runs its handler, and one that the
 * abort made fail is not mistaken for an error of the API.
 */
async function callInRequest<Reply extends Response | LocalReply>(input: RequestInfo | URL, init: RequestInit | undefined, send: (request: Request, active: ActiveRequest) => Promise<Reply>): Promise<Reply> {
	const active = currentRequest()
	const inherited = active.context.request.signal
	const signal = init?.signal ? AbortSignal.any([inherited, init.signal]) : inherited
	signal.throwIfAborted()
	const reply = await send(new Request(input, { ...init, signal }), active)
	if (reply instanceof Response && !reply.ok) signal.throwIfAborted()
	return reply
}
