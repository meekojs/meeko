import type { Range, TextEdit } from 'vscode-languageserver/node'

import assert from 'node:assert/strict'
import { after, before, describe, test } from 'node:test'
import { TextDocument } from 'vscode-languageserver-textdocument'

import type { FormattingTarget } from '../src/language-server/features.ts'
import type { LanguageProject, OpenedComponent } from './language-server-workspace.ts'

import { formatting } from '../src/language-server/features.ts'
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

const target = (page: OpenedComponent): FormattingTarget => ({ document: page.document, filename: page.component.filename, context: () => Promise.resolve(page) })

const apply = (source: string, edits: readonly TextEdit[]): string => TextDocument.applyEdits(TextDocument.create('file:///x', 'meeko', 1, source), [...edits])

/** `source` after formatting the lines `[start, end)` towards `formatted`. */
const partly = (source: string, formatted: string, start: number, end: number): string => apply(source, editsWithin(TextDocument.create('file:///x', 'meeko', 1, source), formatted, lines(start, end)))

/** Sources whose formatted text splits, joins or wraps lines in ways a selection can cut in half. */
const rearranged: Record<string, string> = {
	'blocks written on one line': '<template>\n\t<Page\n\t\ttitle="a long enough title to make the formatter keep attributes apart from each other"\n\t>\n\t\t<p>hint</p><div class="actions"><UILink to="/installation">back to the installation guide</UILink></div>\n\t</Page>\n</template>\n',
	'a `>` on a line of its own': '<template>\n    <ul\n    >\n      <li>{ 1 }</li></ul>\n</template>\n',
	'a closing tag next to the last child': '<template>\n\t<div>\n\t\t<Badge variant="outline" color="neutral" description="a description that is long enough to wrap">\n\t\t\t{label}</Badge></div>\n</template>\n',
	'script statements and styles': '<script lang="ts">\nconst a = 1, b = [1,2,\n3]\n;[1].map(String)\nconst long = String(a) && String(b[0]) && String(b[1]) && String(b[2]) && String(a + 1) && true\n</script>\n<template><p>{long}</p></template>\n<style scoped>\np{margin:.5em 1.50em}\na,\nb{ color : blue }\n</style>\n',
}

