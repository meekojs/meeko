// One run of the documentation agent: it registers the run, compares the code facts with those of the
// last completed run, lets the model read and propose through its tools for a bounded number of
// turns, hands the proposals to the gate, publishes a snapshot when something was published, and
// records the outcome. The model never writes anything itself: proposals go through the gate.
import type { AgentRunReport, AgentRunUsage } from '../db/agent-runs'
import type { Database } from '../db/pool'
import type { ClaudeClient, ContentBlock, MessageParam } from './client'
import type { FactChanges } from './facts'
import type { ApplyOptions, GateCheck, Proposal, ProposalOutcome } from './gate'

import { createSourceContext, withSourceContext } from '../content/repository'
import { finishAgentRun, lastCompletedFacts, reviewCandidates, staleRunMinutes, startAgentRun, updateAgentRunReport } from '../db/agent-runs'
import { database } from '../db/pool'
import { publishDocumentation } from '../publish'
import { isSkillFile } from '../sources/skill'
import { createClaudeClient, isToolUse, requestTimeoutMs, responseText } from './client'
import { changedFactCount, codeFacts, codeFactTexts, diffFacts } from './facts'
import { applyProposals, checkProposals, keepProposals } from './gate'
import { readPendingWork } from './pending'
import { cutOffNotice, finishReminder, limitNotice, reviewBrief, runBrief, systemPrompt } from './prompt'
import { choosePages } from './review'
import { createAgentTools, maxSummaryChars, plainText, toolResult } from './tools'
import { createWorkspace, readDocumentationState } from './workspace'

/** The author of the revisions of the agent and of the snapshots it publishes. */
export const agentAuthor = 'meeko-docs-agent'

/** Requests to the API in one run at most. */
export const maxTurns = 60

/** Output tokens (thinking included) of one run at most, about the length of a dozen long pages written twice. */
export const maxRunOutputTokens = 400_000

/**
 * What a token read from the cache costs next to an uncached input token. The Claude API bills a
 * cache read at 0.1 of the base input price on most models and at less on the newest ones (0.05 on
 * `claude-opus-5-5`, the default model), so this ratio never counts a read for less than it costs.
 */
export const cacheReadWeight = 0.1

/** What a token written to the cache with the 5-minute duration, the one the client uses, costs next to an uncached input token. */
export const cacheWriteWeight = 1.25

/**
 * Input tokens of one run at most, weighted by their price with {@link weightedInputTokens}: every
 * request sends the whole conversation again, so this is what bounds the cost of a long run, not the
 * size of what it resends. A full run of {@link maxTurns} turns whose conversation grows to about 120K
 * tokens reads about 4M from the cache, which count about 0.4M, and writes that conversation once,
 * about 0.15M; the 1M leaves room for what it sends without cache. A run that reaches the limit is
 * looping over large results, and is told to finish.
 */
export const maxRunInputTokens = 1_000_000

/** The input tokens of `usage` weighted by their price: uncached ones whole, those of the cache by {@link cacheReadWeight} and {@link cacheWriteWeight}. */
export function weightedInputTokens(usage: Pick<AgentRunUsage, 'cacheReadTokens' | 'cacheWriteTokens' | 'inputTokens'>): number {
	return usage.inputTokens + usage.cacheReadTokens * cacheReadWeight + usage.cacheWriteTokens * cacheWriteWeight
}

/** Tool calls of one assistant turn that run at most; the others are answered with an error. */
export const maxToolCallsPerTurn = 8

/**
 * Minutes of conversation in one run at most: half the {@link staleRunMinutes} after which another
 * run takes a silent one for dead, so one more request, the gate and the publication still fit.
 */
export const maxRunMinutes = staleRunMinutes / 2

/**
 * Minutes after the start of a run when every request to the API is aborted: the last request after
 * {@link maxRunMinutes}, which asks the model to finish, still has its whole timeout, and none outlives
 * it, so the gate and the publication keep the rest of {@link staleRunMinutes}.
 */
export const runDeadlineMinutes = maxRunMinutes + requestTimeoutMs / 60_000

/** The gate the run hands its proposals to; a test passes a fake one. */
export interface DocsAgentGate {
	checkProposals(db: Database, proposals: readonly Proposal[]): Promise<GateCheck[]>
	applyProposals(db: Database, proposals: readonly Proposal[], checks: readonly GateCheck[], options: ApplyOptions): Promise<ProposalOutcome[]>
	/** Keeps as drafts, without checking them, the proposals of a run that ends before the gate stored them. */
	keepProposals(db: Database, proposals: readonly Proposal[], options: Pick<ApplyOptions, 'author'>): Promise<ProposalOutcome[]>
}

