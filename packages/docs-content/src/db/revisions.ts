import type { Divergence } from '../diff'
import type { SourceOverlay } from '../sources/overlay'
import type { Database, Queryable } from './pool'
import type { SourceDetail, SourceRecord } from './sources'

import { skillProblems } from '../agent/skill-check'
import { readCoreVersion } from '../content/core-code'
import { parseFrontmatter, parseWrittenPage } from '../content/reference'
import { gitFileExists, readGitFile, repositoryRoot } from '../content/repository'
import { databaseDivergence, divergence } from '../diff'
import { contentHash, createOverlay, normalizeSourcePath, normalizeText } from '../sources/overlay'
import { skillRelativeFile } from '../sources/skill'
import { contentLockKey, database, lockKeys, transaction } from './pool'
import { getSource } from './sources'
import { refreshSourceTitles } from './titles'

/** Where a revision is in its life: being written, shown by the site, or kept as history. */
export type RevisionStatus = 'archived' | 'draft' | 'published'

/** Who wrote a revision: a person (the dashboard always writes `human`) or an agent. */
export type RevisionAuthorKind = 'agent' | 'human'

/** A row of `docs_revisions`, without its Markdown. */
export interface RevisionRecord {
	readonly id: number
	readonly sourceId: number
	readonly author: string
	/** Whether `author` is a person or an agent; only code that calls {@link createRevision} directly can write `agent`. */
	readonly authorKind: RevisionAuthorKind
	readonly status: RevisionStatus
	readonly note: string | null
	/** Hash of the source's Markdown of Git when it was written. */
	readonly baseHash: string | null
	readonly createdAt: Date
	readonly publishedAt: Date | null
	/**
	 * When it was last archived, or `null` (not archived, or archived before migration 003). Archiving
	 * the published revision after the active snapshot is a change the site does not show yet.
	 */
	readonly archivedAt: Date | null
	/**
	 * For a draft that the agent takes up again in its next run, the {@link contentHash} of the text
	 * the site showed when it was written; `null` for one that waits for a person.
	 */
	readonly resumeHash: string | null
}

/** A revision with its Markdown. */
export interface Revision extends RevisionRecord {
	readonly markdown: string
}

/** Input of {@link createRevision}. */
export interface NewRevision {
	readonly sourceId: number
	readonly markdown: string
	readonly author: string
	/** Who writes it; `human` by default. The dashboard never takes this from its client. */
	readonly authorKind?: RevisionAuthorKind
	readonly note?: string
	/**
	 * Hash ({@link contentHash}) of the Git text the draft was written from. The last import's by
	 * default; a draft started from the working tree, or merged with it, passes that text's hash, so
	 * its divergence compares with the Git it saw. A source of the database ignores it: its draft is
	 * always written from the base text of the row.
	 */
	readonly baseHash?: string
	/** The {@link RevisionRecord.resumeHash} of the draft; none by default. */
	readonly resumeHash?: string
}

/** Input of {@link updateDraft}. */
export interface DraftUpdate {
	readonly markdown: string
	/** Who saves it; it becomes the draft's author. */
	readonly author: string
	/** What `author` is; `human` by default, so a person who edits an agent's draft takes it over. */
	readonly authorKind?: RevisionAuthorKind
	/** The draft's note; `null` removes it, and leaving it out keeps it. */
	readonly note?: string | null
	/**
	 * {@link contentHash} of the Markdown the editor loaded. When the stored draft has another text,
	 * someone saved it meanwhile: {@link RevisionError} `changed`, and nothing is written.
	 */
	readonly expectedHash?: string
	/** The {@link RevisionRecord.resumeHash} of the draft; saving it without one leaves it for a person. */
	readonly resumeHash?: string
}

/**
 * Why an operation on a revision was refused:
 *
 * - `not-found`: the revision or its source does not exist.
 * - `not-editable`: the source is a `.meeko` page or Git no longer has its file.
 * - `invalid`: the Markdown, the author or the frontmatter cannot be stored.
 * - `not-draft`: only a draft changes; published and archived revisions are history.
 * - `changed`: the draft changed since the editor loaded it, or the text a publication expected to
 *   replace is not the one its source shows now.
 * - `rejected`: the render would refuse the revision, so it is not published (`reason` says why).
 * - `busy`: a publication of the documentation ({@link publishDocumentation}) is rendering, in this
 *   process or another; publishing or archiving the published revision waits until it ends.
 * - `database-origin`: the source belongs to the database (`origin` `database`), so what the operation
 *   does with Git (a conflict, a merge, an export to `.md`) does not exist for it.
 */
