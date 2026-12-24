import type { SelectionRange } from 'vscode-languageserver/node'

import assert from 'node:assert/strict'
import { after, before, describe, test } from 'node:test'

import type { LanguageProject, OpenedComponent } from './language-server-workspace.ts'

import { selectionRanges } from '../src/language-server/selection.ts'
import { languageProject } from './language-server-workspace.ts'

const card = `<script lang="ts">
const price = 2;
const total = price * (price + 1);
</script>
<template><div title="x"><b>{total + price}</b></div></template>
<style>
.card { color: red; }
</style>
`

describe('language server: selection ranges', () => {
	let workspace: LanguageProject
	let opened: OpenedComponent

	before(async () => {
		workspace = await languageProject('lsp-selection-', { 'Card.meeko': card })
		opened = await workspace.open('Card.meeko')
	})

	after(async () => {
		await workspace?.dispose()
	})

	/** The texts of the chain at a position, from the innermost. */
	const expansion = (needle: string, delta = 0): string[] => {
		const [first] = selectionRanges(opened.document, opened.component.filename, opened, [opened.at(needle, delta)])
		const texts: string[] = []
		for (let range: SelectionRange | undefined = first; range; range = range.parent) texts.push(opened.document.getText(range.range))
		return texts
	}
	/** Whether `expected` appears in the chain in that order. */
	const assertExpands = (chain: readonly string[], expected: readonly string[]): void => {
		const found = expected.map((text) => chain.indexOf(text))
		assert.ok(
			found.every((index, at) => index >= 0 && (at === 0 || index > found[at - 1]!)),
			JSON.stringify(chain),
		)
	}
	const template = '<div title="x"><b>{total + price}</b></div>'

	test('a script grows through TypeScript expressions up to the whole section', () => {
		assertExpands(expansion('price + 1'), ['price', 'price + 1', '(price + 1)', 'price * (price + 1)', card.slice(0, card.indexOf('\n<template>'))])
	})

	test('a template expression grows through TypeScript, then HTML, then the section', () => {
		assertExpands(expansion('+ price}', 3), ['price', 'total + price', template, `<template>${template}</template>`])
	})

	test('a style grows through CSS up to its section', () => {
		assertExpands(expansion('red', 1), ['red', 'color: red', '.card { color: red; }', '<style>\n.card { color: red; }\n</style>'])
	})
})
