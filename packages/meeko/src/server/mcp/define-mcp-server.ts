import type { ApiRouteDefinition, ApiSuccessStatus, ProtocolRoute } from '../api/contracts'
import type { AuthorizedSubject, AuthorizeResult } from '../contract-runtime'
import type { RateLimitOptions } from '../runtime/rate-limit'
import type { RequestContext } from '../runtime/request-context'
import type { OptionalOutput, Output, Schema } from '../schema'
import type { McpContent, McpMeta } from './content'
import type { McpPrompt, PreparedPrompt } from './prompts'
import type { JsonObject, McpRequest, RequestId } from './protocol'
import type { McpResource, PreparedResource } from './resources'

import { protocolRoute } from '../api/contracts'
import { defaultMaxBodyBytes, RateLimitedError, readJson, validate } from '../contract-runtime'
import { ApiError, normalizeServerError, publicIssues, sentDetails, sentIssues } from '../errors'
import { responseStateOf } from '../runtime/request-context'
import { getPrompt, preparePrompt } from './prompts'
import { isObject, legacyVersions, McpProtocolError, readMessage, rpcErrorResponse, rpcErrors, rpcResponse, serverInfoKey, supportedVersions } from './protocol'
import { prepareResources, readResource } from './resources'

const itemName = /^[\w.-]{1,128}$/
/** How long a client may keep the tool list: a deploy may change it, and each call is checked again. */
const listTtlMs = 60_000
const defaultRateLimit = { limit: 120, window: '1m' } as const
const emptyInputSchema: JsonObject = { type: 'object', additionalProperties: false }

/**
 * Resultado de una herramienta MCP con varios contenidos, o con un error que el modelo debe leer.
 *
 * @since 2.0.0
 * @example
 * ```ts
 * import type { McpToolResult } from "@meekojs/meeko/server";
 *
 * const result: McpToolResult = { content: [{ type: "text", text: "No hay pedidos en esa fecha." }], isError: true };
 * ```
 */
export interface McpToolResult {
	/** Contenidos, en orden. */
	readonly content: readonly McpContent[]
	/** `true` si la herramienta falló de un modo que el modelo puede corregir. */
	readonly isError?: boolean
	/**
	 * Datos para el cliente o para la vista de una MCP App: un objeto, no una lista, que
	 * los clientes anteriores a la revisión `2026-07-28` no admiten. Con `output` en la herramienta, lo escribe Meeko.
	 * @since 2.18.0
	 */
	readonly structuredContent?: object
	/**
	 * `_meta` del resultado, que no es para el modelo.
	 * @since 2.18.0
	 */
	readonly meta?: McpMeta
}

/**
 * Resultado de una herramienta MCP con un solo texto, como {@link McpToolResult} sin escribir `content`.
 *
 * @since 2.18.0
 * @example
 * ```ts
 * import type { McpToolTextResult } from "@meekojs/meeko/server";
 *
 * const result: McpToolTextResult = { text: "3 pedidos pendientes", structuredContent: { pending: 3 } };
 * ```
 */
export interface McpToolTextResult extends Omit<McpToolResult, 'content'> {
	/** Lo que lee el modelo, y lo único que enseña un cliente sin MCP Apps. */
	readonly text: string
}

/**
 * Pistas sobre lo que hace una herramienta MCP, que el cliente enseña o usa para pedir confirmación.
 * Describen, no protegen: el permiso se comprueba en `authorize`.
 *
 * @since 2.0.0
 * @example
 * ```ts
 * import type { McpToolAnnotations } from "@meekojs/meeko/server";
 *
 * const readOnly: McpToolAnnotations = { readOnlyHint: true, openWorldHint: false };
 * ```
 */
export interface McpToolAnnotations {
	/** No cambia nada. */
	readonly readOnlyHint?: boolean
	/** Puede borrar o sobrescribir datos. */
	readonly destructiveHint?: boolean
	/** Repetir la llamada con los mismos argumentos no cambia nada más. */
	readonly idempotentHint?: boolean
	/** Interactúa con sistemas de fuera, como la web. */
	readonly openWorldHint?: boolean
}

