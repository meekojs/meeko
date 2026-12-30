import type { RequestContext } from '../runtime/request-context'
import type { OptionalOutput, Schema } from '../schema'
import type { McpContent, McpMeta } from './content'
import type { JsonObject } from './protocol'

import { ApiError, publicIssues } from '../errors'
import { isObject } from './protocol'

/**
 * Mensaje de un prompt MCP.
 *
 * @since 2.18.0
 * @example
 * ```ts
 * import type { McpPromptMessage } from "@meekojs/meeko/server";
 *
 * const message: McpPromptMessage = { role: "user", content: { type: "text", text: "Resume los pedidos de hoy." } };
 * ```
 */
export interface McpPromptMessage {
	/** Quién habla. */
	readonly role: 'user' | 'assistant'
	/** Qué dice. */
	readonly content: McpContent
}

/**
 * Lo que declara {@link defineMcpPrompt}.
 *
 * @typeParam I Schema de los argumentos.
 * @typeParam Subject Sujeto que devuelve `authorize` del servidor.
 * @typeParam S Tipo de los servicios.
 * @since 2.18.0
 * @example
 * ```ts
 * import type { McpPromptDefinition } from "@meekojs/meeko/server";
 *
 * const today: McpPromptDefinition = {
 *   description: "Resume el día",
 *   handler: () => [{ role: "user", content: { type: "text", text: "Resume los pedidos de hoy." } }],
 * };
 * ```
 */
export interface McpPromptDefinition<I extends Schema | undefined = undefined, Subject = unknown, S = unknown> {
	/** Nombre para las personas. */
	readonly title?: string
	/** Para qué sirve. */
	readonly description?: string
	/**
	 * Standard Schema de los argumentos: un objeto con campos de texto, porque MCP sólo envía textos
	 * (convierte un número con una transformación). Sin él, el prompt no los admite.
	 */
	readonly args?: I
	/** `_meta` del prompt en `prompts/list`. */
	readonly meta?: McpMeta
	/**
	 * Decide si quien llama puede usar el prompt. Con `false` no aparece en `prompts/list` y pedirlo
	 * responde lo mismo que uno que no existe; también si lanza un `ApiError` `4xx`, salvo un `429`, que
	 * llega al cliente. Se comprueba también en cada petición.
	 */
	readonly authorize?: (subject: Subject, context: RequestContext<S>) => boolean | Promise<boolean>
	/**
	 * Escribe los mensajes. El código de un `ApiError` `4xx` llega al cliente; cualquier otro error se
	 * informa a `onError` y el cliente sólo recibe `Internal error`.
	 */
	readonly handler: (input: { readonly args: OptionalOutput<I>; readonly subject: Subject; readonly context: RequestContext<S> }) => readonly McpPromptMessage[] | Promise<readonly McpPromptMessage[]>
}

/**
 * Prompt creado con {@link defineMcpPrompt}, para `prompts` de `defineMcpServer`.
 *
 * @typeParam Subject Sujeto que necesita el prompt.
 * @since 2.18.0
 * @example
 * ```ts
 * import { defineMcpPrompt } from "@meekojs/meeko/server";
 * import type { McpPrompt } from "@meekojs/meeko/server";
 *
 * export const prompts: Record<string, McpPrompt> = {
 *   today: defineMcpPrompt({ handler: () => [{ role: "user", content: { type: "text", text: "Resume los pedidos de hoy." } }] }),
 * };
 * ```
 */
export interface McpPrompt<in Subject = unknown> {
	/** Nombre para las personas. */
	readonly title?: string
	/** Para qué sirve. */
	readonly description?: string
	/** Schema de los argumentos. */
	readonly args?: Schema | undefined
	/** `_meta` del prompt. */
	readonly meta?: McpMeta
	/** Si quien llama puede verlo y usarlo. */
	readonly authorize?: ((subject: Subject, context: RequestContext) => boolean | Promise<boolean>) | undefined
	/** La implementación, con los argumentos ya validados. */
	readonly handler: (input: { readonly args: never; readonly subject: Subject; readonly context: RequestContext }) => unknown
}

