// The drafts of the pages that do not exist yet (`docs_document_drafts`). A draft of
// `docs_revisions` belongs to a source, so the text of a new page that the gate stopped, or that a
// run had no room to publish, is kept here by its file until the page is created.
import type { Queryable } from './pool'

/** A draft of a page that does not exist yet, without its Markdown. */
export interface DocumentDraftRecord {
	/** Where the page goes, from the repository root. */
	readonly file: string
	readonly author: string
	/** Why it was written. */
	readonly note: string
	/** What stopped it, one short sentence each. */
	readonly problems: readonly string[]
	/** Since when it waits: saving it again keeps it. */
	readonly createdAt: Date
	readonly updatedAt: Date
}

/** A draft of a page that does not exist yet. */
export interface DocumentDraft extends DocumentDraftRecord {
	readonly markdown: string
}

/** Input of {@link saveDocumentDraft}. */
export type NewDocumentDraft = Pick<DocumentDraft, 'author' | 'file' | 'markdown' | 'note' | 'problems'>

interface DraftRow {
	file: string
	author: string
	note: string
	problems: string[]
	created_at: Date
	updated_at: Date
	markdown: string
}

const columns = 'd.file, d.author, d.note, d.problems, d.created_at, d.updated_at'

/** The drafts whose page does not exist: one created meanwhile by other means leaves its draft behind. */
const waiting = "FROM docs_document_drafts AS d WHERE NOT EXISTS (SELECT 1 FROM docs_sources AS s WHERE s.site = 'site' AND s.source_file = d.file AND s.removed_at IS NULL)"

const record = (row: Omit<DraftRow, 'markdown'>): DocumentDraftRecord => ({ file: row.file, author: row.author, note: row.note, problems: row.problems, createdAt: row.created_at, updatedAt: row.updated_at })
const draft = (row: DraftRow): DocumentDraft => ({ ...record(row), markdown: row.markdown })

/** Keeps the text of a page that does not exist yet, instead of the one its file had. */
export async function saveDocumentDraft(db: Queryable, input: NewDocumentDraft): Promise<void> {
	await db.query(
		`INSERT INTO docs_document_drafts (file, markdown, author, note, problems) VALUES ($1, $2, $3, $4, $5)
		ON CONFLICT (file) DO UPDATE SET markdown = EXCLUDED.markdown, author = EXCLUDED.author, note = EXCLUDED.note, problems = EXCLUDED.problems, updated_at = now()`,
		[input.file, input.markdown, input.author, input.note, input.problems],
	)
}

/** The drafts of the pages that do not exist yet, the one that has waited longest first. */
export async function listDocumentDrafts(db: Queryable): Promise<DocumentDraftRecord[]> {
	return (await db.query<DraftRow>(`SELECT ${columns} ${waiting} ORDER BY d.created_at, d.file`)).rows.map(record)
}

/** The drafts of `author` with their text, the one saved longest ago first: at most `limit`. */
export async function documentDraftsBy(db: Queryable, author: string, limit: number): Promise<DocumentDraft[]> {
	return (await db.query<DraftRow>(`SELECT ${columns}, d.markdown ${waiting} AND d.author = $1 ORDER BY d.updated_at, d.file LIMIT $2`, [author, limit])).rows.map(draft)
}

/** The draft of a page that does not exist yet, or `null`. */
export async function getDocumentDraft(db: Queryable, file: string): Promise<DocumentDraft | null> {
	const row = (await db.query<DraftRow>(`SELECT ${columns}, d.markdown ${waiting} AND d.file = $1`, [file])).rows[0]
	return row ? draft(row) : null
}

/** Discards the draft of `file`, with `savedAt` only while it is the one saved then; `false` when there is none. */
export async function deleteDocumentDraft(db: Queryable, file: string, savedAt?: Date): Promise<boolean> {
	// A `Date` has milliseconds and the column microseconds.
	const result = await db.query("DELETE FROM docs_document_drafts WHERE file = $1 AND ($2::timestamptz IS NULL OR date_trunc('milliseconds', updated_at) = $2)", [file, savedAt ?? null])
	return result.rowCount === 1
}
