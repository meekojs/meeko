import type { ReadonlySignal } from '@meekojs/meeko'

import { batch, onCleanup, signal } from '@meekojs/meeko'
import { createBrowserClientOptions } from '@meekojs/meeko/framework'

import type { ChatErrorCode, ChatMessage, ChatStopReason, ChatStreamEvent } from './types'

import { readLines } from './lines'
import { CHAT_STREAM_CONTENT_TYPE } from './types'

/** Estado de `useChat`: sin petición, esperando o recibiendo la respuesta, o con un fallo. */
export type ChatStatus = 'error' | 'idle' | 'streaming'

/** Fallo de la última petición de `useChat`. `status` es el HTTP de tu ruta, si respondió con error. */
export interface ChatError {
	readonly code: ChatErrorCode | 'http'
	readonly status?: number
}

/** Opciones de `useChat`. */
export interface UseChatOptions {
	/** Ruta `POST` que recibe `{ messages, ...body }` y responde con `stream.toResponse()`. */
	readonly api: string
	/** Campos extra del cuerpo de cada petición, por ejemplo el id de la conversación. */
	readonly body?: () => Record<string, unknown>
	/** `fetch` que se usa, para pruebas. Por defecto, el del navegador con el token CSRF de Meeko. */
	readonly fetch?: typeof fetch
	/** Conversación inicial. */
	readonly initialMessages?: readonly ChatMessage[]
	/** Se llama al terminar cada respuesta completa. */
	readonly onFinish?: (message: ChatMessage, stopReason: ChatStopReason) => void
}

/** Conversación con un modelo, respondida en streaming desde una ruta de tu app. */
export interface Chat {
	readonly error: ReadonlySignal<ChatError | null>
	/** La conversación; el último mensaje `assistant` crece mientras llega la respuesta. */
	readonly messages: ReadonlySignal<readonly ChatMessage[]>
	/** Vacía la conversación y cancela la respuesta en curso. */
	reset(): void
	/** Envía un mensaje del usuario y espera la respuesta. No hace nada con texto vacío o en streaming. */
	send(text: string): Promise<void>
	readonly status: ReadonlySignal<ChatStatus>
	/** Detiene la respuesta en curso y conserva el texto recibido. */
	stop(): void
}

/**
 * Conversación con un modelo de IA: envía la conversación a una ruta `POST` de tu app y va
 * mostrando la respuesta según llega. La ruta valida el cuerpo y llama al modelo en el servidor,
 * así que la clave nunca llega al navegador.
 *
 * @example
 * ```ts
 * const chat = useChat({ api: '/api/chat' })
 * await chat.send('Hola')
 * chat.messages.value // [{ role: 'user', content: 'Hola' }, { role: 'assistant', content: '¡Hola! …' }]
 * ```
 */
export function useChat(options: UseChatOptions): Chat {
	const messages = signal<readonly ChatMessage[]>(options.initialMessages ?? [])
	const status = signal<ChatStatus>('idle')
	const error = signal<ChatError | null>(null)
	let controller: AbortController | undefined

	const stop = (): void => controller?.abort()
	onCleanup(stop)

	const fail = (failure: ChatError): void => {
		batch(() => {
			error.value = failure
			status.value = 'error'
		})
	}

	async function send(text: string): Promise<void> {
		const content = text.trim()
		if (!content || status.value === 'streaming') return
		const history: readonly ChatMessage[] = [...messages.value, { content, role: 'user' }]
		const current = new AbortController()
		controller = current
		batch(() => {
			messages.value = [...history, { content: '', role: 'assistant' }]
			error.value = null
			status.value = 'streaming'
		})
		let reply = ''
		const show = (): void => {
			if (controller === current) messages.value = [...history, { content: reply, role: 'assistant' }]
		}
		try {
			const response = await post(options, history, current.signal)
			if (!response.ok || !response.body) return fail({ code: 'http', status: response.status })
			for await (const line of readLines(response.body)) {
				if (!line) continue
				const event = JSON.parse(line) as ChatStreamEvent
				if (event.type === 'text') {
					reply += event.text
					show()
				} else if (event.type === 'error') {
					return fail({ code: event.code })
				} else {
					status.value = 'idle'
					options.onFinish?.({ content: reply, role: 'assistant' }, event.stopReason)
					return
				}
			}
			fail({ code: 'network' })
		} catch {
			if (current.signal.aborted) {
				if (controller === current) status.value = 'idle'
				return
			}
			fail({ code: 'network' })
		} finally {
			// Una respuesta vacía no se queda en la conversación.
			if (controller === current && !reply) messages.value = history
			if (controller === current) controller = undefined
		}
	}

	return {
		error,
		messages,
		reset() {
			stop()
			controller = undefined
			batch(() => {
				messages.value = []
				error.value = null
				status.value = 'idle'
			})
		},
		send,
		status,
		stop,
	}
}

async function post(options: UseChatOptions, messages: readonly ChatMessage[], abort: AbortSignal): Promise<Response> {
	const client: ReturnType<typeof createBrowserClientOptions> = options.fetch ? { fetch: options.fetch } : createBrowserClientOptions()
	const token = typeof client.csrfToken === 'function' ? client.csrfToken() : client.csrfToken
	const headers: Record<string, string> = { accept: CHAT_STREAM_CONTENT_TYPE, 'content-type': 'application/json', ...(token ? { 'x-meeko-csrf': token } : {}) }
	const send = client.fetch ?? fetch
	return send(options.api, { body: JSON.stringify({ ...options.body?.(), messages }), credentials: 'same-origin', headers, method: 'POST', signal: abort })
}
