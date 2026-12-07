/** Autor de un mensaje de la conversación. */
export type ChatRole = 'assistant' | 'user'

/** Un mensaje de texto de la conversación, tal como lo envía el navegador y lo recibe el modelo. */
export interface ChatMessage {
	readonly content: string
	readonly role: ChatRole
}

/**
 * Por qué terminó la respuesta: `end` (terminó con naturalidad), `max_tokens` (llegó al límite),
 * `refusal` (el modelo la rechazó) o `other` (cualquier otro motivo del proveedor).
 */
export type ChatStopReason = 'end' | 'max_tokens' | 'other' | 'refusal'

/** Tokens consumidos por una respuesta. */
export interface ChatUsage {
	readonly inputTokens: number
	readonly outputTokens: number
}

/** Fallo de una respuesta, sin detalles internos del proveedor: es lo que llega al navegador. */
export type ChatErrorCode = 'aborted' | 'auth' | 'bad_request' | 'network' | 'overloaded' | 'provider' | 'rate_limited'

/**
 * Evento de una respuesta en streaming. El servidor los emite en orden: varios `text` y un único
 * `done` o `error` al final.
 */
export type ChatStreamEvent = { readonly code: ChatErrorCode; readonly type: 'error' } | { readonly stopReason: ChatStopReason; readonly type: 'done'; readonly usage: ChatUsage } | { readonly text: string; readonly type: 'text' }

/** Tipo de contenido de la respuesta en streaming entre el servidor y `useChat`: un evento JSON por línea. */
export const CHAT_STREAM_CONTENT_TYPE = 'application/x-ndjson; charset=utf-8'
