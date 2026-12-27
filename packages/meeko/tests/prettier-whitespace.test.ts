import assert from 'node:assert/strict'
import { mkdtemp, readdir, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import test from 'node:test'
import * as prettier from 'prettier'

import type { MeekoPrettierOptions } from '../src/prettier.ts'

import { formatWithPrettier } from '../src/formatters/prettier/editor.ts'
import plugin from '../src/prettier.ts'
import { templateTree } from './helpers/template-tree.ts'

type FormatOptions = prettier.Options & MeekoPrettierOptions
type Sensitivity = 'css' | 'ignore' | 'strict'

// The default mode keeps the text boundaries. `ignore` leaves the whitespace to the HTML printer of
// Prettier and is checked apart: it may add or remove it between inline elements.
const repository = resolve('../..')
const base = { filepath: 'Component.meeko', printWidth: 800, singleAttributePerLine: true, plugins: [plugin] } satisfies FormatOptions
const preserve = { ...base, htmlWhitespaceSensitivity: 'css' } satisfies FormatOptions
const sensitivities: Sensitivity[] = ['css', 'strict']

const format = (source: string, options: FormatOptions): Promise<string> => prettier.format(source, options)

const script = '<script lang="ts">\nconst items = ["a"];\nconst label = "x";\nconst on = true;\n</script>\n\n'

// The tags of a snippet without whitespace outside share their markers with these neighbors.
const snippetNeighbors = {
	'an empty snippet with a space between interpolations': '<Card>{label}<snippet name="a"> </snippet>{label}</Card>',
	'a snippet with spaces between interpolations': '<Card>{label}<snippet name="a"> <b>x</b> </snippet>{label}</Card>',
	'a snippet with spaces between texts': '<Card>left<snippet name="a"> <b>x</b> </snippet>right</Card>',
	'a snippet with spaces between elements': '<Card><i>a</i><snippet name="a"> <b>x</b> </snippet><i>b</i></Card>',
	'a snippet with a space at its start only': '<Card>{label}<snippet name="a"> <b>x</b></snippet>{label}</Card>',
	'a snippet with a space at its end only': '<Card>{label}<snippet name="a"><b>x</b> </snippet>{label}</Card>',
	'a first snippet with spaces': '<Card><snippet name="a"> <b>x</b> </snippet> text</Card>',
	'a last snippet with spaces': '<Card>text <snippet name="a"> <b>x</b> </snippet></Card>',
	'a snippet with a comment at its edge': '<Card>{label}<snippet name="a"> <!-- c --> <b>x</b> </snippet></Card>',
	'a snippet with an element without content at its edge': '<Card>{label}<snippet name="a"> <b></b> </snippet>{label}</Card>',
	'a snippet with an element with children at its edge': '<Card>{label}<snippet name="a"> <b><i>x</i></b> </snippet>{label}</Card>',
}

const cases: Record<string, string> = {
	'a list row with its directives': '<ul><li each:of="items" each:as="item">{item}</li></ul>',
	'an interpolation with two attributes': '<button type="button" class="b">{label}</button>',
	'two buttons, which are inline-block': '<div><button type="button" class="a">a</button><button type="button" class="b">b</button></div>',
	'two blocks': '<div class="c" id="d"><div class="a" id="b">a</div><div>b</div></div>',
	'two images': '<p class="c" id="d"><img src="a" alt="" /><img src="b" alt="" /></p>',
	'a line break element': '<p class="c" id="d">a<br />b</p>',
	'a space between links': '<p><a href="a">a</a> <a href="b">b</a></p>',
	'a line break between links': '<p><a href="a">a</a>\n<a href="b">b</a></p>',
	'a space at the inner edge of an inline element': '<p>Hi<b> world</b>!</p>',
	'spaces at both edges of a block': '<div> text </div>',
	'line breaks at both edges of a block': '<p>\n  text\n</p>',
	'a space and an element': '<div> <b>x</b> </div>',
	'an empty element with a space': '<span> </span>',
	'a space around a comment': '<p>a <!-- b --> c</p>',
	'a region next to an element': '<div><span if="on" class="x">{label}</span><em>y</em></div>',
	'a component with text': '<Card variant="x" size="y">Text</Card>',
	'a component with text and a snippet': '<Card>Text<snippet name="a"><b>x</b></snippet></Card>',
	'the text of a snippet': '<Card><snippet name="a" params="b">{b}</snippet></Card>',
	'a space at the edge of a snippet': '<Card><snippet name="a"> <b>x</b> </snippet></Card>',
	'a space at the edge of a snippet with several children': '<Card><snippet name="a"> <b>x</b> <i>y</i> </snippet><snippet name="b"> </snippet></Card>',
	'a template region': '<template if="on"><p>a</p></template><p>b</p>',
	'a preformatted element': '<pre class="a" id="b">{label}\n  x\n</pre>',
	'a text area': '<textarea class="a" id="b">x</textarea>',
	'closing braces in a text': '<p>a }} b {label} }}</p>',
	'closing braces on a preformatted line': '<pre>a\n}}\n<b>x</b></pre><textarea>a\n}}\nb</textarea>',
	'closing braces in a comment': '<!--\n}}\n--><p><!-- a\n}}\nb --></p>',
	'closing braces in an ignored element': '<!-- prettier-ignore -->\n<p>\n}}\n</p>',
	'closing braces in an attribute': '<p title="}}" class="}}">a</p><div title="a\n}}\nb"></div>',
	'only whitespace in a preformatted element': '<div><pre>   </pre><textarea> </textarea><textarea>\n\n</textarea>t</div>',
	'a preformatted element between its neighbors': '<div><i>a</i><pre><b>x</b>t</pre><i>b</i></div>',
	'a line feed reference at the start of a preformatted element': '<pre>&#10;x</pre><textarea>\n&#10;x</textarea>',
	'a comment-like text after the line feed of a text area': '<textarea>\n<!-- a -->\n  b</textarea>',
	'character references after the line feed of a text area': '<textarea>\n&amp; &#10; &#32;</textarea><pre>\n&lt;b&gt;</pre>',
	...snippetNeighbors,
	'no element': 'text',
	'an empty root with a space': ' ',
	'a space at the edges of the root': ' <p>x</p> ',
	'a line break at the edges of the root': '\n<p>x</p>\n',
	'a line break at the start of the root only': '\n<p>x</p>',
}

for (const [name, template] of Object.entries(cases)) {
	test(`formatting keeps the text nodes of ${name}`, async () => {
		const source = `${script}<template>${template}</template>\n`
		for (const htmlWhitespaceSensitivity of ['ignore', ...sensitivities] as const) {
			const sensitivity = { ...base, htmlWhitespaceSensitivity }
			for (const [label, options] of [
				['default', sensitivity],
				['indented sections', { ...sensitivity, meekoIndentSections: true }],
				['narrow', { ...sensitivity, printWidth: 20 }],
			] as const) {
				const formatted = await format(source, options)
				if (htmlWhitespaceSensitivity !== 'ignore') assert.deepEqual(templateTree(formatted), templateTree(source), `${htmlWhitespaceSensitivity}, ${label}:\n${formatted}`)
				assert.equal(await format(formatted, options), formatted, `${htmlWhitespaceSensitivity}, ${label}: stable`)
			}
		}
	})
}

test('a snippet next to text and interpolations is stable and keeps its spaces at every width', { timeout: 120_000 }, async () => {
	for (const template of Object.values(snippetNeighbors)) {
		const source = `${script}<template>${template}</template>\n`
		const expected = templateTree(source)
		for (const htmlWhitespaceSensitivity of ['ignore', ...sensitivities] as const) {
			for (let printWidth = 1; printWidth <= 90; printWidth += printWidth < 40 ? 1 : 10) {
				const options = { ...base, htmlWhitespaceSensitivity, printWidth }
				const formatted = await format(source, options)
				const label = `${template}, ${htmlWhitespaceSensitivity}, ${printWidth}`
				if (htmlWhitespaceSensitivity !== 'ignore') assert.deepEqual(templateTree(formatted), expected, label)
				assert.equal(await format(formatted, options), formatted, `${label}: stable`)
			}
		}
	}
})

test('a snippet with a space at its edge breaks inside its tags, and fits on one line when it can', async () => {
	const source = `${script}<template><Card>{label}<snippet name="a"> <b>x</b> </snippet>{label}</Card></template>\n`
	assert.match(await format(source, preserve), /\{label\}<snippet name="a"> <b>x<\/b> <\/snippet>\{label\}/)
	const narrow = await format(source, { ...preserve, printWidth: 15 })
	assert.match(narrow, /> <b/)
	assert.match(narrow, /> <\/snippet/)
})

test('whitespace stays the printed form of the source: content on its own lines stays there', async () => {
	const options = { ...preserve, useTabs: true }
	assert.match(await format(`${script}<template>\n<p>\ntext\n</p>\n</template>\n`, options), /<template>\n<p>\n\ttext\n<\/p>\n<\/template>/)
	assert.match(await format(`${script}<template><p>text</p></template>\n`, options), /<template><p>text<\/p><\/template>/)
	assert.match(await format(`${script}<template>\n<button type="button" class="a">{label}</button>\n</template>\n`, options), /class="a"\n\t?>\{label\}<\/button\n>/)
})

test('a component with only snippets and the edge of a snippet stay free: the compiler drops that whitespace', async () => {
	const source = `${script}<template><Card><snippet name="a"><b>x</b><i>y</i></snippet><snippet name="b">z</snippet></Card></template>\n`
	const formatted = await format(source, preserve)
	assert.match(formatted, /<Card>\n\s*<snippet name="a">/)
	assert.deepEqual(templateTree(formatted), templateTree(source))
})

test('without an option, formatting keeps the text nodes too, as in an editor without a project configuration', async () => {
	const source = `${script}<template><ul><li each:of="items" each:as="item">{item}</li></ul></template>\n`
	const formatted = await format(source, { filepath: 'Component.meeko', plugins: [plugin] })
	assert.match(formatted, /^<template><ul/m)
	assert.deepEqual(templateTree(formatted), templateTree(source))
})

test('saving in the editor without a project configuration keeps the text nodes', async () => {
	const root = await mkdtemp(join(tmpdir(), 'meeko-editor-whitespace-'))
	try {
		const filename = join(root, 'Component.meeko')
		const text = '<template><ul><li each:of="a" each:as="b" class="c">{b}</li></ul><button>x</button><button>y</button></template>\n'
		for (const trusted of [true, false]) {
			const saved = await formatWithPrettier({ text, filename, tabSize: 2, insertSpaces: true, trusted })
			assert.ok(saved, `trusted: ${trusted}`)
			assert.deepEqual(templateTree(saved.text, filename), templateTree(text, filename), `trusted: ${trusted}`)
		}
	} finally {
		await rm(root, { recursive: true, force: true })
	}
})

/** The `.meeko` files of a folder of the repository, at any depth. */
async function components(directory: string): Promise<string[]> {
	const entries = await readdir(join(repository, directory), { recursive: true, withFileTypes: true })
	return entries.filter((entry) => entry.isFile() && entry.name.endsWith('.meeko')).map((entry) => join(entry.parentPath, entry.name))
}

// UI, the editor, i18n and icon live in their own repositories: the packages that packages/docs and apps/ui install carry their components.
const installed = ['packages/docs/node_modules/@meekojs/ui/dist', 'packages/docs/node_modules/@meekojs/i18n/dist', 'apps/ui/node_modules/@meekojs/editor/dist', 'apps/ui/node_modules/@meekojs/icon/dist']

for (const directory of [...installed, 'packages/meeko/src/app', 'packages/meeko/examples', 'packages/meeko/benchmarks/cases']) {
	test(`formatting ${directory} keeps its text nodes`, { timeout: 120_000 }, async () => {
		const files = await components(directory)
		assert.ok(files.length, directory)
		for (const file of files) {
			const source = await readFile(file, 'utf8')
			for (const htmlWhitespaceSensitivity of ['ignore', ...sensitivities] as const) {
				const options: FormatOptions = { ...base, htmlWhitespaceSensitivity, filepath: file, useTabs: true, meekoIndentSections: true, singleQuote: true, semi: false }
				const formatted = await format(source, options)
				if (htmlWhitespaceSensitivity !== 'ignore') assert.deepEqual(templateTree(formatted, file), templateTree(source, file), `${file}, ${htmlWhitespaceSensitivity}`)
				assert.equal(await format(formatted, options), formatted, `${file}, ${htmlWhitespaceSensitivity}: stable`)
			}
		}
	})
}
