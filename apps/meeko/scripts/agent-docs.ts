// Runs the documentation agent once: it reads the code and the documents of the database, proposes
// edits through the Claude API, and the gate publishes what passes its checks and keeps the rest as
// drafts. It first takes up what the last run left unfinished. Needs DATABASE_URL and ANTHROPIC_API_KEY (DOCS_AGENT_MODEL picks another model).
//
//   bun run --filter meeko-site docs:agent [--dry-run] [--no-publish] [--trigger <name>] [--if-configured] [--requests | --review]
//
// --dry-run only reports what the gate would decide; --no-publish stores the revisions without
// rendering a snapshot; --if-configured exits 0 without a key, so a release step can always call it.
// A run that is not a dry run serves the run requested from the dashboard, if there is one (its
// trigger is then `request`); --requests runs only to serve one, and does nothing without it. The
// request of a release (scripts/request-agent-run.ts) runs with `--requests` within its own budget,
// once the code of this process is the one of that release.
// The scheduled run (`--trigger schedule`) is followed by a review of the oldest pages (`agent/review`)
// when DOCS_AGENT_REVIEW_TOKENS gives it a daily budget; --review runs only that review, which without
// the variable has the limits of any run.
// A SIGTERM or SIGINT (a container that stops, Ctrl+C) interrupts the run: it is recorded as failed
// instead of staying `running` and blocking the next run until it is taken for dead.
import type { DocsAgentEvent, DocsAgentRunResult } from 'meeko-docs-content/agent/run'
import type { AgentRunRequest } from 'meeko-docs-content/db'

import { withContent } from './content.ts'

/** How long an interrupted run may take to record itself as failed before the process exits anyway. */
const interruptGraceMs = 8_000

/** Text for the terminal without control characters: the summary, suggestions and problems quote model text. */
const clean = (text: unknown): string => String(text).replace(/[\u0000-\u0008\u000B-\u001F\u007F-\u009F]/g, '')

const usage = 'Usage: docs:agent [--dry-run] [--no-publish] [--trigger <name>] [--if-configured] [--requests | --review]'

/** The flags of the command line, or `null` after printing why they are wrong. */
function parseArguments(args: readonly string[]) {
	const options = { dryRun: false, publish: true, trigger: 'manual', ifConfigured: false, requests: false, review: false }
	for (let index = 0; index < args.length; index++) {
		const arg = args[index]
		const next = args[index + 1]
		if (arg === '--dry-run') options.dryRun = true
		else if (arg === '--no-publish') options.publish = false
		else if (arg === '--if-configured') options.ifConfigured = true
		else if (arg === '--requests') options.requests = true
		else if (arg === '--review') options.review = true
		else if (arg === '--trigger' && next) {
			options.trigger = next
			index++
		} else {
			console.error(`Unknown argument: ${arg}\n${usage}`)
			return null
		}
	}
	if (options.requests && options.dryRun) {
		console.error(`A dry run never serves a request of the dashboard: --requests and --dry-run do not go together.\n${usage}`)
		return null
	}
	if (options.requests && options.review) {
		console.error(`A review serves no request: --requests and --review do not go together.\n${usage}`)
		return null
	}
	return options
}

