// A job of the dashboard, in its own process: `node scripts/content-job.ts import|publish|health|agent`.
// The modules of meeko-docs-content are TypeScript with extensionless imports, so Vite loads them
// as `meeko build` does, without a server (as apps/meeko/scripts/content.ts). Its last line is the
// result as JSON after the marker of server/dashboard/jobs.ts: a technical summary in English and the
// facts, which the dashboard says in the language of its page. The log itself is English.
import type { DocsAgentEvent, DocsAgentRunResult } from 'meeko-docs-content/agent/run'
import type { SnapshotConflictError } from 'meeko-docs-content/db'

import { existsSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createServer } from 'vite'

import { moduleLoader } from './modules.ts'
import { exitWithParent } from './parent-guard.ts'

// Started by the dashboard with an IPC channel: end with it, even in the middle of a render.
exitWithParent()

const marker = '@@dashboard-result '
/** How long an interrupted run of the agent may take to store its proposals before the process exits anyway. */
const interruptGraceMs = 8_000
const app = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const kind = process.argv[2]
if (!['import', 'publish', 'health', 'agent'].includes(kind ?? '')) {
	console.error(`Unknown job: ${kind}. Use import, publish, health or agent.`)
	process.exit(2)
}

const envFile = join(app, '.env')
if (existsSync(envFile) && !process.env.DATABASE_URL) process.loadEnvFile(envFile)

const vite = await createServer({
	root: app,
	configFile: false,
	logLevel: 'error',
	appType: 'custom',
	// No HMR WebSocket: with only `hmr: false` Vite still opens one, on a port another server may hold.
	server: { middlewareMode: true, hmr: false, ws: false, watch: null },
	optimizeDeps: { noDiscovery: true, include: [] },
})
const load = moduleLoader(vite)

/** The database of the job, in the schema of DASHBOARD_DATABASE_SCHEMA when it is set. */
async function openDatabase() {
	const { createDatabase } = await load('meeko-docs-content/db')
	const schema = process.env.DASHBOARD_DATABASE_SCHEMA?.trim()
	return createDatabase(schema ? { searchPath: schema } : {})
}

/** Text for the log without control characters: the summary of a run quotes model text. */
const clean = (text: unknown) => String(text).replace(/[\u0000-\u0008\u000B-\u001F\u007F-\u009F]/g, '')

/** How many proposals of a run ended in each action. */
function countOutcomes(outcomes: DocsAgentRunResult['outcomes']) {
	const counts = { published: 0, created: 0, draft: 0, rejected: 0, unchanged: 0 }
	for (const outcome of outcomes) if (outcome.action in counts) counts[outcome.action]++
	return counts
}

/**
 * What the gate would do with each proposal of a dry run, in the actions it would take
 * (`applyProposals`): a document that exists is published or, with problems, left as a draft; one
 * that does not exist is created or, with problems, kept as a draft, unless its file may not be created.
 */
function countChecks(checks: DocsAgentRunResult['checks']) {
	const counts = { published: 0, created: 0, draft: 0, rejected: 0, unchanged: 0 }
	for (const check of checks) {
		if (check.unchanged) counts.unchanged++
		else if (check.existing) counts[check.problems.length ? 'draft' : 'published']++
		else counts[!check.problems.length ? 'created' : check.creatable ? 'draft' : 'rejected']++
	}
	return counts
}

/** What the run did with each proposal, one line each with its problems: the live log is all a dry run leaves. */
function reportProposals(run: DocsAgentRunResult) {
	const problems = (list: readonly string[]) => list.map((problem) => `\n      - ${clean(problem)}`).join('')
	if (run.dryRun) for (const check of run.checks) console.log(`  ${clean(check.file)}: ${check.unchanged ? 'unchanged' : check.problems.length ? `would not pass${problems(check.problems)}` : 'would pass'}`)
	else for (const outcome of run.outcomes) console.log(`  ${clean(outcome.file)}: ${outcome.action}${problems(outcome.problems)}`)
}

