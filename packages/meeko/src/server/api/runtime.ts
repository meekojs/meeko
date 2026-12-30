import type { AuthorizedSubject, AuthorizeResult } from '../contract-runtime'
import type { ApiErrorIssue, ServerErrorObserver } from '../errors'
import type { FormNode, ParsedForm } from '../forms/index'
import type { RequestContext } from '../runtime/request-context'
import type { OptionalOutput, Schema } from '../schema'

import { jsonCopy, serializeJson } from '../../core/server'
import { LocalReply } from '../../shared/clients'
import { defaultMaxBodyBytes, enforceRouteRateLimit, errorResponse, finish, finishedJson, guard, isBodyLimit, isMutation, readBounded, readJson, routeRateLimit, validate, warnOriginNoneWithSession } from '../contract-runtime'
import { ApiError, InvalidInputError, issuePath, maxPublicIssues, normalizeServerError, publicIssues, reportServerError, sentIssues } from '../errors'
import { checkFileRules, checkFormFiles, type FormFileRules } from '../forms/files'
import { convertedPrefix, defaultMaxFormIndex, echoForm, formEncoding, formFlashCookie, formObject, formReturnPath, InvalidFormError, planFormConversion, sameOriginPath, seeOther, urlencodedEntries } from '../forms/index'
import { invalidationOf, recordInvalidates } from '../invalidation'
import { sessionOf } from '../runtime/request-context'
import { isSessionOriginAllowed, type SessionManager } from '../runtime/sessions'
import { type ApiFormOptions, type ApiRouteDefinition, type ApiSuccessStatus, type ProtocolRoute, protocolRoute, successStatuses } from './contracts'

/** The fields of a native form, with `_csrf` and `return` apart. */
async function readForm(request: Request, encoding: 'urlencoded' | 'multipart', maxBytes: number, files: boolean | ReadonlySet<string>, maxIndex: number, maxFields: number | undefined): Promise<ParsedForm> {
	const bytes = (await readBounded(request, maxBytes)) ?? new Uint8Array()
	let entries: Iterable<[string, FormDataEntryValue]>
	if (encoding === 'urlencoded') {
		entries = urlencodedEntries(new TextDecoder().decode(bytes))
	} else {
		try {
			entries = (await new Response(bytes, { headers: { 'content-type': request.headers.get('content-type')! } }).formData()) as unknown as Iterable<[string, FormDataEntryValue]>
		} catch {
			throw new ApiError('INVALID_FORM', 400)
		}
	}
	return formObject(entries, files, maxIndex, maxFields)
}

/**
 * Validates a form with the route's `body` schema: first its text; if the schema rejects some
 * fields, once more with the typed reading of those fields (`convertFormValue`), at the path each
 * issue names: `rating`, `items.0.qty`. A field whose conversion still fails keeps the messages of
 * its text.
 */
/**
 * Puts back the text of the form at `segments` in `typed`, a copy of `fields` whose containers along
 * the paths of converted fields are copies too, so writing there never touches `fields`.
 */
function restoreText(typed: Record<string, unknown>, fields: Record<string, FormNode>, segments: readonly string[]): void {
	let target: unknown = typed
	let source: unknown = fields
	for (const segment of segments.slice(0, -1)) {
		target = (target as Record<string, unknown>)[segment]
		source = (source as Record<string, unknown>)[segment]
	}
	;(target as Record<string, unknown>)[segments.at(-1)!] = (source as Record<string, unknown>)[segments.at(-1)!]
}

/**
 * Validates the fields of a form, with a second attempt that reads their text as typed values.
 * `echo` is the form as it was read, which is what goes back to the page if the submission fails.
 */