export type RevisionErrorCode = 'busy' | 'changed' | 'database-origin' | 'invalid' | 'not-draft' | 'not-editable' | 'not-found' | 'rejected'

/** An operation on a revision that was refused, with its {@link RevisionErrorCode}. */
export class RevisionError extends Error {
	override readonly name = 'RevisionError'
	readonly code: RevisionErrorCode
	/** For `rejected`, what the render reported, without the revision's prefix. */
	readonly reason: string | undefined

	constructor(code: RevisionErrorCode, message: string, options: { readonly cause?: unknown; readonly reason?: string } = {}) {
		super(message, options.cause === undefined ? undefined : { cause: options.cause })
		this.code = code
		this.reason = options.reason
	}
}

/** A revision as the `.md` file of its source. */
export interface ExportedRevision {
	/** Path of the file from the repository root, such as `docs/api.md`. */
	readonly file: string
	/** The file's text, ending with one newline. */
	readonly markdown: string
	readonly revisionId: number
}

/** The divergence of a source, with the source it describes. */
export interface SourceDivergence extends Divergence {
	readonly source: SourceDetail
	readonly revisionId: number | null
}

/** Longest Markdown a revision can hold, in characters. */
export const maxRevisionLength = 1_000_000

interface RevisionRow {
	id: string
	source_id: string
	author: string
	author_kind: RevisionAuthorKind
	status: RevisionStatus
	note: string | null
	base_hash: string | null
	created_at: Date
	published_at: Date | null
	archived_at: Date | null
	resume_hash: string | null
	markdown?: string
}

const columns = 'id, source_id, author, author_kind, status, note, base_hash, created_at, published_at, archived_at, resume_hash'

function record(row: RevisionRow): RevisionRecord {
	return {
		id: Number(row.id),
		sourceId: Number(row.source_id),
		author: row.author,
		authorKind: row.author_kind,
		status: row.status,
		note: row.note,
		baseHash: row.base_hash,
		createdAt: row.created_at,
		publishedAt: row.published_at,
		archivedAt: row.archived_at,
		resumeHash: row.resume_hash,
	}
}

function revision(row: RevisionRow): Revision {
	return { ...record(row), markdown: row.markdown ?? '' }
}

/** A source that can be edited: one with Markdown that Git still has. */
async function editableSource(db: Queryable, sourceId: number): Promise<SourceDetail & { readonly file: string }> {
	const source = await getSource(db, sourceId)
	if (!source) throw new RevisionError('not-found', `Documentation source ${sourceId} does not exist`)
	if (source.file === null || source.markdown === null) throw new RevisionError('not-editable', `${source.site} ${source.path} is a .meeko page; its text is edited in the repository`)
	if (source.removedAt) throw new RevisionError('not-editable', `${source.site} ${source.path} no longer exists in the repository`)
	return { ...source, file: source.file }
}

/**
 * Throws {@link RevisionError} `database-origin` for a source that the database owns: Git has no
 * say about its text, so `action` (a comparison, a merge or an export that involves Git) is refused.
 */
export function assertRepositorySource(source: Pick<SourceRecord, 'origin' | 'path' | 'site'>, action: string): void {
	if (source.origin === 'database') throw new RevisionError('database-origin', `${source.site} ${source.path} belongs to the database: ${action} does not apply, because Git does not hold its text`)
}

/** The Markdown and author of a revision as they are stored, or {@link RevisionError} `invalid`. */
function checkedText(input: { readonly markdown: string; readonly author: string }, source: { readonly kind: string; readonly file: string }): { markdown: string; author: string } {
	const markdown = normalizeText(input.markdown)
	if (!markdown.trim()) throw new RevisionError('invalid', 'A revision cannot be empty')
	if (markdown.length > maxRevisionLength) throw new RevisionError('invalid', `A revision holds at most ${maxRevisionLength} characters`)
	const author = input.author.trim()
	if (!author || author.length > 200) throw new RevisionError('invalid', 'A revision needs an author of up to 200 characters')
	if (source.kind === 'reference') {
		try {
			parseFrontmatter(markdown, source.file)
		} catch (error) {
			throw new RevisionError('invalid', error instanceof Error ? error.message : String(error), { cause: error })
		}
	}
	return { markdown, author }
}

