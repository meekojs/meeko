import type { DocsLocale, TranslationStatus } from '../locale'
import type { GitVersion } from '../sources/history'
import type { BaseOrigin } from './conflict'
import type { Queryable } from './pool'
import type { SourceDetail, SourceRecord } from './sources'

import { readTranslation, translationFile } from '../content/i18n'
import { gitFileExists, readGitFile } from '../content/repository'
import { unifiedDiff } from '../diff'
import { checkLocale, translationStatus } from '../locale'
import { findGitVersion } from '../sources/history'
import { contentHash } from '../sources/overlay'
import { findBase } from './conflict'
import { database } from './pool'
import { getRevision } from './revisions'
import { getSource, listSources } from './sources'

/** A Markdown source of the site and its translation into a language, with the status of that translation. */
export interface TranslationEntry {
	/** The language of the translation. */
	readonly locale: DocsLocale
	/** The Spanish original. */
	readonly original: SourceRecord
	/** Its translation, or `null` when it has none (`missing`). */
	readonly translation: SourceRecord | null
	readonly status: TranslationStatus
	/**
	 * The hash of the original the translation says it was made from: the `source-hash` of its
	 * published revision when it has one (the site shows that text), or of its file in Git.
	 */
	readonly sourceHash: string | null
	/** Where the translation of the original goes, from the repository root (`docs/en/api.md`). */
	readonly file: string | null
}

/** Filter of {@link listTranslations}. */
export interface TranslationFilter {
	/** The language of the translations; English by default. */
	readonly locale?: DocsLocale
	readonly kind?: 'guide' | 'reference'
	/** Only the translations in this status. */
	readonly status?: TranslationStatus
}

/** How many translations of a language are in each status. */
export interface TranslationCounts {
	readonly translated: number
	readonly outdated: number
	readonly missing: number
	readonly total: number
}

/**
 * Every Markdown source of the site (the guides and the written reference) with its translation
 * into `locale` and the status of that translation: `translated` when it was made from the
 * original that Git has now, `outdated` when the original changed after it, and `missing` without
 * one, whose page the site publishes in Spanish as a fallback. Sorted by path; the sources that Git
 * no longer has are left out.
 *
 * The original of a source of the database (`origin` `database`) is the text the site shows, not
 * Git's: its published revision, or its base text without one.
 */
export async function listTranslations(db: Queryable = database(), filter: TranslationFilter = {}): Promise<TranslationEntry[]> {
	const locale = checkLocale(filter.locale ?? 'en')
	if (locale === 'es') throw new TypeError('Spanish is the original; it has no translations')
	const sources = await listSources(db, { site: 'site', ...(filter.kind ? { kind: filter.kind } : {}) })
	const originals = sources.filter((source) => source.locale === 'es' && source.file !== null)
	const translations = new Map(sources.filter((source) => source.locale === locale).map((source) => [source.path, source]))
	const texts = await publishedTexts(db, [...translations.values(), ...originals.filter((source) => source.origin === 'database')])
	const entries = originals.map((original): TranslationEntry => {
		const translation = translations.get(original.path) ?? null
		// A published revision speaks for itself, also when it has lost its hash: the imported one only
		// counts without a revision, as in `translationDetail` and the render.
		const sourceHash = translation ? (texts.has(translation.id) ? readTranslation(texts.get(translation.id)!).sourceHash : translation.sourceHash) : null
		const published = texts.get(original.id)
		return {
			locale,
			original,
			translation,
			status: translationStatus(translation && { sourceHash }, original.origin === 'database' && published !== undefined ? contentHash(published) : original.baseHash),
			sourceHash,
			file: translation?.file ?? translationFile(original.file!, locale),
		}
	})
	return filter.status ? entries.filter((entry) => entry.status === filter.status) : entries
}

/** How many of `entries` are in each status. */
export function countTranslations(entries: readonly Pick<TranslationEntry, 'status'>[]): TranslationCounts {
	const counts = { translated: 0, outdated: 0, missing: 0, total: entries.length }
	for (const entry of entries) counts[entry.status]++
	return counts
}

/**
 * The {@link contentHash} of the text the site shows for an original: the hash a translation made
 * from it carries as `source-hash`. For a source of the database, its published revision or its
 * base text; for one of Git, the last import's. `null` without a text.
 */
export async function originalHash(db: Queryable, original: Pick<SourceRecord, 'baseHash' | 'origin' | 'publishedRevisionId'>): Promise<string | null> {
	if (original.origin !== 'database' || original.publishedRevisionId === null) return original.baseHash
	const published = await getRevision(db, original.publishedRevisionId)
	return published ? contentHash(published.markdown) : original.baseHash
}

/** The Markdown of the published revisions of `sources`, by source id. */
async function publishedTexts(db: Queryable, sources: readonly SourceRecord[]): Promise<Map<number, string>> {
	const ids = sources.filter((source) => source.publishedRevisionId !== null).map((source) => source.publishedRevisionId!)
	const texts = new Map<number, string>()
	if (!ids.length) return texts
	const result = await db.query<{ source_id: string; markdown: string }>('SELECT source_id, markdown FROM docs_revisions WHERE id = ANY($1::bigint[])', [ids])
	for (const row of result.rows) texts.set(Number(row.source_id), row.markdown)
	return texts
}

