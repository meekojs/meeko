import assert from 'node:assert/strict'
import test from 'node:test'

import { catalogEntry } from '../src/content/catalog'
import { stampTranslation } from '../src/content/i18n'
import { documentHeadings, renderSource } from '../src/content/markdown'
import { createSourceContext, withSourceContext } from '../src/content/repository'
import { documentedComponents, isUISource, readUIPropTranslations, uiApiMarker, uiApiReference, uiPropsModule, uiPropsModulePath, uiPropsTranslationsPath, uiPropTables, withUIApiReference } from '../src/content/ui-props'
import { contentHash, createOverlay } from '../src/sources/overlay'

const components = documentedComponents()
const translations = readUIPropTranslations()
const { tables, missing, outdated, undeclared, members, shapes } = uiPropTables(components, translations)

test('a source of UI is recognized with the separators of Windows too', () => {
	// TypeScript names its files with `/` on every system; the root of the repository comes with `\\` on Windows.
	assert.ok(isUISource('D:/a/meeko/meeko/packages/ui/src/app/components/Alert/types.ts', 'D:\\a\\meeko\\meeko'))
	assert.ok(isUISource('/home/me/meeko/packages/ui/src/app/components/Alert/types.ts', '/home/me/meeko'))
	assert.ok(!isUISource('D:/a/meeko/meeko/node_modules/@meekojs/ui/src/app/components/Alert/types.ts', 'D:\\a\\meeko\\meeko'))
	assert.ok(!isUISource('D:/a/meeko/meeko/packages/ui/dist/index.d.ts', 'D:\\a\\meeko\\meeko'))
})

test('every variant of a recipe that a component takes as a prop is declared with JSDoc', () => {
	assert.deepEqual(undeclared, [], 'declare them in the types.ts of their component, with JSDoc, as UIActionAppearance does')
})

test('every prop of a documented UI component has JSDoc', () => {
	const empty = Object.entries(tables.es).flatMap(([component, rows]) => rows.filter((row) => !row.description).map((row) => `${component}.${row.name}`))
	assert.deepEqual(empty, [], 'write the JSDoc of these props in the types.ts of their component')
})

test('every description has a current English translation', () => {
	assert.deepEqual(missing, [], `add them to ${uiPropsTranslationsPath}, with the Spanish they translate`)
	assert.deepEqual(outdated, [], `their JSDoc changed: update the es and en of each one in ${uiPropsTranslationsPath}`)
	const stale = Object.entries(translations).flatMap(([component, props]) =>
		Object.keys(props)
			.filter((name) => !tables.es[component]?.some((row) => row.name === name))
			.map((name) => `${component}.${name}`),
	)
	assert.deepEqual(stale, [], `${uiPropsTranslationsPath} translates props that no documented component has`)
})

test('the module of the site of UI has both languages, in the style of the repository', () => {
	const module = uiPropsModule(tables)
	for (const locale of ['en', 'es']) assert.match(module, new RegExp(`^\\t${locale}: \\{$`, 'm'))
	for (const component of components) assert.equal(module.split('\n').filter((line) => line === `\t\t${component}: [`).length, 2)
	// Single quotes and escapes: a description with a quote stays one string.
	const lines = uiPropsModule({ en: {}, es: { UIX: [{ name: 'a', type: 'string', description: "it's `a\\b`" }] } }).split('\n')
	assert.ok(lines.includes("\t\t\t{ description: 'it\\'s `a\\\\b`', name: 'a', type: 'string' },"))
	assert.ok(uiPropsModulePath.endsWith('.generated.ts'), 'git ignores it: apps/ui generates it before dev, build and check')
})

