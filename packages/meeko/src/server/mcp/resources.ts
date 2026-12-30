import type { RequestContext } from '../runtime/request-context'
import type { McpMeta } from './content'
import type { JsonObject } from './protocol'

import { ApiError } from '../errors'
import { isObject } from './protocol'

/**
 * Lo que devuelve `read` de {@link defineMcpResource}: un texto o bytes en base64.
 *
 * @since 2.18.0
 * @example
 * ```ts
 * import type { McpResourceContent } from "@meekojs/meeko/server";
 *
 * const content: McpResourceContent = { text: "# Guía de envíos" };
 * ```
 */
export type McpResourceContent = {
	/** Tipo MIME; por defecto, el del recurso. */
	readonly mimeType?: string
	/** `_meta` de este contenido, que se añade al del recurso; una clave repetida lo sustituye. */
	readonly meta?: McpMeta
} & (
	| {
			/** El texto. */
			readonly text: string
			/** Sin bytes: el contenido es un texto. */
			readonly blob?: undefined
	  }
	| {
			/** Los bytes en base64. */
			readonly blob: string
			/** Sin texto: el contenido son bytes. */
			readonly text?: undefined
	  }
)

/**
 * Lo que declara {@link defineMcpResource}.
 *
 * @typeParam Subject Sujeto que devuelve `authorize` del servidor.
 * @typeParam S Tipo de los servicios.
 * @since 2.18.0
 * @example
 * ```ts
 * import type { McpResourceDefinition } from "@meekojs/meeko/server";
 *
 * const guide: McpResourceDefinition = { uri: "docs://shipping", name: "Envíos", mimeType: "text/markdown", read: () => ({ text: "# Envíos" }) };
 * ```
 */
export interface McpResourceDefinition<in Subject = unknown, S = unknown> {
	/** URI absoluto y único en el servidor. El de una vista de MCP Apps empieza por `ui://`. */
	readonly uri: string
	/** Nombre del recurso. */
	readonly name: string
	/** Nombre para las personas. */
	readonly title?: string
	/** Qué contiene. */
	readonly description?: string
	/** Tipo MIME. El de una vista de MCP Apps es `text/html;profile=mcp-app`. */
	readonly mimeType?: string
	/** `_meta` del recurso: va en `resources/list` y en su contenido. */
	readonly meta?: McpMeta
	/**
	 * Decide si quien llama puede leer el recurso. Con `false` no aparece en `resources/list` y leerlo
	 * responde lo mismo que uno que no existe; también si lanza un `ApiError` `4xx`, salvo un `429`, que
	 * llega al cliente. Se comprueba también en cada lectura.
	 */
	readonly authorize?: ((subject: Subject, context: RequestContext<S>) => boolean | Promise<boolean>) | undefined
	/**
	 * Da el contenido. El código de un `ApiError` `4xx` llega al cliente; cualquier otro error se
	 * informa a `onError` y el cliente sólo recibe `Internal error`.
	 */
	readonly read: (args: { readonly subject: Subject; readonly context: RequestContext<S> }) => McpResourceContent | Promise<McpResourceContent>
}

/**
 * Recurso creado con {@link defineMcpResource}, para `resources` de `defineMcpServer`.
 *
 * @typeParam Subject Sujeto que necesita el recurso.
 * @since 2.18.0
 * @example
 * ```ts
 * import { defineMcpResource } from "@meekojs/meeko/server";
 * import type { McpResource } from "@meekojs/meeko/server";
 *
 * export const resources: Record<string, McpResource> = {
 *   shipping: defineMcpResource({ uri: "docs://shipping", name: "Envíos", read: () => ({ text: "# Envíos" }) }),
 * };
 * ```
 */
export type McpResource<Subject = unknown> = McpResourceDefinition<Subject>

/**
 * Declara un recurso de un servidor MCP: datos que el cliente lee por su URI, como una guía o la
 * vista de una MCP App.
 *
 * @param definition URI, nombre, permiso y lectura.
 * @returns El recurso, para `resources` de `defineMcpServer`.
 * @since 2.18.0
 * @example
 * ```ts
 * import { defineMcpResource } from "@meekojs/meeko/server";
 *
 * export const panel = defineMcpResource({
 *   uri: "ui://tienda/panel",
 *   name: "Panel",
 *   mimeType: "text/html;profile=mcp-app",
 *   meta: { ui: { csp: { connectDomains: [] }, prefersBorder: false } },
 *   read: () => ({ text: "<!doctype html><title>Panel</title><p>Pedidos</p>" }),
 * });
 * ```
 */
export function defineMcpResource<Subject = unknown, S = unknown>(definition: McpResourceDefinition<Subject, S>): McpResource<Subject> {
	return definition as unknown as McpResource<Subject>
}

export interface PreparedResource {
	readonly item: McpResource<never>
	readonly description: JsonObject
}

/** The resources of a server by URI. */
export function prepareResources(resources: Readonly<Record<string, McpResource<never>>> = {}): ReadonlyMap<string, PreparedResource> {
	const prepared = new Map<string, PreparedResource>()
	for (const [key, item] of Object.entries(resources)) {
		const { uri, name, title, description, mimeType, meta } = item
		if (typeof uri !== 'string' || !URL.canParse(uri)) throw new TypeError(`defineMcpServer: resource ${key} needs an absolute uri`)
		if (typeof name !== 'string' || !name || typeof item.read !== 'function') throw new TypeError(`defineMcpServer: resource ${key} needs a name and a read function`)
		if (prepared.has(uri)) throw new TypeError(`defineMcpServer: two resources have the uri ${uri}`)
		prepared.set(uri, {
			item,
			description: { uri, name, ...(title === undefined ? {} : { title }), ...(description === undefined ? {} : { description }), ...(mimeType === undefined ? {} : { mimeType }), ...(meta ? { _meta: meta } : {}) },
		})
	}
	return prepared
}

/** Reads the resource and shapes the only entry of `contents`. */
export async function readResource({ item }: PreparedResource, subject: never, context: RequestContext): Promise<JsonObject> {
	const content: unknown = await item.read({ subject, context })
	if (!isObject(content) || (typeof content.text === 'string') === (typeof content.blob === 'string')) throw new ApiError('INVALID_OUTPUT', 500)
	const mimeType = content.mimeType ?? item.mimeType
	// A host of MCP Apps prefers the `_meta.ui` of the content to that of the list.
	const meta = item.meta || content.meta ? { ...item.meta, ...(content.meta as McpMeta | undefined) } : undefined
	return { uri: item.uri, ...(mimeType === undefined ? {} : { mimeType }), ...(typeof content.text === 'string' ? { text: content.text } : { blob: content.blob }), ...(meta ? { _meta: meta } : {}) }
}
