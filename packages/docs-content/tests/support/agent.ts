// A scripted model for the tests of the runs of the documentation agent.
import type { ClaudeClient, ClaudeRequest, ClaudeResponse, ContentBlock } from '../../src/agent/client'

/** A response of the model that calls one tool. */
export function call(name: string, input: unknown, id = `toolu_${name}`): ClaudeResponse {
	const content: ContentBlock[] = [
		{ type: 'thinking', thinking: 'Next step.', signature: 'sig' },
		{ type: 'tool_use', id, name, input },
	]
	return { id: 'msg', model: 'claude-test', content, stopReason: 'tool_use', usage: { inputTokens: 100, outputTokens: 10, cacheReadTokens: 50, cacheWriteTokens: 5 } }
}

/** A model that answers with `script` in order (the last one repeats) and records each request. */
export function scriptedClient(script: ReadonlyArray<ClaudeResponse | Error>): ClaudeClient & { readonly requests: ClaudeRequest[] } {
	const requests: ClaudeRequest[] = []
	return {
		model: 'claude-test',
		requests,
		async messages(request) {
			// A copy of the request as it was sent: the run goes on adding messages. An `AbortSignal` cannot be cloned.
			const { signal, ...sent } = request
			requests.push({ ...structuredClone(sent), ...(signal ? { signal } : {}) })
			const next = script[Math.min(requests.length - 1, script.length - 1)]!
			if (next instanceof Error) throw next
			return next
		},
	}
}
