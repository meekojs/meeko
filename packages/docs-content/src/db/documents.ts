import type { CatalogEntry } from '../content/catalog'
import type { DocsLocale } from '../locale'
import type { SourceOverlay } from '../sources/overlay'
import type { Database, Queryable } from './pool'
import type { SourceRecord } from './sources'

import { apiHref } from '../content/api'
import { catalog, catalogEntryOfFile, pendingGuides } from '../content/catalog'
import { originalFile, readTranslation, translationFile, translationsFolder } from '../content/i18n'
import { pendingEntries } from '../content/reference'
import { createSourceContext, isDocument, withSourceContext } from '../content/repository'
import { firstHeading, referenceTitle, translationTitle } from '../sources/discover'
import { contentHash, normalizeSourcePath, normalizeText } from '../sources/overlay'
import { deleteDocumentDraft } from './document-drafts'
import { transaction } from './pool'
import { assertPublishable, maxRevisionLength, renderDocuments } from './revisions'
import { getSource } from './sources'

/** A document that exists only in the database: its file from the repository root and its text. */
export interface NewDocument {
	/** Where the document lives: `docs/<slug>.md`, `docs/reference/<group>/<slug>.md` or `docs/en/<path>.md`. */
	readonly file: string
	readonly markdown: string
}

/**
 * Why a document cannot be created:
 *
 * - `exists`: a current source already has that file or that page.
 * - `invalid`: the path, the text or the frontmatter cannot be stored.
 * - `not-allowed`: the file is not one that may be created: only a guide that the catalog
 *   declares, a written page of the reference that the taxonomy waits for and the English
 *   translation of an existing guide or page can be. The catalog and the taxonomy are code.
 */
export type DocumentErrorCode = 'exists' | 'invalid' | 'not-allowed'

/** A document that cannot be created, with its {@link DocumentErrorCode}. */
export class DocumentError extends Error {
	override readonly name = 'DocumentError'
	readonly code: DocumentErrorCode

	constructor(code: DocumentErrorCode, message: string, options: { readonly cause?: unknown } = {}) {
		super(message, options.cause === undefined ? undefined : { cause: options.cause })
		this.code = code
	}
}

/** What creating a document stores, decided without writing anything: see {@link planDocument}. */
export interface DocumentPlan {
	/** The normalized file. */
	readonly file: string
	/** The text as it is stored: with `\n` line endings. */
	readonly markdown: string
	readonly locale: DocsLocale
	/** Its URL path without the language prefix. */
	readonly path: string
	readonly kind: 'guide' | 'reference'
	readonly title: string
	/** For a translation, the `source-hash` it declares, or `null`. */
	readonly sourceHash: string | null
	/** The id of a removed source that holds the same page, which the creation restores instead of inserting. */
	readonly removedId: number | null
}

/** What deciding whether a document can be created reads from the database. */
export interface CreationContext {
	/** The current documents as the render reads them ({@link renderDocuments}). */
	readonly documents: SourceOverlay
	/** The files of the guides that the catalog declares and of the written pages that the taxonomy waits for, computed the first time it is asked. */
	pendingFiles(): Promise<ReadonlySet<string>>
}

/** The files of the guides and of the reference pages that the current source context still lacks: what can be created besides a translation. */
export async function pendingDocumentFiles(): Promise<ReadonlySet<string>> {
	const pages = (await pendingEntries()).flatMap((entry) => (entry.file === null ? [] : [entry.file]))
	return new Set([...pendingGuides().map((entry) => entry.source), ...pages])
}

/**
 * The guides of the catalog that the database does not have, in reading order: the site leaves them
 * out until {@link createDocument} writes them. It asks for the files only, so it needs no render.
 */
export async function listPendingGuides(db: Queryable): Promise<readonly CatalogEntry[]> {
	const stored = await db.query<{ source_file: string }>("SELECT source_file FROM docs_sources WHERE site = 'site' AND locale = 'es' AND source_file IS NOT NULL AND removed_at IS NULL")
	const files = new Set(stored.rows.map((row) => row.source_file))
	return catalog.filter((entry) => isDocument(entry.source) && !files.has(entry.source))
}