async function validateForm(schema: Schema, fields: Record<string, FormNode>): Promise<{ value: unknown; echo: Record<string, unknown> } | { issues: ApiErrorIssue[]; echo: Record<string, unknown> }> {
	const pending = schema['~standard'].validate(fields)
	// An asynchronous schema may have side effects (a lookup, a uniqueness check): it runs once, so
	// its form fields get no second attempt with the typed reading of their text.
	const asynchronous = typeof (pending as Partial<PromiseLike<unknown>>).then === 'function'
	const first = await pending
	if (!('issues' in first && first.issues)) return { value: (first as { value: unknown }).value, echo: fields }
	const firstIssues = publicIssues(first.issues)
	const plan = asynchronous
		? undefined
		: planFormConversion(
				fields,
				first.issues.map((issue) => issuePath((issue as { path?: unknown } | null)?.path)),
			)
	if (!plan) return { issues: firstIssues, echo: fields }
	const second = await schema['~standard'].validate(plan.value)
	if (!('issues' in second && second.issues)) return { value: (second as { value: unknown }).value, echo: plan.value }
	// The converted fields the schema still rejects, and the issues that belong to one.
	const failing = new Set<string>()
	for (const issue of second.issues) {
		const prefix = convertedPrefix(issuePath((issue as { path?: unknown } | null)?.path), plan.converted)
		if (prefix !== undefined) failing.add(prefix)
	}
	const issues = [
		...publicIssues(second.issues).filter((issue) => convertedPrefix(issue.path, plan.converted) === undefined),
		...firstIssues.filter((issue) => {
			const prefix = convertedPrefix(issue.path, plan.converted)
			return prefix !== undefined && failing.has(prefix)
		}),
	].slice(0, maxPublicIssues)
	// A converted field comes back typed unless its conversion still fails, which keeps its text.
	const echo = plan.value
	for (const path of failing) restoreText(echo, fields, path.split('.'))
	return { issues, echo }
}

function queryObject(url: URL): Record<string, string | string[]> {
	const result: Record<string, string | string[]> = Object.create(null)
	for (const [key, value] of url.searchParams) {
		const previous = result[key]
		result[key] = previous === undefined ? value : Array.isArray(previous) ? [...previous, value] : [previous, value]
	}
	return result
}
/** A misdeclared status is a server fault, reported before any input is read. */
/** The `bodyLimit` of a route, or the default; an invalid one is a bug of the route. */
function checkedBodyLimit(definition: { readonly bodyLimit?: unknown }): number {
	if (definition.bodyLimit === undefined) return defaultMaxBodyBytes
	if (!isBodyLimit(definition.bodyLimit)) throw new ApiError('INVALID_BODY_LIMIT', 500)
	return definition.bodyLimit
}

function checkedStatus(definition: { readonly status?: unknown; readonly contentType?: unknown; readonly response?: unknown }): ApiSuccessStatus {
	const status = (definition.status ?? 200) as ApiSuccessStatus
	if (!successStatuses.has(status) || (definition.status !== undefined && definition.contentType === 'response') || (status === 204 && definition.response)) throw new ApiError('INVALID_RESPONSE_STATUS', 500)
	return status
}

/**
 * Ejecuta un endpoint de API con sus guardas y validaciones y devuelve la respuesta JSON, o lanza
 * un `ApiError`. Es la pieza de bajo nivel de {@link dispatchApiRoute}, que además normaliza errores.
 * El orden es: Origin (desde `1.8`, en toda mutación salvo con `origin: "none"`), Origin y CSRF de
 * la sesión, `rateLimit`, `auth`, `authorize`, `params`, `query`, `body`, `locals`, handler y
 * `response`. La respuesta usa el estado de `status` (`200` por defecto); con `204`, sin cuerpo.
 *
 * @param definition Endpoint declarado con `defineApiRoute`.
 * @param context Contexto de la petición.
 * @param sessions Gestor de sesiones, para Origin y CSRF.
 * @param rawParams Parámetros de la ruta sin validar.
 * @returns La respuesta del endpoint.
 * @throws {ApiError} Con `INVALID_ORIGIN`, `RATE_LIMITED`, `UNAUTHENTICATED`, `FORBIDDEN`, `INVALID_PARAMS`, `INVALID_QUERY`,
 * `INVALID_BODY`, `UNSUPPORTED_MEDIA_TYPE`, `BODY_TOO_LARGE`, `INVALID_BODY_LIMIT`, `INVALID_RATE_LIMIT`, `INVALID_RESPONSE`, `INVALID_RESPONSE_STATUS`
 * (un `status` no admitido o combinado con `contentType: "response"` o, con `204`, con `response`) o los de
 * `locals` y del handler.
 * @example
 * ```ts
 * import { executeApiRoute } from "@meekojs/meeko/server";
 * import userRoute from "./server/api/users/[id].get.js";
 *
 * const response = await executeApiRoute(userRoute, context, sessions, { id: "123" });
 * ```
 */
