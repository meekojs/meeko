import assert from 'node:assert/strict'
import { existsSync, realpathSync } from 'node:fs'
import test from 'node:test'

import { catalogEntry } from '../src/content/catalog'
import { stampTranslation } from '../src/content/i18n'
import { documentHeadings, renderSource } from '../src/content/markdown'
import { createSourceContext, withSourceContext } from '../src/content/repository'
import { uiComponentNames, uiPackageFolder } from '../src/content/ui-package'
import { readUIPropTranslations, uiApiMarker, uiApiReference, uiPropsModule, uiPropsModulePath, uiPropsTranslationsPath, uiPropTables, withUIApiReference } from '../src/content/ui-props'
import { contentHash, createOverlay } from '../src/sources/overlay'

const components = uiComponentNames()
const translations = readUIPropTranslations()
const { tables, members, missing, outdated, stale } = uiPropTables(components, translations)

const prop = (locale: 'en' | 'es', component: string, name: string) => tables[locale][component]!.find((row) => row.name === name)

test('the package is found without links and with the separators of every system', () => {
	const folder = uiPackageFolder()
	assert.equal(folder, realpathSync(folder).replaceAll('\\', '/'))
	assert.ok(existsSync(`${folder}/api.json`))
})

test('every description has a current translation, and no translation is left over', () => {
	assert.deepEqual(missing, [], `add them to ${uiPropsTranslationsPath}, with the text they translate`)
	assert.deepEqual(outdated, [], `their JSDoc changed: update the es and en of each one in ${uiPropsTranslationsPath}`)
	assert.deepEqual(stale, [], `${uiPropsTranslationsPath} translates what no documented component describes`)
})

test('the same English text is translated the same way everywhere', () => {
	const spanish = new Map<string, Set<string>>()
	for (const keys of Object.values(translations)) for (const { en, es } of Object.values(keys)) spanish.set(en, (spanish.get(en) ?? new Set()).add(es))
	assert.deepEqual(
		[...spanish].filter(([, texts]) => texts.size > 1).map(([en]) => en),
		[],
	)
})

test('a prop that means the same in every component is translated once, unless one says something else of it', () => {
	assert.equal(translations.UICard?.class, undefined)
	assert.equal(prop('es', 'UICard', 'class')!.description, translations.shared!.class!.es)
	assert.equal(prop('es', 'UIInput', 'type')!.description, translations.UIInput!.type!.es)
})

test('the text of each package is the one of its language, and the other comes from its translation', () => {
	assert.equal(prop('en', 'UINavbar', 'title')!.description, 'Required. The name of the site: it goes to its home page.')
	assert.equal(prop('es', 'UINavbar', 'title')!.description, `Obligatoria. ${translations.UINavbar!.title!.es}`)
	assert.equal(prop('es', 'UIMarkdownEditor', 'readonly')!.description, 'Se puede leer y seleccionar, pero no cambiar.')
	assert.equal(prop('en', 'UIMarkdownEditor', 'readonly')!.description, translations.UIMarkdownEditor!.readonly!.en)
})

test('a translation of another text is outdated, and what is not translated stays in the language of the package', () => {
	const old = uiPropTables(['UINavbar'], { UINavbar: { title: { en: 'Another text.', es: 'Otro texto.' } } })
	assert.deepEqual(old.outdated, ['UINavbar.title'])
	assert.equal(old.tables.es.UINavbar!.find((row) => row.name === 'width')!.description, prop('en', 'UINavbar', 'width')!.description)
})

test('the module of the site of UI has both languages, in the style of the repository', () => {
	const module = uiPropsModule({ tables, members })
	for (const name of ['uiComponentProps', 'uiComponentMembers']) assert.match(module, new RegExp(`^export const ${name}\\b`, 'm'))
	for (const locale of ['en', 'es']) assert.equal(module.split('\n').filter((line) => line === `\t${locale}: {`).length, 2)
	for (const component of components) assert.equal(module.split('\n').filter((line) => line.startsWith(`\t\t${component}: `)).length, 4)
	assert.ok(uiPropsModulePath.endsWith('.generated.ts'), 'git ignores it: apps/ui generates it before dev, build and check')
})

test('the module escapes its texts and writes each member as it is called', () => {
	const lines = uiPropsModule({
		tables: { en: {}, es: { UIX: [{ name: 'a', type: 'string', description: "it's `a\\b`" }] } },
		members: { en: {}, es: { UIX: { events: [], snippets: [{ name: 'row', params: ['row', 'index'], description: 'One.' }] } } },
	}).split('\n')
	// Quotes and escapes: a description with a quote stays one string.
	assert.ok(lines.includes("\t\t\t{ description: \"it's `a\\\\b`\", name: 'a', type: 'string' },"))
	assert.ok(lines.includes("\t\t\t\t{ description: 'One.', signature: 'row(row, index)' },"))
	assert.ok(lines.includes('\t\t\tevents: [],'))
})

