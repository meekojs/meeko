// Where the last runs of the agent left the work, so the next one goes on instead of starting again:
// the drafts it may continue, the documents already published since the facts it compares with, and
// what the last run said it did not get to.
import type { AgentRunReport } from '../db/agent-runs'
import type { Queryable } from '../db/pool'
import type { Proposal } from './gate'

import { reportsSinceFacts } from '../db/agent-runs'
import { documentDraftsBy } from '../db/document-drafts'
import { listResumableDrafts } from '../db/revisions'
import { maxProposalsPerRun, withoutReasons } from './gate'

/** Drafts that one run takes up again at most: the rest of its proposals are for new work. */
export const maxResumedProposals = Math.floor(maxProposalsPerRun * 0.6)

/** What the previous runs left for this one. */
export interface PendingWork {
	/** The drafts to continue, as the proposals they were: the pages that do not exist yet first. */
	readonly proposals: readonly Proposal[]
	/** The files published or created since the facts that this run compares with. */
	readonly done: readonly string[]
	/** What the last run said it did not get to, one item each. */
	readonly remaining: readonly string[]
}

/** The files that the gate published or created in `reports`, each once. */
function publishedFiles(reports: readonly AgentRunReport[]): string[] {
	const files = reports.flatMap((report) => (report.outcomes ?? []).filter((outcome) => outcome.action === 'published' || outcome.action === 'created').map((outcome) => outcome.file))
	return [...new Set(files)].sort()
}

/** Reads what the previous runs of `author` left. */
export async function readPendingWork(db: Queryable, author: string): Promise<PendingWork> {
	const created = await documentDraftsBy(db, author, maxResumedProposals)
	const edits = await listResumableDrafts(db, author, maxResumedProposals - created.length)
	const { baseline, since } = await reportsSinceFacts(db)
	return {
		proposals: [...created.map(({ file, markdown, note }) => ({ file, markdown, note })), ...edits.map(({ file, markdown, note, baseHash }) => ({ file, markdown, note: withoutReasons(note), baseHash }))],
		done: publishedFiles(since),
		remaining: [...since, ...(baseline ? [baseline] : [])].find((report) => report.remaining !== undefined)?.remaining ?? [],
	}
}
