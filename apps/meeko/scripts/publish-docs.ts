// Publish a folder of Markdown texts as documents of the documentation database, with the same
// functions as the dashboard (createDocument, createRevision, publishRevision), and undo it.
//
//   bun scripts/publish-docs.ts <folder> [--skill] [--author <name>] [--ledger <file>]    plan only
//   (a `retire.txt` in the folder lists, one per line, documents of the database to retire: `docs/reference/...md`)
//   bun scripts/publish-docs.ts <folder> [--skill] --scratch [--snapshot] [--rehearse-undo]  rehearsal
//   bun scripts/publish-docs.ts <folder> [--skill] --apply <database> [--ledger <file>]    write
//   bun scripts/publish-docs.ts --undo <ledger.json> --apply <database>                    undo
//
// <folder> holds `es/<id>.md` and `en/<id>.md`: the id is the path of the guide under docs/
// (`migration-2.0`, `reference/reactivity/signal`). `es/x.md` is `docs/x.md` and `en/x.md` is
// `docs/en/x.md`; an English text gets its `source-hash` here, from the Spanish one that will be
// shown, so it is never written by hand. `--skill` also publishes the hand-written files of
// plugins/meeko/skills/meeko of this checkout.
//
// A document that exists gets a published revision (history is kept and the previous one is
// archived); a guide that the catalog lists and has no document yet is created. Nothing is rendered
// unless `--snapshot` (or `bun run docs:sync` afterwards): the site changes when the snapshot is active.
//
// `--scratch` copies the sources and revisions of DATABASE_URL into a temporary schema, runs the
// whole thing there (also the render with `--snapshot`) and drops it: the rehearsal writes nothing
// to the schema in use. `--apply <database>` writes to DATABASE_URL and needs the name of its
// database as a confirmation, so a wrong URL in the environment cannot be written by accident.
import type { Database } from 'meeko-docs-content/db'