test('a table has the type, the default and the slots of the component', () => {
	const page = new Map(tables.es.UIPage!.map((row) => [row.name, row]))
	assert.equal(page.get('as')?.type, 'div | main', 'a union of literals is written out, not by the name of its alias')
	assert.equal(page.get('as')?.default, 'main', 'the default of a destructuring in defineProps')
	assert.equal(page.get('class')?.default, undefined)
	assert.equal(page.get('id')?.default, undefined, 'the name of a constant is not shown')
	assert.match(tables.es.UILayoutDocs!.find((row) => row.name === 'ui')?.type ?? '', /^\{ base\?, skip\?, .*aside\? \}$/)
	assert.ok(!page.has('lang') && !page.has('onClick'), 'the attributes of the element are one row, not hundreds')
	assert.equal(tables.es.UIPage!.at(-1)?.name, 'atributos')
	assert.equal(tables.en.UIPage!.at(-1)?.name, 'attributes')
	const header = new Map(tables.es.UIHeader!.map((row) => [row.name, row]))
	assert.equal(header.get('sticky')?.default, 'true', 'the default of the argument of defineProps')
	assert.equal(header.get('brand')?.type, 'UIBrand', 'a type that is no union of literals keeps the name its declaration writes')
	assert.match(tables.en.UIHeader!.find((row) => row.name === 'sticky')?.description ?? '', /^Stays fixed/)
})

test('a table lists the models of the component and marks only the props every alternative requires', () => {
	const modal = tables.es.UIModal!.find((row) => row.name === 'model')
	assert.deepEqual([modal?.type, modal?.default], ['boolean', 'false'], 'defineModel<boolean>({ default: false })')
	assert.ok(
		tables.en.UICommandPalette!.some((row) => row.name === 'model:query' && row.description.includes('`model:query`')),
		'a named model binds with model:name',
	)
	const ariaLabel = tables.es.UIButton!.find((row) => row.name === 'aria-label')
	assert.ok(ariaLabel && !ariaLabel.description.startsWith('Obligatoria'), 'aria-label is required in one alternative of UIButtonProps only')
	assert.ok(tables.es.UICopyButton!.find((row) => row.name === 'value')?.description.startsWith('Obligatoria.'))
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
		const sticky = tables[locale].UIHeader!.find((prop) => prop.name === 'sticky')!.description
		assert.ok(doc.html.includes(/^[^`<&>]{12,}/.exec(sticky)![0]), 'the descriptions are those of the language')
	})
}

test('the props that are arrays of objects have their shape, and no other prop does', () => {
	assert.equal(shapes.UISteps!.items, '{title, description?, date?, icon?, status?}[]')
	assert.equal(shapes.UITabs!.items, '{value, label, disabled?}[]')
	assert.equal(shapes.UIResizable!.panels, '{id, defaultSize, minSize?, maxSize?, collapsible?, label?}[]')
	assert.equal(shapes.UICarousel?.items, undefined, 'a generic element has no known keys')
	assert.equal(shapes.UIButton?.size, undefined)
})

test('the reference lists the snippets and events of each component, also those a named type declares', () => {
	const names = (component: string, kind: 'events' | 'snippets') => members[component]![kind].map((entry) => (entry.params.length ? `${entry.name}(${entry.params.join(', ')})` : entry.name))
	assert.deepEqual(names('UIDrawer', 'snippets'), ['default(ready)', 'footer(ready)', 'loading', 'error(error, retry)', 'trigger(id)'], 'written inline')
	assert.deepEqual(names('UIPagination', 'events'), ['loadMore', 'change(page)'])
	assert.ok(names('UITooltip', 'snippets').includes('anchor(trigger)'), 'TooltipSnippets, a type of its types.ts')
	assert.ok(names('UITable', 'snippets').includes('cell-<key>(row, value)'), 'one per key of the row, from a mapped type')
	assert.deepEqual(names('UIThemeToggle', 'snippets'), ['<key>'], 'one per theme, from a type of the core')
	assert.ok(names('UITabs', 'snippets').includes('panel-<value>'), 'one per tab, named after the key of its index')
	assert.ok(names('UIResizable', 'snippets').includes('panel-<id>(panel, size)'), 'one per panel, named after the key of its index')
	const reference = uiApiReference(tables, members, 'es')
	assert.match(reference, /### Props de UIPage\n\n\| Prop \| Tipo \| Por defecto \| Descripción \|/)
	assert.match(reference, /\| `as` \| `div \\\| main` \| `main` \|/, 'a pipe of a type is escaped in the table')
	assert.match(reference, /Snippets: `default`, `header`, `notices`/)
})
