import type { Queryable } from './pool'

/** A current skill document. */
export interface PublishedSkillDocument {
	/** Its file from the repository root: `plugins/meeko/skills/meeko/SKILL.md`. */
	readonly file: string
	readonly markdown: string
}

/**
 * Every current skill document, in the order of its file: its published revision when it has one, its
 * base text otherwise; never a draft. One statement, so it is one consistent state. It is apart from
 * `skill.ts` because the server of the site imports it, and that module loads the render.
 */
export async function publishedSkillDocuments(db: Queryable): Promise<readonly PublishedSkillDocument[]> {
	const result = await db.query<PublishedSkillDocument>(
		`SELECT s.source_file AS file, COALESCE(r.markdown, s.base_markdown) AS markdown
		FROM docs_sources AS s LEFT JOIN docs_revisions AS r ON r.source_id = s.id AND r.status = 'published'
		WHERE s.site = 'site' AND s.kind = 'skill' AND s.source_file IS NOT NULL AND s.removed_at IS NULL
		ORDER BY s.source_file`,
	)
	return result.rows
}
