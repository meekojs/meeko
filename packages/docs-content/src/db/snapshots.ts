import type { DocsLocale, TranslationStatus } from '../locale'
import type { Database, Queryable } from './pool'

import { checkLocale, docsLocales, localizedPath, translationStatuses } from '../locale'
import { database, lockKeys, transaction } from './pool'

/**
 * A page of a snapshot: its URL path without the language prefix, its language and the data its
 * route renders. In a translated language, its payload has the prefix in its links and an `i18n`
 * field ({@link PageLocale}).
 */
export interface SnapshotPage {
	readonly path: string
	readonly payload: unknown
	/** Its language; Spanish by default. */
	readonly locale?: DocsLocale
	/** In a translated language, how it was made ({@link TranslationStatus}); `null` or absent otherwise. */
	readonly translation?: TranslationStatus | null
}

/**
 * Where and in which language a read of the snapshot looks: Spanish and the shared pool of
 * `DATABASE_URL` by default. The functions that read also take the {@link Queryable} itself, as
 * they always did.
 */
export interface SnapshotReadOptions {
	readonly locale?: DocsLocale
	readonly db?: Queryable
}

/** The options of a read, from the `Queryable` or the options it was given. */
function readOptions(value: Queryable | SnapshotReadOptions | undefined): { readonly locale: DocsLocale; readonly db: Queryable } {
	if (value && typeof (value as Partial<Queryable>).query === 'function') return { locale: 'es', db: value as Queryable }
	const options = (value ?? {}) as SnapshotReadOptions
	return { locale: checkLocale(options.locale), db: options.db ?? database() }
}

/**
 * A result of {@link searchPages}. `url` is the public URL, with the prefix of its language
 * (`/en/docs/api`). Excerpts are plain text for the client to escape.
 */
export interface SearchResult {
	readonly url: string
	readonly title: string
	readonly excerpt: string
	readonly sections: readonly { readonly url: string; readonly title: string; readonly excerpt: string }[]
}

/** A stored snapshot, without its pages. */
export interface SnapshotSummary {
	readonly id: number
	readonly publishedAt: Date
	readonly active: boolean
	/** Its pages in every language. */
	readonly pages: number
	/** Its pages per language. */
	readonly pagesByLocale: Readonly<Record<DocsLocale, number>>
	readonly publishedBy: string | null
	readonly note: string | null
}

/** Options of {@link publishSnapshot}. */
export interface PublishSnapshotOptions {
	/** Database to write; the shared pool of `DATABASE_URL` by default. */
	readonly db?: Database
	/** Who or what published it, such as `docs:sync` or the user of the dashboard. */
	readonly publishedBy?: string
	readonly note?: string
	/**
	 * Snapshots kept after publishing, the new one included (5 by default, at least 2). The one
	 * that was active before is kept too, even after a rollback to an older one.
	 */
	readonly keep?: number
	/**
	 * The snapshot that must still be active to publish, `null` for none: the one a render started
	 * from. When another publication or a rollback changed it meanwhile, {@link publishSnapshot}
	 * throws {@link SnapshotConflictError} and stores nothing. Without it, the new snapshot always
	 * replaces the active one.
	 *
	 * Pass the {@link ActiveSnapshot} that {@link activeSnapshot} returned, not only its id: then an
	 * activation that returned to the same snapshot meanwhile (a rollback to another one and back) is
	 * a conflict too. An id alone only notices that another snapshot is active.
	 */
	readonly expectActive?: ActiveSnapshot | number | null
}

/**
 * The active snapshot and its activation generation: a token that changes every time a
 * transaction activates it, even the same snapshot again. It is the row's `xmin`, the transaction
 * that last wrote it, so it needs no column of its own.
 */
export interface ActiveSnapshot {
	readonly id: number
	readonly generation: string
}

/**
 * The active snapshot changed while a publication rendered: a rollback or another publication
 * committed first. Nothing was stored; render again from the new state to publish.
 */
export class SnapshotConflictError extends Error {
	override readonly name = 'SnapshotConflictError'
	/** The snapshot that was active when the publication started, or `null` for none. */
	readonly expected: number | null
	/**
	 * The snapshot that is active now, or `null` for none. Equal to `expected` when that snapshot
	 * was activated again meanwhile, such as a rollback and a return to it.
	 */
	readonly actual: number | null