/** Files indented unlike the formatter (tabs, no level inside a section): `selected` becomes `expected` and nothing else moves. */
const indented: Array<{ name: string; source: string; selected: string; expected: string }> = [
	{
		name: 'one level more in the whole template',
		source: '<template>\n\t\t<main>\n\t\t\t<p>a</p>\n<ul   id="x">\n<li>b</li>\n</ul>\n\t\t</main>\n</template>\n',
		selected: '<ul   id="x">\n<li>b</li>\n</ul>\n',
		expected: '\t\t\t<ul id="x">\n\t\t\t\t<li>b</li>\n\t\t\t</ul>\n',
	},
	{
		name: 'a root element, by its siblings',
		source: '<template>\n\t\t<h1>a</h1>\n<p   id="x">b</p>\n</template>\n',
		selected: '<p   id="x">b</p>\n',
		expected: '\t\t<p id="x">b</p>\n',
	},
	{
		name: 'spaces instead of tabs',
		source: '<script lang="ts">\nconst one = () => {\n    return 1;\n};\nconst two = () => { if (one()) { return 2 } };\n</script>\n<template>\n    <p>{one()}{two()}</p>\n</template>\n',
		selected: 'const two = () => { if (one()) { return 2 } };\n',
		expected: 'const two = () => {\n    if (one()) {\n        return 2;\n    }\n};\n',
	},
	{
		name: 'spaces instead of tabs, with documentation comments',
		source: '<script lang="ts">\n/**\n * One.\n * Two.\n */\nconst one = () => {\n    const a = 1;\nreturn   a\n};\n</script>\n<template>\n<p>{one()}</p>\n</template>\n',
		selected: 'return   a\n',
		expected: '    return a;\n',
	},
	{
		name: 'a section with its own base',
		source: '<script lang="ts">\n  const a = 1;\n  /**\n   * b\n   */\nconst b   = [a]\n</script>\n<template>\n<p>{b}</p>\n</template>\n<style scoped>\n    p {\n        color: red;\n    }\n</style>\n',
		selected: 'const b   = [a]\n',
		expected: '  const b = [a];\n',
	},
	{
		name: 'around what keeps its spaces',
		source: '<script lang="ts">\nconst a = 1;\n</script>\n<template>\n\t\t<main>\n\t\t\t<p>a</p>\n<pre   id="x">\n one\n   two\n</pre>\n<!-- c\n   d -->\n<p title="one\n  two"   id="y">{`k\n   l`}{   a}</p>\n\t\t</main>\n</template>\n',
		selected: '<pre   id="x">\n one\n   two\n</pre>\n<!-- c\n   d -->\n<p title="one\n  two"   id="y">{`k\n   l`}{   a}</p>\n',
		expected: '\t\t\t<pre id="x">\n one\n   two\n</pre>\n\t\t\t<!-- c\n   d -->\n\t\t\t<p\n\t\t\t\ttitle="one\n  two"\n\t\t\t\tid="y"\n\t\t\t\t>{\n\t\t\t\t\t`k\n   l`\n\t\t\t\t}{a}</p\n\t\t\t>\n',
	},
	{
		name: 'around what the formatter ignores',
		source: '<template>\n\t\t<main>\n\t\t\t<p>a</p>\n<!-- prettier-ignore -->\n<ul   id="x">\n     <li>b</li>\n</ul>\n<p   id="y">c</p>\n\t\t</main>\n</template>\n<style scoped>\n  .a {\n    color: red;\n  }\n/* prettier-ignore */\n.b   { color:   red;\n       top: 0 }\n.c{ color: red }\n</style>\n',
		selected: '/* prettier-ignore */\n.b   { color:   red;\n       top: 0 }\n.c{ color: red }\n',
		expected: '  /* prettier-ignore */\n  .b   { color:   red;\n       top: 0 }\n  .c {\n    color: red;\n  }\n',
	},
	{
		name: 'around a block comment and a template string',
		source: '<script lang="ts">\n  const a = 1;\nconst b   = `x\n y ${a}\n   z`\n/* one\n     two */\nconst c   = [b]\n  const d = 2;\n</script>\n<template>\n\t<p>{c}{d}</p>\n</template>\n',
		selected: 'const b   = `x\n y ${a}\n   z`\n/* one\n     two */\nconst c   = [b]\n',
		expected: '  const b = `x\n y ${a}\n   z`;\n  /* one\n     two */\n  const c = [b];\n',
	},
]

/** Texts that the formatter quotes in another way, with the backslashes and references that it needs. */
const requoted: ReadonlyArray<readonly [source: string, expected: string]> = [
	[`const b   = 'it\\'s'`, `const b = "it's";`],
	[`const b   = "say \\"hi\\""`, `const b = 'say "hi"';`],
	[`const b   = 'a\\\\\\'b'`, `const b = "a\\\\'b";`],
]