export async function executeApiRoute<P extends Schema | undefined, Q extends Schema | undefined, B extends Schema | undefined, R extends Schema | undefined, S, L = undefined, T extends ApiSuccessStatus = ApiSuccessStatus, A extends AuthorizeResult = boolean>(definition: ApiRouteDefinition<P, Q, B, R, S, L, T, A>, context: RequestContext<S>, sessions: SessionManager, rawParams: unknown = {}): Promise<Response> {
	const result = await runApiRoute(definition, context, sessions, rawParams)
	if (result instanceof Response) return result
	return new Response(serializeJson(result.output), { status: result.status, headers: { 'content-type': 'application/json; charset=utf-8' } })
}

/** {@link executeApiRoute} up to the validated output of a JSON route; any other answer is its `Response`. */
async function runApiRoute<P extends Schema | undefined, Q extends Schema | undefined, B extends Schema | undefined, R extends Schema | undefined, S, L, T extends ApiSuccessStatus, A extends AuthorizeResult>(definition: ApiRouteDefinition<P, Q, B, R, S, L, T, A>, context: RequestContext<S>, sessions: SessionManager, rawParams: unknown): Promise<Response | { readonly status: ApiSuccessStatus; readonly output: unknown }> {
	const status = checkedStatus(definition)
	const authorized = await guard<S, AuthorizedSubject<A>>(definition, context, sessions)
	const params = definition.params ? await validate(definition.params, rawParams, 'params') : undefined
	const query = definition.query ? await validate(definition.query, queryObject(new URL(context.request.url)), 'query') : undefined
	const body = definition.body ? await validate(definition.body, await readJson(context.request, checkedBodyLimit(definition)), 'body') : undefined
	const locals = definition.locals ? await definition.locals(authorized) : undefined
	recordInvalidates(definition, context, 'defineApiRoute')
	const result: unknown = await definition.handler({ params: params as OptionalOutput<P>, query: query as OptionalOutput<Q>, body: body as OptionalOutput<B>, context: authorized, locals: locals as L })
	if (definition.contentType === 'response') {
		if (!(result instanceof Response)) throw new ApiError('INVALID_RESPONSE', 500)
		return result
	}
	if (status === 204) {
		if (result !== undefined) throw new ApiError('INVALID_RESPONSE', 500)
		return new Response(null, { status: 204 })
	}
	if (!definition.response) throw new ApiError('MISSING_RESPONSE_SCHEMA', 500)
	return { status, output: await validate(definition.response, result, 'response') }
}

/** Reports an error of a route and answers it: JSON, or what its own protocol says. */
function failure(definition: object, error: unknown, context: RequestContext, onError: ServerErrorObserver | undefined): Response {
	reportServerError(error, context.requestId, onError, context.request.signal)
	const answerError = (definition as Partial<ProtocolRoute>)[protocolRoute]
	return finish(answerError ? answerError(error, context) : errorResponse(error, context.requestId), context)
}

/**
 * Atiende una petición de API para un host propio: ejecuta el endpoint, normaliza los errores en
 * `{ code, status, requestId }`, informa los fallos 5xx a `onError` y añade `x-request-id`, la
 * cookie de sesión y el token CSRF. Nunca rechaza. Desde `1.7`, si el endpoint declara `form` y
 * la petición es un formulario nativo, responde `303 See Other` con el resultado en una cookie de
 * un solo uso (salvo `403` por Origin o CSRF); `executeApiRoute` sigue aceptando sólo JSON.
 *
 * @param definition Endpoint declarado con `defineApiRoute`.
 * @param context Contexto de la petición.
 * @param sessions Gestor de sesiones.
 * @param params Parámetros de la ruta sin validar.
 * @param onError Observador de los fallos internos.
 * @returns La respuesta final.
 * @example
 * ```ts
 * import { dispatchApiRoute } from "@meekojs/meeko/server";
 * import userRoute from "./server/api/users/[id].get.js";
 *
 * const response = await dispatchApiRoute(userRoute, context, sessions, { id: "123" }, (error, id) => console.error(id, error));
 * ```
 */
