// The publication gate of the maintainer agent: what it publishes, what it leaves as a draft for a
// person and what it refuses. It renders for real (the dashboard's preview) over documents that the
// test inserts in a temporary schema, so it needs the code of the package (the catalog, the taxonomy
// and the API model) but no file of `docs/`. Skipped without DATABASE_URL.
import assert from 'node:assert/strict'
import { after, before, describe, test } from 'node:test'

import type { Proposal } from '../src/agent/gate'
import type { SourceEntry } from '../src/sources/discover'
import type { TestDatabase } from './support/database'

import { applyProposals, checkProposals, maxProposalsPerRun } from '../src/agent/gate'
import { getRevision, listRevisions, renderDocuments } from '../src/db/revisions'
import { getSource } from '../src/db/sources'
import { contentHash } from '../src/sources/overlay'
import { createTestDatabase, guide, insertDocuments, reference, referencePage, skipWithoutDatabase, translation } from './support/database'

const author = 'docs-agent'
const timeout = 180_000

describe('the gate of the documentation agent', { skip: skipWithoutDatabase, timeout }, () => {
	let database: TestDatabase

	before(async () => {
		database = await createTestDatabase()
	})

	after(async () => {
		await database?.drop()
	})

	/** Checks and applies one proposal, as the run loop does. */
	async function run(...proposals: Proposal[]) {
		const checks = await checkProposals(database.db, proposals)
		return { checks, outcomes: await applyProposals(database.db, proposals, checks, { author }) }
	}
	const propose = (entry: SourceEntry, markdown: string, note = 'Improves the text'): Proposal => ({ file: entry.file!, markdown, note })
	const sourceOf = async (entry: SourceEntry) => (await getSource(database.db, { site: 'site', path: entry.path, locale: entry.locale ?? 'es' }))!
	const currentText = async (entry: SourceEntry) => (await renderDocuments(database.db)).documents.get(entry.file!)

	const original = '# Doctor\n\nDiagnostica el proyecto y explica cada comprobación con detalle suficiente para leerla.\n\n## Uso\n\nEjecuta el comando en la raíz.\n'

	test('a clean edit is published as a revision of the agent', async () => {
		const entry = guide('docs/doctor.md', original)
		await insertDocuments(database.db, entry)
		const edited = `${original}\nCada comprobación indica cómo corregirla.\n`

		const { checks, outcomes } = await run(propose(entry, edited))

		assert.deepEqual(checks[0]!.problems, [])
		assert.deepEqual([outcomes[0]!.action, outcomes[0]!.problems], ['published', []])
		const revision = (await getRevision(database.db, outcomes[0]!.revisionId!))!
		assert.deepEqual([revision.status, revision.authorKind, revision.author, revision.note, revision.markdown], ['published', 'agent', author, 'Improves the text', edited])
		assert.equal(await currentText(entry), edited)
	})

	test('the same text again is unchanged and stores nothing', async () => {
		const entry = guide('docs/framework.md', '# Framework\n\nTexto del framework.\n')
		await insertDocuments(database.db, entry)

		const { outcomes } = await run(propose(entry, entry.markdown!.replace('\n', '\r\n')))

		assert.deepEqual([outcomes[0]!.action, outcomes[0]!.problems], ['unchanged', []])
		assert.deepEqual(await listRevisions(database.db, (await sourceOf(entry)).id), [])
	})

	// Each case has a guide of its own: the tests share one database.
	const unsafe: ReadonlyArray<readonly [string, string, string, RegExp]> = [
		['a script', 'docs/api.md', 'Mira esto <script>alert(1)</script> ahora.', /would not show this HTML/],
		['an image with an event handler', 'docs/routing.md', 'Mira esto <img src="x.png" onerror="alert(1)"> ahora.', /would not show this HTML/],
	]
	for (const [name, file, html, reason] of unsafe) {
		test(`${name} leaves a draft with the reason and publishes nothing`, async () => {
			const entry = guide(file, '# API\n\nTexto de la API con la longitud necesaria para el cálculo del tamaño.\n')
			await insertDocuments(database.db, entry)
			const proposed = `${entry.markdown!}\n${html}\n`

			const { outcomes } = await run(propose(entry, proposed))

			assert.equal(outcomes[0]!.action, 'draft')
			assert.match(outcomes[0]!.problems.join('\n'), reason)
			const draft = (await getRevision(database.db, outcomes[0]!.revisionId!))!
			assert.deepEqual([draft.status, draft.authorKind, draft.markdown], ['draft', 'agent', proposed])
			assert.match(draft.note!, /Not published automatically/)
			assert.equal(await currentText(entry), entry.markdown, 'the site keeps the text it had')
		})
	}

	test('a text that shrinks to half is left as a draft', async () => {
		const entry = guide('docs/component-basics.md', `# Componentes\n\n${'Una frase que ocupa sitio en el documento. '.repeat(20)}\n`)
		await insertDocuments(database.db, entry)

		const { outcomes } = await run(propose(entry, '# Componentes\n\nSolo esto.\n'))

		assert.equal(outcomes[0]!.action, 'draft')
		assert.match(outcomes[0]!.problems[0]!, /keeps only \d+% of the current length/)
	})

	test('a reference page cannot change what it documents', async () => {
		const entry = reference('reactivity', 'computed', referencePage({ slug: 'computed', group: 'reactivity', symbol: '@meekojs/meeko#computed' }))
		await insertDocuments(database.db, entry)

		const { outcomes } = await run(propose(entry, entry.markdown!.replace('since: 1.0.0', 'since: 2.0.0')))

		assert.equal(outcomes[0]!.action, 'draft')
		assert.deepEqual(outcomes[0]!.problems, ['The frontmatter key "since" changed; a person must change it'])
	})

	const translations: ReadonlyArray<readonly [string, string, (current: string) => string | null, string]> = [
		['a translation stamped with the hash of the original it was made from is published', 'docs/component-events.md', (current) => contentHash(current), 'published'],
		['a translation stamped with an older original is left as a draft', 'docs/component-dynamic.md', () => contentHash('# Otro texto\n'), 'draft'],
		['a translation without a source-hash is left as a draft', 'docs/component-attributes.md', () => null, 'draft'],
	]
	for (const [name, file, hashOf, action] of translations) {
		test(name, async () => {
			const entry = guide(file, '# Eventos\n\nTexto de los eventos del componente.\n')
			const english = translation(entry, '# Events\n\nText of the events of the component, written first.\n')
			await insertDocuments(database.db, entry, english)
			const hash = hashOf(entry.markdown!)
			const proposal = hash === null ? '# Events\n\nText of the events of the component, written again.\n' : `---\nsource-hash: ${hash}\n---\n\n# Events\n\nText of the events of the component, written again.\n`

			const { outcomes } = await run({ file: english.file!, markdown: proposal, note: 'Updates the translation' })

			assert.equal(outcomes[0]!.action, action)
			if (action === 'draft') assert.match(outcomes[0]!.problems.join('\n'), /source-hash/)
		})
	}

	test('a translation is stamped against the original that the same run proposes', async () => {
		const entry = guide('docs/component-template.md', '# Plantillas\n\nTexto de las plantillas del componente en español.\n')
		const english = translation(entry, '# Templates\n\nText of the templates of the component in English.\n')
		await insertDocuments(database.db, entry, english)
		const newOriginal = `${entry.markdown!}\nUna frase nueva sobre las plantillas.\n`

		const { outcomes } = await run(propose(entry, newOriginal), { file: english.file!, markdown: translation({ ...entry, markdown: newOriginal }, '# Templates\n\nText of the templates of the component in English, updated.\n').markdown!, note: 'Follows the original' })

		assert.deepEqual(
			outcomes.map((outcome) => outcome.action),
			['published', 'published'],
		)
	})

	test('a page of the reference that the taxonomy waits for is created, and a new guide is rejected without storing anything', async () => {
		const page = referencePage({ slug: 'signal', group: 'reactivity', symbol: '@meekojs/meeko#signal' })

		const { outcomes } = await run({ file: 'docs/reference/reactivity/signal.md', markdown: page, note: 'Documents signal' }, { file: 'docs/guia-nueva.md', markdown: '# Guía nueva\n\nTexto.\n', note: 'A new guide' })

		assert.deepEqual([outcomes[0]!.action, outcomes[1]!.action], ['created', 'rejected'])
		assert.match(outcomes[1]!.problems[0]!, /not a document that can be created/)
		const created = (await getSource(database.db, outcomes[0]!.sourceId!))!
		assert.deepEqual([created.origin, created.markdown], ['database', page])
		assert.equal((await renderDocuments(database.db)).documents.has('docs/guia-nueva.md'), false)
	})

	test('a page that already had a broken link is not blocked from an unrelated improvement, but a new broken link is', async () => {
		const entry = guide('docs/language-reactivity.md', '# Reactividad\n\nHay un [enlace roto](/docs/no-existe) desde antes, y texto suficiente para el cálculo.\n')
		await insertDocuments(database.db, entry)

		const improved = await run(propose(entry, `${entry.markdown!}\nUna frase más que mejora el texto.\n`))
		const worse = await run(propose(entry, `${(await currentText(entry))!}\nY otro [enlace roto](/docs/tampoco-existe).\n`))

		assert.equal(improved.outcomes[0]!.action, 'published')
		assert.equal(worse.outcomes[0]!.action, 'draft')
		assert.match(worse.outcomes[0]!.problems.join('\n'), /tampoco-existe/)
	})

	test('a page whose link points to a page proposed in the same run is accepted', async () => {
		const target = guide('docs/component-styles.md', '# Estilos\n\nTexto de los estilos del componente.\n')
		const linking = guide('docs/como-elegir.md', '# Elegir\n\nTexto para elegir entre las opciones disponibles.\n')
		await insertDocuments(database.db, target, linking)

		const { outcomes } = await run(propose(target, `${target.markdown!}\n## Alcance\n\nTexto del alcance.\n`), propose(linking, `${linking.markdown!}\nVer [el alcance](/docs/component-styles#alcance).\n`))

		assert.deepEqual(
			outcomes.map((outcome) => outcome.action),
			['published', 'published'],
		)
	})

	test('a second failing proposal updates the draft of the agent instead of piling up another one', async () => {
		const entry = guide('docs/primeros-pasos.md', '# Primeros pasos\n\nTexto de los primeros pasos con longitud suficiente para el cálculo.\n')
		await insertDocuments(database.db, entry)
		const bad = (extra: string) => propose(entry, `${entry.markdown!}\n<script>${extra}</script>\n`)

		const first = await run(bad('uno'))
		const second = await run(bad('dos'))

		assert.equal(first.outcomes[0]!.revisionId, second.outcomes[0]!.revisionId)
		const drafts = await listRevisions(database.db, (await sourceOf(entry)).id, { status: 'draft' })
		assert.deepEqual(
			drafts.map((draft) => draft.id),
			[first.outcomes[0]!.revisionId],
		)
		assert.match((await getRevision(database.db, drafts[0]!.id))!.markdown, /dos/)
	})

	test('proposals over the limit, repeated or for an unknown file are rejected with their reason', async () => {
		const proposals = Array.from({ length: maxProposalsPerRun + 2 }, (_, index): Proposal => ({ file: `docs/desconocido-${index % (maxProposalsPerRun + 1)}.md`, markdown: '# x\n', note: 'n' }))

		const { outcomes } = await run(...proposals)

		assert.ok(outcomes.every((outcome) => outcome.action === 'rejected'))
		assert.match(outcomes[maxProposalsPerRun]!.problems[0]!, /over the limit/)
		assert.match(outcomes[0]!.problems[0]!, /not a document that can be created/)
	})
})
