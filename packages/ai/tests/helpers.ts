/** A response whose body arrives in the given text chunks, like a real network stream. */
export function chunkedResponse(chunks: readonly string[], init: ResponseInit = {}): Response {
	const encoder = new TextEncoder()
	let index = 0
	const body = new ReadableStream<Uint8Array>({
		pull(controller) {
			if (index < chunks.length) controller.enqueue(encoder.encode(chunks[index++]))
			else controller.close()
		},
	})
	return new Response(body, init)
}

/** Server-Sent Events of a streamed Anthropic message that says `parts` and ends with `stopReason`. */
export function anthropicStream(parts: readonly string[], stopReason = 'end_turn'): string {
	const events = [
		['message_start', { message: { usage: { input_tokens: 12, output_tokens: 1 } }, type: 'message_start' }],
		['content_block_start', { content_block: { text: '', type: 'text' }, index: 0, type: 'content_block_start' }],
		...parts.map((text) => ['content_block_delta', { delta: { text, type: 'text_delta' }, index: 0, type: 'content_block_delta' }] as const),
		['ping', { type: 'ping' }],
		['content_block_stop', { index: 0, type: 'content_block_stop' }],
		['message_delta', { delta: { stop_reason: stopReason }, type: 'message_delta', usage: { output_tokens: 7 } }],
		['message_stop', { type: 'message_stop' }],
	] as const
	return events.map(([event, data]) => `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`).join('')
}

/** Splits text into pieces of `size` characters, to cut events and lines at arbitrary points. */
export function splitEvery(text: string, size: number): string[] {
	const pieces: string[] = []
	for (let start = 0; start < text.length; start += size) pieces.push(text.slice(start, start + size))
	return pieces
}

/** Records every call to a fake `fetch` that answers with `respond`. */
export function fakeFetch(respond: (url: string, init: RequestInit) => Response | Promise<Response>): typeof fetch & { calls: { init: RequestInit; url: string }[] } {
	const calls: { init: RequestInit; url: string }[] = []
	const fake = async (input: RequestInfo | URL, init: RequestInit = {}) => {
		const url = String(input)
		calls.push({ init, url })
		return respond(url, init)
	}
	return Object.assign(fake as typeof fetch, { calls })
}
