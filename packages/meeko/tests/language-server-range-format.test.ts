import type { Range, TextEdit } from 'vscode-languageserver/node'

import assert from 'node:assert/strict'
import { after, before, describe, test } from 'node:test'
import { TextDocument } from 'vscode-languageserver-textdocument'

import type { LanguageProject } from './language-server-workspace.ts'

import { editsWithin, rangeFormatting } from '../src/language-server/range-format.ts'
import { languageProject } from './language-server-workspace.ts'

const messy = `<script lang="ts">
const first   = 'a'
const second   = 'b'
</script>
<template>
<p   title="x">{first}{second}</p>
</template>
`

const lines = (start: number, end: number): Range => ({ start: { line: start, character: 0 }, end: { line: end, character: 0 } })

const options = { tabSize: 2, insertSpaces: true }
/** The bundled Prettier with the editor's options: the repository's configuration does not count. */
const bundled = { trusted: false }

const apply = (source: string, edits: readonly TextEdit[]): string => TextDocument.applyEdits(TextDocument.create('file:///x', 'meeko', 1, source), [...edits])

/** `source` after formatting the lines `[start, end)` towards `formatted`. */
const partly = (source: string, formatted: string, start: number, end: number): string => apply(source, editsWithin(TextDocument.create('file:///x', 'meeko', 1, source), formatted, lines(start, end)))

describe('language server: range formatting', () => {
	let workspace: LanguageProject

	before(async () => {
		workspace = await languageProject('lsp-range-format-', {
			// Sin él, el `.gitignore` del repositorio excluiría del formato la carpeta `.meeko/` de la prueba.
			'.git/HEAD': '',
			'Page.meeko': messy,
		})
	})

	after(async () => {
		await workspace?.dispose()
	})

	test('only the selected lines are formatted', async () => {
		const page = await workspace.open('Page.meeko')
		const edits = await rangeFormatting(page, lines(2, 3), options, {}, bundled)
		assert.equal(apply(messy, edits), messy.replace("const second   = 'b'", 'const second = "b";'))
	})

	test('a change that reaches outside the selection is left out whole', () => {
		const source = 'a\ncall(one,\ntwo)\nb\n'
		assert.equal(partly(source, 'a\ncall(one, two);\nb\n', 1, 2), source)
		assert.equal(partly(source, 'a\ncall(one, two);\nb\n', 1, 3), 'a\ncall(one, two);\nb\n')
	})

	test('two tags that are each split into lines are formatted on their own', () => {
		const source = '<div   a="1" b="2">\n<p   c="3" d="4">\n'
		const formatted = '<div\n  a="1"\n  b="2"\n>\n<p\n  c="3"\n  d="4"\n>\n'
		assert.equal(partly(source, formatted, 1, 2), '<div   a="1" b="2">\n<p\n  c="3"\n  d="4"\n>\n')
	})

	test('parentheses opened and closed on different lines are applied together or not at all', () => {
		const source = 'return a &&\n  b\ndone\n'
		const formatted = 'return (\n  a &&\n  b\n);\ndone\n'
		assert.equal(partly(source, formatted, 0, 1), source)
		assert.equal(partly(source, formatted, 0, 2), formatted)
	})

	test('a semicolon that guards a line goes with the line that loses its own', () => {
		const source = 'run();\n[1].map(String);\n'
		const formatted = 'run()\n;[1].map(String)\n'
		assert.equal(partly(source, formatted, 0, 1), source)
		assert.equal(partly(source, formatted, 0, 2), formatted)
	})

	test('a file that does not compile has no edits', async () => {
		const page = await workspace.open('Page.meeko')
		const broken = TextDocument.create(page.document.uri, 'meeko', 2, messy.replace("'b'", "'b"))
		assert.deepEqual(await rangeFormatting({ ...page, document: broken }, lines(0, 6), options, {}, bundled), [])
	})
})
