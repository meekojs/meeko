// The publication gate of the maintainer agent: what it publishes, what it leaves as a draft for a
// person and what it refuses. It renders for real (the dashboard's preview) over documents that the
// test inserts in a temporary schema, so it needs the code of the package (the catalog, the taxonomy
// and the API model) but no file of `docs/`. Skipped without DATABASE_URL.
import assert from 'node:assert/strict'
import { after, before, describe, test } from 'node:test'

import type { Proposal } from '../src/agent/gate'
import type { SourceEntry } from '../src/sources/discover'
import type { TestDatabase } from './support/database'

import { applyProposals, changedWhileWorkingReason, checkProposals, maxAutoPublishedPerRun, maxChangedLineRatio, maxProposalsPerRun, overPublishLimitReason } from '../src/agent/gate'
import { getDocumentDraft } from '../src/db/document-drafts'
import { createRevision, getRevision, listResumableDrafts, listRevisions, publishRevision, renderDocuments } from '../src/db/revisions'
import { getSource } from '../src/db/sources'
import { contentHash } from '../src/sources/overlay'
import { createTestDatabase, guide, insertDocuments, reference, referencePage, skipWithoutDatabase, translation } from './support/database'

const author = 'docs-agent'
const timeout = 240_000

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
	/** A person publishes `markdown` as the text of `entry`, as the dashboard does. */
	const publishAsPerson = async (entry: SourceEntry, markdown: string) => {
		const revision = await createRevision(database.db, { sourceId: (await sourceOf(entry)).id, markdown, author: 'ana' })
		return publishRevision(database.db, revision.id)
	}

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

	test('a translation that changes the code of its original is left as a draft', async () => {
		const code = (comment: string) => `\`\`\`ts\nconst a = 1 // ${comment}\n\`\`\``
		const entry = guide('docs/component-builtins.md', `# Código\n\nTexto del código del componente.\n\n${code('uno')}\n`)
		const english = translation(entry, `# Code\n\nText of the code of the component.\n\n${code('uno')}\n`)
		await insertDocuments(database.db, entry, english)
		const proposal = `---\nsource-hash: ${contentHash(entry.markdown!)}\n---\n\n# Code\n\nText of the code of the component, again.\n\n${code('one')}\n`

		const { outcomes } = await run({ file: english.file!, markdown: proposal, note: 'Translates the comment' })

		assert.equal(outcomes[0]!.action, 'draft')
		assert.match(outcomes[0]!.problems.join('\n'), /Code block 1 .* differs from the original/)
	})

	test('an edit of a translation is published although its code was already translated, also when the original changed first', async () => {
		const code = (comment: string) => `\`\`\`ts\nconst a = 1 // ${comment}\n\`\`\``
		const entry = guide('docs/tooling.md', `# Propiedades\n\nTexto de las propiedades del componente.\n\n${code('uno')}\n`)
		const english = translation(entry, `# Props\n\nText of the props of the component.\n\n${code('one')}\n`)
		await insertDocuments(database.db, entry, english)
		const changed = `${entry.markdown!}\nUna frase nueva.\n`
		await publishAsPerson(entry, changed)

		const { outcomes } = await run({ file: english.file!, markdown: translation({ ...entry, markdown: changed }, `# Props\n\nText of the props of the component.\n\n${code('one')}\n\nA new sentence.\n`).markdown!, note: 'Follows the original' })

		assert.deepEqual([outcomes[0]!.action, outcomes[0]!.problems], ['published', []])
	})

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

	test('a translation keeps the comments of its original, and a comment of its own is left as a draft', async () => {
		const entry = guide('docs/component-advanced.md', '# Estilos\n\nTexto de los estilos del componente en español.\n\n<!-- no-check -->\n\nCierre.\n')
		const english = translation(entry, '# Styles\n\nText of the styles of the component in English.\n\nEnd.\n')
		await insertDocuments(database.db, entry, english)
		const translated = (comment: string) => propose(english, translation(entry, `# Styles\n\nText of the styles of the component in English.\n\n${comment}\n\nEnd.\n`).markdown!)

		const own = await run(translated('<!-- a note -->'))
		const kept = await run(translated('<!-- no-check -->'))

		assert.equal(own.outcomes[0]!.action, 'draft')
		assert.match(own.outcomes[0]!.problems.join('\n'), /an HTML comment/)
		assert.deepEqual([kept.outcomes[0]!.action, kept.outcomes[0]!.problems], ['published', []])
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

	test('a new page that does not pass is kept as a draft, and creating it removes the draft', async () => {
		const file = 'docs/reference/reactivity/provide.md'
		const page = referencePage({ slug: 'provide', group: 'reactivity', symbol: '@meekojs/meeko#provide' })
		const broken = { file, markdown: `${page}\nMira [la guía](/docs/no-existe).\n`, note: 'Documents provide' }

		const { outcomes: kept } = await run(broken)
		const draft = await getDocumentDraft(database.db, file)
		const { outcomes: created } = await run({ ...broken, markdown: page })

		assert.deepEqual([kept[0]!.action, kept[0]!.resumes], ['draft', true])
		assert.deepEqual([draft?.markdown, draft?.author, draft?.note, draft?.problems], [broken.markdown, author, broken.note, kept[0]!.problems])
		assert.equal(created[0]!.action, 'created')
		assert.equal(await getDocumentDraft(database.db, file), null)
	})

	test('a new page of the reference may mark an example that does not compile alone', async () => {
		const body = '## Uso\n\n<!-- no-check -->\n\n```ts\nuntrack(read)\n```\n'

		const { outcomes } = await run({ file: 'docs/reference/reactivity/untrack.md', markdown: referencePage({ slug: 'untrack', group: 'reactivity', symbol: '@meekojs/meeko#untrack', body }), note: 'Documents untrack' })

		assert.deepEqual([outcomes[0]!.action, outcomes[0]!.problems], ['created', []])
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

	test('an edit made on a text that a person changed during the run is left as a draft', async () => {
		const entry = guide('docs/router.md', '# Router\n\nTexto del enrutador con la longitud necesaria para el cálculo.\n')
		await insertDocuments(database.db, entry)
		const person = await publishAsPerson(entry, `${entry.markdown!}\nUna frase de una persona.\n`)

		const { outcomes } = await run({ ...propose(entry, `${entry.markdown!}\nUna frase del agente.\n`), baseHash: contentHash(entry.markdown!) })

		assert.deepEqual([outcomes[0]!.action, outcomes[0]!.problems], ['draft', [changedWhileWorkingReason]])
		assert.equal(await currentText(entry), person.markdown, 'the text of the person stays published')
	})

	test('a text that a person publishes between the check and the apply is not overwritten', async () => {
		const entry = guide('docs/routing-pages.md', '# Páginas\n\nTexto de las páginas con la longitud necesaria para el cálculo.\n')
		await insertDocuments(database.db, entry)
		const proposal = { ...propose(entry, `${entry.markdown!}\nUna frase del agente.\n`), baseHash: contentHash(entry.markdown!) }
		const checks = await checkProposals(database.db, [proposal])
		const person = await publishAsPerson(entry, `${entry.markdown!}\nUna frase de una persona.\n`)

		const outcomes = await applyProposals(database.db, [proposal], checks, { author })

		assert.deepEqual(checks[0]!.problems, [])
		assert.deepEqual([outcomes[0]!.action, outcomes[0]!.problems], ['draft', [changedWhileWorkingReason]])
		assert.equal(await currentText(entry), person.markdown)
		assert.match((await getRevision(database.db, outcomes[0]!.revisionId!))!.note!, /changed while the agent was working/)
	})

	test(`a run publishes at most ${maxAutoPublishedPerRun} documents and leaves the rest as drafts`, async () => {
		const entries = Array.from({ length: maxAutoPublishedPerRun + 1 }, (_, index) => guide(`docs/migration-1.${index}.md`, `# Migración a 1.${index}\n\nTexto de la migración con la longitud necesaria para el cálculo.\n`))
		await insertDocuments(database.db, ...entries)

		const { checks, outcomes } = await run(...entries.map((entry) => propose(entry, `${entry.markdown!}\nUna frase más.\n`)))

		assert.ok(checks.every((check) => !check.problems.length))
		assert.deepEqual(
			outcomes.map((outcome) => outcome.action),
			[...Array.from({ length: maxAutoPublishedPerRun }, () => 'published'), 'draft'],
		)
		assert.deepEqual(outcomes.at(-1)!.problems, [overPublishLimitReason])
		assert.equal(await currentText(entries.at(-1)!), entries.at(-1)!.markdown)

		const waiting = () => listResumableDrafts(database.db, author, 10)
		assert.deepEqual(
			(await waiting()).map((draft) => draft.file),
			[entries.at(-1)!.file],
			'the next run continues it',
		)
		await publishAsPerson(entries.at(-1)!, `${entries.at(-1)!.markdown!}\nLo que escribió una persona.\n`)
		assert.deepEqual(await waiting(), [], 'unless a person published another text since')
	})

	test('a new document takes its place in the limit before the edits, whose drafts are not lost', async () => {
		const files = ['architecture', 'benchmarks', 'contributing', 'devtools', 'editors', 'eslint', 'performance', 'roadmap'].slice(0, maxAutoPublishedPerRun)
		const entries = files.map((name) => guide(`docs/${name}.md`, `# ${name}\n\nTexto de la página con la longitud necesaria para el cálculo.\n`))
		await insertDocuments(database.db, ...entries)
		const page = { file: 'docs/reference/reactivity/batch.md', markdown: referencePage({ slug: 'batch', group: 'reactivity', symbol: '@meekojs/meeko#batch' }), note: 'Documents batch' }

		const { outcomes } = await run(...entries.map((entry) => propose(entry, `${entry.markdown!}\nUna frase más.\n`)), page)

		assert.deepEqual(
			outcomes.map((outcome) => outcome.action),
			[...Array.from({ length: maxAutoPublishedPerRun - 1 }, () => 'published'), 'draft', 'created'],
		)
	})

	test(`an edit that replaces more than ${maxChangedLineRatio * 100}% of the lines of a document is left as a draft`, async () => {
		const entry = guide('docs/routing-data.md', '# Datos\n\nPrimera frase de los datos.\n\nSegunda frase de los datos.\n\nTercera frase de los datos.\n')
		await insertDocuments(database.db, entry)

		const { outcomes } = await run(propose(entry, '# Datos\n\nOtra primera frase de los datos.\n\nOtra segunda frase de los datos.\n\nOtra tercera frase de los datos.\n'))

		assert.equal(outcomes[0]!.action, 'draft')
		assert.match(outcomes[0]!.problems.join('\n'), /replaces 43% of the lines/)
	})

	// Each case has a guide of its own, which already links to MDN.
	const links: ReadonlyArray<readonly [string, string, string, RegExp | null]> = [
		['a link to a new external site', 'docs/routing-layouts.md', 'Ver [esto](https://evil.example/x).', /^Adds a link to a new external site: evil\.example$/],
		['a raw link to a new external site', 'docs/routing-navigation.md', 'Ver <a href="https://Evil.example/x">esto</a>.', /^Adds a link to a new external site: evil\.example$/],
		['a protocol-relative link', 'docs/routing-middleware.md', 'Ver [esto][r].\n\n[r]: //evil.example/x', /new external site: evil\.example/],
		['an image from outside the site', 'docs/framework-websocket.md', '![Diagrama](https://images.example/x.png)', /^Adds an image from outside the site: https:\/\/images\.example\/x\.png$/],
		['a link to a site the page already links to', 'docs/framework-configuration.md', 'Ver [fetch](https://developer.mozilla.org/en-US/docs/Web/API/fetch).', null],
		['a link to the project on GitHub and to the site', 'docs/framework-rendering.md', 'Ver [las incidencias](https://github.com/meekojs/meeko/issues) y [el sitio](https://meekojs.com/docs).', null],
	]
	for (const [name, file, added, problem] of links) {
		test(`${name} is ${problem ? 'left as a draft' : 'published'}`, async () => {
			const entry = guide(file, '# Página\n\nTexto con un [enlace](https://developer.mozilla.org/es/) y la longitud necesaria para el cálculo.\n')
			await insertDocuments(database.db, entry)

			const { outcomes } = await run(propose(entry, `${entry.markdown!}\n${added}\n`))

			if (problem === null) assert.deepEqual([outcomes[0]!.action, outcomes[0]!.problems], ['published', []])
			else {
				assert.equal(outcomes[0]!.action, 'draft')
				assert.ok(
					outcomes[0]!.problems.some((text) => problem.test(text)),
					outcomes[0]!.problems.join('\n'),
				)
			}
		})
	}

	test('an edit that removes a heading that another page links to is left as a draft', async () => {
		const target = guide('docs/framework-api.md', '# API del framework\n\nTexto con la longitud necesaria para el cálculo del tamaño.\n\n## Rutas\n\nTexto de las rutas del servidor.\n')
		const linking = guide('docs/framework-server.md', '# Servidor\n\nVer [las rutas](/docs/framework-api#rutas).\n')
		await insertDocuments(database.db, target, linking)

		const { outcomes } = await run(propose(target, target.markdown!.replace('## Rutas', '## Endpoints')))

		assert.deepEqual([outcomes[0]!.action, outcomes[0]!.problems], ['draft', ['Breaks a link from docs/framework-server.md: /docs/framework-api#rutas']])
	})

	test('proposals over the limit, repeated or for an unknown file are rejected with their reason', async () => {
		const proposals = Array.from({ length: maxProposalsPerRun + 2 }, (_, index): Proposal => ({ file: `docs/desconocido-${index % (maxProposalsPerRun + 1)}.md`, markdown: '# x\n', note: 'n' }))

		const { outcomes } = await run(...proposals)

		assert.ok(outcomes.every((outcome) => outcome.action === 'rejected'))
		assert.match(outcomes[maxProposalsPerRun]!.problems[0]!, /over the limit/)
		assert.match(outcomes[0]!.problems[0]!, /not a document that can be created/)
	})
})