	constructor(expected: number | null, actual: number | null) {
		super(expected === actual ? `The documentation snapshot ${expected ?? 'none'} was activated again while publishing; nothing was stored` : `The active documentation snapshot changed from ${expected ?? 'none'} to ${actual ?? 'none'} while publishing; nothing was stored`)
		this.expected = expected
		this.actual = actual
	}
}

/**
 * The active snapshot with its activation generation, or `null` when none is active: what a
 * publication passes as `expectActive`.
 */
export async function activeSnapshot(db: Queryable = database()): Promise<ActiveSnapshot | null> {
	const result = await db.query<{ id: string; generation: string }>('SELECT id, xmin::text AS generation FROM docs_snapshots WHERE active')
	const row = result.rows[0]
	return row ? { id: Number(row.id), generation: row.generation } : null
}

/** Whether `current` is still the snapshot that `expected` names. */
function stillActive(expected: ActiveSnapshot | number | null, current: ActiveSnapshot | null): boolean {
	if (expected === null) return current === null
	if (typeof expected === 'number') return current?.id === expected
	return current !== null && current.id === expected.id && current.generation === expected.generation
}

/** The id of the active snapshot, or `null` when none is active. */
export async function activeSnapshotId(db: Queryable = database()): Promise<number | null> {
	const result = await db.query<{ id: string }>('SELECT id FROM docs_snapshots WHERE active')
	const id = result.rows[0]?.id
	return id === undefined ? null : Number(id)
}

