import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import test from 'node:test'

import { repositoryRoot } from '../src/content/repository'
import { documentedComponents, isUISource, readUIPropTranslations, uiApiGuides, uiApiReference, uiApiReferenceBlock, uiPropsModule, uiPropsModulePath, uiPropsTranslationsPath, uiPropTables, withoutTablePadding } from '../src/content/ui-props'

const components = documentedComponents()
const translations = readUIPropTranslations()
const { tables, missing, outdated, undeclared, members } = await uiPropTables(components, translations)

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
	assert.equal(page.get('layout')?.type, 'docs | dashboard | landing', 'a union of literals is written out, not by the name of its alias')
	assert.equal(page.get('layout')?.default, 'docs', 'the default of a destructuring in defineProps')
	assert.equal(page.get('mainLang')?.default, undefined)
	assert.match(page.get('ui')?.type ?? '', /^\{ base\?, skip\?, .*aside\? \}$/)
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

test('the reference of docs/ui-api.md, in Spanish and English, is the one the JSDoc gives today', () => {
	for (const [locale, guide] of Object.entries(uiApiGuides) as ['en' | 'es', string][]) {
		const block = uiApiReferenceBlock(readFileSync(join(repositoryRoot(), guide), 'utf8'))
		assert.ok(block, `${guide} has its <!-- ui-props:start --> … <!-- ui-props:end --> block`)
		assert.equal(withoutTablePadding(block), withoutTablePadding(uiApiReference(tables, members, locale)), `${guide} is out of date: run pnpm -F meeko-docs-content ui-props`)
	}
})

test('the reference lists the snippets and events of each component, also those a named type declares', () => {
	const names = (component: string, kind: 'events' | 'snippets') => members[component]![kind].map((entry) => (entry.params.length ? `${entry.name}(${entry.params.join(', ')})` : entry.name))
	assert.deepEqual(names('UIDrawer', 'snippets'), ['default', 'footer', 'trigger(id)'], 'written inline')
	assert.deepEqual(names('UIPagination', 'events'), ['loadMore', 'change(page)'])
	assert.ok(names('UITooltip', 'snippets').includes('anchor(trigger)'), 'TooltipSnippets, a type of its types.ts')
	assert.ok(names('UITable', 'snippets').includes('cell-<key>(row, value)'), 'one per key of the row, from a mapped type')
	assert.deepEqual(names('UIThemeToggle', 'snippets'), ['<key>'], 'one per theme, from a type of the core')
	const reference = uiApiReference(tables, members, 'es')
	assert.match(reference, /### Props de UIPage\n\n\| Prop \| Tipo \| Por defecto \| Descripción \|/)
	assert.match(reference, /\| `layout` \| `docs \\\| dashboard \\\| landing` \| `docs` \|/, 'a pipe of a type is escaped in the table')
	assert.match(reference, /Snippets: `default`, `header`, `notices`/)
})
