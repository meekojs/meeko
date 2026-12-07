// Shared by the tests of the documents that live in the database: an isolated schema, sources of
// the database inserted directly, and fixture documents for every guide of the catalog, so no test
// depends on the `docs/` folder of the repository (which the repository does not have).
import { randomBytes } from 'node:crypto'

import type { Database } from '../../src/db/pool'
import type { SourceEntry } from '../../src/sources/discover'
import type { SourceOverlay } from '../../src/sources/overlay'

import { apiHref } from '../../src/content/api'
import { builtins } from '../../src/content/api-builtins'
import { catalog } from '../../src/content/catalog'
import { readTranslation, translationFile } from '../../src/content/i18n'
import { taxonomy } from '../../src/content/reference-taxonomy'
import { repositoryPath } from '../../src/content/repository'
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

/**
 * The body of a reference page that follows the whole template (see `referenceProblems`): its
 * description, the written sections in order, a common mistake with its bad and good code, and an
 * example that compiles.
 */
export const templateBody = [
	'Describe el símbolo en una frase para las pruebas.',
	'',
	'## Uso',
	'',
	'Texto de uso.',
	'',
	'## Parámetros',
	'',
	'Sin parámetros.',
	'',
	'## Valor devuelto',
	'',
	'Nada.',
	'',
	'## Ejemplos',
	'',
	'### Un ejemplo',
	'',
	'```ts',
	'import { signal } from "@meekojs/meeko";',
	'',
	'const count = signal(0);',
	'count.value++;',
	'```',
	'',
	'## Errores comunes',
	'',
	'### Mutar sin asignar',
	'',
	'```ts bad',
	'items.value.push(item);',
	'```',
	'',
	'<!-- no-check -->',
	'',
	'```ts good',
	'items.value = [...items.value, item];',
	'```',
	'',
	'## Notas',
	'',
	'Una nota.',
	'',
].join('\n')

/** Where the fixture documents have their written pages of the reference: `[slug, group, first symbol]`. */
const fixturePages = [
	['signal', 'reactivity', '@meekojs/meeko#signal'],
	['computed', 'reactivity', '@meekojs/meeko#computed'],
] as const

/** The anchors of the guides that the code links to (the syntax pages, the fallbacks of the taxonomy), by the file of the guide. */
function linkedAnchors(): Map<string, Set<string>> {
	const anchors = new Map<string, Set<string>>()
	const add = (file: string, anchor: string): void => void (anchors.get(file) ?? anchors.set(file, new Set()).get(file)!).add(decodeURIComponent(anchor))
	for (const entry of builtins) {
		for (const see of entry.see) {
			const found = /^([\w./-]+\.md)#(.+)$/.exec(see)
			if (found) add(found[1]!, found[2]!)
		}
	}
	for (const group of taxonomy()) {
		for (const entry of group.entries) {
			const [path, anchor] = entry.fallback?.split('#') ?? []
			const guide = catalog.find((candidate) => candidate.href === path)
			if (guide && anchor) add(repositoryPath(guide.source), anchor)
		}
	}
	return anchors
}

/**
 * The documents of the site as the database holds them, by file, small but complete: a guide for
 * every entry of the catalog (with the sections that the code links to, so a render and the health
 * check find no broken link), two written pages of the reference that follow the template and the
 * English translation of one guide, `docs/en/doctor.md`. `overrides` replaces the text of a file,
 * or removes it with `null`; the translation is stamped with the hash of the original it ends up
 * with, so it is `translated` unless the test changes its text.
 */
export function fixtureDocuments(overrides: Readonly<Record<string, string | null>> = {}): SourceOverlay {
	const anchors = linkedAnchors()
	const documents = new Map<string, string>()
	for (const entry of catalog) {
		const file = repositoryPath(entry.source)
		const sections = [...(anchors.get(file) ?? [])].map((anchor) => `\n## ${anchor.replaceAll('-', ' ')}\n\nTexto.\n`)
		// The JSDoc of the compiler links to this heading of the language guide.
		if (file === 'docs/api.md') sections.push('\n## Etiquetas de componente `<AppButton />`\n\nTexto.\n')
		documents.set(file, `# ${entry.label}\n\nTexto de la guía ${entry.slug}.\n${sections.join('')}`)
	}
	for (const [slug, group, symbol] of fixturePages) documents.set(`docs/reference/${group}/${slug}.md`, referencePage({ slug, group, symbol, body: templateBody }))
	for (const [file, markdown] of Object.entries(overrides)) {
		if (markdown === null) documents.delete(file)
		else documents.set(file, markdown)
	}
	const doctor = documents.get('docs/doctor.md')
	if (doctor !== undefined && !('docs/en/doctor.md' in overrides)) documents.set('docs/en/doctor.md', `---\nsource-hash: ${contentHash(doctor)}\n---\n\n# Doctor in English\n\nText.\n`)
	else if (overrides['docs/en/doctor.md'] === null) documents.delete('docs/en/doctor.md')
	return documents
}

/**
 * {@link fixtureDocuments} as the sources of the database that hold them, ready for
 * {@link insertDocuments}: every guide, written page and the translation, as the migration leaves
 * them (`origin` `database`).
 */
export function fixtureSources(overrides: Readonly<Record<string, string | null>> = {}): SourceEntry[] {
	const documents = fixtureDocuments(overrides)
	const entries: SourceEntry[] = []
	for (const entry of catalog) {
		const file = repositoryPath(entry.source)
		const markdown = documents.get(file)
		if (markdown !== undefined) entries.push({ site: 'site', path: entry.href, kind: 'guide', title: firstHeading(markdown) ?? entry.label, file, markdown })
	}
	for (const [slug, group] of fixturePages) {
		const file = `docs/reference/${group}/${slug}.md`
		if (documents.has(file)) entries.push(reference(group, slug, documents.get(file)!))
	}
	const doctor = entries.find((entry) => entry.file === 'docs/doctor.md')
	const english = documents.get('docs/en/doctor.md')
	if (doctor && english !== undefined) {
		const { text, sourceHash } = readTranslation(english)
		entries.push(translation(doctor, text, sourceHash))
	}
	return entries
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
