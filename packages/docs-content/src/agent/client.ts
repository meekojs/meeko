// A minimal client of the Claude Messages API over the platform `fetch`: no SDK, so the package
// keeps its dependencies. It sends one request at a time (system prompt, tools and the
// conversation), retries what the API marks as transient, and returns the parsed response with its
// content blocks unchanged, so the caller can pass them back on the next turn as the API requires
// (thinking blocks included). It never puts the key or the request body in an error.
import * as v from 'valibot'

/** The model of the documentation agent, unless `DOCS_AGENT_MODEL` or an option names another. */
export const defaultModel = 'claude-opus-5-5'

/** The environment variable that overrides {@link defaultModel}. */
export const modelVariable = 'DOCS_AGENT_MODEL'

/** The environment variable with the API key. */
export const apiKeyVariable = 'ANTHROPIC_API_KEY'

/**
 * Output tokens of one response, thinking included. The client does not stream: the API guidance
 * is that a non-streaming request above ~16K output tokens risks an HTTP timeout, so this is the
 * largest value it accepts. A response that needs more ends with `max_tokens`, which the agent
 * loop handles by asking for smaller steps.
 */
export const defaultMaxTokens = 16_000

/** The `anthropic-version` header the client speaks. */
export const apiVersion = '2026-10-21'

/** Where the API lives. */
export const defaultBaseUrl = 'https://api.anthropic.com'

/** Attempts of one request: the first one and up to three retries of a transient failure. */
export const maxAttempts = 4

/** Wait before the first retry; it doubles on each attempt, up to {@link maxRetryDelayMs}. */
export const baseRetryDelayMs = 2_000

/** Longest wait between two attempts, also when the API asks for more with `retry-after`. */
export const maxRetryDelayMs = 60_000

/** Longest time of one request: a response of {@link defaultMaxTokens} takes minutes, not more. */
export const requestTimeoutMs = 10 * 60_000

/** Longest text of an API error message kept in a {@link ClaudeError}. */
const maxErrorMessageLength = 300

/** Statuses worth retrying: timeout, conflict, rate limit, server errors and overload (529). */
const retryableStatuses = new Set([408, 409, 429, 500, 502, 503, 504, 529])

/** A content block of a message. The client keeps every field of the API, so a block goes back unchanged. */
export interface ContentBlock {
	readonly type: string
	readonly [key: string]: unknown
}

/** A `text` block. */
export interface TextBlock extends ContentBlock {
	readonly type: 'text'
	readonly text: string
}

/** A `tool_use` block: the model asks to run a tool. */
export interface ToolUseBlock extends ContentBlock {
	readonly type: 'tool_use'
	readonly id: string
	readonly name: string
	readonly input: unknown
}

/** The result of a tool for a `tool_use` block, in the next user message. */
export interface ToolResultBlock extends ContentBlock {
	readonly type: 'tool_result'
	readonly tool_use_id: string
	readonly content: string
	readonly is_error?: boolean
}

/** A message of the conversation. */
export interface MessageParam {
	readonly role: 'assistant' | 'user'
	readonly content: string | readonly ContentBlock[]
}

/** A JSON Schema of the input of a tool. */
export interface InputSchema {
	readonly type: 'object'
	readonly properties: Readonly<Record<string, unknown>>
	readonly required?: readonly string[]
	readonly additionalProperties?: boolean
}

/** A tool the model may call, as the API takes it. */
export interface ToolDefinition {
	readonly name: string
	readonly description: string
	readonly input_schema: InputSchema
}

/**
 * Why the model stopped: `end_turn` (done), `tool_use` (it waits for tool results), `max_tokens`
 * (cut at the output limit), `pause_turn` (a long turn the API paused; send it back to resume),
 * `refusal` (it declined), and the rarer `stop_sequence` and `model_context_window_exceeded`.
 */
export type StopReason = 'end_turn' | 'max_tokens' | 'model_context_window_exceeded' | 'pause_turn' | 'refusal' | 'stop_sequence' | 'tool_use'

const stopReasons: readonly StopReason[] = ['end_turn', 'max_tokens', 'model_context_window_exceeded', 'pause_turn', 'refusal', 'stop_sequence', 'tool_use']

/** Tokens of one response. */
export interface MessageUsage {
	readonly inputTokens: number
	readonly outputTokens: number
	readonly cacheReadTokens: number
	readonly cacheWriteTokens: number
}

/** A response of the Messages API. */
export interface ClaudeResponse {
	readonly id: string
	readonly model: string
	/** The content blocks, as the API sent them: pass them back unchanged as the assistant message. */
	readonly content: readonly ContentBlock[]
	readonly stopReason: StopReason
	readonly usage: MessageUsage
}

