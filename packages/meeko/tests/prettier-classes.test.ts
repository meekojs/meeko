import assert from 'node:assert/strict'
import { writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { describe, test } from 'node:test'
import * as prettier from 'prettier'
import * as htmlPlugin from 'prettier/plugins/html'

import type { MeekoPrettierOptions } from '../src/prettier.ts'

import { compile } from '../src/compiler.ts'
import { formatWithPrettier } from '../src/formatters/prettier/editor.ts'
import plugin from '../src/prettier.ts'
import { createTempProject } from './helpers/temp-project.ts'

type FormatOptions = prettier.Options & MeekoPrettierOptions

/** Formatea, comprueba que una segunda pasada no cambia nada y que el resultado compila. */
async function formatStable(source: string, options: FormatOptions = {}): Promise<string> {
	const settings: FormatOptions = { filepath: 'Component.meeko', plugins: [plugin], ...options }
	const formatted = await prettier.format(source, settings)
	assert.equal(await prettier.format(formatted, settings), formatted, 'formatting is idempotent')
	compile(formatted, settings.filepath!)
	return formatted
}

/** Plantilla formateada, sin las etiquetas de sección. */
function templateOf(formatted: string): string {
	return formatted.slice(formatted.indexOf('<template>\n') + 11, formatted.indexOf('\n</template>'))
}

describe('static class attributes', () => {
	test('collapse whitespace, trim and drop repeated classes', async () => {
		const template = templateOf(await formatStable('<template>\n<div class="  card   stack">a</div>\n<p class="one\ttwo\n   three one  two">b</p>\n<span class="">c</span>\n<i class=" \t\n "></i>\n<b class>d</b>\n</template>\n'))
		assert.equal(
			template,
			[
				'<div class="card stack">a</div>',
				'<p class="one two three">b</p>',
				'<span class="">c</span>',
				'<i class=""></i>',
				'<b class>d</b>',
			].join('\n'),
		)
	})

	test('keep a non-ASCII space inside a class, as HTML does', async () => {
		const template = templateOf(await formatStable('<template>\n<p class="a b  c">x</p>\n</template>\n'))
		assert.equal(template, '<p class="a b c">x</p>')
	})

	test('leave bind:class, other attributes, component props and character references alone', async () => {
		const source = [
			'<script lang="ts">',
			'import Card from "./Card.meeko";',
			'const tone = "a  b";',
			'</script>',
			'<template>',
			'<div><span bind:class="tone" title="a  b  a" data-class="x  x">y</span><Card class="x  x" /><component is="Card" class="y  y"></component><p class="a &amp;  b">z</p></div>',
			'</template>',
			'',
		].join('\n')
		const template = templateOf(await formatStable(source, { printWidth: 200 }))
		assert.ok(template.includes('<span bind:class="tone" title="a  b  a" data-class="x  x">y</span>'), template)
		assert.ok(template.includes('<Card class="x  x" />'), template)
		assert.ok(template.includes('<component is="Card" class="y  y"></component>'), template)
		assert.ok(template.includes('<p class="a &amp;  b">z</p>'), template)
	})
})

interface VueNode {
	attrs?: Array<{ name: string; value: string | null }>
	children?: VueNode[]
}

/**
 * Plugin con el contrato de `prettier-plugin-tailwindcss`: sólo un parser `vue` perezoso, que
 * ordena por orden alfabético `class` y las cadenas de `:class`.
 */
const classSorter = {
	parsers: {
		vue: async () => ({
			...htmlPlugin.parsers.vue,
			async parse(text: string, options: prettier.ParserOptions) {
				const ast = (await htmlPlugin.parsers.vue.parse(text, options)) as VueNode
				const sort = (value: string) => value.split(/\s+/).sort().join(' ')
				const visit = (node: VueNode): void => {
					for (const attribute of node.attrs ?? []) {
						if (attribute.value === null) continue
						if (attribute.name === 'class') attribute.value = sort(attribute.value)
						if (attribute.name === ':class') attribute.value = attribute.value.replace(/'((?:\\.|[^'\\])*)'/g, (_, value: string) => `'${sort(value)}'`)
					}
					node.children?.forEach(visit)
				}
				visit(ast)
				return ast
			},
		}),
	},
} as unknown as prettier.Plugin