/**
 * Where the text an original was translated from was found: as {@link BaseOrigin} for an original of
 * Git; for one of the database, its `base` text, one of its `revision`s or a `commit` of Git that
 * {@link recordTranslationOrigins} stored.
 */
export type OriginalOrigin = BaseOrigin | { readonly kind: 'base' } | { readonly kind: 'revision'; readonly revisionId: number }

/** A translation compared with its original, for the dashboard. */
export interface TranslationDetail extends Omit<TranslationEntry, 'original' | 'translation'> {
	readonly original: SourceDetail
	readonly translation: SourceDetail | null
	/**
	 * The text of the original its status compares with: at its last import for an original of Git;
	 * its published revision or its base text for one of the database.
	 */
	readonly originalMarkdown: string | null
	/** {@link contentHash} of `originalMarkdown`: the one a translation made from it carries as `source-hash`. */
	readonly originalHash: string | null
	/** The text of the translation the site shows: its published revision, or its file in Git. */
	readonly translationMarkdown: string | null
	/** The published revision of the translation, if any. */
	readonly translationRevisionId: number | null
	/**
	 * The text of the original the translation was made from (its `source-hash`), found in the last
	 * import, the working tree or the history of Git, or `null` when it cannot be found. An original of
	 * the database looks in its base text, its revisions and the versions of Git that
	 * {@link recordTranslationOrigins} stored for it, never in Git itself.
	 */
	readonly translatedFrom: { readonly markdown: string; readonly origin: OriginalOrigin } | null
	/**
	 * What changed in the original since it was translated: a unified diff from `translatedFrom` to
	 * `originalMarkdown`. Empty when it is `translated` or when that text cannot be found.
	 */
	readonly originalChanges: string
}

/**
 * A source of the site compared with its translation into `locale`: by the id of the original or
 * of the translation, or by its path. It gives both texts, the status and, for an outdated
 * translation, the diff of the original since it was translated, which is what the translation
 * must take in. `null` when the source does not exist or is not a Markdown source of the site.
 */
export async function translationDetail(db: Queryable, key: number | { readonly path: string }, options: { readonly locale?: DocsLocale } = {}): Promise<TranslationDetail | null> {
	const locale = checkLocale(options.locale ?? 'en')
	if (locale === 'es') throw new TypeError('Spanish is the original; it has no translations')
	const found = typeof key === 'number' ? await getSource(db, key) : await getSource(db, { site: 'site', path: key.path })
	if (!found || found.site !== 'site' || found.file === null) return null
	const original = found.locale === 'es' ? found : await getSource(db, { site: 'site', path: found.path })
	if (!original?.file) return null
	const translation = found.locale === locale ? found : await getSource(db, { site: 'site', path: original.path, locale })
	const current = translation && !translation.removedAt ? translation : null
	const revision = current?.publishedRevisionId ? await getRevision(db, current.publishedRevisionId) : null
	const translationMarkdown = revision?.markdown ?? current?.markdown ?? null
	const sourceHash = translationMarkdown === null ? null : readTranslation(translationMarkdown).sourceHash
	// An original of the database is the text the site shows, and Git does not take part.
	const owned = original.origin === 'database'
	const shown = owned && original.publishedRevisionId !== null ? await getRevision(db, original.publishedRevisionId) : null
	const originalMarkdown = shown?.markdown ?? original.markdown
	const shownHash = shown ? contentHash(shown.markdown) : original.baseHash
	const status = translationStatus(current && { sourceHash }, shownHash)
	const translatedFrom = sourceHash === null ? null : owned ? await findOwnedVersion(db, original, sourceHash) : findBase({ ...original, file: original.file }, sourceHash, gitFileExists(original.file) ? readGitFile(original.file) : null)
	const originalChanges = status === 'outdated' && translatedFrom && originalMarkdown !== null && contentHash(originalMarkdown) !== sourceHash ? changes(translatedFrom.markdown, originalMarkdown, original.file, owned ? 'database' : 'git') : ''
	return {
		locale,
		original,
		translation: current,
		status,
		sourceHash,
		file: current?.file ?? translationFile(original.file, locale),
		originalMarkdown,
		originalHash: shownHash,
		translationMarkdown,
		translationRevisionId: revision?.id ?? null,
		translatedFrom,
		originalChanges,
	}
}

/**
 * The version of an original of the database whose hash is `hash`: its base text, one of its
 * revisions, newest first, or a version of Git stored by {@link recordTranslationOrigins}.
 */