const hashPattern = /^[0-9a-f]{64}$/

/**
 * Stores a draft of a source's Markdown. The frontmatter of a reference page must parse, but a
 * draft may still lack fields: {@link publishRevision} checks it as the render does.
 */
export async function createRevision(db: Database, input: NewRevision): Promise<Revision> {
	if (input.baseHash !== undefined && !hashPattern.test(input.baseHash)) throw new RevisionError('invalid', 'The base hash must be a SHA-256 in hexadecimal')
	const source = await editableSource(db, input.sourceId)
	const { markdown, author } = checkedText(input, source)
	const result = await db.query<RevisionRow>(`INSERT INTO docs_revisions (source_id, markdown, author, author_kind, note, base_hash, resume_hash) VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING ${columns}, markdown`, [
		source.id,
		markdown,
		author,
		input.authorKind ?? 'human',
		input.note?.trim() || null,
		source.origin === 'database' ? source.baseHash : (input.baseHash ?? source.baseHash),
		input.resumeHash ?? null,
	])
	return revision(result.rows[0]!)
}

/**
 * Saves a draft again with new Markdown: drafts are the only revisions that change. With
 * `expectedHash`, a draft that someone else saved after the editor loaded it is not overwritten
 * ({@link RevisionError} `changed`). Its base hash stays the one it was written from.
 */
export async function updateDraft(db: Database, id: number, input: DraftUpdate): Promise<Revision> {
	if (input.expectedHash !== undefined && !hashPattern.test(input.expectedHash)) throw new RevisionError('invalid', 'The expected hash must be a SHA-256 in hexadecimal')
	return transaction(db, async (client) => {
		const found = await client.query<RevisionRow>(`SELECT ${columns}, markdown FROM docs_revisions WHERE id = $1 FOR UPDATE`, [id])
		const row = found.rows[0]
		if (!row) throw new RevisionError('not-found', `Revision ${id} does not exist`)
		if (row.status !== 'draft') throw new RevisionError('not-draft', `Revision ${id} is ${row.status}; only a draft changes`)
		if (input.expectedHash !== undefined && contentHash(row.markdown ?? '') !== input.expectedHash) throw new RevisionError('changed', `Revision ${id} changed since it was loaded`)
		const source = await editableSource(client, Number(row.source_id))
		const { markdown, author } = checkedText(input, source)
		const note = input.note === undefined ? row.note : input.note?.trim() || null
		const result = await client.query<RevisionRow>(`UPDATE docs_revisions SET markdown = $2, author = $3, author_kind = $4, note = $5, resume_hash = $6 WHERE id = $1 RETURNING ${columns}, markdown`, [id, markdown, author, input.authorKind ?? 'human', note, input.resumeHash ?? null])
		return revision(result.rows[0]!)
	})
}

/** The revisions of a source, newest first, without their Markdown. */
export async function listRevisions(db: Queryable, sourceId: number, options: { readonly status?: RevisionStatus; readonly limit?: number } = {}): Promise<RevisionRecord[]> {
	const limit = options.limit ?? 100
	if (!Number.isSafeInteger(limit) || limit < 1) throw new RangeError('The limit must be a positive integer')
	const result = await db.query<RevisionRow>(`SELECT ${columns} FROM docs_revisions WHERE source_id = $1 AND ($2::text IS NULL OR status = $2) ORDER BY created_at DESC, id DESC LIMIT $3`, [sourceId, options.status ?? null, Math.min(limit, 1000)])
	return result.rows.map(record)
}

/** A draft with the document it belongs to. */
export interface DraftRecord extends RevisionRecord {
	readonly file: string
	readonly title: string
}

/** The drafts of the current documents, newest first, without their Markdown: at most `limit`. */
export async function listDrafts(db: Queryable, limit = 100): Promise<DraftRecord[]> {
	if (!Number.isSafeInteger(limit) || limit < 1) throw new RangeError('The limit must be a positive integer')
	const result = await db.query<RevisionRow & { file: string; title: string }>(
		`SELECT ${columns
			.split(', ')
			.map((column) => `r.${column}`)
			.join(', ')}, s.source_file AS file, s.title FROM docs_revisions AS r JOIN docs_sources AS s ON s.id = r.source_id
		WHERE r.status = 'draft' AND s.source_file IS NOT NULL AND s.removed_at IS NULL ORDER BY r.created_at DESC, r.id DESC LIMIT $1`,
		[Math.min(limit, 1000)],
	)
	return result.rows.map((row) => ({ ...record(row), file: row.file, title: row.title }))
}

