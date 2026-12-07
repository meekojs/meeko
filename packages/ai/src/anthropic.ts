import type { ChatErrorCode, ChatMessage, ChatStopReason, ChatStreamEvent, ChatUsage } from './types'

import { readServerSentEvents } from './lines'
import { CHAT_STREAM_CONTENT_TYPE } from './types'

/** Modelo por defecto. */
export const DEFAULT_ANTHROPIC_MODEL = 'claude-opus-5-5'
/** Límite de tokens de salida por defecto de cada respuesta. */
export const DEFAULT_MAX_TOKENS = 16_000
const DEFAULT_BASE_URL = 'https://api.anthropic.com'
const API_VERSION = '2026-10-21'
const FALLBACK_BETA = 'server-side-fallback-2026-07-01'
/** Modelos que aceptan `fallbacks: "default"`: si el modelo rechaza la petición, la repite otro. */
const MODELS_WITH_FALLBACK: ReadonlySet<string> = new Set(['claude-fable-5-1', 'claude-fable-5-2', 'claude-opus-5', 'claude-opus-5-5', 'claude-sonnet-5-5'])

/** Esfuerzo del modelo: más esfuerzo, respuestas más pensadas, más lentas y más caras. */
export type AnthropicEffort = 'high' | 'low' | 'max' | 'medium' | 'xhigh'

/** Configuración del cliente de Anthropic. */
export interface AnthropicOptions {
	/** Clave de la API. Por defecto, `process.env.ANTHROPIC_API_KEY`. Nunca la pongas en el código. */
	readonly apiKey?: string
	/** URL base de la API, para un proxy propio. */
	readonly baseUrl?: string
	/** Esfuerzo por defecto de cada petición. Sin él, el del modelo. */
	readonly effort?: AnthropicEffort
	/**
	 * Si el modelo rechaza la petición, la repite en otro modelo dentro de la misma llamada. Por
	 * defecto activo en los modelos que lo aceptan; `false` lo desactiva.
	 */
	readonly fallback?: boolean
	/** `fetch` que se usa para llamar a la API, para pruebas o un entorno sin `fetch` global. */
	readonly fetch?: typeof fetch
	/** Tokens de salida por defecto de cada respuesta. */
	readonly maxTokens?: number
	/** Modelo por defecto. */
	readonly model?: string
}

/** Una petición de chat. */
export interface ChatRequest {
	readonly effort?: AnthropicEffort
	readonly maxTokens?: number
	/** La conversación: empieza por un mensaje `user`. */
	readonly messages: readonly ChatMessage[]
	readonly model?: string
	/** Cancela la petición, por ejemplo con `request.signal` de la ruta. */
	readonly signal?: AbortSignal
	/** Instrucciones de sistema. */
	readonly system?: string
}

/** Respuesta completa de `generate`. */
export interface ChatResult {
	readonly stopReason: ChatStopReason
	readonly text: string
	readonly usage: ChatUsage
}

/** Respuesta en streaming: se recorre una sola vez, como eventos, como texto o como `Response`. */
export interface ChatStream extends AsyncIterable<ChatStreamEvent> {
	/** Espera la respuesta completa y devuelve su texto; lanza `AiError` si falla. */
	text(): Promise<string>
	/** `Response` NDJSON que `useChat` lee en el navegador. Los fallos llegan como evento `error`. */
	toResponse(init?: ResponseInit): Response
}

/** Cliente de Claude. */
export interface AnthropicClient {
	/** Pide una respuesta completa. Lanza `AiError` si falla. */
	generate(request: ChatRequest): Promise<ChatResult>
	/** Pide una respuesta en streaming. La petición sale al empezar a leerla. */
	stream(request: ChatRequest): ChatStream
}

/** Error de una petición al proveedor, con un código seguro de enseñar al usuario. */
export class AiError extends Error {
	override readonly name = 'AiError'

	constructor(
		readonly code: ChatErrorCode,
		message: string,
		readonly status?: number,
		options?: ErrorOptions,
	) {
		super(message, options)
	}
}