/** The progress of a run of the agent, as a line of the log: never the text of a document or of the model. */
function reportAgentEvent(event: DocsAgentEvent) {
	if (event.type === 'start') {
		const changed = event.changedFacts === null ? 'no baseline of code facts yet' : `${event.changedFacts} code facts changed since the last completed run`
		console.log(`Run ${event.runId} with ${event.model}: ${changed}`)
	} else if (event.type === 'tool') console.log(`  turn ${event.turn}: ${event.name}${event.files.length ? ` ${event.files.map(clean).join(', ')}` : ''}${event.error ? ' (error)' : ''}`)
	else if (event.type === 'limit') console.log(`  limit of ${event.reason} reached: asking the agent to finish`)
	else if (event.type === 'gate') console.log(`${event.dryRun ? 'Checking' : 'Applying'} ${event.proposals} proposals`)
	else if (event.type === 'published') console.log(`Published snapshot ${event.snapshotId}`)
}

/** Whether another activation of a snapshot won while this publication rendered. */
const isSnapshotConflict = (error: unknown): error is SnapshotConflictError => error instanceof Error && error.name === 'SnapshotConflictError'

let db: Awaited<ReturnType<typeof openDatabase>> | undefined
try {
	const started = Date.now()
	let result: { summary: string; facts: Record<string, unknown>; health?: unknown } | null
	if (kind === 'health') {
		console.log('Checking the reference, the exports and the links of the documentation…')
		db = await openDatabase()
		const { documentationHealth } = await load('meeko-docs-content/health')
		const health = await documentationHealth(db)
		const facts = { kind: 'health', pending: health.pendingReferences.length, exports: health.undocumentedExports.length, reference: health.referenceProblems.length, broken: health.brokenLinks.length, links: health.checked.links }
		result = { summary: `${facts.pending} pending references, ${facts.exports} exports without a page, ${facts.reference} problems of the reference pages and ${facts.broken} broken links out of ${facts.links} links`, facts, health }
	} else if (kind === 'agent') {
		const dryRun = process.env.DASHBOARD_AGENT_DRY_RUN === '1'
		console.log(`Running the documentation agent${dryRun ? ' (dry run: nothing is stored but the record of the run)' : ''}…`)
		db = await openDatabase()
		const { runDocsAgent } = await load('meeko-docs-content/agent/run')
		// The dashboard stops a run that exceeds its time or when it closes (SIGTERM): the run keeps its
		// proposals for the next one and records itself as failed, because one left `running` blocks the next.
		const interruption = new AbortController()
		process.once('SIGTERM', () => {
			interruption.abort(new Error('the dashboard stopped the job'))
			setTimeout(() => process.exit(143), interruptGraceMs).unref()
		})
		try {
			const run = await runDocsAgent({
				db,
				trigger: 'dashboard',
				dryRun,
				signal: interruption.signal,
				onEvent: reportAgentEvent,
			})
			reportProposals(run)
			const { usage } = run
			console.log(`Tokens: ${usage.inputTokens} input, ${usage.outputTokens} output, in ${usage.requests} requests (${run.turns} turns, ended by ${run.stoppedBy})`)
			const facts = { kind: 'agent', runId: run.runId, dryRun, counts: dryRun ? countChecks(run.checks) : countOutcomes(run.outcomes), snapshotId: run.snapshotId }
			result = { summary: `Run ${run.runId} ${dryRun ? '(dry run) ' : ''}ended by ${run.stoppedBy}: ${dryRun ? run.checks.length : run.outcomes.length} proposals${run.snapshotId === null ? ', no snapshot published' : `, snapshot ${run.snapshotId} published`}`, facts }
		} catch (error) {
			if (!(error instanceof Error && error.name === 'AgentRunBusyError')) throw error
			console.error('Another run of the documentation agent is in progress.')
			console.log(marker + JSON.stringify({ summary: 'Another run of the documentation agent is in progress; nothing was started.', facts: { kind: 'agentBusy' } }))
			process.exitCode = 5
			result = null
		}
	} else if (kind === 'import') {
		console.log('Updating the changelog and the .meeko pages of ui and i18n from Git…')
		db = await openDatabase()
		const { importRepositorySources } = await load('meeko-docs-content/db')
		const imported = await importRepositorySources(db)
		console.log(JSON.stringify(imported))
		const facts = { kind: 'import', inserted: imported.inserted, updated: imported.updated, unchanged: imported.unchanged, removed: imported.removed, restored: imported.restored, skipped: imported.skipped }
		result = { summary: `${facts.inserted} new, ${facts.updated} updated, ${facts.unchanged} unchanged, ${facts.removed} removed, ${facts.restored} restored and ${facts.skipped} skipped`, facts }
	} else {
		const publishedBy = process.env.DASHBOARD_PUBLISHED_BY?.trim() || 'dashboard'
		const note = process.env.DASHBOARD_PUBLISH_NOTE?.trim() || undefined
		console.log(`Rendering the documentation in Spanish and English with the published revisions (by ${publishedBy})…`)
		db = await openDatabase()
		const { publishDocumentation } = await load('meeko-docs-content/db')
		// After this line a rollback or another publication makes this one a conflict (the e2e waits for it).
		const onRender = ({ activeSnapshotId, revisions }: { activeSnapshotId: number | null; revisions: number }) => console.log(`Over the active snapshot ${activeSnapshotId === null ? '(none)' : '#' + activeSnapshotId}, with ${revisions} published ${revisions === 1 ? 'revision' : 'revisions'}.`)
		const published = await publishDocumentation(db, { publishedBy, onRender, ...(note ? { note } : {}) })
		const english = published.locales?.en ?? { pages: 0, translation: { translated: 0, outdated: 0, missing: 0 } }
		const facts = {
			kind: 'publish',
			snapshotId: published.snapshotId,
			pages: published.pages,
			revisions: published.revisions.length,
			locales: { es: published.locales?.es?.pages ?? published.pages, en: english.pages },
			translation: { translated: english.translation.translated, outdated: english.translation.outdated, missing: english.translation.missing },
		}
		const revisions = facts.revisions ? `, ${facts.revisions} with published revisions` : ''
		result = { summary: `Snapshot ${facts.snapshotId} published and active with ${facts.pages} pages (${facts.locales.es} es, ${facts.locales.en} en)${revisions}`, facts }
	}
	console.log(`Finished in ${((Date.now() - started) / 1000).toFixed(1)} s.`)
	if (result) console.log(marker + JSON.stringify(result))
} catch (error) {
	if (isSnapshotConflict(error)) {
		// A rollback or another publication changed the active snapshot during the render: nothing
		// was stored, and the dashboard offers to publish again over the new state.
		const from = error.expected === null ? 'none' : `#${error.expected}`
		const to = error.actual === null ? 'none' : `#${error.actual}`
		// The same id on both sides: a rollback to another snapshot and back, or a new activation of it.
		const change = error.expected === error.actual ? `snapshot ${from} was activated again` : `the active snapshot changed from ${from} to ${to}`
		console.error(error.message)
		const facts = { kind: 'conflict', expected: error.expected ?? null, actual: error.actual ?? null }
		console.log(marker + JSON.stringify({ summary: `Conflict: ${change} while rendering. Nothing was stored; publish again.`, facts, conflict: true }))
		process.exitCode = 3
	} else {
		// A run of the agent can quote model text in its error: no control characters in the log.
		console.error(kind === 'agent' ? clean(error instanceof Error ? error.message : String(error)) : error instanceof Error ? (error.stack ?? error.message) : String(error))
		process.exitCode = 1
	}
} finally {
	try {
		await db?.end()
	} finally {
		await vite.close()
	}
}
