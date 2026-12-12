import type { Database } from './db/pool'
import type { DocsLocale, TranslationStatus } from './locale'
import type { SourceOverlay } from './sources/overlay'

import { catalog, pendingGuides } from './content/catalog'
import { createSourceContext, isDocument, withSourceContext } from './content/repository'
import { contentLockKey, database, lockKeys } from './db/pool'
import { renderDocuments } from './db/revisions'
import { activeSnapshot, publishSnapshot } from './db/snapshots'
import { docsLocales } from './locale'
import { buildSnapshotPages } from './snapshot'

/** Options of {@link publishDocumentation}. */
export interface PublishDocumentationOptions {
	/** Who or what publishes, such as `docs:sync` or the user of the dashboard. */
	readonly publishedBy?: string
	readonly note?: string
	/** Snapshots kept after publishing: see {@link PublishSnapshotOptions.keep}. */
	readonly keep?: number
	/**
	 * Called once the publication has read the active snapshot it builds on and the documents with
	 * their published revisions, right before the render: from then on, a rollback or another publication that
	 * commits makes it fail with {@link SnapshotConflictError}. A job reports it as progress.
	 */
	readonly onRender?: (state: { readonly activeSnapshotId: number | null; readonly revisions: number }) => void
}

/**
 * Throws when a guide of the catalog that `documents` lacks is a lost document rather than one that
 * is still to be written: the active snapshot shows it, or there is no guide at all, which is the
 * wrong database. A guide that nobody has written yet is left out of the snapshot.
 */
async function assertNoLostGuide(db: Database, documents: SourceOverlay): Promise<void> {
	const pending = withSourceContext(createSourceContext(documents), pendingGuides)
	if (!pending.length) return
	if (pending.length === catalog.filter((entry) => isDocument(entry.source)).length) throw new Error(`${pending[0]!.source} is not in the documentation database, nor any other guide of the catalog`)
	const shown = await db.query<{ path: string }>("SELECT page.path FROM docs_pages AS page JOIN docs_snapshots AS snapshot ON snapshot.id = page.snapshot_id WHERE snapshot.active AND page.locale = 'es' AND page.path = ANY($1::text[])", [pending.map((entry) => entry.href)])
	const lost = pending.find((entry) => shown.rows.some((row) => row.path === entry.href))
	if (lost) throw new Error(`${lost.source} is not in the documentation database and the active snapshot shows it: restore the document or remove its entry from the catalog`)
}

/** What {@link publishDocumentation} published. */
export interface PublishedDocumentation {
	readonly snapshotId: number
	/** Its pages in every language. */
	readonly pages: number
	/**
	 * Its pages per language, and how many pages of each translated language are translated,
	 * outdated or a Spanish fallback (`missing`).
	 */
	readonly locales: Readonly<Record<DocsLocale, { readonly pages: number; readonly translation: Readonly<Record<TranslationStatus, number>> }>>
	/** Files rendered from a published revision instead of the base text of the database, from the repository root. */
	readonly revisions: readonly string[]
}

/**
 * Runs `task` holding the exclusive side of the content lock of the database: while it runs, no
 * revision is published or archived ({@link publishRevision} and {@link archiveRevision} throw
 * `busy`), in this process or another. It waits for the changes that already hold the shared side
 * to commit, so `task` reads them. The lock lives in a connection of its own that `task` does not
 * use: the database drops it if the process dies.
 */
export async function withContentLock<T>(db: Database, task: () => Promise<T>): Promise<T> {
	const client = await db.connect()
	let locked = false
	let discard = false
	try {
		// The connection has the search path of `db`: the key is the schema whose revisions it renders.
		await client.query(`SELECT pg_advisory_lock($1, ${contentLockKey})`, [lockKeys.content])
		locked = true
		return await task()
	} finally {
		if (locked) {
			try {
				await client.query(`SELECT pg_advisory_unlock($1, ${contentLockKey})`, [lockKeys.content])
			} catch {
				// A connection that may still hold the lock never goes back to the pool.
				discard = true
			}
		}
		client.release(discard)
	}
}

/**
 * Renders every page of the site in every language and activates the result as a new snapshot: one
 * snapshot holds both languages, so publishing and a rollback switch them at once. The Markdown of
 * the guides and the reference comes from the database only ({@link renderDocuments}: the published
 * revision of each source, or its base text); the render never reads it from the working tree.
 * A guide that the catalog declares and the database lacks is left out, unless the active snapshot
 * shows it: that document was lost, and publishing fails. Until it commits, readers see the previous snapshot;
 * when the render fails nothing is stored.
 *
 * From before it reads the revisions until the snapshot commits it holds the content lock
 * ({@link withContentLock}): the snapshot has exactly the revisions that were published when it
 * started, and a revision published or archived after it is pending for the next one. Two
 * publications wait for each other.
 *
 * It never undoes what committed while it rendered: if a rollback ({@link activateSnapshot}) or
 * another publication changed the active snapshot after it started, even back to the same one, it
 * throws {@link SnapshotConflictError}, stores nothing and leaves that snapshot active. Publish again to
 * render from the new state. A rollback that commits after it does wins, as the later action.
 */
export async function publishDocumentation(db: Database = database(), options: PublishDocumentationOptions = {}): Promise<PublishedDocumentation> {
	return withContentLock(db, async () => {
		// The id and its activation generation: a rollback and a return to this snapshot is a change too.
		const expectActive = await activeSnapshot(db)
		const { documents, revisions } = await renderDocuments(db)
		await assertNoLostGuide(db, documents)
		options.onRender?.({ activeSnapshotId: expectActive?.id ?? null, revisions: revisions.length })
		const pages = await buildSnapshotPages({ overlay: documents })
		const snapshotId = await publishSnapshot(pages, {
			db,
			expectActive,
			...(options.publishedBy === undefined ? {} : { publishedBy: options.publishedBy }),
			...(options.note === undefined ? {} : { note: options.note }),
			...(options.keep === undefined ? {} : { keep: options.keep }),
		})
		const locales = Object.fromEntries(
			docsLocales.map((locale) => {
				const own = pages.filter((page) => (page.locale ?? 'es') === locale)
				const count = (status: TranslationStatus): number => own.filter((page) => page.translation === status).length
				return [locale, { pages: own.length, translation: { translated: count('translated'), outdated: count('outdated'), missing: count('missing') } }]
			}),
		) as PublishedDocumentation['locales']
		return { snapshotId, pages: pages.length, locales, revisions }
	})
}