/** Reads the database once so that several documents can be planned against the same state. */
export async function creationContext(db: Queryable): Promise<CreationContext> {
	const { documents } = await renderDocuments(db)
	let pending: Promise<ReadonlySet<string>> | undefined
	return { documents, pendingFiles: () => (pending ??= withSourceContext(createSourceContext(documents, 'es'), pendingDocumentFiles)) }
}

interface Holder {
	id: number
	removed: boolean
}

/** The source of the site that has `file` as its current file, or the one of the page `(locale, path)`; removed ones count as holders too. */
async function holders(db: Queryable, file: string, locale: DocsLocale, path: string): Promise<{ readonly byFile: Holder | null; readonly byPage: Holder | null }> {
	const result = await db.query<{ id: string; source_file: string | null; locale: DocsLocale; path: string; removed_at: Date | null }>('SELECT id, source_file, locale, path, removed_at FROM docs_sources WHERE site = $1 AND ((source_file = $2 AND removed_at IS NULL) OR (locale = $3 AND path = $4))', ['site', file, locale, path])
	let byFile: Holder | null = null
	let byPage: Holder | null = null
	for (const row of result.rows) {
		const holder = { id: Number(row.id), removed: row.removed_at !== null }
		if (row.source_file === file && !holder.removed) byFile = holder
		if (row.locale === locale && row.path === path) byPage = holder
	}
	return { byFile, byPage }
}

const referenceFile = /^docs\/reference\/([^/]+)\/([^/]+)\.md$/

/** The Spanish source that `file` would translate, or why it does not have one. */
async function originalOf(db: Queryable, file: string): Promise<SourceRecord & { readonly file: string }> {
	const original = originalFile(file)
	if (original === null || !file.startsWith(`${translationsFolder}/`) || !file.endsWith('.md')) throw new DocumentError('not-allowed', `${file} is not a document that can be created: only a guide of the catalog, a pending page of the reference or a translation in ${translationsFolder}/`)
	const found = (await db.query<{ id: string }>("SELECT id FROM docs_sources WHERE site = 'site' AND locale = 'es' AND source_file = $1 AND removed_at IS NULL", [original])).rows[0]
	const source = found ? await getSource(db, Number(found.id)) : null
	if (!source?.file) throw new DocumentError('not-allowed', `${file} translates ${original}, which is not a document of the site`)
	if (translationFile(source.file, 'en') !== file) throw new DocumentError('not-allowed', `${file} is not where the translation of ${source.file} goes`)
	return { ...source, file: source.file }
}

/**
 * Decides, without writing, whether `input` can be created and what would be stored. Only three kinds
 * of document can be created:
 *
 * - a guide, `docs/<slug>.md`, that the catalog declares, with its `#` heading: an entry of the
 *   catalog without a document is pending, and the site leaves it out;
 * - a written page of the reference, `docs/reference/<group>/<slug>.md`, for an entry of the taxonomy
 *   that has no written page yet;
 * - the English translation, `docs/en/<path>.md`, of an existing guide or reference page.
 *
 * Throws {@link DocumentError}: `exists` when a current source already has the file or the page,
 * `invalid` for a text that cannot be stored, `not-allowed` for any other file. `context` is the state
 * to decide against, and it never includes the document being planned.
 */