/**
 * Declara un prompt de un servidor MCP: una plantilla de mensajes que la persona elige en su cliente.
 * Los argumentos se validan en el servidor antes del `handler`.
 *
 * @param definition Descripción, argumentos, permiso y handler.
 * @returns El prompt, para `prompts` de `defineMcpServer`.
 * @since 2.18.0
 * @example
 * ```ts
 * import { defineMcpPrompt } from "@meekojs/meeko/server";
 * import * as v from "valibot";
 *
 * export const onboarding = defineMcpPrompt({
 *   description: "Guía de inicio",
 *   args: v.object({ plan: v.optional(v.picklist(["free", "pro"])) }),
 *   handler: ({ args }) => [{ role: "user", content: { type: "text", text: `Explícame cómo empezar con el plan ${args.plan ?? "free"}.` } }],
 * });
 * ```
 */
export function defineMcpPrompt<I extends Schema | undefined = undefined, Subject = unknown, S = unknown>(definition: McpPromptDefinition<I, Subject, S>): McpPrompt<Subject> {
	return definition as unknown as McpPrompt<Subject>
}

export interface PreparedPrompt {
	readonly item: McpPrompt<never>
	readonly description: JsonObject
}

/** The `arguments` of a prompt, from the JSON Schema of `args`. MCP sends every value as text. */
function promptArguments(schema: JsonObject, name: string): JsonObject[] {
	const required = new Set(Array.isArray(schema.required) ? schema.required : [])
	return Object.entries(isObject(schema.properties) ? schema.properties : {}).map(([argument, property]) => {
		const { type, title, description } = isObject(property) ? property : {}
		if (type !== undefined && ![type].flat().includes('string')) throw new TypeError(`defineMcpServer: argument ${argument} of prompt ${name} must accept a string, the only type that MCP sends`)
		return { name: argument, ...(typeof title === 'string' ? { title } : {}), ...(typeof description === 'string' ? { description } : {}), required: required.has(argument) }
	})
}

/** Describes a prompt for `prompts/list`; `schema` is the JSON Schema of its `args`. */
export function preparePrompt(name: string, item: McpPrompt<never>, schema: JsonObject | undefined): PreparedPrompt {
	if (typeof item.handler !== 'function') throw new TypeError(`defineMcpServer: prompt ${name} needs a handler`)
	const { title, description, meta } = item
	return { item, description: { name, ...(title === undefined ? {} : { title }), ...(description === undefined ? {} : { description }), ...(schema ? { arguments: promptArguments(schema, name) } : {}), ...(meta ? { _meta: meta } : {}) } }
}

const isMessage = (value: unknown): boolean => isObject(value) && (value.role === 'user' || value.role === 'assistant') && isObject(value.content)

/** Validates the arguments and writes the messages. Invalid arguments throw `INVALID_INPUT`. */
export async function getPrompt({ item }: PreparedPrompt, values: unknown, subject: never, context: RequestContext): Promise<JsonObject> {
	if (values !== undefined && (!isObject(values) || Object.values(values).some((value) => typeof value !== 'string'))) throw new ApiError('INVALID_INPUT', 400, { issues: [{ path: '', message: 'arguments must be an object of strings' }] })
	const sent = values ?? {}
	let args: unknown
	if (item.args) {
		const checked = await item.args['~standard'].validate(sent)
		if ('issues' in checked && checked.issues) throw new ApiError('INVALID_INPUT', 400, { issues: publicIssues(checked.issues) })
		args = (checked as { value: unknown }).value
	} else if (Object.keys(sent).length) throw new ApiError('INVALID_INPUT', 400, { issues: [{ path: '', message: 'This prompt takes no arguments' }] })
	const messages = await item.handler({ args: args as never, subject, context })
	if (!Array.isArray(messages) || !messages.every(isMessage)) throw new ApiError('INVALID_OUTPUT', 500)
	return { ...(item.description === undefined ? {} : { description: item.description }), messages }
}