/** A request of {@link ClaudeClient.messages}. */
export interface ClaudeRequest {
	readonly system: string
	readonly tools: readonly ToolDefinition[]
	readonly messages: readonly MessageParam[]
	/** At most {@link defaultMaxTokens}, the default. */
	readonly maxTokens?: number
	/**
	 * Ends the request and its retries once aborted, such as at the deadline of the run or when it is
	 * interrupted: each attempt ends at its own timeout or at this signal, whichever comes first.
	 */
	readonly signal?: AbortSignal
}

/** What the agent needs of the API. */
export interface ClaudeClient {
	readonly model: string
	messages(request: ClaudeRequest): Promise<ClaudeResponse>
}

/** Options of {@link createClaudeClient}. */
export interface ClaudeClientOptions {
	/** The key; `ANTHROPIC_API_KEY` by default. */
	readonly apiKey?: string
	/** The model; `DOCS_AGENT_MODEL` or {@link defaultModel} by default. */
	readonly model?: string
	/** The `fetch` to use, such as a fake one in a test. */
	readonly fetch?: typeof fetch
	readonly baseUrl?: string
	/** How to wait between attempts, ending early when `signal` aborts; a test passes one that does not wait. */
	readonly sleep?: (ms: number, signal?: AbortSignal) => Promise<void>
}

/** A request to the API that failed. Its message never has the key or the request body. */
export class ClaudeError extends Error {
	override readonly name = 'ClaudeError'
	/** The HTTP status, or `null` for a network error or a response that could not be read. */
	readonly status: number | null
	/** The `error.type` of the API, such as `rate_limit_error`, or `null`. */
	readonly type: string | null
	/** The `request-id` of the response, for the support of the API, or `null`. */
	readonly requestId: string | null

	constructor(message: string, options: { readonly status?: number | null; readonly type?: string | null; readonly requestId?: string | null } = {}) {
		super(message)
		this.status = options.status ?? null
		this.type = options.type ?? null
		this.requestId = options.requestId ?? null
	}
}

const usageSchema = v.looseObject({
	input_tokens: v.number(),
	output_tokens: v.number(),
	cache_read_input_tokens: v.optional(v.nullable(v.number())),
	cache_creation_input_tokens: v.optional(v.nullable(v.number())),
})

const blockSchema = v.looseObject({ type: v.string() })

const toolUseSchema = v.looseObject({ type: v.literal('tool_use'), id: v.string(), name: v.string(), input: v.unknown() })

const responseSchema = v.looseObject({
	id: v.string(),
	model: v.string(),
	content: v.array(blockSchema),
	stop_reason: v.picklist(stopReasons),
	usage: usageSchema,
})

const errorSchema = v.looseObject({ error: v.looseObject({ type: v.optional(v.string()), message: v.optional(v.string()) }) })

/** Whether a block is a `tool_use` block with a well-formed id, name and input. */
export function isToolUse(block: ContentBlock): block is ToolUseBlock {
	return v.is(toolUseSchema, block)
}

/** The text of the `text` blocks of a response, joined by blank lines. */
export function responseText(content: readonly ContentBlock[]): string {
	return content
		.filter((block): block is TextBlock => block.type === 'text' && typeof block.text === 'string')
		.map((block) => block.text)
		.join('\n\n')
		.trim()
}

/** The model of the agent: the option, then `DOCS_AGENT_MODEL`, then {@link defaultModel}. */
export function agentModel(model?: string): string {
	return model?.trim() || process.env[modelVariable]?.trim() || defaultModel
}

/** Waits `ms`, or less when `signal` aborts first. */
function wait(ms: number, signal?: AbortSignal): Promise<void> {
	return new Promise((resolve) => {
		if (signal?.aborted) return resolve()
		const done = (): void => {
			clearTimeout(timer)
			signal?.removeEventListener('abort', done)
			resolve()
		}
		const timer = setTimeout(done, ms)
		signal?.addEventListener('abort', done, { once: true })
	})
}

/** What one attempt of a request gave. */
type Attempt = { readonly ok: true; readonly response: ClaudeResponse } | { readonly ok: false; readonly error: ClaudeError; readonly retryable: boolean; readonly retryAfter: string | null }

/** `text` as JSON, or `undefined` when it is not. */
function parseJson(text: string): unknown {
	try {
		return JSON.parse(text) as unknown
	} catch {
		return undefined
	}
}

/** `text` without the key, cut to a readable length: what may reach an error message. */
function safeMessage(text: string, apiKey: string): string {
	const clean = (apiKey ? text.replaceAll(apiKey, '[redacted]') : text).replace(/\s+/g, ' ').trim()
	return clean.length <= maxErrorMessageLength ? clean : `${clean.slice(0, maxErrorMessageLength - 1)}…`
}

/** The wait before attempt `attempt + 1`: the `retry-after` of the API when it sends one, exponential otherwise. */
function retryDelay(attempt: number, retryAfter: string | null): number {
	const seconds = retryAfter === null ? Number.NaN : Number(retryAfter)
	const delay = Number.isFinite(seconds) && seconds >= 0 ? seconds * 1000 : baseRetryDelayMs * 2 ** (attempt - 1)
	return Math.min(delay, maxRetryDelayMs)
}

