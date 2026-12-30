/**
 * Contenido de un resultado de herramienta o de un mensaje de prompt MCP: un texto o una imagen o un audio en base64.
 *
 * @since 2.0.0
 * @example
 * ```ts
 * import type { McpContent } from "@meekojs/meeko/server";
 *
 * const content: McpContent = { type: "text", text: "3 pedidos pendientes" };
 * ```
 */
export type McpContent =
	| {
			/** Texto para el modelo. */
			readonly type: 'text'
			/** El texto. */
			readonly text: string
	  }
	| {
			/** Imagen o audio. */
			readonly type: 'image' | 'audio'
			/** Los bytes en base64. */
			readonly data: string
			/** Tipo MIME, como `image/png`. */
			readonly mimeType: string
	  }

/**
 * Metadatos `_meta` de un elemento MCP o de su resultado, que Meeko envía sin mirarlos. La clave
 * `ui` es la de MCP Apps (`io.modelcontextprotocol/ui`).
 *
 * @since 2.18.0
 * @example
 * ```ts
 * import type { McpMeta } from "@meekojs/meeko/server";
 *
 * const meta: McpMeta = { ui: { resourceUri: "ui://tienda/panel", visibility: ["model", "app"] } };
 * ```
 * @see https://github.com/modelcontextprotocol/ext-apps/blob/main/specification/2026-01-26/apps.mdx
 */
export type McpMeta = Readonly<Record<string, unknown>>