/**
 * Lo que recibe el `handler` de {@link defineMcpTool}.
 *
 * @typeParam Input Entrada validada.
 * @typeParam Subject Sujeto que devolvió `authorize` del servidor.
 * @typeParam S Tipo de los servicios.
 * @since 2.0.0
 * @example
 * ```ts
 * import type { McpToolArguments } from "@meekojs/meeko/server";
 *
 * const whoami = ({ subject }: McpToolArguments<undefined, { client: string }>): string => subject.client;
 * ```
 */
export interface McpToolArguments<Input = unknown, Subject = unknown, S = unknown> {
	/** Los argumentos, ya validados con `input`; `undefined` sin él. */
	readonly input: Input
	/** Quién llama: el `subject` que devolvió `authorize` del servidor. */
	readonly subject: Subject
	/** Contexto de la petición, con `services` y `signal`, que se aborta si el cliente se va. */
	readonly context: RequestContext<S>
}

/**
 * Lo que declara {@link defineMcpTool}.
 *
 * @typeParam I Schema de los argumentos.
 * @typeParam O Schema del resultado.
 * @typeParam Subject Sujeto que devuelve `authorize` del servidor.
 * @typeParam S Tipo de los servicios.
 * @since 2.0.0
 * @example
 * ```ts
 * import type { McpToolDefinition } from "@meekojs/meeko/server";
 *
 * const ping: McpToolDefinition<undefined, undefined> = { description: "Comprueba que el servidor responde.", handler: () => "pong" };
 * ```
 */
export interface McpToolDefinition<I extends Schema | undefined = undefined, O extends Schema | undefined = undefined, Subject = unknown, S = unknown> {
	/** Nombre para las personas. */
	readonly title?: string
	/** Qué hace y cuándo usarla: es lo que lee el modelo para elegirla. */
	readonly description: string
	/** Standard Schema de los argumentos, un objeto. Sin él, la herramienta no los admite. */
	readonly input?: I
	/** Standard Schema del resultado. Con él, el handler devuelve datos, que llegan como `structuredContent` y como texto JSON. */
	readonly output?: O
	/** Pistas para el cliente. */
	readonly annotations?: McpToolAnnotations
	/**
	 * `_meta` de la herramienta. Con `ui.resourceUri`, el cliente enseña su resultado en esa vista de
	 * MCP Apps, que tiene que estar en `resources` del servidor con el mismo `authorize` que la
	 * herramienta: quien no pueda leerla no ve el resultado en ella. `ui.visibility` lo aplica el
	 * cliente: no es un permiso.
	 * @since 2.18.0
	 */
	readonly meta?: McpMeta
	/**
	 * Decide si quien llama puede usar la herramienta. Con `false` no aparece en `tools/list` y
	 * llamarla responde lo mismo que una que no existe; también si lanza un `ApiError` `4xx`, salvo un
	 * `429`, que llega al cliente. Anota el tipo de `subject` para que
	 * TypeScript lo lleve al handler: `authorize: (subject: StoredApiKeySubject) => …`.
	 */
	readonly authorize?: (subject: Subject, context: RequestContext<S>) => boolean | Promise<boolean>
	/**
	 * Ejecuta la herramienta. Sin `output` devuelve un texto, un {@link McpToolTextResult} o un {@link McpToolResult}. Un `ApiError`
	 * `4xx` llega al modelo como un resultado con error (su código, sus `issues` y sus `details`, nunca
	 * su mensaje interno); cualquier otro error se informa a `onError` y el cliente sólo recibe
	 * `Internal error`.
	 */
	readonly handler: (args: McpToolArguments<OptionalOutput<I>, Subject, S>) => McpHandlerResult<O> | Promise<McpHandlerResult<O>>
}

type McpHandlerResult<O extends Schema | undefined> = O extends Schema ? Output<O> : string | McpToolResult | McpToolTextResult