/** Why the loop stopped: the model called `finish`, ended without it, or a limit of the run. */
export type DocsAgentStop = 'context' | 'end_turn' | 'finish' | DocsAgentLimit

/** A limit of the run: requests, output tokens (`tokens`), input tokens weighted by their price (`input`) or time. */
export type DocsAgentLimit = 'input' | 'time' | 'tokens' | 'turns'

/** Progress of a run, for a log: never the text of a document or of the model. */
export type DocsAgentEvent = { readonly type: 'start'; readonly runId: number; readonly model: string; readonly changedFacts: number | null } | { readonly type: 'turn'; readonly turn: number } | { readonly type: 'tool'; readonly turn: number; readonly name: string; readonly files: readonly string[]; readonly error: boolean } | { readonly type: 'limit'; readonly reason: DocsAgentLimit } | { readonly type: 'gate'; readonly proposals: number; readonly dryRun: boolean } | { readonly type: 'published'; readonly snapshotId: number }

/** Options of {@link runDocsAgent}. */
export interface DocsAgentOptions {
	readonly db?: Database
	/** What started the run, such as `manual`, `release` or `schedule`: 1 to 64 characters. */
	readonly trigger: string
	/** The API client; one from `ANTHROPIC_API_KEY` by default. */
	readonly client?: ClaudeClient
	/** Requests to the API at most; {@link maxTurns} by default. */
	readonly maxTurns?: number
	/** Output tokens of the run at most; {@link maxRunOutputTokens} by default. */
	readonly maxOutputTokens?: number
	/** Input tokens of the run at most, weighted by their price ({@link weightedInputTokens}); {@link maxRunInputTokens} by default. */
	readonly maxInputTokens?: number
	/**
	 * Interrupts the run, such as on a SIGTERM: it stops at the next turn or proposal, the request in
	 * flight is aborted, the run is recorded `failed` and {@link DocsAgentInterruptedError} is thrown.
	 */
	readonly signal?: AbortSignal
	/**
	 * Reviews the pages that have gone longest without it ({@link choosePages}) instead of working on
	 * what the code changed. It leaves the facts, the drafts and the pending work for the other runs.
	 */
	readonly review?: boolean
	/** Only check the proposals: nothing is stored but the record of the run, which keeps no facts. */
	readonly dryRun?: boolean
	/** `false` leaves the published revisions for the next publication instead of publishing a snapshot. */
	readonly publish?: boolean
	readonly onEvent?: (event: DocsAgentEvent) => void
	/** The gate; {@link checkProposals} and {@link applyProposals} by default. */
	readonly gate?: DocsAgentGate
	/** The text of each code fact by id; {@link codeFactTexts} in the run's source context by default. */
	readonly factTexts?: () => Promise<ReadonlyMap<string, string>>
	/** The repository root that the code tools read; the repository of this package by default. */
	readonly root?: string
}

/** What a completed run did. */
export interface DocsAgentRunResult {
	readonly runId: number
	readonly model: string
	readonly summary: string
	readonly suggestions: readonly string[]
	/** What the run did not get to, for the next one. */
	readonly remaining: readonly string[]
	/** The pages that a review covered. */
	readonly reviewed: readonly string[]
	/** What the gate did with each proposal; empty in a dry run. */
	readonly outcomes: readonly ProposalOutcome[]
	/** The checks of the gate, which is all a dry run gives. */
	readonly checks: readonly GateCheck[]
	/** Facts that differ from the last completed run, or `null` without one. */
	readonly changedFacts: number | null
	readonly usage: AgentRunUsage
	readonly snapshotId: number | null
	readonly turns: number
	readonly stoppedBy: DocsAgentStop
	/** The limit the run reached, also when the model then ended it with `finish`, or `null`. */
	readonly limit: DocsAgentLimit | null
	readonly dryRun: boolean
}

const messageOf = (error: unknown): string => (error instanceof Error ? `${error.name}: ${error.message}` : String(error))

/** The model declined to continue: nothing of its turn is run. */
export class DocsAgentRefusalError extends Error {
	override readonly name = 'DocsAgentRefusalError'
}

/** The run was interrupted through {@link DocsAgentOptions.signal}. */
export class DocsAgentInterruptedError extends Error {
	override readonly name = 'DocsAgentInterruptedError'
}