/**
 * A client of the Messages API. The key is `options.apiKey` or `ANTHROPIC_API_KEY`, and it fails
 * now when there is none. Each request has adaptive thinking, the system prompt and the tool list
 * marked for prompt caching (they never change within a run) and automatic caching of the growing
 * conversation, so each turn reads the previous ones from the cache.
 */
export function createClaudeClient(options: ClaudeClientOptions = {}): ClaudeClient {
	const apiKey = (options.apiKey ?? process.env[apiKeyVariable] ?? '').trim()
	if (!apiKey) throw new ClaudeError(`${apiKeyVariable} is not set: the documentation agent needs a key of the Claude API`)
	const model = agentModel(options.model)
	const send = options.fetch ?? fetch
	const sleep = options.sleep ?? wait
	const url = `${(options.baseUrl ?? defaultBaseUrl).replace(/\/+$/, '')}/v1/messages`

	/** One attempt: the response, or why it failed and whether another attempt may succeed. */
	async function attempt(body: string, stop: AbortSignal | undefined): Promise<Attempt> {
		let response: Response
		try {
			const timeout = AbortSignal.timeout(requestTimeoutMs)
			response = await send(url, {
				method: 'POST',
				headers: { 'content-type': 'application/json', 'x-api-key': apiKey, 'anthropic-version': apiVersion },
				body,
				signal: stop ? AbortSignal.any([timeout, stop]) : timeout,
			})
		} catch (error) {
			// A network error or the timeout: the cause names what failed, never the request.
			const cause = error instanceof Error ? `${error.name}: ${error.message}` : 'unknown error'
			return { ok: false, error: new ClaudeError(`The Claude API could not be reached (${safeMessage(cause, apiKey)})`), retryable: true, retryAfter: null }
		}
		const requestId = response.headers.get('request-id')
		const text = await response.text().catch(() => '')
		const parsed = parseJson(text)
		if (!response.ok) {
			const error = v.is(errorSchema, parsed) ? parsed.error : undefined
			const detail = error?.message ? `: ${safeMessage(error.message, apiKey)}` : ''
			const shouldRetry = response.headers.get('x-should-retry')
			return {
				ok: false,
				error: new ClaudeError(`The Claude API answered ${response.status}${error?.type ? ` ${error.type}` : ''}${detail}`, { status: response.status, type: error?.type ?? null, requestId }),
				retryable: shouldRetry === 'true' || (shouldRetry !== 'false' && retryableStatuses.has(response.status)),
				retryAfter: response.headers.get('retry-after'),
			}
		}
		const result = v.safeParse(responseSchema, parsed)
		if (!result.success) {
			const where = result.issues[0]?.path?.map((item) => String(item.key)).join('.') || 'root'
			return { ok: false, error: new ClaudeError(`The Claude API sent a response of an unexpected shape (${where})`, { status: response.status, requestId }), retryable: false, retryAfter: null }
		}
		const { output } = result
		return {
			ok: true,
			response: {
				id: output.id,
				model: output.model,
				content: output.content,
				stopReason: output.stop_reason,
				usage: {
					inputTokens: output.usage.input_tokens,
					outputTokens: output.usage.output_tokens,
					cacheReadTokens: output.usage.cache_read_input_tokens ?? 0,
					cacheWriteTokens: output.usage.cache_creation_input_tokens ?? 0,
				},
			},
		}
	}

	return {
		model,
		async messages(request) {
			const maxTokens = request.maxTokens ?? defaultMaxTokens
			if (!Number.isSafeInteger(maxTokens) || maxTokens < 1 || maxTokens > defaultMaxTokens) throw new RangeError(`maxTokens must be an integer from 1 to ${defaultMaxTokens}: the client does not stream`)
			const tools = request.tools.map((tool, index) => (index === request.tools.length - 1 ? { ...tool, cache_control: { type: 'ephemeral' } } : tool))
			const body = JSON.stringify({
				model,
				max_tokens: maxTokens,
				thinking: { type: 'adaptive' },
				// Automatic caching: a breakpoint on the last block of the conversation, which moves as it grows.
				cache_control: { type: 'ephemeral' },
				system: [{ type: 'text', text: request.system, cache_control: { type: 'ephemeral' } }],
				tools,
				messages: request.messages,
			})
			const { signal } = request
			const stopped = (): ClaudeError => new ClaudeError('The request to the Claude API was stopped: the run reached its deadline or was interrupted')
			for (let number = 1; ; number++) {
				if (signal?.aborted) throw stopped()
				const result = await attempt(body, signal)
				if (result.ok) return result.response
				if (signal?.aborted) throw stopped()
				if (!result.retryable || number >= maxAttempts) throw result.error
				await sleep(retryDelay(number, result.retryAfter), signal)
			}
		},
	}
}