/**
 * Herramienta creada con {@link defineMcpTool}, para la lista `tools` de {@link defineMcpServer}.
 *
 * @typeParam Subject Sujeto que necesita la herramienta.
 * @since 2.0.0
 * @example
 * ```ts
 * import { defineMcpTool } from "@meekojs/meeko/server";
 * import type { McpTool } from "@meekojs/meeko/server";
 *
 * export const tools: Record<string, McpTool> = {
 *   ping: defineMcpTool({ description: "Comprueba que el servidor responde.", handler: () => "pong" }),
 * };
 * ```
 */
export interface McpTool<in Subject = unknown> {
	/** Nombre para las personas. */
	readonly title?: string
	/** Lo que lee el modelo. */
	readonly description: string
	/** Schema de los argumentos. */
	readonly input?: Schema | undefined
	/** Schema del resultado. */
	readonly output?: Schema | undefined
	/** Pistas para el cliente. */
	readonly annotations?: McpToolAnnotations
	/**
	 * `_meta` de la herramienta. Con `ui.resourceUri`, el cliente enseña su resultado en esa vista de
	 * MCP Apps, que tiene que estar en `resources` del servidor con el mismo `authorize` que la
	 * herramienta: quien no pueda leerla no ve el resultado en ella. `ui.visibility` lo aplica el
	 * cliente: no es un permiso.
	 * @since 2.18.0
	 */
	readonly meta?: McpMeta
	/** Si quien llama puede verla y usarla. */
	readonly authorize?: ((subject: Subject, context: RequestContext) => boolean | Promise<boolean>) | undefined
	/** La implementación, con la entrada ya validada. */
	readonly handler: (args: { readonly input: never; readonly subject: Subject; readonly context: RequestContext }) => unknown
}

/**
 * Declara una herramienta de un servidor MCP con sus tipos inferidos de los schemas.
 *
 * @param definition Descripción, schemas, permiso y handler.
 * @returns La herramienta, para `tools` de {@link defineMcpServer}.
 * @since 2.0.0
 * @example
 * ```ts
 * import { ApiError, defineMcpTool, type StoredApiKeySubject } from "@meekojs/meeko/server";
 * import * as v from "valibot";
 *
 * export const cancelOrder = defineMcpTool({
 *   description: "Cancela un pedido que todavía no se envió.",
 *   input: v.object({ id: v.pipe(v.string(), v.uuid()) }),
 *   annotations: { destructiveHint: true },
 *   authorize: (subject: StoredApiKeySubject) => subject.permissions.includes("orders:write"),
 *   handler: async ({ input, subject }) => {
 *     const order = await cancel(input.id, subject.client);
 *     if (!order) throw new ApiError("ORDER_NOT_FOUND", 404);
 *     return `Pedido ${order.id} cancelado.`;
 *   },
 * });
 * ```
 */
export function defineMcpTool<I extends Schema | undefined = undefined, O extends Schema | undefined = undefined, Subject = unknown, S = unknown>(definition: McpToolDefinition<I, O, Subject, S>): McpTool<Subject> {
	return definition as unknown as McpTool<Subject>
}

/**
 * Icono de un servidor MCP.
 *
 * @since 2.0.0
 * @example
 * ```ts
 * import type { McpIcon } from "@meekojs/meeko/server";
 *
 * const icon: McpIcon = { src: "https://example.com/logo.png", mimeType: "image/png", sizes: ["96x96"] };
 * ```
 */
export interface McpIcon {
	/** URL `https:` o `data:`. */
	readonly src: string
	/** Tipo MIME. */
	readonly mimeType?: string
	/** Tamaños, como `["48x48"]`. */
	readonly sizes?: readonly string[]
}

/**
 * Opciones de {@link defineMcpServer}.
 *
 * @typeParam S Tipo de los servicios.
 * @typeParam A Lo que devuelve `authorize`.
 * @since 2.0.0
 * @example
 * ```ts
 * import { apiKeyAuth, defineMcpTool, type McpServerOptions } from "@meekojs/meeko/server";
 *
 * const options: McpServerOptions = {
 *   name: "tienda",
 *   version: "1.0.0",
 *   authorize: apiKeyAuth(keys),
 *   tools: { ping: defineMcpTool({ description: "Comprueba que el servidor responde.", handler: () => "pong" }) },
 * };
 * ```
 */