test('a table has the type and the default of each prop, and one row for the attributes of its element', () => {
	assert.equal(prop('es', 'UIPage', 'as')?.type, "'div' | 'main'", 'a union of literals is written out, not by the name of its alias')
	assert.equal(prop('es', 'UIPage', 'as')?.default, "'main'")
	assert.equal(prop('es', 'UIPage', 'class')?.default, undefined)
	assert.equal(prop('es', 'UIButton', 'lang'), undefined, 'the attributes of the element are one row, not hundreds')
	assert.equal(tables.es.UIButton!.at(-1)?.name, 'atributos')
	assert.equal(tables.en.UIButton!.at(-1)?.name, 'attributes')
	assert.ok(!tables.en.UIApp!.some((row) => row.type === 'HTML'), 'UIApp takes none')
})

test('a table lists the models of the component and marks only the props every alternative requires', () => {
	assert.deepEqual([prop('es', 'UIDrawer', 'model')?.type, prop('es', 'UIDrawer', 'model')?.description], ['boolean', 'Modelo: enlaza una señal con `model`.'])
	assert.match(prop('en', 'UIMessageList', 'model:atEnd')!.description, /`model:atEnd`/, 'a named model binds with model:name')
	assert.ok(prop('es', 'UICopyButton', 'value')?.description.startsWith('Obligatoria. '))
	assert.ok(!prop('es', 'UIButton', 'label')?.description.startsWith('Obligatoria.'))
})

const guide = catalogEntry('ui-api')!

/** The guide of the components and its English translation as the database holds them: the text is theirs, the tables are generated. */
const spanishGuide = `# Componentes\n\nTexto de la guía.\n\n${uiApiMarker}\n`
const guideDocuments = createOverlay([
	{ file: 'docs/ui-api.md', markdown: spanishGuide },
	{ file: 'docs/en/ui-api.md', markdown: stampTranslation(`# Components\n\nText of the guide.\n\n${uiApiMarker}\n`, contentHash(spanishGuide)) },
])

test('a guide without the marker is rendered as it is', () => {
	const text = '# Guide\n\nNo reference here.\n'
	assert.equal(withUIApiReference(text), text)
})

for (const [locale, heading] of [
	['es', 'Props de UIPage'],
	['en', 'UIPage props'],
] as const) {
	test(`the rendered guide of the components carries the reference of the JSDoc (${locale})`, async () => {
		const doc = await withSourceContext(createSourceContext(guideDocuments, locale), () => renderSource(guide.source, guide.transform))
		assert.ok(
			doc.toc.some((entry) => entry.text === heading),
			`${locale}: the render has the heading "${heading}"`,
		)
		assert.doesNotMatch(doc.html, /ui-props/, 'the marker does not reach the page')
		const id = doc.toc.find((entry) => entry.text === heading)!.id
		assert.ok(await withSourceContext(createSourceContext(guideDocuments, locale), async () => (await documentHeadings(guide.source)).has(id)), 'a link to a generated section finds its anchor')
		assert.ok(doc.html.includes(tables[locale].UINavbar!.find((row) => row.name === 'title')!.description), 'the descriptions are those of the language')
		assert.doesNotMatch(doc.html, /<img/, 'an element that a description names is text')
	})
}

test('the reference lists the snippets and events of each component, with what each one is when the package says it', () => {
	const reference = uiApiReference({ tables, members }, 'es')
	assert.match(reference, /### Props de UIPage\n\n\| Prop \| Tipo \| Por defecto \| Descripción \|/)
	assert.match(reference, /\| `as` \| `'div' \\\| 'main'` \| `'main'` \|/, 'a pipe of a type is escaped in the table')
	assert.match(reference, /- `footer\(data\)`: Lo que lo cierra: sus botones o una nota\./)
	assert.match(reference, /- `action`: Sus botones, al final\./)
	assert.match(reference, /- `leave`: El foco ha salido de él y de sus acciones\./)
	assert.match(reference, /- `reorder\(rows\)`: Cambia el orden, con la lista entera en el nuevo\./)

	const { events } = members.es.UITable!
	const bare = { ...members, es: { ...members.es, UITable: { snippets: [], events: events.map(({ name, params }) => ({ name, params })) } } }
	assert.match(uiApiReference({ tables, members: bare }, 'es'), /Eventos: `more`, `reorder\(rows\)`\./, 'in a line when none says what it is')
})