/** A draft of the agent that its next run takes up again. */
export interface ResumableDraft {
	readonly file: string
	readonly markdown: string
	readonly note: string
	/** {@link contentHash} of the text it was made from, which the site still shows. */
	readonly baseHash: string
}

/**
 * The drafts that `author`, an agent, left to continue, oldest first: at most `limit`. One whose
 * document shows another text since is left out, because a person has to compare the two.
 */
export async function listResumableDrafts(db: Queryable, author: string, limit: number): Promise<ResumableDraft[]> {
	const result = await db.query<{ file: string; markdown: string; note: string | null; resume_hash: string; shown: string | null }>(
		`SELECT s.source_file AS file, d.markdown, d.note, d.resume_hash, COALESCE(p.markdown, s.base_markdown) AS shown
		FROM docs_revisions AS d JOIN docs_sources AS s ON s.id = d.source_id LEFT JOIN docs_revisions AS p ON p.source_id = s.id AND p.status = 'published'
		WHERE d.status = 'draft' AND d.author_kind = 'agent' AND d.author = $1 AND d.resume_hash IS NOT NULL AND s.source_file IS NOT NULL AND s.removed_at IS NULL
		ORDER BY d.created_at, d.id`,
		[author],
	)
	return result.rows
		.filter((row) => contentHash(row.shown ?? '') === row.resume_hash)
		.slice(0, limit)
		.map((row) => ({ file: row.file, markdown: row.markdown, note: row.note ?? '', baseHash: row.resume_hash }))
}

/** A revision with its Markdown, or `null` when it does not exist. */
export async function getRevision(db: Queryable, id: number): Promise<Revision | null> {
	const result = await db.query<RevisionRow>(`SELECT ${columns}, markdown FROM docs_revisions WHERE id = $1`, [id])
	const row = result.rows[0]
	return row ? revision(row) : null
}

/**
 * Throws unless the render accepts `markdown` as the text of `source`: a reference page needs the
 * complete frontmatter that the site renders its title, symbols and links from.
 */
export function assertPublishable(source: { readonly kind: string; readonly file: string }, markdown: string): void {
	if (source.kind === 'reference') parseWrittenPage(normalizeText(markdown), source.file)
}

/**
 * Throws an `Error` unless a revision of a hand-written skill file keeps the text rules of the skill
 * ({@link skillProblems}): the version it declares, the frontmatter of `SKILL.md` and no new HTML
 * comment. Any other source passes. `current` is the text the site shows now (the published
 * revision or the base text), against which an edit is judged; `root` is the repository whose
 * `packages/meeko` gives the version. It fails closed: when the package cannot be read, nothing is verified.
 */
export function assertSkillRules(source: { readonly file: string }, markdown: string, current: string | null, root: string = repositoryRoot()): void {
	const file = skillRelativeFile(source.file)
	if (file === null) return
	let problems: string[]
	try {
		problems = skillProblems({ file, markdown: normalizeText(markdown), current: current === null ? null : normalizeText(current), coreVersion: readCoreVersion(root) })
	} catch (error) {
		throw new Error('The skill rules cannot read packages/meeko, so the file is not published', { cause: error })
	}
	if (problems.length) throw new Error(problems.join('; '))
}

/** The text a source shows now: its published revision, or its base text. Read under the lock of the source. */
async function shownMarkdown(client: Queryable, sourceId: string | number): Promise<string | null> {
	const shown = await client.query<{ markdown: string | null }>("SELECT COALESCE(r.markdown, s.base_markdown) AS markdown FROM docs_sources AS s LEFT JOIN docs_revisions AS r ON r.source_id = s.id AND r.status = 'published' WHERE s.id = $1", [sourceId])
	return shown.rows[0]?.markdown ?? null
}

/**
 * Locks a revision for the rest of the transaction, after its source: every change of the published
 * revision of a source takes the source first and then the revision, so two of them never wait for
 * each other in opposite orders. {@link updateDraft} only takes the revision. Returns the row as it is
 * under the lock, with its Markdown.
 */
