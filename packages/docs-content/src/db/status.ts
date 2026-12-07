import type { DivergenceState } from '../diff'
import type { Queryable } from './pool'
import type { SourceFilter, SourceRecord } from './sources'

import { gitFileExists, readGitFile } from '../content/repository'
import { databaseDivergence, divergence } from '../diff'
import { database } from './pool'
import { listSources } from './sources'

/** A source with how its published revision relates to Git now, without the diff. */
export interface SourceStatus extends SourceRecord {
	/** {@link DivergenceState} of a Markdown source, or `null` for a `.meeko` page, which has no text here. */
	readonly state: DivergenceState | null
	/** Git differs from the Markdown of the last import: import the sources again. */
	readonly importStale: boolean
	/** Lines the published revision adds to and removes from Git. */
	readonly added: number
	readonly removed: number
}

/**
 * The sources of {@link listSources} with their divergence, in one query for their published
 * revisions and one read of each Markdown file of Git: the overview of the dashboard, which
 * {@link sourceDivergence} would make one query per source. The diff itself stays in
 * `sourceDivergence`. A source of the database (`origin` `database`) never reads Git: it is
 * `database`, and its lines are those of its published revision over its base text.
 */
export async function listSourceStatuses(db: Queryable = database(), filter: SourceFilter = {}): Promise<SourceStatus[]> {
	const sources = await listSources(db, filter)
	const ids = sources.filter((source) => source.publishedRevisionId !== null).map((source) => source.publishedRevisionId!)
	const published = new Map<number, { readonly markdown: string; readonly baseHash: string | null; readonly base: string | null }>()
	if (ids.length) {
		// The base text only for the sources of the database, the only ones that compare with it.
		const result = await db.query<{ id: string; markdown: string; base_hash: string | null; base_markdown: string | null }>(
			`SELECT r.id, r.markdown, r.base_hash, CASE WHEN s.origin = 'database' THEN s.base_markdown END AS base_markdown
			FROM docs_revisions AS r JOIN docs_sources AS s ON s.id = r.source_id WHERE r.id = ANY($1::bigint[])`,
			[ids],
		)
		for (const row of result.rows) published.set(Number(row.id), { markdown: row.markdown, baseHash: row.base_hash, base: row.base_markdown })
	}
	return sources.map((source): SourceStatus => {
		if (source.file === null) return { ...source, state: null, importStale: false, added: 0, removed: 0 }
		if (source.origin === 'database') {
			const revision = source.publishedRevisionId === null ? null : (published.get(source.publishedRevisionId) ?? null)
			const { state, importStale, added, removed } = databaseDivergence({ base: revision?.base ?? null, published: revision?.markdown ?? null, file: source.file })
			return { ...source, state, importStale, added, removed }
		}
		const git = gitFileExists(source.file) ? readGitFile(source.file) : null
		const revision = source.publishedRevisionId === null ? null : (published.get(source.publishedRevisionId) ?? null)
		const { state, importStale, added, removed } = divergence({ git, importedHash: source.baseHash, published: revision, file: source.file })
		return { ...source, state, importStale, added, removed }
	})
}