export async function planDocument(db: Queryable, input: NewDocument, context?: CreationContext): Promise<DocumentPlan> {
	let file: string
	try {
		file = normalizeSourcePath(input.file)
	} catch (error) {
		throw new DocumentError('invalid', error instanceof Error ? error.message : String(error), { cause: error })
	}
	const markdown = normalizeText(input.markdown)
	if (!markdown.trim()) throw new DocumentError('invalid', `${file}: a document cannot be empty`)
	if (markdown.length > maxRevisionLength) throw new DocumentError('invalid', `${file}: a document holds at most ${maxRevisionLength} characters`)

	let plan: Omit<DocumentPlan, 'removedId'>
	const written = referenceFile.exec(file)
	const guide = isDocument(file) ? catalogEntryOfFile(file) : undefined
	if (guide) {
		const title = firstHeading(markdown)
		if (!title) throw new DocumentError('invalid', `${file}: a guide needs its title as a # heading`)
		plan = { file, markdown, locale: 'es', path: guide.href, kind: 'guide', title, sourceHash: null }
	} else if (written) {
		const ready = context ?? (await creationContext(db))
		const [, group, slug] = written
		if (!ready.documents.has(file) && !(await ready.pendingFiles()).has(file)) throw new DocumentError('not-allowed', `${file} is not a page that the taxonomy of the reference waits for (group ${group}, slug ${slug})`)
		plan = { file, markdown, locale: 'es', path: apiHref(slug!), kind: 'reference', title: titleOf(() => referenceTitle(markdown, file, slug!), file), sourceHash: null }
	} else {
		const original = await originalOf(db, file)
		const { text, sourceHash } = readTranslation(markdown)
		plan = { file, markdown, locale: 'en', path: original.path, kind: original.kind as 'guide' | 'reference', title: titleOf(() => translationTitle(original, text, file, 'en'), file), sourceHash }
	}
	try {
		assertPublishable(plan, markdown)
	} catch (error) {
		throw new DocumentError('invalid', error instanceof Error ? error.message : String(error), { cause: error })
	}
	const { byFile, byPage } = await holders(db, file, plan.locale, plan.path)
	if (byFile || (byPage && !byPage.removed)) throw new DocumentError('exists', `${file} already exists as a document`)
	return { ...plan, removedId: byPage?.id ?? null }
}

/** A title derived from a text that may not parse, as {@link DocumentError} `invalid`. */
function titleOf(derive: () => string, file: string): string {
	try {
		return derive()
	} catch (error) {
		throw new DocumentError('invalid', error instanceof Error ? error.message : `${file}: the title cannot be read`, { cause: error })
	}
}

/**
 * Creates a source of the database (`origin` `database`) whose base text is `input.markdown`, as
 * {@link planDocument} allows: the site shows it from the next snapshot. A removed source that held
 * the same page is restored with the new text instead of inserted, and the revision it had
 * published is archived so the text shown is the new one. The draft kept for that file, if any, is
 * deleted with it. Throws {@link DocumentError}.
 */
export async function createDocument(db: Database, input: NewDocument): Promise<SourceRecord> {
	const plan = await planDocument(db, input)
	const values = [plan.kind, plan.title, plan.file, plan.markdown, contentHash(plan.markdown), plan.sourceHash]
	try {
		return await transaction(db, async (client) => {
			let id: number
			if (plan.removedId === null) {
				const inserted = await client.query<{ id: string }>("INSERT INTO docs_sources (site, locale, path, kind, title, source_file, base_markdown, base_hash, source_hash, origin) VALUES ('site', $1, $2, $3, $4, $5, $6, $7, $8, 'database') RETURNING id", [plan.locale, plan.path, ...values])
				id = Number(inserted.rows[0]!.id)
			} else {
				const restored = await client.query<{ id: string }>("UPDATE docs_sources SET kind = $2, title = $3, source_file = $4, base_markdown = $5, base_hash = $6, source_hash = $7, origin = 'database', imported_at = now(), removed_at = NULL WHERE id = $1 AND removed_at IS NOT NULL RETURNING id", [plan.removedId, ...values])
				if (!restored.rows[0]) throw new DocumentError('exists', `${plan.file} was restored by someone else`)
				id = plan.removedId
				await client.query("UPDATE docs_revisions SET status = 'archived', archived_at = clock_timestamp() WHERE source_id = $1 AND status = 'published'", [id])
			}
			await deleteDocumentDraft(client, plan.file)
			return (await getSource(client, id))!
		})
	} catch (error) {
		// 23505: a concurrent creation took the file or the page between the plan and the write.
		if ((error as { code?: string }).code === '23505') throw new DocumentError('exists', `${plan.file} already exists as a document`, { cause: error })
		throw error
	}
}