async function lockRevision(client: Queryable, id: number): Promise<RevisionRow> {
	// A revision never moves to another source, so its source can be read before locking anything.
	const head = await client.query<{ source_id: string }>('SELECT source_id FROM docs_revisions WHERE id = $1', [id])
	const sourceId = head.rows[0]?.source_id
	if (sourceId === undefined) throw new RevisionError('not-found', `Revision ${id} does not exist`)
	await client.query('SELECT id FROM docs_sources WHERE id = $1 FOR UPDATE', [sourceId])
	const found = await client.query<RevisionRow>(`SELECT ${columns}, markdown FROM docs_revisions WHERE id = $1 FOR UPDATE`, [id])
	const row = found.rows[0]
	if (!row) throw new RevisionError('not-found', `Revision ${id} does not exist`)
	return row
}

/**
 * Takes the shared side of the content lock until the transaction ends, or throws
 * {@link RevisionError} `busy` while a render of the site holds it ({@link publishDocumentation}).
 * It never waits, so it cannot deadlock with the row locks taken before it: a render reads the
 * revisions either before this change or after it commits, never in the middle.
 */
async function lockContent(client: Queryable, id: number): Promise<void> {
	const result = await client.query<{ locked: boolean }>(`SELECT pg_try_advisory_xact_lock_shared($1, ${contentLockKey}) AS locked`, [lockKeys.content])
	if (result.rows[0]?.locked !== true) throw new RevisionError('busy', `Revision ${id} cannot change while the documentation is being published; try again when it ends`)
}

/**
 * Makes a revision the published text of its source, archiving the one that was published. The
 * site shows it from the next snapshot ({@link publishDocumentation}). A revision the render would
 * reject, such as a reference page without `since`, is refused and the published one stays.
 *
 * The Markdown it checks is the one it publishes: it locks the source and the revision, reads the
 * text under that lock and checks it in the same transaction, so a draft saved meanwhile is either
 * saved before (and checked) or waits until the publication commits (and is then refused, because
 * it is no longer a draft). While a publication of the documentation renders it throws
 * {@link RevisionError} `busy` and changes nothing.
 *
 * The title of the source becomes the one of the published text, in the same transaction.
 *
 * A draft or an archived revision can be published: publishing an archived one restores that text,
 * with a new publication date, so it is pending until the next snapshot. Publishing the published
 * one again keeps its date.
 *
 * With `expectedHash`, the {@link contentHash} of the text the revision was written to replace (the
 * published revision of its source, or its base text), a source that shows another text now, because
 * someone published meanwhile, is not overwritten: {@link RevisionError} `changed`, and nothing changes.
 */
export async function publishRevision(db: Database, id: number, options: { readonly expectedHash?: string; readonly skillRoot?: string } = {}): Promise<Revision> {
	if (options.expectedHash !== undefined && !hashPattern.test(options.expectedHash)) throw new RevisionError('invalid', 'The expected hash must be a SHA-256 in hexadecimal')
	return transaction(db, async (client) => {
		const row = await lockRevision(client, id)
		await lockContent(client, id)
		if (options.expectedHash !== undefined) {
			// Read under the lock of the source, which every publication of it takes first.
			if (contentHash((await shownMarkdown(client, row.source_id)) ?? '') !== options.expectedHash) throw new RevisionError('changed', `Revision ${id} was written over a text that its source no longer shows`)
		}
		const source = await editableSource(client, Number(row.source_id))
		try {
			assertPublishable(source, row.markdown ?? '')
			if (skillRelativeFile(source.file) !== null) assertSkillRules(source, row.markdown ?? '', await shownMarkdown(client, row.source_id), options.skillRoot)
		} catch (error) {
			const reason = error instanceof Error ? error.message : String(error)
			throw new RevisionError('rejected', `Revision ${id} cannot be published: ${reason}`, { cause: error, reason })
		}
		await client.query("UPDATE docs_revisions SET status = 'archived', archived_at = clock_timestamp() WHERE source_id = $1 AND status = 'published' AND id <> $2", [row.source_id, id])
		// The time of this statement, not of the transaction's start: it runs under the content lock, so
		// it is later than every snapshot that did not read it and earlier than every one that did.
		const result = await client.query<RevisionRow>(
			`UPDATE docs_revisions SET status = 'published', archived_at = NULL, published_at =CASE WHEN status = 'published' THEN published_at ELSE clock_timestamp() END
			WHERE id = $1 RETURNING ${columns}, markdown`,
			[id],
		)
		await refreshSourceTitles(client, [row.source_id])
		return revision(result.rows[0]!)
	})
}

