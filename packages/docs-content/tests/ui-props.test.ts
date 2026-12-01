import assert from 'node:assert/strict'
import test from 'node:test'

import { documentedComponents, uiPropRows, uiPropsModule, uiPropsModulePath } from '../src/content/ui-props'

const tables = await uiPropRows(documentedComponents)

test('every prop of a documented UI component has JSDoc', () => {
	const missing = Object.entries(tables).flatMap(([component, rows]) => rows.filter((row) => !row.description).map((row) => `${component}.${row.name}`))
	assert.deepEqual(missing, [], 'write the JSDoc of these props in the types.ts of their component')
})

test('the module of the site of UI has every documented component, in the style of the repository', () => {
	const module = uiPropsModule(tables)
	for (const component of documentedComponents) assert.match(module, new RegExp(`^\\t${component}: \\[$`, 'm'))
	// Single quotes and escapes: a description with a quote stays one string.
	assert.equal(uiPropsModule({ UIX: [{ name: 'a', type: 'string', description: "it's `a\\b`" }] }).split('\n')[4], "\t\t{ description: 'it\\'s `a\\\\b`', name: 'a', type: 'string' },")
	assert.ok(uiPropsModulePath.endsWith('.generated.ts'), 'git ignores it: apps/ui generates it before dev, build and check')
})

test('a table has the type, the default and the slots of the component', () => {
	const page = new Map(tables.UIPage!.map((row) => [row.name, row]))
	assert.equal(page.get('layout')?.type, 'docs | dashboard | landing', 'a union of literals is written out, not by the name of its alias')
	assert.equal(page.get('layout')?.default, 'docs', 'the default comes from the destructuring of defineProps')
	assert.equal(page.get('mainLang')?.default, undefined)
	assert.match(page.get('ui')?.type ?? '', /^\{ base\?, skip\?, .*aside\? \}$/)
	assert.ok(!page.has('lang') && !page.has('onClick'), 'the attributes of the element are one row, not hundreds')
	assert.equal(tables.UIPage!.at(-1)?.name, 'atributos')
})
