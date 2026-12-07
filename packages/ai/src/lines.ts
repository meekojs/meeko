/**
 * Lee un cuerpo de bytes UTF-8 línea a línea, sin el salto final (`\n` o `\r\n`). La última línea
 * sale aunque no termine en salto. Al abandonar el bucle se cancela la lectura del cuerpo.
 */
export async function* readLines(body: ReadableStream<Uint8Array>): AsyncGenerator<string, void, undefined> {
	const reader = body.getReader()
	const decoder = new TextDecoder()
	let pending = ''
	try {
		for (;;) {
			const { done, value } = await reader.read()
			if (done) break
			pending += decoder.decode(value, { stream: true })
			let end = pending.indexOf('\n')
			while (end !== -1) {
				yield pending.slice(0, end).replace(/\r$/, '')
				pending = pending.slice(end + 1)
				end = pending.indexOf('\n')
			}
		}
		pending += decoder.decode()
		if (pending) yield pending.replace(/\r$/, '')
	} finally {
		await reader.cancel().catch(() => {})
	}
}

/** Evento de Server-Sent Events: su nombre (`event:`) y sus datos (`data:`, unidos por `\n`). */
export interface ServerSentEvent {
	readonly data: string
	readonly event: string
}

/** Lee un cuerpo `text/event-stream` como eventos. Ignora comentarios e `id:`/`retry:`. */
export async function* readServerSentEvents(body: ReadableStream<Uint8Array>): AsyncGenerator<ServerSentEvent, void, undefined> {
	let event = ''
	let data: string[] = []
	for await (const line of readLines(body)) {
		if (line === '') {
			if (data.length > 0) yield { data: data.join('\n'), event: event || 'message' }
			event = ''
			data = []
			continue
		}
		const colon = line.indexOf(':')
		if (colon === 0) continue
		const field = colon === -1 ? line : line.slice(0, colon)
		const value = colon === -1 ? '' : line.slice(colon + 1).replace(/^ /, '')
		if (field === 'event') event = value
		else if (field === 'data') data.push(value)
	}
	if (data.length > 0) yield { data: data.join('\n'), event: event || 'message' }
}