/**
 * Runs the agent once. Only one run is going at a time: {@link AgentRunBusyError} when another one
 * is. A run that fails is recorded `failed` and the error is thrown again; it stores no facts, so
 * the next run compares with the same baseline. A completed run stores the facts only when the model
 * ended it with `finish` before any limit: a run cut by a limit, or ended only because a limit told
 * the model to, leaves the changes for the next one too. The report of the run records each outcome
 * of the gate as it is stored, so a run that fails or dies meanwhile still says what it published.
 *
 * A run goes on where the last one stopped ({@link readPendingWork}): the drafts it left to continue
 * are proposals from the start, so they reach the gate also when the model does nothing with them. A
 * run that fails or is interrupted keeps its proposals for the next one. A dry run stores neither.
 */
export async function runDocsAgent(options: DocsAgentOptions): Promise<DocsAgentRunResult> {
	const db = options.db ?? database()
	const client = options.client ?? createClaudeClient()
	const gate = options.gate ?? { checkProposals, applyProposals, keepProposals }
	const emit = (event: DocsAgentEvent): void => options.onEvent?.(event)
	const { signal } = options
	const interrupted = (): void => {
		if (signal?.aborted) throw new DocsAgentInterruptedError('The run was interrupted')
	}
	interrupted()
	const run = await startAgentRun(db, { trigger: options.trigger, model: client.model })
	const usage = { inputTokens: 0, outputTokens: 0, cacheReadTokens: 0, cacheWriteTokens: 0, requests: 0 }
	let report: AgentRunReport = {}
	let proposed: ReadonlyMap<string, Proposal> = new Map()
	let resumed: ReadonlyMap<string, Proposal> = new Map()
	let reviewed: ReadonlySet<string> = new Set()
	/** A dry run stores no text, so its pages are still to be reviewed. */
	const reviewedReport = (): Pick<AgentRunReport, 'reviewed'> => (reviewed.size && !options.dryRun ? { reviewed: [...reviewed] } : {})
	try {
		const state = await readDocumentationState(db)
		const context = createSourceContext(state.documents, 'es')
		const texts = await withSourceContext(context, options.factTexts ?? codeFactTexts)
		const facts = await codeFacts(texts)
		const previous = await lastCompletedFacts(db)
		const changes: FactChanges | null = previous ? diffFacts(previous, facts) : null
		const changedFacts = changes ? changedFactCount(changes) : null
		const pending = await readPendingWork(db, agentAuthor)
		// A page with a draft to continue is left to the run that continues it.
		const drafted = new Set(pending.proposals.map((proposal) => proposal.file))
		const pages = options.review ? choosePages((await reviewCandidates(db)).filter((page) => !drafted.has(page.file))) : null
		const keepsRemaining = !options.dryRun && !pages
		// Until the model says what remains, it is what the last run left.
		report = { ...(changedFacts === null ? {} : { changedFacts }), ...(keepsRemaining ? { remaining: pending.remaining } : {}) }
		emit({ type: 'start', runId: run.id, model: client.model, changedFacts })

		const tools = createAgentTools(createWorkspace({ db, state, context, facts: texts, changes, ...(pages ? { reviewFiles: new Set(pages.map((page) => page.file)) } : {}), ...(options.root ? { root: options.root } : {}), checkProposals: (proposals) => gate.checkProposals(db, proposals) }))
		if (!pages) for (const proposal of pending.proposals) tools.state.proposals.set(proposal.file, proposal)
		proposed = tools.state.proposals
		reviewed = tools.state.reviewed
		resumed = new Map(tools.state.proposals)
		const loop = await converse({ client, tools, brief: pages ? reviewBrief(pages) : runBrief({ trigger: options.trigger, changes, pending }), usage, emit, maxTurns: options.maxTurns ?? maxTurns, maxOutputTokens: options.maxOutputTokens ?? maxRunOutputTokens, maxInputTokens: options.maxInputTokens ?? maxRunInputTokens, interrupted, ...(signal ? { signal } : {}) })
		const finish = tools.state.finish
		const summary = finish?.summary ?? (loop.lastText ? plainText(loop.lastText).slice(0, maxSummaryChars) : 'The agent ended without a summary.')
		const suggestions = finish?.suggestions ?? []
		const proposals = [...tools.state.proposals.values()]
		const remaining = finish?.remaining ?? (pages ? [] : pending.remaining)
		report = { ...report, suggestions, ...(keepsRemaining ? { remaining } : {}), ...reviewedReport() }

		emit({ type: 'gate', proposals: proposals.length, dryRun: options.dryRun === true })
		interrupted()
		const checks = proposals.length ? await gate.checkProposals(db, proposals) : []
		let outcomes: readonly ProposalOutcome[] = []
		let snapshotId: number | null = null
		if (!options.dryRun) {
			interrupted()
			const stored: ProposalOutcome[] = []
			const record = async (outcome: ProposalOutcome): Promise<void> => {
				stored.push(outcome)
				report = { ...report, outcomes: [...stored] }
				try {
					await updateAgentRunReport(db, run.id, report)
				} catch {
					// Only progress: the report in memory is still stored when the run ends.
				}
			}
			outcomes = proposals.length ? await gate.applyProposals(db, proposals, checks, { author: agentAuthor, onOutcome: record, unfinished: !finish || loop.limit !== null, ...(signal ? { signal } : {}) }) : []
			report = { ...report, outcomes }
			// A skill file is not shown by the site, so publishing one needs no snapshot.
			const shown = outcomes.filter((outcome) => (outcome.action === 'published' || outcome.action === 'created') && !isSkillFile(outcome.file)).length
			interrupted()
			if (shown && options.publish !== false) {
				const published = await publishDocumentation(db, { publishedBy: agentAuthor, note: `Run ${run.id} of the documentation agent: ${shown} documents` })
				snapshotId = published.snapshotId
				emit({ type: 'published', snapshotId })
			}
		}
		// The baseline moves only when the model reviewed the changes to the end, not because a limit told it to finish, and the proposals were stored.
		const keepFacts = loop.stoppedBy === 'finish' && loop.limit === null && !options.dryRun && !pages
		await finishAgentRun(db, run.id, {
			status: 'completed',
			summary: options.dryRun ? `Dry run: ${summary}` : summary,
			report,
			usage,
			...(keepFacts ? { facts } : {}),
			...(snapshotId === null ? {} : { snapshotId }),
		})
		return { runId: run.id, model: client.model, summary, suggestions, remaining, reviewed: [...reviewed], outcomes, checks, changedFacts, usage, snapshotId, turns: loop.turns, stoppedBy: loop.stoppedBy, limit: loop.limit, dryRun: options.dryRun === true }
	} catch (error) {
		report = { ...report, ...reviewedReport() }
		// Whatever failed after the signal, such as the request it aborted, failed because of it.
		const failure = signal?.aborted && !(error instanceof DocsAgentInterruptedError) ? new DocsAgentInterruptedError('The run was interrupted', { cause: error }) : error
		if (!options.dryRun) {
			const stored = new Set(report.outcomes?.map((outcome) => outcome.file))
			// A proposal that the run only took up again is still the draft it was.
			const unstored = [...proposed.values()].filter((proposal) => !stored.has(proposal.file) && resumed.get(proposal.file) !== proposal)
			try {
				if (unstored.length) report = { ...report, outcomes: [...(report.outcomes ?? []), ...(await gate.keepProposals(db, unstored, { author: agentAuthor }))] }
			} catch {
				// The original error matters more, such as a database that is gone.
			}
		}
		const reason = signal?.aborted && signal.reason instanceof Error ? ` (${signal.reason.message})` : ''
		try {
			await finishAgentRun(db, run.id, { status: 'failed', error: `${messageOf(failure)}${reason}`, report, usage })
		} catch {
			// The original error matters more; a run left `running` is marked failed by the next one after a while.
		}
		throw failure
	}
}