export interface McpServerOptions<S = unknown, A extends AuthorizeResult = AuthorizeResult> {
	/** Nombre del servidor para los clientes, como `tienda`. */
	readonly name: string
	/** Versión del servidor. */
	readonly version: string
	/** Nombre para las personas. */
	readonly title?: string
	/** Cómo usar el servidor, para el modelo. */
	readonly instructions?: string
	/** Iconos del servidor. */
	readonly icons?: readonly McpIcon[]
	/**
	 * Quién puede usar el servidor: obligatorio, para que uno abierto sea una decisión escrita
	 * (`authorize: () => true`). Es como el de `defineApiRoute`: {@link apiKeyAuth} para claves de
	 * API u {@link mcpOAuth} para tokens OAuth 2.1. Se ejecuta en cada petición, antes de leer el cuerpo.
	 */
	readonly authorize: (context: RequestContext<S>) => A | Promise<A>
	/** Herramientas por nombre, de 1 a 128 letras, números, `_`, `-` o `.`. */
	readonly tools: Readonly<Record<string, McpTool<AuthorizedSubject<A>>>>
	/**
	 * Recursos que el cliente lee por su URI; la clave es sólo para ti.
	 * @since 2.18.0
	 */
	readonly resources?: Readonly<Record<string, McpResource<AuthorizedSubject<A>>>>
	/**
	 * Prompts por nombre, con las mismas letras que una herramienta.
	 * @since 2.18.0
	 */
	readonly prompts?: Readonly<Record<string, McpPrompt<AuthorizedSubject<A>>>>
	/**
	 * Convierte un schema en JSON Schema, como el `toJsonSchema` de `generateOpenApi`: el conversor de
	 * `@valibot/to-json-schema`, por ejemplo. Obligatorio si alguna herramienta declara `input` u
	 * `output`, o un prompt, `args`. Usa el dialecto 2020-12, el único que todo cliente MCP admite. `direction` dice si se
	 * describe lo que el schema acepta o lo que produce.
	 */
	readonly toJsonSchema?: (schema: Schema, direction: 'input' | 'output') => unknown
	/**
	 * Límite de peticiones, como el de `defineApiRoute`; por defecto, 120 por minuto y dirección. Se
	 * cuenta antes de `authorize`.
	 */
	readonly rateLimit?: RateLimitOptions<S>
	/** Tamaño máximo del cuerpo en bytes; por defecto, 1 MiB. */
	readonly maxBytes?: number
	/**
	 * Orígenes cuyas páginas pueden llamar al servidor. Un cliente MCP no es un navegador y no envía
	 * `Origin`: por defecto, toda petición que lo trae responde `403 INVALID_ORIGIN`. No añade CORS.
	 */
	readonly allowedOrigins?: readonly string[]
}

interface PreparedTool {
	readonly item: McpTool<never>
	readonly description: JsonObject
}

/** The JSON Schema of a field of `item`, which the errors name as `tool ping`. */
function jsonSchemaOf(convert: McpServerOptions['toJsonSchema'], schema: Schema | undefined, field: 'args' | 'input' | 'output', item: string): JsonObject | undefined {
	if (!schema) return undefined
	if (!convert) throw new TypeError(`defineMcpServer: ${item} declares ${field}, so toJsonSchema is required`)
	const direction = field === 'output' ? 'output' : 'input'
	const converted = convert(schema, direction)
	if (!isObject(converted) || (direction === 'input' && converted.type !== 'object')) throw new TypeError(`defineMcpServer: the ${field} schema of ${item} must convert to ${direction === 'input' ? 'an object schema' : 'a JSON Schema object'}`)
	// Meeko would have to check those headers against the arguments of each call.
	if (JSON.stringify(converted).includes('"x-mcp-header":')) throw new TypeError(`defineMcpServer: ${item} uses x-mcp-header, which is not supported`)
	return converted
}