const options = parseArguments(process.argv.slice(2))
if (!options) {
	process.exitCode = 1
} else {
	await withContent(async (load) => {
		// After withContent, which loads apps/meeko/.env when the environment has no DATABASE_URL.
		const { apiKeyVariable } = await load('meeko-docs-content/agent/client')
		if (!process.env[apiKeyVariable]?.trim()) {
			if (options.ifConfigured) console.log(`${apiKeyVariable} is not set: the documentation agent is skipped.`)
			else {
				console.error(`${apiKeyVariable} is not set: the documentation agent needs a key of the Claude API.`)
				process.exitCode = 1
			}
			return
		}
		const { runDocsAgent } = await load('meeko-docs-content/agent/run')
		const { runWithRequest } = await load('meeko-docs-content/agent/requests')
		const { budgetLeft, dailyBudget, limitsWithin } = await load('meeko-docs-content/agent/budget')
		const { requestedFor } = await load('meeko-docs-content/agent/release')
		const { reviewTokensVariable, reviewTrigger } = await load('meeko-docs-content/agent/review')
		const interruption = new AbortController()
		const interrupt = (signal: NodeJS.Signals) => {
			if (interruption.signal.aborted) return
			console.error(`${signal}: interrupting the documentation agent`)
			interruption.abort(new Error(signal))
			// The run stops at its next safe point; this only covers one stuck outside the requests.
			setTimeout(() => process.exit(1), interruptGraceMs).unref()
		}
		process.once('SIGTERM', interrupt)
		process.once('SIGINT', interrupt)
		try {
			const run = (trigger: string, tokenBudget: number | null = null, review = false) => runDocsAgent({ trigger, review, dryRun: options.dryRun, publish: options.publish, onEvent: report, signal: interruption.signal, ...(tokenBudget === null ? {} : limitsWithin(tokenBudget)) })
			/** Reviews the oldest pages within what is left of the budget of the day. */
			const review = async () => {
				const dailyTokens = dailyBudget(process.env, reviewTokensVariable)
				if (dailyTokens === null && !options.review) return
				const { database } = await load('meeko-docs-content/db')
				const tokens = dailyTokens === null ? null : await budgetLeft(database(), reviewTrigger, dailyTokens)
				if (dailyTokens !== null && tokens === null) {
					console.log('The budget of the reviews of the day is spent: no page is reviewed.')
					return
				}
				console.log('\nReview of the oldest pages')
				summarize(await run(reviewTrigger, tokens, true))
			}
			if (options.review) {
				await review()
				return
			}
			const accepts = async (request: AgentRunRequest) => {
				const { database, renderDocuments } = await load('meeko-docs-content/db')
				const { currentCodeFacts } = await load('meeko-docs-content/agent/facts')
				const accepted = requestedFor(request, await currentCodeFacts((await renderDocuments(database())).documents))
				if (!accepted) console.log(`Request ${request.id} is for the code of another release: it waits for it.`)
				return accepted
			}
			// A dry run stores nothing, so it never takes the place of a requested run.
			const served = options.dryRun ? { request: null, result: await run(options.trigger) } : await runWithRequest({ trigger: options.trigger, onlyRequested: options.requests, run, accepts })
			if (!served) {
				console.log('No run of the documentation agent is requested; nothing to do.')
				return
			}
			if (served.request) console.log(`Served request ${served.request.id} of ${clean(served.request.requestedBy)}.`)
			summarize(served.result)
			if (options.trigger === 'schedule' && !options.requests && !options.dryRun) await review()
		} catch (error) {
			if (error instanceof Error && error.name === 'AgentRunBusyError') {
				console.log('Another run of the documentation agent is in progress; nothing to do.')
				return
			}
			console.error(`The documentation agent failed: ${clean(error instanceof Error ? error.message : String(error))}`)
			process.exitCode = 1
		} finally {
			process.off('SIGTERM', interrupt)
			process.off('SIGINT', interrupt)
		}
	})
}

/** Prints the progress of the run: never the text of a document or of the model. */
function report(event: DocsAgentEvent): void {
	if (event.type === 'start') {
		const facts = event.changedFacts === null ? 'no baseline of code facts yet' : `${event.changedFacts} code facts changed since the last completed run`
		console.log(`Run ${event.runId} with ${event.model}: ${facts}`)
	} else if (event.type === 'tool') {
		console.log(`  turn ${event.turn}: ${event.name}${event.files.length ? ` ${event.files.join(', ')}` : ''}${event.error ? ' (error)' : ''}`)
	} else if (event.type === 'limit') {
		console.log(`  limit of ${event.reason === 'tokens' ? 'output tokens' : event.reason === 'input' ? 'input tokens' : event.reason} reached: asking the agent to finish`)
	} else if (event.type === 'gate') {
		console.log(`${event.dryRun ? 'Checking' : 'Applying'} ${event.proposals} proposals`)
	} else if (event.type === 'published') {
		console.log(`Published snapshot ${event.snapshotId}`)
	}
}

/** Prints what the run did with each proposal, its cost and its summary. */
function summarize(result: DocsAgentRunResult): void {
	const problems = (list: readonly string[]) => list.map((problem) => `\n      - ${clean(problem)}`).join('')
	if (result.dryRun) {
		for (const check of result.checks) console.log(`  ${clean(check.file)}: ${check.unchanged ? 'unchanged' : check.problems.length ? `would be a draft${problems(check.problems)}` : 'would pass'}`)
	} else {
		for (const outcome of result.outcomes) console.log(`  ${clean(outcome.file)}: ${outcome.action}${outcome.resumes ? ' (the next run continues it)' : ''}${problems(outcome.problems)}`)
	}
	const { usage } = result
	console.log(`Tokens: ${usage.inputTokens} input, ${usage.cacheReadTokens} read from cache, ${usage.cacheWriteTokens} written to cache, ${usage.outputTokens} output, in ${usage.requests} requests (${result.turns} turns, ended by ${result.stoppedBy}${result.limit && result.stoppedBy !== result.limit ? ` after the limit of ${result.limit}` : ''})`)
	console.log(result.snapshotId === null ? 'No snapshot published.' : `Snapshot ${result.snapshotId} published.`)
	if (result.reviewed.length) console.log(`Reviewed: ${result.reviewed.map(clean).join(', ')}`)
	console.log(`\nSummary: ${clean(result.summary)}`)
	if (result.remaining.length) console.log(`Left for the next run:\n${result.remaining.map((item) => `  - ${clean(item)}`).join('\n')}`)
	if (result.suggestions.length) console.log(`Suggestions for a person:\n${result.suggestions.map((item) => `  - ${clean(item)}`).join('\n')}`)
}