/**
 * Crea un cliente de Claude que llama a la API con `fetch`, sin SDK.
 *
 * @example
 * ```ts
 * // server/utils/ai.ts
 * import { createAnthropic } from '@meekojs/ai/server'
 *
 * export const claude = createAnthropic({ effort: 'low' })
 * ```
 */
export function createAnthropic(options: AnthropicOptions = {}): AnthropicClient {
	// Read at runtime by the app's server, never by a build task, so Turborepo must not hash it.
	// eslint-disable-next-line turbo/no-undeclared-env-vars
	const apiKey = options.apiKey ?? process.env.ANTHROPIC_API_KEY
	if (!apiKey) throw new Error('Falta la clave de Anthropic: define ANTHROPIC_API_KEY o pasa apiKey a createAnthropic().')
	const send = options.fetch ?? fetch
	const endpoint = `${(options.baseUrl ?? DEFAULT_BASE_URL).replace(/\/+$/, '')}/v1/messages`

	async function request(chat: ChatRequest, stream: boolean): Promise<Response> {
		assertConversation(chat.messages)
		const model = chat.model ?? options.model ?? DEFAULT_ANTHROPIC_MODEL
		const effort = chat.effort ?? options.effort
		const fallback = options.fallback !== false && MODELS_WITH_FALLBACK.has(model)
		const headers: Record<string, string> = { 'anthropic-version': API_VERSION, 'content-type': 'application/json', 'x-api-key': apiKey! }
		if (fallback) headers['anthropic-beta'] = FALLBACK_BETA
		const body = {
			max_tokens: chat.maxTokens ?? options.maxTokens ?? DEFAULT_MAX_TOKENS,
			messages: chat.messages.map(({ content, role }) => ({ content, role })),
			model,
			...(chat.system ? { system: chat.system } : {}),
			...(effort ? { output_config: { effort } } : {}),
			...(fallback ? { fallbacks: 'default' } : {}),
			...(stream ? { stream: true } : {}),
		}
		let response: Response
		try {
			response = await send(endpoint, { body: JSON.stringify(body), headers, method: 'POST', signal: chat.signal })
		} catch (error) {
			throw chat.signal?.aborted ? new AiError('aborted', 'La petición se canceló.') : new AiError('network', 'No se pudo conectar con Anthropic.', undefined, { cause: error })
		}
		if (!response.ok) throw await providerError(response)
		return response
	}

	return {
		async generate(chat) {
			const response = await request(chat, false)
			const message = (await response.json()) as AnthropicMessage
			const text = message.content.flatMap((block) => (block.type === 'text' && typeof block.text === 'string' ? [block.text] : [])).join('')
			return { stopReason: stopReasonOf(message.stop_reason), text, usage: usageOf(message.usage) }
		},
		stream(chat) {
			let consumed = false
			const events = async function* (): AsyncGenerator<ChatStreamEvent, void, undefined> {
				if (consumed) throw new Error('Una respuesta en streaming sólo se puede leer una vez.')
				consumed = true
				try {
					const response = await request(chat, true)
					if (!response.body) throw new AiError('provider', 'Anthropic respondió sin cuerpo.')
					yield* streamEvents(response.body)
				} catch (error) {
					yield { code: error instanceof AiError ? error.code : chat.signal?.aborted ? 'aborted' : 'provider', type: 'error' }
				}
			}
			return {
				[Symbol.asyncIterator]: events,
				async text() {
					let text = ''
					for await (const event of events()) {
						if (event.type === 'text') text += event.text
						else if (event.type === 'error') throw new AiError(event.code, 'La respuesta de Anthropic falló.')
					}
					return text
				},
				toResponse(init) {
					return chatStreamResponse(events(), init)
				},
			}
		},
	}
}