function assertName(kind: 'tool' | 'prompt', name: string): void {
	if (!itemName.test(name)) throw new TypeError(`defineMcpServer: invalid ${kind} name ${JSON.stringify(name)}; use letters, digits, "_", "-" and "."`)
}

function prepareTools(options: McpServerOptions<never, never>, resources: ReadonlyMap<string, PreparedResource>): ReadonlyMap<string, PreparedTool> {
	const tools = new Map<string, PreparedTool>()
	for (const [name, tool] of Object.entries(options.tools as Readonly<Record<string, McpTool<never>>>)) {
		assertName('tool', name)
		if (typeof tool.description !== 'string' || typeof tool.handler !== 'function') throw new TypeError(`defineMcpServer: tool ${name} needs a description and a handler`)
		const view = isObject(tool.meta?.ui) ? tool.meta.ui.resourceUri : undefined
		if (typeof view === 'string' && !resources.has(view)) throw new TypeError(`defineMcpServer: tool ${name} shows ${view}, which is not in resources`)
		const outputSchema = jsonSchemaOf(options.toJsonSchema, tool.output, 'output', `tool ${name}`)
		tools.set(name, {
			item: tool,
			description: {
				name,
				...(tool.title === undefined ? {} : { title: tool.title }),
				description: tool.description,
				inputSchema: jsonSchemaOf(options.toJsonSchema, tool.input, 'input', `tool ${name}`) ?? emptyInputSchema,
				...(outputSchema ? { outputSchema } : {}),
				...(tool.annotations ? { annotations: tool.annotations } : {}),
				...(tool.meta ? { _meta: tool.meta } : {}),
			},
		})
	}
	return tools
}

function preparePrompts(options: McpServerOptions<never, never>): ReadonlyMap<string, PreparedPrompt> {
	const prompts = new Map<string, PreparedPrompt>()
	for (const [name, prompt] of Object.entries((options.prompts ?? {}) as Readonly<Record<string, McpPrompt<never>>>)) {
		assertName('prompt', name)
		prompts.set(name, preparePrompt(name, prompt, jsonSchemaOf(options.toJsonSchema, prompt.args, 'args', `prompt ${name}`)))
	}
	return prompts
}

const textResult = (text: string, isError = false): JsonObject => ({ content: [{ type: 'text', text }], ...(isError ? { isError } : {}) })

/** A failure the model can act on: the public part of an `ApiError` 4xx. */
function toolFailure(error: ApiError): JsonObject {
	const details = sentDetails(error)
	const lines = [error.code, ...(sentIssues(error) ?? []).map((issue) => (issue.path ? `${issue.path}: ${issue.message}` : issue.message)), ...(details ? [JSON.stringify(details)] : [])]
	return textResult(lines.join('\n'), true)
}

/** Validates the arguments, runs the tool and shapes its result. An error that is not public propagates. */
async function callTool({ item: tool }: PreparedTool, args: JsonObject, subject: never, context: RequestContext, modern: boolean): Promise<JsonObject> {
	let input: unknown
	if (tool.input) {
		const checked = await tool.input['~standard'].validate(args)
		if ('issues' in checked && checked.issues) return toolFailure(new ApiError('INVALID_INPUT', 400, { issues: publicIssues(checked.issues) }))
		input = (checked as { value: unknown }).value
	} else if (Object.keys(args).length) return textResult('INVALID_INPUT\nThis tool takes no arguments', true)
	let result: unknown
	try {
		result = await tool.handler({ input: input as never, subject, context })
	} catch (error) {
		const known = normalizeServerError(error)
		if (known.status >= 500) throw error
		return toolFailure(known)
	}
	if (tool.output) {
		const value = await validate(tool.output, result, 'output')
		const text = JSON.stringify(value)
		if (typeof text !== 'string') throw new ApiError('INVALID_OUTPUT', 500)
		// Before 2026-07-28, structured content is always an object.
		return { ...textResult(text), ...(modern || isObject(value) ? { structuredContent: value } : {}) }
	}
	if (typeof result === 'string') return textResult(result)
	if (!isObject(result)) throw new ApiError('INVALID_OUTPUT', 500)
	const content = !Array.isArray(result.content) && typeof result.text === 'string' ? [{ type: 'text', text: result.text }] : result.content
	if (!Array.isArray(content)) throw new ApiError('INVALID_OUTPUT', 500)
	const { structuredContent, meta } = result
	return {
		content,
		...(structuredContent !== undefined && (modern || isObject(structuredContent)) ? { structuredContent } : {}),
		...(result.isError === true ? { isError: true } : {}),
		...(isObject(meta) ? { _meta: meta } : {}),
	}
}