/** The characters a formatter has to keep: all but spaces, punctuation it adds or removes and number zeros. */
const kept = (text: string): string =>
	[
		...text
			.replace(/\/(?=>)/g, '')
			.replace(/(?<![\w.])0+(?=\.\d)|(?<=\.\d*[1-9])0+/g, '')
			.replace(/[\s;,()|'"`]/g, ''),
	]
		.sort()
		.join('')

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
		const edits = await rangeFormatting(target(page), lines(2, 3), options, {}, bundled)
		assert.equal(apply(messy, edits), messy.replace("const second   = 'b'", 'const second = "b";'))
	})

	for (const [name, source] of Object.entries(rearranged)) {
		test(`no selection loses or repeats text: ${name}`, async () => {
			const page = await workspace.open('Page.meeko', source)
			const formatted = apply(source, await formatting(target(page), { tabSize: 4, insertSpaces: false }, {}, bundled))
			const count = source.split('\n').length
			for (let start = 0; start < count; start++) {
				for (let end = start + 1; end <= count; end++) assert.equal(kept(partly(source, formatted, start, end)), kept(source), `lines ${start} to ${end}`)
			}
			assert.equal(partly(source, formatted, 0, count), formatted)
		})
	}

	test('a change that would lose or repeat text is never applied', () => {
		const source = 'first\nsecond\nthird\n'
		for (const formatted of ['first\nthird\n', 'first\nsecond\nsecond\nthird\n', 'first\nother\nthird\n']) {
			assert.equal(partly(source, formatted, 0, 3), source, formatted)
		}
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

	for (const { name, source, selected, expected } of indented) {
		test(`the formatted lines keep the indentation around them: ${name}`, async () => {
			const page = await workspace.open('Page.meeko', source)
			const first = source.slice(0, source.indexOf(selected)).split('\n').length - 1
			const edits = await rangeFormatting(target(page), lines(first, first + selected.split('\n').length - 1), { tabSize: 4, insertSpaces: false }, {}, bundled)
			assert.equal(
				apply(source, edits),
				source.replace(selected, () => expected),
			)
		})
	}

	for (const [name, neighbor] of [
		['with another indentation', '     <li>b'],
		['without indentation', '<li>b'],
	] as const) {
		test(`in a file indented like the formatter, a neighbor out of place does not count: ${name}`, () => {
			const formatted = '<template>\n\t<ul>\n\t\t<li>a</li>\n\t</ul>\n\t<ol>\n\t\t<li>b</li>\n\t\t<li id="c">c</li>\n\t</ol>\n</template>\n'
			const source = formatted.replace('\t\t<li>b', neighbor).replace('\t\t<li id', '<li   id')
			assert.equal(partly(source, formatted, 6, 7), source.replace('<li   id', '\t\t<li id'))
		})
	}

	test('without other nested lines, a level is the one of the editor', async () => {
		const source = '<script lang="ts">\n  const a = () => { if (a) { return } };\n  const b = 1;\n</script>\n<template>\n<p>{b}</p>\n</template>\n'
		// The project's Prettier configuration wins over the options of the editor, which come from the file.
		const formatted = apply(source, await formatting(target(await workspace.open('Page.meeko', source)), { tabSize: 4, insertSpaces: false }, {}, bundled))
		const edits = editsWithin(TextDocument.create('file:///x', 'meeko', 1, source), formatted, lines(1, 2), '  ')
		assert.equal(apply(source, edits), source.replace('{ if (a) { return } };', '{\n    if (a) {\n      return;\n    }\n  };'))
	})

	test('lines without the indentation of their level are not a way to indent', () => {
		const formatted = '<template>\n<ul>\n\t<li>\n\t\t<b>a</b>\n\t\t<i id="b">b</i>\n\t</li>\n</ul>\n</template>\n'
		const source = formatted.replaceAll('\t', '').replace('<i id', '<i   id')
		assert.equal(partly(source, formatted, 4, 5), source.replace('<i   id', '\t\t<i id'))
	})

	for (const [source, expected] of requoted) {
		test(`a string with other quotes is formatted in a selection: ${source}`, async () => {
			const file = (statement: string): string => messy.replace("const second   = 'b'", statement).replace('{second}', '')
			const page = await workspace.open('Page.meeko', file(source))
			assert.equal(apply(file(source), await rangeFormatting(target(page), lines(2, 3), options, {}, bundled)), file(expected))
		})
	}

	test('an attribute with other quotes is formatted in a selection', async () => {
		const source = messy.replace('title="x"', 'title="a &quot;b&quot;"')
		const page = await workspace.open('Page.meeko', source)
		assert.equal(apply(source, await rangeFormatting(target(page), lines(5, 6), options, {}, bundled)), source.replace('<p   title="a &quot;b&quot;">', '<p title=\'a "b"\'>'))
	})

	test('a file that does not compile has no edits', async () => {
		const page = await workspace.open('Page.meeko')
		const broken = TextDocument.create(page.document.uri, 'meeko', 2, messy.replace("'b'", "'b"))
		assert.deepEqual(await rangeFormatting({ ...target(page), document: broken }, lines(0, 6), options, {}, bundled), [])
	})
})
