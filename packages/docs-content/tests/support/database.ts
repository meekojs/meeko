// Shared by the tests of the documents that live in the database: an isolated schema and sources
// of the database inserted directly, so no test depends on the `docs/` folder of the repository.
import { randomBytes } from 'node:crypto'

import type { Database } from '../../src/db/pool'
import type { SourceEntry } from '../../src/sources/discover'

import { apiHref } from '../../src/content/api'
import { catalog } from '../../src/content/catalog'
import { readTranslation, translationFile } from '../../src/content/i18n'
import { migrate } from '../../src/db/migrations'
import { createDatabase } from '../../src/db/pool'
import { firstHeading } from '../../src/sources/discover'
import { contentHash } from '../../src/sources/overlay'

export const databaseUrl = process.env.DATABASE_URL

/** `skip` option of a suite that needs PostgreSQL. */
export const skipWithoutDatabase = databaseUrl ? false : 'DATABASE_URL is not set'

/** A migrated database in a temporary schema, and the function that drops it. */
export interface TestDatabase {
	readonly db: Database
	drop(): Promise<void>
}

/** Creates a schema of its own, migrates it and opens a pool on it: call {@link TestDatabase.drop} in `after`. */
export async function createTestDatabase(): Promise<TestDatabase> {
	const schema = `docs_test_${process.pid}_${randomBytes(4).toString('hex')}`
	const admin = createDatabase({ connectionString: databaseUrl! })
	await admin.query(`CREATE SCHEMA ${schema}`)
	const db = createDatabase({ connectionString: databaseUrl!, searchPath: schema })
	await migrate(db)
	return {
		db,
		drop: async () => {
			await db.end()
			await admin.query(`DROP SCHEMA IF EXISTS ${schema} CASCADE`)
			await admin.end()
		},
	}
}

/** A guide of the catalog, by its file (`docs/doctor.md`). */
export function guide(file: string, markdown: string): SourceEntry {
	const entry = catalog.find((candidate) => candidate.source === file)
	if (!entry) throw new Error(`${file} is not a guide of the catalog`)
	return { site: 'site', path: entry.href, kind: 'guide', title: firstHeading(markdown) ?? entry.label, file, markdown }
}

/** A written page of the reference: `docs/reference/<group>/<slug>.md`. */
export function reference(group: string, slug: string, markdown: string): SourceEntry {
	return { site: 'site', path: apiHref(slug), kind: 'reference', title: slug, file: `docs/reference/${group}/${slug}.md`, markdown }
}

/** The page of a written reference page, as the agent would write it. */
export function referencePage(options: { readonly slug: string; readonly group: string; readonly symbol: string; readonly body?: string; readonly since?: string }): string {
	return `---\ntitle: ${options.slug}\ngroup: ${options.group}\nsince: ${options.since ?? '1.0.0'}\ndescription: Describe ${options.slug} para las pruebas.\nsymbols:\n  - "${options.symbol}"\n---\n\n${options.body ?? '## Uso\n\nTexto de la página.\n'}`
}

/** The English translation of `original`, stamped with the hash of its text unless `sourceHash` says another. */
export function translation(original: SourceEntry, markdown: string, sourceHash: string | null = contentHash(original.markdown!)): SourceEntry {
	const stamped = sourceHash === null ? markdown : `---\nsource-hash: ${sourceHash}\n---\n\n${markdown}`
	return { ...original, locale: 'en', file: translationFile(original.file!, 'en')!, markdown: stamped, sourceHash: readTranslation(stamped).sourceHash, title: firstHeading(markdown) ?? original.title }
}

/** Inserts sources owned by the database, as an adopted import leaves them; each call adds to what is there. */
export async function insertDocuments(db: Database, ...entries: readonly SourceEntry[]): Promise<void> {
	for (const entry of entries) {
		await db.query("INSERT INTO docs_sources (site, locale, path, kind, title, source_file, base_markdown, base_hash, source_hash, origin) VALUES ('site', $1, $2, $3, $4, $5, $6, $7, $8, 'database')", [
			entry.locale ?? 'es',
			entry.path,
			entry.kind,
			entry.title,
			entry.file,
			entry.markdown,
			contentHash(entry.markdown!),
			entry.sourceHash ?? null,
		])
	}
}