/** A tool, a resource or a prompt with its entry of the list. */
type PreparedItem = PreparedTool | PreparedResource | PreparedPrompt

/**
 * Whether the caller may see and use the item. A refusal thrown by `authorize` is a `false`: its
 * status would tell that the item exists. Only a 429 reaches the client, which has to wait.
 */
async function allowed({ item }: PreparedItem, subject: never, context: RequestContext): Promise<boolean> {
	if (!item.authorize) return true
	try {
		return (await item.authorize(subject, context)) === true
	} catch (error) {
		const { status } = normalizeServerError(error)
		if (status >= 500 || status === 429) throw error
		return false
	}
}

/** Runs a read or a prompt; the public part of an `ApiError` 4xx is its JSON-RPC error. */
async function publicFailure<T>(id: RequestId, notFound: number, run: Promise<T>): Promise<T> {
	try {
		return await run
	} catch (error) {
		const known = normalizeServerError(error)
		if (known.status >= 500) throw error
		const [issues, details] = [sentIssues(known), sentDetails(known)]
		throw new McpProtocolError(200, known.status === 404 ? notFound : rpcErrors.invalidParams, known.code, id, issues || details ? { ...(issues ? { issues } : {}), ...(details ? { details } : {}) } : undefined)
	}
}

/** The request being served, so an error that leaves the handler answers with its id. */
const requestIds = new WeakMap<object, RequestId>()

/** An error of the guards or of a tool, as JSON-RPC: the client reads no other format. */
function answerError(error: unknown, context: RequestContext): Response {
	const known = normalizeServerError(error)
	const headers: Record<string, string> = {}
	if (known instanceof RateLimitedError) headers['retry-after'] = String(known.retryAfter)
	// RFC 9110: a 401 names its scheme. mcpOAuth() already said where to get a token.
	if (known.status === 401 && !context.responseHeaders.has('www-authenticate')) headers['www-authenticate'] = 'Bearer'
	const code = known.status >= 500 ? rpcErrors.internal : known.code === 'INVALID_JSON' ? rpcErrors.parse : known.status
	return rpcErrorResponse(new McpProtocolError(known.status, code, known.status >= 500 ? 'Internal error' : known.code, requestIds.get(context), { requestId: context.requestId }), headers)
}

/**
 * Declara un servidor MCP (Model Context Protocol) como export por defecto de un handler `POST`,
 * normalmente `server/api/mcp.post.ts`, sin dependencias: los clientes lo usan en
 * `https://tu-dominio/api/mcp`. Habla Streamable HTTP sin sesiones en la revisión `2026-07-28` y, para
 * los clientes que aún abren con `initialize`, en `2025-11-25` y `2025-06-18`. Ofrece herramientas y,
 * desde `2.18`, recursos y prompts, también las vistas de MCP Apps; no plantillas de recursos,
 * suscripciones ni otros avisos del servidor al cliente.
 *
 * Pasa por las guardas de cualquier ruta de API: `authorize` es obligatorio y se comprueba en cada
 * petición, hay límite de peticiones y de tamaño, y una petición con `Origin` (una página web) se
 * rechaza. No aparece en el documento de `generateOpenApi`.
 *
 * @param options Identidad, autorización, herramientas, recursos y prompts.
 * @returns La ruta de API.
 * @throws {TypeError} Si falta `authorize`, un nombre o un URI no es válido, una herramienta muestra una
 * vista que no está en `resources` o un schema no se puede convertir.
 * @since 2.0.0
 * @example
 * ```ts
 * // server/api/mcp.post.ts
 * import { toJsonSchema } from "@valibot/to-json-schema";
 * import { apiKeyAuth, defineMcpServer, defineMcpTool } from "@meekojs/meeko/server";
 * import { orderFilter } from "#shared/schemas/orders";
 * import { keys } from "../utils/api-keys";
 *
 * export default defineMcpServer({
 *   name: "tienda",
 *   version: "1.0.0",
 *   authorize: apiKeyAuth(keys, { permissions: ["mcp"] }),
 *   toJsonSchema: (schema) => toJsonSchema(schema as never, { target: "draft-2020-12" }),
 *   tools: {
 *     list_orders: defineMcpTool({
 *       description: "Pedidos, del más reciente al más antiguo.",
 *       input: orderFilter,
 *       annotations: { readOnlyHint: true },
 *       handler: async ({ input, context }) => JSON.stringify(await context.services.orders.list(input)),
 *     }),
 *   },
 * });
 * ```
 * @see https://modelcontextprotocol.io/specification/2026-07-28
 */