/** Convierte eventos de chat en una `Response` NDJSON, la que lee `useChat`. */
export function chatStreamResponse(events: AsyncIterable<ChatStreamEvent>, init: ResponseInit = {}): Response {
	const encoder = new TextEncoder()
	const iterator = events[Symbol.asyncIterator]()
	const body = new ReadableStream<Uint8Array>({
		async cancel() {
			await iterator.return?.()
		},
		async pull(controller) {
			const { done, value } = await iterator.next()
			if (done) controller.close()
			else controller.enqueue(encoder.encode(`${JSON.stringify(value)}\n`))
		},
	})
	const headers = new Headers(init.headers)
	headers.set('content-type', CHAT_STREAM_CONTENT_TYPE)
	headers.set('cache-control', 'no-store')
	return new Response(body, { ...init, headers })
}

interface AnthropicContentBlock {
	readonly text?: string
	readonly type: string
}

interface AnthropicMessage {
	readonly content: readonly AnthropicContentBlock[]
	readonly stop_reason: null | string
	readonly usage?: AnthropicUsage
}

interface AnthropicUsage {
	readonly input_tokens?: number
	readonly output_tokens?: number
}

/** Los eventos SSE de Anthropic que importan: texto, motivo de fin, consumo y errores. */
async function* streamEvents(body: ReadableStream<Uint8Array>): AsyncGenerator<ChatStreamEvent, void, undefined> {
	let stopReason: ChatStopReason = 'other'
	let inputTokens = 0
	let outputTokens = 0
	for await (const { data } of readServerSentEvents(body)) {
		const event = JSON.parse(data) as { delta?: { stop_reason?: null | string; text?: string; type?: string }; error?: { type?: string }; message?: { usage?: AnthropicUsage }; type: string; usage?: AnthropicUsage }
		switch (event.type) {
			case 'content_block_delta':
				if (event.delta?.type === 'text_delta' && event.delta.text) yield { text: event.delta.text, type: 'text' }
				break
			case 'error':
				yield { code: errorCodeOf(event.error?.type), type: 'error' }
				return
			case 'message_delta':
				if (event.delta?.stop_reason) stopReason = stopReasonOf(event.delta.stop_reason)
				outputTokens = event.usage?.output_tokens ?? outputTokens
				break
			case 'message_start':
				inputTokens = event.message?.usage?.input_tokens ?? 0
				break
			case 'message_stop':
				yield { stopReason, type: 'done', usage: { inputTokens, outputTokens } }
				return
		}
	}
	throw new AiError('provider', 'La respuesta de Anthropic se cortó antes de terminar.')
}

function assertConversation(messages: readonly ChatMessage[]): void {
	if (messages.length === 0 || messages[0]!.role !== 'user') throw new AiError('bad_request', 'La conversación debe empezar con un mensaje del usuario.')
	if (messages.some((message) => (message.role !== 'user' && message.role !== 'assistant') || typeof message.content !== 'string' || message.content.trim() === '')) {
		throw new AiError('bad_request', 'Cada mensaje necesita un rol válido y texto.')
	}
}

async function providerError(response: Response): Promise<AiError> {
	const payload = (await response.json().catch(() => null)) as { error?: { type?: string } } | null
	return new AiError(errorCodeOf(payload?.error?.type, response.status), `Anthropic respondió ${response.status}.`, response.status)
}

function errorCodeOf(type: string | undefined, status?: number): ChatErrorCode {
	if (type === 'authentication_error' || type === 'permission_error' || status === 401 || status === 403) return 'auth'
	if (type === 'rate_limit_error' || status === 429) return 'rate_limited'
	if (type === 'overloaded_error' || status === 529 || status === 503) return 'overloaded'
	if (type === 'invalid_request_error' || type === 'not_found_error' || type === 'request_too_large' || status === 400 || status === 404 || status === 413) return 'bad_request'
	return 'provider'
}

function stopReasonOf(reason: null | string | undefined): ChatStopReason {
	if (reason === 'end_turn' || reason === 'stop_sequence') return 'end'
	if (reason === 'max_tokens' || reason === 'refusal') return reason
	return 'other'
}

function usageOf(usage: AnthropicUsage | undefined): ChatUsage {
	return { inputTokens: usage?.input_tokens ?? 0, outputTokens: usage?.output_tokens ?? 0 }
}