export async function dispatchApiRoute<P extends Schema | undefined, Q extends Schema | undefined, B extends Schema | undefined, R extends Schema | undefined, S, L = undefined, T extends ApiSuccessStatus = ApiSuccessStatus, A extends AuthorizeResult = boolean>(definition: ApiRouteDefinition<P, Q, B, R, S, L, T, A>, context: RequestContext<S>, sessions: SessionManager, params: unknown = {}, onError?: ServerErrorObserver): Promise<Response> {
	const encoding = definition.form ? formEncoding(context.request) : undefined
	if (encoding) return dispatchApiForm(definition, encoding, context, sessions, params, onError)
	try {
		const result = await runApiRoute(definition, context, sessions, params)
		return result instanceof Response ? finish(result, context) : finishedJson(serializeJson(result.output), result.status, context)
	} catch (error) {
		return failure(definition, error, context, onError)
	}
}

/**
 * {@link dispatchApiRoute} for a call from the same process: the successful answer of a JSON route
 * is a {@link LocalReply} with the value its client would read, without a `Response` or JSON text.
 * Errors, `204`, native forms and routes that answer their own `Response` answer as over HTTP.
 */
export async function dispatchApiRouteLocally<S>(definition: ApiRouteDefinition<Schema | undefined, Schema | undefined, Schema | undefined, Schema | undefined, S>, context: RequestContext<S>, sessions: SessionManager, params: unknown, onError?: ServerErrorObserver): Promise<Response | LocalReply> {
	if (definition.form && formEncoding(context.request)) return dispatchApiRoute(definition, context, sessions, params, onError)
	try {
		const result = await runApiRoute(definition, context, sessions, params)
		if (result instanceof Response) return finish(result, context)
		return new LocalReply(jsonCopy(result.output), invalidationOf(context))
	} catch (error) {
		return failure(definition, error, context, onError)
	}
}

/**
 * A native form against an API route with `form`: the same guards, schemas and handler as JSON,
 * but the answer is a `303 See Other` with a single-use cookie for the page it returns to. Only a
 * foreign Origin or a failed CSRF check answers `403` directly: that request is not this site's.
 */