async function findOwnedVersion(db: Queryable, original: Pick<SourceDetail, 'baseHash' | 'id' | 'markdown'>, hash: string): Promise<TranslationDetail['translatedFrom']> {
	if (original.markdown !== null && original.baseHash === hash) return { markdown: original.markdown, origin: { kind: 'base' } }
	const result = await db.query<{ id: string; markdown: string }>('SELECT id, markdown FROM docs_revisions WHERE source_id = $1 ORDER BY id DESC LIMIT 200', [original.id])
	const found = result.rows.find((row) => contentHash(row.markdown) === hash)
	if (found) return { markdown: found.markdown, origin: { kind: 'revision', revisionId: Number(found.id) } }
	const stored = await db.query<{ markdown: string; commit_sha: string }>('SELECT markdown, commit_sha FROM docs_translation_origins WHERE source_id = $1 AND hash = $2', [original.id, hash])
	const version = stored.rows[0]
	return version ? { markdown: version.markdown, origin: { kind: 'commit', commit: version.commit_sha } } : null
}

/** Reads the version of a repository file whose {@link contentHash} is `hash` from its history in Git; {@link findGitVersion} by default. */
export type GitVersionReader = (file: string, hash: string) => GitVersion | null

/** An original of the database whose translation was made from a text that the database does not have. */
export interface UnknownTranslationOrigin {
	readonly originalId: number
	/** The file of the original, from the repository root: where its history is read. */
	readonly file: string
	/** The `source-hash` of the translation. */
	readonly sourceHash: string
}

/** The text of an original that a translation was made from, found in a commit of Git. */
export interface TranslationOrigin extends UnknownTranslationOrigin {
	readonly markdown: string
	readonly commit: string
}

/**
 * Looks up in the history of Git, through `read`, the text each of `unknown` was translated from:
 * `found` has it, and `missing` was never committed or is older than the history read. Each version
 * is looked up once, also when several translations want it.
 */
export function findTranslationOrigins(unknown: readonly UnknownTranslationOrigin[], read: GitVersionReader): { readonly found: TranslationOrigin[]; readonly missing: UnknownTranslationOrigin[] } {
	const found: TranslationOrigin[] = []
	const missing: UnknownTranslationOrigin[] = []
	const seen = new Set<string>()
	for (const entry of unknown) {
		const key = `${entry.originalId}:${entry.sourceHash}`
		if (seen.has(key)) continue
		seen.add(key)
		const version = read(entry.file, entry.sourceHash)
		if (version) found.push({ ...entry, markdown: version.text, commit: version.commit })
		else missing.push(entry)
	}
	return { found, missing }
}

/** Options of {@link recordTranslationOrigins}. */
export interface RecordTranslationOriginsOptions {
	/** The language of the translations; English by default. */
	readonly locale?: DocsLocale
	/** Where the versions of an original are read; the history of the repository by default. */
	readonly read?: GitVersionReader
}

/** What {@link recordTranslationOrigins} did, by file of the original. */
export interface RecordTranslationOriginsResult {
	/** Originals whose version was found in Git and stored now. */
	readonly recorded: readonly string[]
	/** Originals whose version Git does not have either: their translation is still compared whole. */
	readonly missing: readonly string[]
	/** Outdated translations whose original version the database already had. */
	readonly known: number
}

/**
 * Stores the text that each outdated translation of an original of the database was made from, when
 * the database does not have it: a translation adopted from Git carries the `source-hash` of a version
 * of the original older than the base text it was adopted with. That version is read from the
 * history of Git, which the images that run the agent and the dashboard do not have, so this runs
 * from a checkout with the whole history; then {@link translationDetail} gives the changes of the
 * original since the translation (the `translation_diff` of the agent) instead of the whole texts.
 * Idempotent: a stored version is kept, and running it again only looks up what is still missing.
 */
export async function recordTranslationOrigins(db: Queryable = database(), options: RecordTranslationOriginsOptions = {}): Promise<RecordTranslationOriginsResult> {
	const read = options.read ?? ((file, hash) => findGitVersion(file, hash))
	const entries = await listTranslations(db, { locale: checkLocale(options.locale ?? 'en'), status: 'outdated' })
	const unknown: UnknownTranslationOrigin[] = []
	let known = 0
	for (const { original, sourceHash } of entries) {
		if (original.origin !== 'database' || sourceHash === null) continue
		const detail = await getSource(db, original.id)
		if (!detail) continue
		if (await findOwnedVersion(db, detail, sourceHash)) known++
		else unknown.push({ originalId: original.id, file: original.file!, sourceHash })
	}
	const { found, missing } = findTranslationOrigins(unknown, read)
	for (const origin of found) {
		await db.query('INSERT INTO docs_translation_origins (source_id, hash, markdown, commit_sha) VALUES ($1, $2, $3, $4) ON CONFLICT (source_id, hash) DO NOTHING', [origin.originalId, origin.sourceHash, origin.markdown, origin.commit])
	}
	return { recorded: found.map((origin) => origin.file), missing: missing.map((entry) => entry.file), known }
}

/** The unified diff of an original since it was translated, or a one-line note when it changed too much to compare. */
function changes(before: string, after: string, file: string, now: 'database' | 'git'): string {
	const from = `translated/${file}`
	const to = `${now}/${file}`
	try {
		return unifiedDiff(before, after, { from, to })
	} catch (error) {
		if (error instanceof RangeError)
			return `--- ${from}
+++ ${to}
@@ the texts differ in too many lines to compare @@
`
		throw error
	}
}
