import type { DocsLocale } from '../locale'
import type { SourceKind } from '../sources/discover'
import type { Queryable } from './pool'

import { readTranslation } from '../content/i18n'
import { translationTitle } from '../sources/discover'
import { skillRelativeFile, skillTitle } from '../sources/skill'

interface ShownRow {
	id: string
	path: string
	locale: DocsLocale
	kind: SourceKind
	title: string
	source_file: string
	markdown: string
	original_title: string | null
}

/** The title of the text a source shows, with the rules that give it one when it is imported or created. */
function shownTitle(row: ShownRow): string {
	if (row.kind === 'skill') return skillTitle(row.markdown, skillRelativeFile(row.source_file) ?? row.source_file)
	// A reference page without `title` is named by its slug, and a translation of it by its original.
	const fallback = row.original_title ?? row.path.slice(row.path.lastIndexOf('/') + 1)
	return translationTitle({ kind: row.kind, path: row.path, title: fallback }, readTranslation(row.markdown).text, row.source_file, row.locale)
}

/**
 * Stores as the title of each source the one of the text it shows now: its published revision, or
 * its base text. Call it in the transaction that changes which text that is.
 */
export async function refreshSourceTitles(client: Queryable, sourceIds: readonly (number | string)[]): Promise<void> {
	if (!sourceIds.length) return
	const { rows } = await client.query<ShownRow>(
		`SELECT s.id, s.path, s.locale, s.kind, s.title, s.source_file, COALESCE(r.markdown, s.base_markdown) AS markdown, o.title AS original_title
		FROM docs_sources AS s
		LEFT JOIN docs_revisions AS r ON r.source_id = s.id AND r.status = 'published'
		LEFT JOIN docs_sources AS o ON s.locale <> 'es' AND o.site = s.site AND o.path = s.path AND o.locale = 'es'
		WHERE s.id = ANY($1::bigint[]) AND s.base_markdown IS NOT NULL`,
		[sourceIds],
	)
	for (const row of rows) {
		const title = shownTitle(row)
		if (title !== row.title) await client.query('UPDATE docs_sources SET title = $2 WHERE id = $1', [row.id, title])
	}
}