const docsPath = /^\/docs\/[^/?#\s]+(?:\/[^/?#\s]+)*$/

/** Throws unless `path` is a URL the snapshot can hold: `/`, `/docs`, `/docs/…` or the llms files. */
export function validatePath(path: string): void {
	if (path === '/' || path === '/docs' || path === '/llms.txt' || path === '/llms-full.txt') return
	if (
		!docsPath.test(path) ||
		path
			.slice(6)
			.split('/')
			.some((segment) => segment === '.' || segment === '..')
	) {
		throw new TypeError(`Invalid documentation URL path: ${path}`)
	}
}

const entities: Readonly<Record<string, string>> = {
	'&nbsp;': ' ',
	'&amp;': '&',
	'&lt;': '<',
	'&gt;': '>',
	'&quot;': '"',
	'&apos;': "'",
}

/** One pass, so that `&amp;lt;`, which is the text `&lt;`, does not become `<`. Shiki writes `<` as `&#x3C;`. */
function decodeEntities(text: string): string {
	return text.replace(/&(?:nbsp|amp|lt|gt|quot|apos|#\d+|#x[\da-f]+);/gi, (entity) => {
		const named = entities[entity.toLowerCase()]
		if (named !== undefined) return named
		const code = entity[2]?.toLowerCase() === 'x' ? Number.parseInt(entity.slice(3, -1), 16) : Number.parseInt(entity.slice(2, -1), 10)
		return code <= 0x10ffff ? String.fromCodePoint(code) : entity
	})
}

/** Fields of the payload that name a place or a drawing: they are no text of the page. */
const nonTextFields: ReadonlySet<string> = new Set(['editPath', 'editUrl', 'href', 'icon', 'id', 'slug', 'url'])

/** A value that is one URL, one path or the outline of an SVG, whatever its field: `/docs/x`, `docs/x.md`, `M9 1.75…`. */
function isText(value: string): boolean {
	return !/^(?:[a-z][a-z\d+.-]*:\/\/\S*|\/\S*|(?:[\w.-]+\/)+[\w.-]+\.\w+|[Mm][\s\d.,lhvcsqtazLHVCSQTAZMm-]+)$/.test(value)
}

/**
 * The text that full-text search indexes for a page: its content, without the navigation. A `<` is
 * always followed by a space: PostgreSQL takes `<input …>`, `Form<Values>` or an open `<!--` in a
 * text for markup and indexes none of it, up to the rest of the page.
 */
export function searchableText(path: string, payload: unknown): string {
	const chunks: string[] = []
	const visit = (value: unknown): void => {
		if (typeof value === 'string') {
			// Los controles del HTML renderizado no son contenido de la página.
			const html = value.replace(/<div\b[^>]*\bdata-pagefind-ignore\b[^>]*>[\s\S]*?<\/div>/gi, ' ').replace(/<button\b[^>]*\bdata-copy\b[^>]*>[\s\S]*?<\/button>/gi, ' ')
			const text = decodeEntities(html.replace(/<[^>]*>/g, ' '))
				.replace(/<(?=\S)/g, '< ')
				.replace(/\s+/g, ' ')
				.trim()
			if (text && isText(text)) chunks.push(text)
		} else if (Array.isArray(value)) {
			for (const item of value) visit(item)
		} else if (value !== null && typeof value === 'object') {
			for (const [field, item] of Object.entries(value)) if (!nonTextFields.has(field)) visit(item)
		}
	}
	if (path === '/' || path === '/llms.txt' || path === '/llms-full.txt') return ''
	if (!payload || typeof payload !== 'object') return ''
	const record = payload as Record<string, unknown>
	// Navigation and pager are repeated on every page and would make unrelated pages match.
	for (const field of ['doc', 'written', 'page', 'sections', 'groups', 'head']) visit(record[field])
	return chunks.join(' ')
}

/**
 * Stores `pages` as a new snapshot and activates it in one transaction; readers see the previous
 * one until it commits. Older snapshots beyond `keep` are deleted, except the one that was active.
 * With `expectActive`, it refuses to replace a snapshot activated after the render started. Returns
 * the id of the new snapshot.
 */
export async function publishSnapshot(pages: readonly SnapshotPage[], options: PublishSnapshotOptions = {}): Promise<number> {
	if (pages.length === 0) throw new TypeError('A documentation snapshot must contain at least one page')
	const keep = options.keep ?? 5
	if (!Number.isSafeInteger(keep) || keep < 2) throw new RangeError('A documentation database keeps at least 2 snapshots')

	const seen = new Set<string>()
	const serialized = pages.map(({ path, payload, locale: language, translation = null }) => {
		validatePath(path)
		const locale = checkLocale(language)
		if (seen.has(`${locale}\0${path}`)) throw new TypeError(`Duplicate documentation URL path: ${locale} ${path}`)
		seen.add(`${locale}\0${path}`)
		if (translation !== null && (locale === 'es' || !translationStatuses.includes(translation))) throw new TypeError(`Invalid translation status of ${locale} ${path}: ${translation}`)
		// jsonb cannot hold U+0000: a NUL that slipped into a document becomes U+FFFD instead of failing the publication.
		const json: string | undefined = JSON.stringify(payload, (_key, value: unknown) => (typeof value === 'string' && value.includes('\0') ? value.replaceAll('\0', '\uFFFD') : value))
		if (json === undefined) throw new TypeError(`Page payload is not JSON serializable: ${path}`)
		return { path, locale, translation, json, text: searchableText(path, JSON.parse(json) as unknown) }
	})

	return transaction(options.db ?? database(), async (client) => {
		// Serialize publishers across processes. Readers still use one MVCC snapshot per query.
		await client.query('SELECT pg_advisory_xact_lock($1, $2)', [lockKeys.namespace, lockKeys.snapshots])
		const current = await activeSnapshot(client)
		const previousId = current?.id ?? null
		const expected = options.expectActive
		if (expected !== undefined && !stillActive(expected, current)) throw new SnapshotConflictError(typeof expected === 'object' && expected !== null ? expected.id : expected, previousId)
		const inserted = await client.query<{ id: string }>('INSERT INTO docs_snapshots (published_by, note) VALUES ($1, $2) RETURNING id', [options.publishedBy ?? null, options.note ?? null])
		const snapshotId = inserted.rows[0]?.id
		if (snapshotId === undefined) throw new Error('Failed to create documentation snapshot')

		for (const page of serialized) {
			await client.query('INSERT INTO docs_pages (snapshot_id, locale, path, payload, searchable_text, translation) VALUES ($1, $2, $3, $4::jsonb, $5, $6)', [snapshotId, page.locale, page.path, page.json, page.text, page.translation])
		}

		await client.query('UPDATE docs_snapshots SET active = false WHERE active')
		await client.query('UPDATE docs_snapshots SET active = true WHERE id = $1', [snapshotId])
		await client.query(
			`DELETE FROM docs_snapshots
			WHERE id <> $1 AND ($2::bigint IS NULL OR id <> $2::bigint)
				AND id NOT IN (SELECT id FROM docs_snapshots ORDER BY id DESC LIMIT $3)`,
			[snapshotId, previousId, keep],
		)
		return Number(snapshotId)
	})
}

/** The stored snapshots, newest first, with their number of pages, in all and per language. */
export async function listSnapshots(db: Queryable = database()): Promise<SnapshotSummary[]> {
	const result = await db.query<{ id: string; published_at: Date; active: boolean; locales: Record<string, number> | null; published_by: string | null; note: string | null }>(
		`SELECT s.id, s.published_at, s.active, s.published_by, s.note,
			(SELECT jsonb_object_agg(c.locale, c.pages) FROM (SELECT p.locale, count(*) AS pages FROM docs_pages AS p WHERE p.snapshot_id = s.id GROUP BY p.locale) AS c) AS locales
		FROM docs_snapshots AS s ORDER BY s.id DESC`,
	)
	return result.rows.map((row) => {
		const pagesByLocale = Object.fromEntries(docsLocales.map((locale) => [locale, Number(row.locales?.[locale] ?? 0)])) as Record<DocsLocale, number>
		return {
			id: Number(row.id),
			publishedAt: row.published_at,
			active: row.active,
			pages: Object.values(pagesByLocale).reduce((sum, pages) => sum + pages, 0),
			pagesByLocale,
			publishedBy: row.published_by,
			note: row.note,
		}
	})
}

/**
 * Makes a stored snapshot the visible one, such as an earlier version to roll back to. Readers
 * switch atomically when the transaction commits.
 */
export async function activateSnapshot(id: number, db: Database = database()): Promise<void> {
	if (!Number.isSafeInteger(id) || id < 1) throw new RangeError(`Invalid snapshot id: ${id}`)
	await transaction(db, async (client) => {
		await client.query('SELECT pg_advisory_xact_lock($1, $2)', [lockKeys.namespace, lockKeys.snapshots])
		const found = await client.query<{ pages: string }>('SELECT (SELECT count(*) FROM docs_pages AS p WHERE p.snapshot_id = s.id) AS pages FROM docs_snapshots AS s WHERE s.id = $1', [id])
		const row = found.rows[0]
		if (!row) throw new Error(`Documentation snapshot ${id} does not exist`)
		if (Number(row.pages) === 0) throw new Error(`Documentation snapshot ${id} has no pages`)
		await client.query('UPDATE docs_snapshots SET active = false WHERE active AND id <> $1', [id])
		await client.query('UPDATE docs_snapshots SET active = true WHERE id = $1', [id])
	})
}

/**
 * A page of the active snapshot in a language (Spanish by default), by its path without the
 * language prefix; `null` when that language has no such page. The second argument is the options
 * or, as before, the database.
 *
 * @example
 * ```ts
 * const page = await readPage<GuidePayload>('/docs/api', { locale: 'en' })
 * if (page?.i18n.fallback) showUntranslatedNotice()
 * ```
 */
export async function readPage<T>(path: string, options?: Queryable | SnapshotReadOptions): Promise<T | null> {
	validatePath(path)
	const { locale, db } = readOptions(options)
	const result = await db.query<{ payload: T }>('SELECT p.payload FROM docs_pages AS p JOIN docs_snapshots AS s ON s.id = p.snapshot_id WHERE s.active AND p.locale = $2 AND p.path = $1', [path, locale])
	return result.rows[0]?.payload ?? null
}

/** The pages of the active snapshot in a language (Spanish by default), in URL order, by their path without prefix. */
export async function listPages<T = unknown>(options?: Queryable | SnapshotReadOptions): Promise<readonly { path: string; payload: T }[]> {
	const { locale, db } = readOptions(options)
	const result = await db.query<{ path: string; payload: T }>('SELECT p.path, p.payload FROM docs_pages AS p JOIN docs_snapshots AS s ON s.id = p.snapshot_id WHERE s.active AND p.locale = $1 ORDER BY p.path', [locale])
	return result.rows
}

/** The text search configuration of each language. */
const searchConfigs: Readonly<Record<DocsLocale, string>> = { es: 'spanish', en: 'english' }

/** Recorta una ventana de texto sin mostrar palabras partidas por sus extremos. */
export function searchExcerpt(value: string, start: number, totalLength: number): string {
	let text = value
	if (start > 1) text = text.replace(/^\S*\s+/, '')
	if (start - 1 + value.length < totalLength) text = text.replace(/\s+\S*$/, '')
	return `${start > 1 ? '…' : ''}${text.trim()}${start - 1 + value.length < totalLength ? '…' : ''}`
}

/** Options of {@link searchPages}. */
export interface SearchOptions extends SnapshotReadOptions {
	/** `all` (by default), a page has every word of the query; `some`, it has one at least. */
	readonly words?: 'all' | 'some'
}

/** The title of a page as its payload has it, in SQL. */
const titleSql = "COALESCE(p.payload #>> '{doc,title}', p.payload #>> '{written,title}', p.payload #>> '{page,name}', p.payload #>> '{head,title}', '')"

/** The words of a query without the marks of code around them (`<UIModal>`, `useForm()`), as written. */
export function queryWords(query: string): string[] {
	return query.split(/[\s<>(){}[\]`'",;]+/).filter(Boolean)
}

/** Whether a word names something of the code rather than a subject: `useForm`, `UITable`, `defineTask`. */
const isIdentifier = (word: string): boolean => /^[\w$]+$/.test(word) && /[\w$][A-Z]/.test(word)

/**
 * Searches the published documentation pages of a language (Spanish by default). A page matches
 * the words of the query in the configuration of its language (`spanish` or `english`, which find
 * «señales» for «señal») or exactly (`simple`), or when it is the one of an identifier in the query.
 * First the page that the query names, then those of the identifiers in it, then those with more of
 * its words in their title; within each, the written pages go before the ones generated from the
 * code. URLs are public, with the prefix of the language. Excerpts are plain text for the client to
 * escape.
 */
export async function searchPages(query: string, limit: number, options?: Queryable | SearchOptions): Promise<readonly SearchResult[]> {
	const term = query.trim()
	if (!Number.isSafeInteger(limit) || limit < 1) throw new RangeError('Search limit must be a positive integer')
	if (term.length === 0) return []
	if (term.length > 200) throw new RangeError('Search query is too long')
	const { locale, db } = readOptions(options)
	const some = (options as SearchOptions | undefined)?.words === 'some'
	const words = queryWords(term)
	const named = words.filter(isIdentifier).map((word) => `/docs/reference/${word.toLowerCase()}`)
	// Literals, from a closed list, so the partial index of the language applies.
	const config = searchConfigs[locale]
	const vector = `to_tsvector('${config}', p.searchable_text)`
	// With some words, the operators of the parsed query become OR; without `simple`, which keeps «de» or «the».
	const parsed = some ? `replace(plainto_tsquery('${config}', $1)::text, ' & ', ' | ')::tsquery` : `plainto_tsquery('${config}', $1)`
	const exact = "to_tsvector('simple', p.searchable_text)"
	const matches = `${vector} @@ ${parsed}${some ? '' : ` OR ${exact} @@ plainto_tsquery('simple', $1)`}`
	const rank = `ts_rank(${vector}, ${parsed}, 1)${some ? '' : ` + ts_rank(${exact}, plainto_tsquery('simple', $1), 1)`}`
	const result = await db.query<{ url: string; title: string; excerpt: string; excerpt_start: number; text_length: number; payload: unknown }>(
		`WITH active AS (SELECT id FROM docs_snapshots WHERE active),
		matching AS (
			SELECT p.snapshot_id, p.path FROM docs_pages AS p JOIN active ON active.id = p.snapshot_id
			WHERE p.locale = '${locale}' AND (p.path = '/docs' OR p.path LIKE '/docs/%') AND (${matches})
			-- Apart, so that the search above keeps to its indexes.
			UNION SELECT active.id, name FROM active CROSS JOIN unnest($5::text[]) AS name
		),
		-- Once per page: reading a field of a payload and parsing a text are what a search costs.
		found AS MATERIALIZED (
			SELECT p.snapshot_id, p.path, lower(${titleSql}) AS name, jsonb_typeof(p.payload->'page') IS NOT DISTINCT FROM 'object' AS generated, ${rank} AS rank
			FROM docs_pages AS p JOIN matching ON matching.snapshot_id = p.snapshot_id AND matching.path = p.path
			WHERE p.locale = '${locale}'
		),
		best AS (
			SELECT snapshot_id, path, row_number() OVER (ORDER BY
				CASE WHEN lower(path) = '/docs/reference/' || lower($1) THEN 0 WHEN name = lower($1) THEN 1 WHEN path = ANY($5) THEN 2 ELSE 3 END,
				(SELECT count(*) FROM unnest($4::text[]) AS word WHERE strpos(lower(path) || ' ' || name, word) > 0) DESC,
				generated, rank DESC, path) AS position
			FROM found ORDER BY position LIMIT $2
		)
		SELECT p.path AS url,
			p.payload,
			COALESCE(p.payload #>> '{head,title}', p.payload #>> '{doc,title}', p.payload #>> '{written,title}', p.payload #>> '{page,name}',
				CASE WHEN p.path = '/docs' THEN $3 ELSE p.path END) AS title,
			greatest(1, strpos(lower(p.searchable_text), lower(split_part($1, ' ', 1))) - 120) AS excerpt_start,
			length(p.searchable_text) AS text_length,
			substring(p.searchable_text FROM greatest(1, strpos(lower(p.searchable_text), lower(split_part($1, ' ', 1))) - 120) FOR 360) AS excerpt
		FROM best JOIN docs_pages AS p ON p.snapshot_id = best.snapshot_id AND p.path = best.path AND p.locale = '${locale}'
		ORDER BY best.position`,
		[term, Math.min(limit, 50), locale === 'es' ? 'Documentación' : 'Documentation', words.filter((word) => word.length > 2).map((word) => word.toLowerCase()), named],
	)
	return result.rows.map(({ url: path, title, excerpt, excerpt_start, text_length, payload }) => {
		const url = localizedPath(path, locale)
		const toc = payload && typeof payload === 'object' && 'toc' in payload && Array.isArray(payload.toc) ? (payload.toc as unknown[]) : []
		const sections = toc
			.filter((item): item is { id: string; text: string } => !!item && typeof item === 'object' && 'id' in item && 'text' in item && typeof item.id === 'string' && typeof item.text === 'string')
			.filter((item) => item.text.toLocaleLowerCase().includes(term.toLocaleLowerCase()))
			.slice(0, 3)
			.map((item) => ({ url: `${url}#${encodeURIComponent(item.id)}`, title: item.text, excerpt: item.text }))
		return { url, title, excerpt: searchExcerpt(excerpt, excerpt_start, text_length), sections }
	})
}

/** How many edits (a letter added, removed, changed or swapped with the next one) turn `left` into `right`. */
function editDistance(left: string, right: string): number {
	let beforePrevious: number[] = []
	let previous = Array.from({ length: right.length + 1 }, (_, index) => index)
	for (let i = 1; i <= left.length; i++) {
		const row = [i]
		for (let j = 1; j <= right.length; j++) {
			const same = left[i - 1] === right[j - 1]
			let cost = Math.min(previous[j]! + 1, row[j - 1]! + 1, previous[j - 1]! + (same ? 0 : 1))
			if (i > 1 && j > 1 && left[i - 1] === right[j - 2] && left[i - 2] === right[j - 1]) cost = Math.min(cost, beforePrevious[j - 2]! + 1)
			row.push(cost)
		}
		beforePrevious = previous
		previous = row
	}
	return previous[right.length]!
}

/** Words shorter than this are too close to many names to guess which one was meant. */
const minSimilarLength = 5

/** Pages of the reference whose name is nearly a word of the query, for one with a typo (`usefrom`): the closest first. */
export async function similarPages(query: string, limit: number, options?: Queryable | SnapshotReadOptions): Promise<readonly { readonly url: string; readonly title: string }[]> {
	const { locale, db } = readOptions(options)
	const words = queryWords(query)
		.map((word) => word.toLowerCase())
		.filter((word) => word.length >= minSimilarLength)
	if (!words.length) return []
	// The slug of a page is its name in lower case: no payload is read but those of the answer.
	const { rows } = await db.query<{ path: string }>("SELECT p.path FROM docs_pages AS p JOIN docs_snapshots AS s ON s.id = p.snapshot_id WHERE s.active AND p.locale = $1 AND p.path LIKE '/docs/reference/%'", [locale])
	const paths = rows
		.map(({ path }) => {
			const name = path.slice('/docs/reference/'.length)
			const edits = (word: string): number => Math.floor(word.length / 4)
			return { path, distance: Math.min(...words.filter((word) => Math.abs(word.length - name.length) <= edits(word)).map((word) => editDistance(word, name) / edits(word))) }
		})
		.filter(({ distance }) => distance <= 1)
		.sort((a, b) => a.distance - b.distance || (a.path < b.path ? -1 : 1))
		.slice(0, limit)
		.map(({ path }) => path)
	if (!paths.length) return []
	const titles = await db.query<{ path: string; title: string }>(`SELECT p.path, ${titleSql} AS title FROM docs_pages AS p JOIN docs_snapshots AS s ON s.id = p.snapshot_id WHERE s.active AND p.locale = $1 AND p.path = ANY($2) ORDER BY array_position($2::text[], p.path)`, [locale, paths])
	return titles.rows.map(({ path, title }) => ({ url: localizedPath(path, locale), title }))
}