import { createHash, randomBytes } from 'node:crypto'
import { existsSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { join, relative, resolve } from 'node:path'

import { type ContentModules, withContent } from './content.ts'

const AUTHOR = 'docs-2.0'
const SKILL_FOLDER = 'plugins/meeko/skills/meeko'
const GENERATED_SKILL_FILE = 'references/ui-components.md'

const args = process.argv.slice(2)
const flag = (name: string) => args.includes(name)
const option = (name: string) => {
	const index = args.indexOf(name)
	return index === -1 ? undefined : args[index + 1]
}
const positional = args.filter((value, index) => !value.startsWith('--') && !['--author', '--ledger', '--apply', '--undo'].includes(args[index - 1] ?? ''))

const undoFile = option('--undo')
const folder = positional[0]
if (!undoFile && !folder) {
	console.error('Usage: bun scripts/publish-docs.ts <folder> [--skill] [--scratch [--snapshot] | --apply <database>] [--author <name>] [--ledger <file>]\n       bun scripts/publish-docs.ts --undo <ledger.json> --apply <database>')
	process.exit(2)
}

const normalize = (text: string) => text.replace(/\r\n?/g, '\n')
const hash = (text: string) => createHash('sha256').update(normalize(text), 'utf8').digest('hex')
const withFinalNewline = (text: string) => `${normalize(text).replace(/\n*$/, '')}\n`

/** A text to publish as the document of `file`. */
interface Item {
	readonly file: string
	readonly markdown: string
	readonly kind: 'es' | 'en' | 'skill'
}

/** What a publication wrote, so that `--undo` can revert it. */
interface Ledger {
	database: string
	at: string
	created: number[]
	revisions: { file: string; sourceId: number; revisionId: number; previous: number | null }[]
	/** Absent in the ledgers written before documents could be retired. */
	retired?: number[]
}

/** The Markdown files of `root`, by path without `.md`. */
function readFolder(root: string) {
	const found = new Map<string, string>()
	if (!existsSync(root)) return found
	const walk = (directory: string) => {
		for (const name of readdirSync(directory).sort()) {
			const path = join(directory, name)
			if (statSync(path).isDirectory()) walk(path)
			else if (name.endsWith('.md')) found.set(relative(root, path).split('\\').join('/').replace(/\.md$/, ''), withFinalNewline(readFileSync(path, 'utf8')))
		}
	}
	walk(root)
	return found
}

/** What to publish: the Spanish guides, then their translations, then the skill. */
function collect() {
	const items: Item[] = []
	if (folder) {
		for (const [id, markdown] of readFolder(resolve(folder, 'es'))) items.push({ file: `docs/${id}.md`, markdown, kind: 'es' })
		for (const [id, markdown] of readFolder(resolve(folder, 'en'))) items.push({ file: `docs/en/${id}.md`, markdown, kind: 'en' })
	}
	if (flag('--skill')) {
		const root = resolve(import.meta.dirname, '..', '..', '..', SKILL_FOLDER)
		for (const [id, markdown] of readFolder(root)) {
			const name = `${id}.md`
			if (name !== GENERATED_SKILL_FILE) items.push({ file: `${SKILL_FOLDER}/${name}`, markdown, kind: 'skill' })
		}
		for (const [id, markdown] of readFolder(join(root, 'references'))) {
			const name = `references/${id}.md`
			if (name !== GENERATED_SKILL_FILE && !items.some((item) => item.file === `${SKILL_FOLDER}/${name}`)) items.push({ file: `${SKILL_FOLDER}/${name}`, markdown, kind: 'skill' })
		}
	}
	return items
}

/** The files that `retire.txt` of the folder retires, one per line (comments start with #). */
function retireList() {
	const path = folder && resolve(folder, 'retire.txt')
	if (!path || !existsSync(path)) return []
	return readFileSync(path, 'utf8')
		.split('\n')
		.map((line) => line.trim())
		.filter((line) => line && !line.startsWith('#'))
}

/** The name of a database from a connection string, never its password. */
function databaseName(url: string) {
	return decodeURIComponent(new URL(url).pathname.slice(1))
}

/** DATABASE_URL, which withContent loads from apps/meeko/.env when the environment does not set it. */
function currentUrl(): string {
	const url = process.env.DATABASE_URL
	if (!url) throw new Error('DATABASE_URL is not set')
	return url
}

await withContent(async (load) => {
	const db = await load('meeko-docs-content/db')
	const i18n = await load('meeko-docs-content/content/i18n')
	const url = currentUrl()
	const confirmed = option('--apply')
	const scratch = flag('--scratch')
	if (confirmed !== undefined && confirmed !== databaseName(url)) throw new Error(`--apply needs the name of the database in DATABASE_URL (${databaseName(url)}) as its value`)
	if (confirmed !== undefined && scratch) throw new Error('--apply and --scratch are exclusive')
	const writes = scratch || confirmed !== undefined

	const base = db.createDatabase({ connectionString: url })
	let target = base
	let schema
	try {
		if (scratch) {
			schema = `docs_publish_${randomBytes(4).toString('hex')}`
			await base.query(`CREATE SCHEMA ${schema}`)
			target = db.createDatabase({ connectionString: url, searchPath: schema })
			await db.migrate(target)
			for (const table of ['docs_sources', 'docs_revisions']) {
				await target.query(`INSERT INTO ${table} OVERRIDING SYSTEM VALUE SELECT * FROM public.${table}`)
				await target.query(`SELECT setval(pg_get_serial_sequence('${table}', 'id'), (SELECT coalesce(max(id), 1) FROM ${table}))`)
			}
			console.log(`Scratch schema ${schema}: sources and revisions copied from public`)
		}
		if (undoFile) await undo(db, target, JSON.parse(readFileSync(undoFile, 'utf8')), writes)
		else {
			const before = new Map((await db.renderDocuments(target)).documents)
			for (const [file, text] of await db.skillDocuments(target)) before.set(file, text)
			const ledger = await publish(db, i18n, target, collect(), writes, Boolean(scratch) && flag('--snapshot'))
			// Only in the scratch schema: apply, undo, and check that every document is as it was.
			if (scratch && flag('--rehearse-undo')) {
				await undo(db, target, ledger, true)
				const after = new Map((await db.renderDocuments(target)).documents)
				for (const [file, text] of await db.skillDocuments(target)) after.set(file, text)
				const changed = [...new Set([...before.keys(), ...after.keys()])].filter((file) => !file.startsWith(`${SKILL_FOLDER}/`) && before.get(file) !== after.get(file))
				console.log(changed.length ? `UNDO FAILED, still different: ${changed.join(', ')}` : 'Undo verified: every document of the site is as it was')
				if (changed.length) process.exitCode = 1
			}
		}
	} finally {
		if (target !== base) await target.end()
		if (schema) {
			await base.query(`DROP SCHEMA IF EXISTS ${schema} CASCADE`)
			console.log(`Scratch schema ${schema} dropped`)
		}
		await base.end()
	}
})

async function publish(db: ContentModules['meeko-docs-content/db'], i18n: ContentModules['meeko-docs-content/content/i18n'], target: Database, items: readonly Item[], writes: boolean, snapshot: boolean): Promise<Ledger> {
	const scratchRun = flag('--scratch')
	const author = option('--author') ?? AUTHOR
	const ledgerFile = option('--ledger') ?? (writes ? resolve(`publish-docs-ledger-${new Date().toISOString().replace(/[:.]/g, '-')}.json`) : undefined)
	const { documents } = await db.renderDocuments(target)
	const shown = new Map(documents)
	for (const [file, text] of await db.skillDocuments(target)) shown.set(file, text)
	const listed = [...(await db.listSources(target, { site: 'site' })), ...(await db.listSources(target, { site: 'site', kind: 'skill' }))]
	const sources = new Map(listed.filter((source) => !source.removedAt && source.file).map((source) => [source.file, source]))
	const ledger: Ledger & { retired: number[] } = { database: databaseName(currentUrl()), at: new Date().toISOString(), created: [], revisions: [], retired: [] }
	const rows: [action: string, file: string][] = []
	const finalSpanish = new Map<string, string>()

	for (const item of items) {
		let markdown = item.markdown
		if (item.kind === 'en') {
			const original = i18n.originalFile(item.file)
			const spanish = original === null ? undefined : (finalSpanish.get(original) ?? shown.get(original))
			if (spanish === undefined) throw new Error(`${item.file}: ${original} is not a document and is not in the folder`)
			markdown = withFinalNewline(i18n.stampTranslation(markdown, hash(spanish)))
		}
		const source = sources.get(item.file)
		const current = shown.get(item.file)
		if (item.kind === 'es') finalSpanish.set(item.file, markdown)
		if (!source) {
			rows.push(['create', item.file])
			if (writes) {
				const created = await db.createDocument(target, { file: item.file, markdown })
				ledger.created.push(created.id)
			}
		} else if (current !== undefined && withFinalNewline(current) === markdown) {
			rows.push(['same', item.file])
		} else {
			rows.push(['revise', item.file])
			if (writes) {
				const draft = await db.createRevision(target, { sourceId: source.id, markdown, author, authorKind: 'agent', note: 'Meeko 2.0' })
				await db.publishRevision(target, draft.id)
				ledger.revisions.push({ file: item.file, sourceId: source.id, revisionId: draft.id, previous: source.publishedRevisionId })
			}
		}
	}
	for (const file of retireList()) {
		const source = sources.get(file)
		if (!source) {
			console.log(`skip   ${file} (not a current document)`)
			continue
		}
		if (source.origin !== 'database') throw new Error(`${file}: only documents of the database can be retired`)
		rows.push(['retire', file])
		if (writes) {
			await target.query("UPDATE docs_sources SET removed_at = now() WHERE id = $1 AND origin = 'database' AND removed_at IS NULL", [source.id])
			ledger.retired.push(source.id)
		}
	}
	for (const [action, file] of rows) console.log(`${writes ? '' : 'would '}${action.padEnd(6)} ${file}`)
	if (writes && ledgerFile) {
		writeFileSync(ledgerFile, `${JSON.stringify(ledger, null, '\t')}\n`)
		console.log(`Ledger: ${ledgerFile}`)
	}
	if (snapshot) {
		const result = await db.publishDocumentation(target, { publishedBy: 'publish-docs scratch' })
		console.log(`Rendered ${result.pages} records as snapshot ${result.snapshotId}`)
		for (const [locale, { pages, translation }] of Object.entries(result.locales)) console.log(`  ${locale}: ${pages} pages${locale === 'es' ? '' : `, ${translation.translated} translated, ${translation.outdated} outdated, ${translation.missing} missing`}`)
	}
	if (writes && !snapshot && !scratchRun) console.log('Not rendered: run `bun run --filter meeko docs:sync` to publish the snapshot (`bun scripts/snapshots.ts activate <id>` goes back).')
	return ledger
}

/** Reverts a ledger: the previous revision is published again (or the new one archived), and the documents it created are marked as removed. */
async function undo(db: ContentModules['meeko-docs-content/db'], target: Database, ledger: Ledger, writes: boolean) {
	if (ledger.database !== databaseName(currentUrl())) throw new Error(`The ledger is of ${ledger.database}, not of this database`)
	for (const { file, revisionId, previous } of [...ledger.revisions].reverse()) {
		console.log(`${writes ? '' : 'would '}${previous === null ? `archive revision ${revisionId}` : `publish revision ${previous} again`} (${file})`)
		if (!writes) continue
		if (previous === null) await db.archiveRevision(target, revisionId)
		else {
			try {
				await db.publishRevision(target, previous)
			} catch (error) {
				// The rules of the skill refuse an older version than the package: its revision is archived instead.
				if (!file.startsWith(`${SKILL_FOLDER}/`) || !(error instanceof Error)) throw error
				console.log(`  ${file}: the previous revision is refused (${error.cause instanceof Error ? error.cause.message : error.message}); the new one is archived and the text shown is the base`)
				await db.archiveRevision(target, revisionId)
			}
		}
	}
	for (const id of ledger.created) {
		console.log(`${writes ? '' : 'would '}remove document ${id}`)
		// Only what this ledger created: a document of the database has no import that could retire it.
		if (writes) await target.query("UPDATE docs_sources SET removed_at = now() WHERE id = $1 AND origin = 'database' AND removed_at IS NULL", [id])
	}
	for (const id of ledger.retired ?? []) {
		console.log(`${writes ? '' : 'would '}restore document ${id}`)
		if (writes) await target.query("UPDATE docs_sources SET removed_at = NULL WHERE id = $1 AND origin = 'database'", [id])
	}
	if (writes) console.log('Reverted. Render again with `bun run --filter meeko docs:sync`, or activate the snapshot that was active before.')
}
