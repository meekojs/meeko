import type { AuthorizedSubject, AuthorizeResult } from '../contract-runtime'
import type { ServerErrorObserver } from '../errors'
import type { RequestContext } from '../runtime/request-context'
import type { SessionManager } from '../runtime/sessions'
import type { Schema } from '../schema'
import type { RpcDefinition, RpcInput, RpcOutput } from './contracts'

import { assertJson, jsonCopy, serializeJson } from '../../core/server'
import { LocalReply } from '../../shared/clients'
import { errorResponse, finish, guard, readOptionalJson, validate } from '../contract-runtime'
import { ApiError, reportServerError } from '../errors'
import { invalidationOf, recordInvalidates } from '../invalidation'

/**
 * Ejecuta un procedimiento RPC con sus guardas y validaciones y devuelve su salida validada. Es la
 * pieza de bajo nivel de {@link dispatchRpc}. El orden es: Origin (desde `1.8`, en toda llamada
 * salvo con `origin: "none"`), Origin y CSRF de la sesión, `rateLimit`, `auth`, `authorize`, `input`, `locals`, handler y `output`.
 * Desde `1.18`, un procedimiento sin `input` sólo acepta `undefined` como entrada y uno sin `output`
 * devuelve `null`.
 *
 * @param definition Procedimiento declarado con `defineRpc`.
 * @param rawInput Entrada sin validar; `undefined` es una llamada sin cuerpo.
 * @param context Contexto de la petición.
 * @param sessions Gestor de sesiones, para Origin y CSRF.
 * @returns La salida validada.
 * @throws {ApiError} Con `INVALID_ORIGIN`, `RATE_LIMITED`, `UNAUTHENTICATED`, `FORBIDDEN`, `INVALID_INPUT`,
 * `INVALID_RATE_LIMIT`, `INVALID_OUTPUT` o los de `locals` y del handler.
 * @example
 * ```ts
 * import { executeRpc } from "@meekojs/meeko/server";
 * import getUser from "./server/rpc/users/get.js";
 *
 * const user = await executeRpc(getUser, { id: "123" }, context, sessions);
 * ```
 */
export async function executeRpc<I extends Schema | undefined, O extends Schema | undefined, S, L = undefined, A extends AuthorizeResult = boolean>(definition: RpcDefinition<I, O, S, L, A>, rawInput: unknown, context: RequestContext<S>, sessions: SessionManager): Promise<RpcOutput<O>> {
	const output = await runRpc(definition, rawInput, context, sessions)
	assertJson(output)
	return output
}

/** {@link executeRpc} without checking that its output fits in JSON. */
async function runRpc<I extends Schema | undefined, O extends Schema | undefined, S, L, A extends AuthorizeResult>(definition: RpcDefinition<I, O, S, L, A>, rawInput: unknown, context: RequestContext<S>, sessions: SessionManager): Promise<RpcOutput<O>> {
	const authorized = await guard<S, AuthorizedSubject<A>>(definition, context, sessions, true)
	// A procedure without input takes none: anything it is sent is a client mistake.
	if (!definition.input && rawInput !== undefined) throw new ApiError('INVALID_INPUT', 400)
	const input = definition.input ? await validate(definition.input, rawInput, 'input') : undefined
	const locals = definition.locals ? await definition.locals(authorized) : undefined
	recordInvalidates(definition, context, 'defineRpc')
	const result: unknown = await definition.handler({ input: input as RpcInput<I>, context: authorized, locals: locals as L })
	// Without output nothing the handler returns reaches the client.
	const output = definition.output ? await validate(definition.output, result, 'output') : null
	return output as RpcOutput<O>
}
/**
 * Atiende una petición RPC para un host propio: exige `POST` con JSON (otro método responde `405`
 * con `Allow: POST`; desde `1.18`, una petición sin cuerpo es una llamada sin entrada), ejecuta el procedimiento, normaliza los errores, informa los fallos 5xx a
 * `onError` y añade `x-request-id`, la cookie de sesión y el token CSRF. Nunca rechaza.
 *
 * @param definition Procedimiento declarado con `defineRpc`.
 * @param context Contexto de la petición.
 * @param sessions Gestor de sesiones.
 * @param onError Observador de los fallos internos.
 * @returns La respuesta final.
 * @example
 * ```ts
 * import { dispatchRpc } from "@meekojs/meeko/server";
 * import getUser from "./server/rpc/users/get.js";
 *
 * const response = await dispatchRpc(getUser, context, sessions);
 * ```
 */
export async function dispatchRpc<I extends Schema | undefined, O extends Schema | undefined, S, L = undefined, A extends AuthorizeResult = boolean>(definition: RpcDefinition<I, O, S, L, A>, context: RequestContext<S>, sessions: SessionManager, onError?: ServerErrorObserver): Promise<Response> {
	try {
		if (context.request.method !== 'POST') {
			const response = errorResponse(new ApiError('METHOD_NOT_ALLOWED', 405), context.requestId)
			response.headers.set('allow', 'POST')
			return finish(response, context)
		}
		// serializeJson checks the output as executeRpc does, once.
		const output = await runRpc(definition, await readOptionalJson(context.request), context, sessions)
		return finish(new Response(serializeJson(output), { headers: { 'content-type': 'application/json; charset=utf-8' } }), context)
	} catch (error) {
		reportServerError(error, context.requestId, onError, context.request.signal)
		return finish(errorResponse(error, context.requestId), context)
	}
}

/**
 * {@link dispatchRpc} for a call from the same process: the successful answer is a
 * {@link LocalReply} with the value its client would read, without a `Response` or JSON text.
 * Errors answer as over HTTP.
 */
export async function dispatchRpcLocally<S>(definition: RpcDefinition<Schema | undefined, Schema | undefined, S>, context: RequestContext<S>, sessions: SessionManager, onError?: ServerErrorObserver): Promise<Response | LocalReply> {
	if (context.request.method !== 'POST') return dispatchRpc(definition, context, sessions, onError)
	try {
		const output = await runRpc(definition, await readOptionalJson(context.request), context, sessions)
		return new LocalReply(jsonCopy(output), invalidationOf(context))
	} catch (error) {
		reportServerError(error, context.requestId, onError, context.request.signal)
		return finish(errorResponse(error, context.requestId), context)
	}
}