/** Input of {@link converse}. */
interface Conversation {
	readonly client: ClaudeClient
	readonly tools: ReturnType<typeof createAgentTools>
	/** The first user message. */
	readonly brief: string
	readonly usage: { inputTokens: number; outputTokens: number; cacheReadTokens: number; cacheWriteTokens: number; requests: number }
	readonly emit: (event: DocsAgentEvent) => void
	readonly maxTurns: number
	readonly maxOutputTokens: number
	readonly maxInputTokens: number
	/** Throws {@link DocsAgentInterruptedError} once the run is interrupted. */
	readonly interrupted: () => void
	readonly signal?: AbortSignal
}

/** What {@link converse} ended with. */
interface ConversationEnd {
	readonly turns: number
	readonly stoppedBy: DocsAgentStop
	/** The limit reached before the end, also when the model then called `finish`. */
	readonly limit: DocsAgentLimit | null
	readonly lastText: string
}

/** What the loop answers to the tool calls of a turn beyond {@link maxToolCallsPerTurn}. */
const tooManyCallsNotice = `Not run: too many tool calls in one turn; at most ${maxToolCallsPerTurn} run per turn. Call it again in the next turn if you still need it.`

/**
 * The loop of requests and tool calls. It ends when the model calls `finish`, when it ends a turn
 * without it a second time, or at a limit: the model is told once to finish and gets one more turn.
 * Each assistant message goes back unchanged, thinking blocks included, and every `tool_use` gets its
 * `tool_result`, also one that does not run. Every request ends at {@link runDeadlineMinutes} or
 * when the run is interrupted.
 */