export function defineMcpServer<S = unknown, A extends AuthorizeResult = AuthorizeResult>(options: McpServerOptions<S, A>): ApiRouteDefinition<undefined, undefined, undefined, undefined, S, undefined, ApiSuccessStatus, A> {
	if (typeof options.authorize !== 'function') throw new TypeError('defineMcpServer requires authorize: use apiKeyAuth(...), mcpOAuth(...) or, for a public server, () => true')
	const maxBytes = options.maxBytes ?? defaultMaxBodyBytes
	if (!Number.isSafeInteger(maxBytes) || maxBytes < 1) throw new TypeError('defineMcpServer: maxBytes must be a positive integer')
	const allowedOrigins = new Set(options.allowedOrigins)
	const erased = options as unknown as McpServerOptions<never, never>
	const resources = prepareResources(erased.resources)
	const tools = prepareTools(erased, resources)
	const prompts = preparePrompts(erased)
	const serverInfo = {
		name: options.name,
		version: options.version,
		...(options.title === undefined ? {} : { title: options.title }),
		...(options.icons ? { icons: options.icons } : {}),
	}
	const instructions = options.instructions === undefined ? {} : { instructions: options.instructions }
	const capabilities = { tools: {}, ...(resources.size ? { resources: {} } : {}), ...(prompts.size ? { prompts: {} } : {}) }
	/** The result of a request; the methods this server lacks throw. */
	const answer = async (request: McpRequest, subject: never, context: RequestContext): Promise<JsonObject> => {
		const { method, modern, params } = request
		// Results depend on who asks, so no shared cache may keep them.
		const cacheable = modern ? { ttlMs: listTtlMs, cacheScope: 'private' } : {}
		/** The entries that the caller may use. */
		const list = async (items: ReadonlyMap<string, PreparedItem>): Promise<JsonObject[]> => {
			if (params.cursor !== undefined) throw new McpProtocolError(200, rpcErrors.invalidParams, 'Invalid cursor', request.id)
			const entries = [...items.values()]
			// They run at once, so what a hidden item wrote cannot be told apart: the list keeps no header or cookie of any.
			const undo = responseStateOf(context)?.checkpoint()
			try {
				const visible = await Promise.all(entries.map((entry) => allowed(entry, subject, context)))
				return entries.filter((_, index) => visible[index]).map(({ description }) => description)
			} finally {
				undo?.()
			}
		}
		/** The item to use, checked again; one that the caller may not use answers as one that does not exist. */
		const find = async <Item extends PreparedItem>(items: ReadonlyMap<string, Item>, key: unknown, missing: McpProtocolError): Promise<Item> => {
			const found = typeof key === 'string' ? items.get(key) : undefined
			if (!found) throw missing
			// A header such as `www-authenticate` from its `authorize` would tell that it exists.
			const undo = responseStateOf(context)?.checkpoint()
			if (await allowed(found, subject, context)) return found
			undo?.()
			throw missing
		}
		if (method === 'tools/call') {
			const found = await find(tools, params.name, new McpProtocolError(200, rpcErrors.invalidParams, 'Unknown tool', request.id))
			if (params.arguments !== undefined && !isObject(params.arguments)) throw new McpProtocolError(200, rpcErrors.invalidParams, 'arguments must be an object', request.id)
			return callTool(found, params.arguments ?? {}, subject, context, modern)
		}
		if (method === 'tools/list') return { tools: (await list(tools)).map((description) => (modern ? description : legacyDescription(description))), ...cacheable }
		if (resources.size && method === 'resources/list') return { resources: await list(resources), ...cacheable }
		// Meeko has no templates, but a client may ask for them when it sees the capability.
		if (resources.size && method === 'resources/templates/list') return { resourceTemplates: await list(new Map()), ...cacheable }
		if (resources.size && method === 'resources/read') {
			// Until 2025-11-25 a missing resource had its own code.
			const notFound = modern ? rpcErrors.invalidParams : rpcErrors.legacyResourceNotFound
			const found = await find(resources, params.uri, new McpProtocolError(200, notFound, 'Resource not found', request.id))
			// Not kept by default: `read` may give something else a moment later.
			return { contents: [await publicFailure(request.id, notFound, readResource(found, subject, context))], ...(modern ? { ttlMs: 0, cacheScope: 'private' } : {}) }
		}
		if (prompts.size && method === 'prompts/list') return { prompts: await list(prompts), ...cacheable }
		if (prompts.size && method === 'prompts/get') {
			const found = await find(prompts, params.name, new McpProtocolError(200, rpcErrors.invalidParams, 'Unknown prompt', request.id))
			return publicFailure(request.id, rpcErrors.invalidParams, getPrompt(found, params.arguments, subject, context))
		}
		if (modern && method === 'server/discover') return { supportedVersions, capabilities, ...instructions, ...cacheable }
		if (!modern && method === 'ping') return {}
		if (!modern && method === 'initialize') {
			if (typeof params.protocolVersion !== 'string') throw new McpProtocolError(400, rpcErrors.invalidParams, 'protocolVersion is required', request.id)
			const protocolVersion = legacyVersions.includes(params.protocolVersion) ? params.protocolVersion : legacyVersions[0]
			return { protocolVersion, capabilities, serverInfo, ...instructions }
		}
		throw new McpProtocolError(modern ? 404 : 200, rpcErrors.methodNotFound, 'Method not found', request.id)
	}

	const definition: ApiRouteDefinition<undefined, undefined, undefined, undefined, S, undefined, ApiSuccessStatus, A> & ProtocolRoute = {
		// No browser sends these requests: an Origin is refused below instead of demanded.
		origin: 'none',
		contentType: 'response',
		rateLimit: options.rateLimit ?? defaultRateLimit,
		authorize: async (context) => {
			const origin = context.request.headers.get('origin')
			if (origin !== null && !allowedOrigins.has(origin)) throw new ApiError('INVALID_ORIGIN', 403)
			return options.authorize(context)
		},
		handler: async ({ context }) => {
			const message = await readJson(context.request, maxBytes)
			try {
				const request = readMessage(message, context.request.headers)
				// Nothing to do for a notification, such as the `notifications/initialized` of a legacy client.
				if (!request) return new Response(null, { status: 202 })
				requestIds.set(context, request.id)
				const { subject } = (context as unknown as { readonly auth: { readonly subject: never } }).auth
				const result = await answer(request, subject, context as RequestContext)
				return rpcResponse(200, { id: request.id, result: request.modern ? { resultType: 'complete', ...result, _meta: { ...(result._meta as JsonObject | undefined), [serverInfoKey]: serverInfo } } : result })
			} catch (error) {
				// A mistake of the client is an answer, not a failure of the server for `onError`.
				if (error instanceof McpProtocolError) return rpcErrorResponse(error)
				throw error
			}
		},
		[protocolRoute]: answerError,
	}
	return definition
}

/** Before 2026-07-28, an output schema always describes an object. */
function legacyDescription(description: JsonObject): JsonObject {
	const { outputSchema, ...rest } = description
	return isObject(outputSchema) && outputSchema.type === 'object' ? description : rest
}