async function dispatchApiForm<P extends Schema | undefined, Q extends Schema | undefined, B extends Schema | undefined, R extends Schema | undefined, S, L, T extends ApiSuccessStatus, A extends AuthorizeResult>(definition: ApiRouteDefinition<P, Q, B, R, S, L, T, A>, encoding: 'urlencoded' | 'multipart', context: RequestContext<S>, sessions: SessionManager, rawParams: unknown, onError?: ServerErrorObserver): Promise<Response> {
	const request = context.request
	const url = new URL(request.url)
	const options: ApiFormOptions<unknown, S> = definition.form === true || !definition.form ? {} : (definition.form as ApiFormOptions<unknown, S>)
	let parsed: ParsedForm | undefined
	let echo: Record<string, unknown> | undefined
	const echoNames: readonly string[] = Array.isArray(options.echo) ? options.echo.filter((name): name is string => typeof name === 'string') : []
	try {
		const status = checkedStatus(definition)
		// A form needs no preflight, so any site can send one: every native submission needs this
		// site's Origin, which browsers send with each POST, before its body is read. Since 1.8,
		// `origin: "none"` exempts a submission without a session, such as a form-encoded webhook;
		// with one, Origin is still required (guard() then checks it with the CSRF token).
		const exempt = definition.origin === 'none' && !sessionOf(context).current
		if (!exempt && !isSessionOriginAllowed(request, sessions)) {
			if (definition.origin === 'none') warnOriginNoneWithSession(request)
			throw new ApiError('INVALID_ORIGIN', 403)
		}
		const maxBytes = options.maxBytes ?? checkedBodyLimit(definition)
		if (!Number.isSafeInteger(maxBytes) || maxBytes <= 0) throw new ApiError('INVALID_FORM_OPTIONS', 500)
		const maxIndex = options.maxIndex ?? defaultMaxFormIndex
		if (!Number.isSafeInteger(maxIndex) || maxIndex <= 0) throw new ApiError('INVALID_FORM_OPTIONS', 500)
		const { maxFields } = options
		if (maxFields !== undefined && (!Number.isSafeInteger(maxFields) || maxFields <= 0)) throw new ApiError('INVALID_FORM_OPTIONS', 500)
		if (options.echo !== undefined && !(Array.isArray(options.echo) && options.echo.every((name) => typeof name === 'string'))) throw new ApiError('INVALID_FORM_OPTIONS', 500)
		const fileRules: FormFileRules | undefined = typeof options.files === 'object' ? options.files : undefined
		if (fileRules) checkFileRules(fileRules)
		// A flood of submissions is limited before any body is read; the CSRF token is in the body.
		const limit = routeRateLimit(definition, context, isMutation(request))
		if (limit) await enforceRouteRateLimit(limit, context, sessions)
		parsed = await readForm(request, encoding, maxBytes, fileRules ? new Set(Object.keys(fileRules)) : options.files === true, maxIndex, maxFields)
		echo = parsed.fields
		// Read after `return`, so the error goes back to the page of the form.
		if (parsed.rejectedFile) throw new ApiError('FILES_NOT_ALLOWED', 400)
		const authorized = await guard<S, AuthorizedSubject<A>>(definition, context, sessions, undefined, parsed.csrf, true)
		const params = definition.params ? await validate(definition.params, rawParams, 'params') : undefined
		const query = definition.query ? await validate(definition.query, queryObject(url), 'query') : undefined
		// The files of `form.files` are checked by their bytes before the schema, which then gets them as `UploadedFile`.
		const fileIssues = fileRules ? await checkFormFiles(parsed.fields, fileRules) : []
		let body: unknown
		if (definition.body) {
			const checked = await validateForm(definition.body, parsed.fields)
			// Also for a later failure, such as a `409` of the handler.
			echo = checked.echo
			if ('issues' in checked) {
				const filePaths = new Set(fileIssues.map((issue) => issue.path))
				throw new InvalidInputError('INVALID_BODY', [...fileIssues, ...checked.issues.filter((issue) => !filePaths.has(issue.path))].slice(0, maxPublicIssues))
			}
			body = checked.value
		}
		if (fileIssues.length) throw new InvalidInputError('INVALID_BODY', fileIssues.slice(0, maxPublicIssues))
		const locals = definition.locals ? await definition.locals(authorized) : undefined
		recordInvalidates(definition, context, 'defineApiRoute')
		const result: unknown = await definition.handler({ params: params as OptionalOutput<P>, query: query as OptionalOutput<Q>, body: body as OptionalOutput<B>, context: authorized, locals: locals as L })
		let output: unknown
		if (definition.contentType === 'response') {
			if (!(result instanceof Response)) throw new ApiError('INVALID_RESPONSE', 500)
			// Without `redirect`, the handler's own response is the answer.
			if (!options.redirect) return finish(result, context)
			output = result
		} else if (status === 204) {
			if (result !== undefined) throw new ApiError('INVALID_RESPONSE', 500)
		} else {
			if (!definition.response) throw new ApiError('MISSING_RESPONSE_SCHEMA', 500)
			output = await validate(definition.response, result, 'response')
		}
		const location = options.redirect ? sameOriginPath(await options.redirect(output, context), url.origin) : formReturnPath(parsed.returnTo, request)
		return finish(seeOther(location, formFlashCookie(request, { action: url.pathname, ok: true }, location)), context)
	} catch (error) {
		reportServerError(error, context.requestId, onError, context.request.signal)
		const known = normalizeServerError(error)
		if (known.code === 'INVALID_ORIGIN' || known.code === 'INVALID_CSRF') return finish(errorResponse(error, context.requestId), context)
		const location = formReturnPath(parsed?.returnTo ?? (error instanceof InvalidFormError ? error.returnTo : undefined), request)
		const issues = sentIssues(known)
		const flash = {
			action: url.pathname,
			ok: false,
			code: known.code,
			status: known.status,
			requestId: context.requestId,
			...(issues ? { issues } : {}),
			// Only the fields the route lists in `form.echo` travel back; by default, none.
			...(echo && echoNames.length ? echoForm(echo, echoNames) : {}),
		}
		return finish(seeOther(location, formFlashCookie(request, flash, location)), context)
	}
}