async function converse(input: Conversation): Promise<ConversationEnd> {
	const { client, tools, usage, emit } = input
	if (!Number.isSafeInteger(input.maxTurns) || input.maxTurns < 1) throw new RangeError('maxTurns must be a positive integer')
	const system = systemPrompt()
	const messages: MessageParam[] = [{ role: 'user', content: input.brief }]
	let reminded = false
	let limit: DocsAgentLimit | null = null
	const deadline = Date.now() + maxRunMinutes * 60_000
	const runDeadline = AbortSignal.timeout(runDeadlineMinutes * 60_000)
	const signal = input.signal ? AbortSignal.any([input.signal, runDeadline]) : runDeadline
	let lastText = ''
	const end = (turns: number, stoppedBy: DocsAgentStop): ConversationEnd => ({ turns, stoppedBy, limit, lastText })
	for (let turn = 1; ; turn++) {
		input.interrupted()
		emit({ type: 'turn', turn })
		const response = await client.messages({ system, tools: tools.definitions, messages, signal })
		usage.requests++
		usage.inputTokens += response.usage.inputTokens
		usage.outputTokens += response.usage.outputTokens
		usage.cacheReadTokens += response.usage.cacheReadTokens
		usage.cacheWriteTokens += response.usage.cacheWriteTokens
		messages.push({ role: 'assistant', content: response.content })
		lastText = responseText(response.content) || lastText
		const { stopReason } = response
		// A refusal can cut a tool call in half: nothing of this turn runs.
		if (stopReason === 'refusal') throw new DocsAgentRefusalError('The model declined to continue the run')
		// Only server tools pause a turn, and the agent has none: resuming it would send the assistant message as the last one.
		if (stopReason === 'pause_turn') throw new Error('The API paused the turn (pause_turn), which only server tools do; the agent has none, so the run cannot go on')
		if (stopReason === 'model_context_window_exceeded') return end(turn, 'context')

		const results: ContentBlock[] = []
		const calls = response.content.filter(isToolUse)
		if (stopReason === 'max_tokens') {
			// A call cut at the output limit may have a truncated input: it is answered, never run.
			for (const call of calls) results.push(toolResult(call.id, { content: cutOffNotice, isError: true, files: [] }))
			if (!calls.length) results.push({ type: 'text', text: cutOffNotice })
		} else {
			for (const [index, call] of calls.entries()) {
				if (index >= maxToolCallsPerTurn) {
					results.push(toolResult(call.id, { content: tooManyCallsNotice, isError: true, files: [] }))
					continue
				}
				const result = await tools.run(call.name, call.input)
				emit({ type: 'tool', turn, name: tools.has(call.name) ? call.name : 'unknown', files: result.files, error: result.isError })
				results.push(toolResult(call.id, result))
			}
			if (tools.state.finish) return end(turn, 'finish')
			if (!calls.length) {
				if (reminded) return end(turn, 'end_turn')
				reminded = true
				results.push({ type: 'text', text: finishReminder })
			}
		}
		if (limit) return end(turn, limit)
		if (turn >= input.maxTurns) {
			limit = 'turns'
			return end(turn, 'turns')
		}
		const reached = reachedLimit(input, usage, turn, deadline)
		if (reached) {
			limit = reached
			emit({ type: 'limit', reason: reached })
			results.push({ type: 'text', text: limitNotice })
		}
		if (results.length) messages.push({ role: 'user', content: results })
	}
}

/** The limit that the next turn would pass, or `null`: requests, output tokens, input tokens, then time. */
function reachedLimit(input: Conversation, usage: Conversation['usage'], turn: number, deadline: number): DocsAgentLimit | null {
	if (turn + 1 >= input.maxTurns) return 'turns'
	if (usage.outputTokens >= input.maxOutputTokens) return 'tokens'
	if (weightedInputTokens(usage) >= input.maxInputTokens) return 'input'
	return Date.now() >= deadline ? 'time' : null
}