describe('a plugin that sorts the classes of Vue templates', () => {
	for (const { name, plugins } of [
		{ name: 'before Meeko', plugins: [classSorter, plugin] },
		{ name: 'after Meeko', plugins: [plugin, classSorter] },
	]) {
		test(`sorts class and bind:class when it is ${name}, and nothing else`, async () => {
			const source = [
				'<template>',
				'<div class="b a" title="b a">{1 < 2 ? "b a" : ""}</div>',
				'<Card class="b a" />',
				"<p bind:class=\"open ? 'b a' : cn('d c')\" bind:title=\"open ? 'b a' : open\" on:click=\"() => run('b a')\"></p>",
				'<b bind:class="cn(&quot;b a&quot;)"></b>',
				'<!-- prettier-ignore -->',
				'<i class="b a"></i>',
				'</template>',
				'',
			].join('\n')
			assert.equal(
				templateOf(await formatStable(source, { plugins, printWidth: 200, singleQuote: true })),
				[
					'<div class="a b" title="b a">{1 < 2 ? \'b a\' : \'\'}</div>',
					'<Card class="a b" />',
					"<p bind:class=\"open ? 'a b' : cn('c d')\" bind:title=\"open ? 'b a' : open\" on:click=\"() => run('b a')\"></p>",
					'<b bind:class="cn(\'a b\')"></b>',
					'<!-- prettier-ignore -->',
					'<i class="b a"></i>',
				].join('\n'),
			)
		})
	}

	for (const { name, value, expected } of [
		{ name: 'both kinds of quotes', value: `on ? 'b a' : &quot;d c&quot;`, expected: `on ? 'a b' : 'c d'` },
		{ name: 'an apostrophe in a double-quoted string', value: `[&quot;b it's a&quot;, 'd c']`, expected: String.raw`['a b it\'s', 'c d']` },
		{ name: 'a double quote in a string', value: `['b z[&quot;x&quot;] a', 'd c']`, expected: `['a b z[&quot;x&quot;]', 'c d']` },
		{ name: 'a concatenation, whose edges may be parts of a class', value: `['b a', 'd c p-' + size + '-x f e']`, expected: `['a b', 'd c p-' + size + '-x f e']` },
		{ name: 'a string that touches the text of a template', value: "`z p-${on ? 'b a' : ''} ${on ? 'd c' : ''}`", expected: "`z p-${on ? 'b a' : ''} ${on ? 'c d' : ''}`" },
	]) {
		test(`rewrites a bind:class with ${name}`, async () => {
			const formatted = await formatStable(`<template>\n<p bind:class="${value}"></p>\n</template>\n`, { plugins: [plugin, classSorter], printWidth: 200 })
			assert.equal(templateOf(formatted), `<p bind:class="${expected}"></p>`)
		})
	}

	test('applies on saving in a trusted workspace only', async () => {
		const project = await createTempProject('prettier-class-plugin-')
		try {
			await writeFile(
				join(project.root, 'sorter.mjs'),
				[
					"import { parsers as html } from 'prettier/plugins/html'",
					'const parse = async (text, options) => {',
					'	const ast = await html.vue.parse(text, options)',
					"	for (const element of ast.children[0].children) for (const attribute of element.attrs) attribute.value = attribute.value.split(' ').sort().join(' ')",
					'	return ast',
					'}',
					'export const parsers = { vue: { ...html.vue, parse } }',
					'',
				].join('\n'),
			)
			await writeFile(join(project.root, '.prettierrc'), '{ "plugins": ["./sorter.mjs"] }\n')
			const request = { text: '<template>\n<p class="b a"></p>\n</template>\n', filename: join(project.root, 'Component.meeko'), tabSize: 2, insertSpaces: true }
			assert.match((await formatWithPrettier({ ...request, trusted: true }))!.text, /class="a b"/)
			assert.match((await formatWithPrettier({ ...request, trusted: false }))!.text, /class="b a"/)
		} finally {
			await project.remove()
		}
	})
})