/**
 * Archives a revision. Archiving the published one makes the site show Git again from the next
 * snapshot, and gives the source the title of its base text again, so, as {@link publishRevision},
 * it throws {@link RevisionError} `busy` while a publication of the documentation renders; a draft or an archived revision is archived at once.
 */
export async function archiveRevision(db: Database, id: number): Promise<Revision> {
	return transaction(db, async (client) => {
		const row = await lockRevision(client, id)
		if (row.status === 'published') await lockContent(client, id)
		const result = await client.query<RevisionRow>(`UPDATE docs_revisions SET status = 'archived', archived_at = CASE WHEN status = 'archived' THEN archived_at ELSE clock_timestamp() END WHERE id = $1 RETURNING ${columns}, markdown`, [id])
		if (row.status === 'published') await refreshSourceTitles(client, [row.source_id])
		return revision(result.rows[0]!)
	})
}

/** The documents a render reads from the database, from {@link renderDocuments}. */
export interface RenderDocuments {
	/** The text of each current Markdown source of the site, by file from the repository root. */
	readonly documents: SourceOverlay
	/** The files whose text is a published revision instead of the base, in file order. */
	readonly revisions: readonly string[]
}

/**
 * The documents of the site as the render reads them: for every current source with a Markdown file
 * (guides, reference pages and their translations), its published revision when it has one, and its
 * base text otherwise. One statement, so they are one consistent state of the database. The files of
 * the agent skill are not documents of the site and are left out ({@link skillDocuments}).
 */
export async function renderDocuments(db: Queryable = database()): Promise<RenderDocuments> {
	const result = await db.query<{ file: string; markdown: string; published: boolean }>(
		`SELECT s.source_file AS file, COALESCE(r.markdown, s.base_markdown) AS markdown, r.id IS NOT NULL AS published
		FROM docs_sources AS s LEFT JOIN docs_revisions AS r ON r.source_id = s.id AND r.status = 'published'
		WHERE s.site = 'site' AND s.kind <> 'skill' AND s.source_file IS NOT NULL AND s.removed_at IS NULL
		ORDER BY s.source_file`,
	)
	return { documents: createOverlay(result.rows), revisions: result.rows.filter((row) => row.published).map((row) => normalizeSourcePath(row.file)) }
}

/**
 * How the published revision of a source relates to its file in Git now. A source of the database
 * (`origin` `database`) never reads Git: its state is `database` and the diff is from its base text
 * to the published revision.
 */
export async function sourceDivergence(db: Queryable, sourceId: number): Promise<SourceDivergence> {
	const source = await getSource(db, sourceId)
	if (!source) throw new Error(`Documentation source ${sourceId} does not exist`)
	if (source.file === null) throw new Error(`${source.site} ${source.path} is a .meeko page without Markdown`)
	const published = source.publishedRevisionId === null ? null : await getRevision(db, source.publishedRevisionId)
	if (source.origin === 'database') return { ...databaseDivergence({ base: source.markdown, published: published?.markdown ?? null, file: source.file }), source, revisionId: published?.id ?? null }
	const git = gitFileExists(source.file) ? readGitFile(source.file) : null
	return {
		...divergence({ git, importedHash: source.baseHash, published: published && { markdown: published.markdown, baseHash: published.baseHash }, file: source.file }),
		source,
		revisionId: published?.id ?? null,
	}
}

/**
 * A revision as the text of its `.md` file, to commit to the repository by hand. Nothing is written
 * to disk. A source of the database has no file to commit: {@link RevisionError} `database-origin`.
 */
export async function exportRevision(db: Queryable, id: number): Promise<ExportedRevision> {
	const found = await getRevision(db, id)
	if (!found) throw new RevisionError('not-found', `Revision ${id} does not exist`)
	const source = await getSource(db, found.sourceId)
	if (!source?.file) throw new RevisionError('not-editable', `Revision ${id} belongs to a source without a Markdown file`)
	assertRepositorySource(source, 'exporting to .md')
	return { file: source.file, markdown: `${normalizeText(found.markdown).replace(/\n*$/, '')}\n`, revisionId: found.id }
}
