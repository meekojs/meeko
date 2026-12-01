import { Window } from 'happy-dom'
import assert from 'node:assert/strict'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import test from 'node:test'
import { pathToFileURL } from 'node:url'

import { compile } from '../src/compiler.ts'
import { MeekoCompileError } from '../src/compiler/parser/sfc.ts'
import { condenseTemplateText } from '../src/compiler/transforms/whitespace.ts'
import { stripMarkers } from './helpers/markers.ts'

interface RuntimeModule {
	renderToString(props: Record<string, unknown>): string
	renderWithState(props: Record<string, unknown>): { html: string; state: Record<string, unknown> }
	hydrate(root: Element, props: Record<string, unknown>, state?: Record<string, unknown>): () => void
}

const runtime = (path: string): string => JSON.stringify(pathToFileURL(resolve(path)).href)

/** Compiles components inside the repository; the runtime is imported by file URL, as one instance. */
async function load(components: Record<string, string>): Promise<{ modules: Record<string, RuntimeModule>; cleanup: () => Promise<void> }> {
	const parent = resolve('.meeko')
	await mkdir(parent, { recursive: true })
	const directory = await mkdtemp(join(parent, 'template-whitespace-test-'))
	for (const [name, source] of Object.entries(components)) {
		let code = compile(source, join(directory, `${name}.meeko`))
			.code.replace(`from "@meekojs/meeko/internal"`, `from ${runtime('src/internal.ts')}`)
			.replaceAll(`from "@meekojs/meeko"`, `from ${runtime('src/index.ts')}`)
		for (const other of Object.keys(components)) code = code.replaceAll(`from "./${other}.meeko"`, `from "./${other}.ts"`)
		await writeFile(join(directory, `${name}.ts`), code)
	}
	const modules: Record<string, RuntimeModule> = {}
	for (const name of Object.keys(components)) modules[name] = (await import(pathToFileURL(join(directory, `${name}.ts`)).href)) as RuntimeModule
	return { modules, cleanup: () => rm(directory, { recursive: true, force: true }) }
}

/** The SSR HTML without hydration markers or `data-meeko`. */
const plain = (html: string): string => stripMarkers(html).replace(/ data-meeko="\d+"/g, '')

/** The SSR HTML of each template, without hydration markers. */
async function render(templates: Record<string, string>, script = ''): Promise<Record<string, string>> {
	const sources = Object.fromEntries(Object.entries(templates).map(([name, template]) => [name, `<script lang="ts">${script}</script>\n<template>${template}</template>`]))
	const { modules, cleanup } = await load(sources)
	try {
		return Object.fromEntries(Object.entries(modules).map(([name, module]) => [name, plain(module.renderToString({}))]))
	} finally {
		await cleanup()
	}
}

test('condenseTemplateText condenses ASCII whitespace and drops the line breaks at the edges', () => {
	assert.equal(condenseTemplateText('\n\tGuardar  cambios\n', true, true), 'Guardar cambios')
	assert.equal(condenseTemplateText('\n\tGuardar\n', false, false), ' Guardar ')
	assert.equal(condenseTemplateText(' a\t\tb ', true, true), ' a b ', 'a run without a line break is one space, also at an edge')
	assert.equal(condenseTemplateText('  \r\n  a\r\n', true, true), 'a', 'CRLF is a line break')
	assert.equal(condenseTemplateText('a \n b', true, true), 'a   b', 'U+00A0 is not whitespace')
	assert.equal(condenseTemplateText('a&nbsp; &#32; b', true, true), 'a&nbsp; &#32; b', 'references are not decoded yet')
})

test('whitespace-only text goes at the edges, next to comments and between tags with a line break', async () => {
	const html = await render({
		Edges: '<div> <b>x</b>\n</div>',
		Root: '\n  <p>a</p>\n  <p>b</p>\n',
		Broken: '<p><b>a</b>\n\t<i>b</i></p>',
		Inline: '<p><b>a</b> \t <i>b</i></p>',
		Comment: '<p><b>a</b> <!-- note --> <i>b</i></p>',
		Template: '<template if:when="true">\n  <b>a</b>\n</template><template each:of="[1, 2]" each:as="n">\n  <i>{n}</i>\n</template>',
		Select: '<select>\n  <option>\n    Uno\n  </option>\n  <option>Dos</option>\n</select>',
		Table: '<table>\n  <tbody>\n    <tr>\n      <td>a</td>\n    </tr>\n  </tbody>\n</table>',
	})
	assert.equal(html.Edges, '<div><b>x</b></div>', 'the first and last child go, with or without a line break')
	assert.equal(html.Root, '<p>a</p><p>b</p>', 'also at the root of the template')
	assert.equal(html.Broken, '<p><b>a</b><i>b</i></p>')
	assert.equal(html.Inline, '<p><b>a</b> <i>b</i></p>', 'on the same line it is one space')
	assert.equal(html.Comment, '<p><b>a</b><!----><i>b</i></p>')
	assert.equal(html.Template, '<b>a</b><i>1</i><i>2</i>', 'the content of an if:when or each:of template has edges too')
	assert.equal(html.Select, '<select><option>Uno</option><option>Dos</option></select>', 'the text of an option, which typeahead reads')
	assert.equal(html.Table, '<table><tbody><tr><td>a</td></tr></tbody></table>')
})

test('text with content condenses each run and drops the line breaks at the edges of its parent', async () => {
	const html = await render(
		{
			Button: '<button>\n  <svg></svg>\n  <span>\n    Guardar\n  </span>\n</button>',
			Sentence: '<p>\n  Hola,   mundo\n  <b>y</b>\n  adiós.\n</p>',
			Same: '<p> a <b>b</b> c </p>',
			Interpolations: '<p>\n  Total:  {count}\n  {unit}  €\n</p>',
			Next: '<p><b>Total:</b>\n  {count}</p>',
			Spaced: '<p>\n  {spaced}\n</p>',
			Nbsp: '<p>a&nbsp;\n&nbsp;b&#32;&#32;c</p>',
		},
		'const count = 3; const unit = "kg"; const spaced = " a \\n b ";',
	)
	assert.equal(html.Button, '<button><svg></svg><span>Guardar</span></button>')
	assert.equal(html.Sentence, '<p>Hola, mundo <b>y</b> adiós.</p>', 'a line break next to an element, not at an edge, is a space')
	assert.equal(html.Same, '<p> a <b>b</b> c </p>', 'a run without a line break stays one space at an edge')
	assert.equal(html.Interpolations, '<p>Total: 3 kg €</p>', 'the text around interpolations follows the same rule')
	assert.equal(html.Next, '<p><b>Total:</b> 3</p>')
	assert.equal(html.Spaced, '<p> a \n b </p>', 'the value of an expression is never touched')
	assert.equal(html.Nbsp, '<p>a   b  c</p>', '&nbsp;, U+00A0 and &#32; are content')
})

test("{' '} forces a space between two elements on different lines", async () => {
	const html = await render({
		Broken: '<p>\n  <b>a</b>\n  <i>b</i>\n</p>',
		Forced: "<p>\n  <b>a</b>{' '}\n  <i>b</i>\n</p>",
		OwnLine: "<p>\n  <b>a</b>\n  {' '}\n  <i>b</i>\n</p>",
		Glued: "<p><b>a</b>{' '}<i>b</i></p>",
	})
	assert.equal(html.Broken, '<p><b>a</b><i>b</i></p>')
	assert.match(html.Forced, /^<p><b>a<\/b> +<i>b<\/i><\/p>$/)
	assert.match(html.OwnLine, /^<p><b>a<\/b> +<i>b<\/i><\/p>$/)
	assert.equal(html.Glued, '<p><b>a</b> <i>b</i></p>', 'on one line it is exactly one space')
})

test('<pre>, <textarea> and raw text elements keep every space', async () => {
	const html = await render({
		Pre: '<div>\n  <pre>  a\n\n    <b> b </b>  </pre>\n</div>',
		Textarea: '<textarea>\n  a   b\n</textarea>',
		Style: '<div>\n  <style>\n    .a   b\n  </style>\n</div>',
		Script: '<script type="application/json">\n  [1,   2]\n</script>',
		Title: '<title>\n  A   title\n</title>',
	})
	assert.equal(html.Pre, '<div><pre>  a\n\n    <b> b </b>  </pre></div>', 'only the formatting around the <pre> goes')
	assert.equal(html.Textarea, '<textarea>\n  a   b\n</textarea>')
	assert.equal(html.Style, '<div><style>\n    .a   b\n  </style></div>')
	assert.equal(html.Script, '<script type="application/json">\n  [1,   2]\n</script>')
	assert.equal(html.Title, '<title>\n  A   title\n</title>')
})

test('component content, <snippet> and the default snippet condense as any content', async () => {
	const card = `<script lang="ts">const snippets = defineSnippets<{ default: []; title?: [] }>();</script>
<template><section><h2>[<render snippet="snippets.title" />]</h2><div>[<render snippet="snippets.default" />]</div></section></template>`
	const page = `<script lang="ts">import * as Card from "./Card.meeko";</script>
<template>
	<Card>
		<snippet name="title">
			Título
		</snippet>
		Cuerpo   del
		<b>texto</b>
		<snippet name="other" if:when="false"> </snippet>
	</Card>
	<Card> <snippet name="title"> <i>t</i> </snippet> </Card>
</template>`
	const { modules, cleanup } = await load({ Card: card, Page: page })
	try {
		const html = plain(modules.Page!.renderToString({}))
		assert.equal(html, '<section><h2>[Título]</h2><div>[Cuerpo del <b>texto</b>]</div></section><section><h2>[<i>t</i>]</h2><div>[]</div></section>', 'a <snippet> is not an edge of the default content, and whitespace alone does not fill it')
	} finally {
		await cleanup()
	}
})

const script = `<script lang="ts">
import { signal } from "@meekojs/meeko";
import * as Card from "./Card.meeko";
const name = signal("Ada");
const items = signal(["uno", "dos"]);
const open = signal(true);
function change(): void {
	name.value = "Grace";
	items.value = [...items.value, "tres"];
	open.value = !open.value;
}
</script>`

const formatted = `${script}
<template>
	<main>
		<button
			type="button"
			id="save"
			on:click="change"
		>
			<svg></svg>
			<span>
				Guardar
			</span>
		</button>
		<p id="greeting">
			Hola,
			<b>{name.value}</b>
			<!-- comment -->
			y adiós.
		</p>
		<p id="inline"><b>a</b> <i>b</i></p>
		<ul>
			<li
				each:of="items.value"
				each:as="item"
			>
				{item}
			</li>
		</ul>
		<template if:when="open.value">
			<em>abierto</em>
		</template>
		<Card>
			<snippet name="title">
				Título de {name.value}
			</snippet>
			<p>Cuerpo</p>
		</Card>
		<pre>  uno
  dos  </pre>
	</main>
</template>
`

const oneLine = `${script}
<template><main><button type="button" id="save" on:click="change"><svg></svg><span>Guardar</span></button><p id="greeting">Hola, <b>{name.value}</b><!-- comment --> y adiós.</p><p id="inline"><b>a</b> <i>b</i></p><ul><li each:of="items.value" each:as="item">{item}</li></ul><template if:when="open.value"><em>abierto</em></template><Card><snippet name="title">Título de {name.value}</snippet><p>Cuerpo</p></Card><pre>  uno
  dos  </pre></main></template>
`

const card = `<script lang="ts">const snippets = defineSnippets<{ default: []; title: [] }>();</script>
<template>
	<section>
		<h2>
			<render snippet="snippets.title" />
		</h2>
		<render snippet="snippets.default" />
	</section>
</template>`

test('a component renders the same HTML on one line and formatted over many lines', async () => {
	const { modules, cleanup } = await load({ Card: card, Formatted: formatted, OneLine: oneLine })
	try {
		const formattedHtml = modules.Formatted!.renderWithState({}).html
		assert.equal(formattedHtml, modules.OneLine!.renderWithState({}).html, 'markers included')
		assert.equal(plain(formattedHtml), '<main><button type="button" id="save"><svg></svg><span>Guardar</span></button><p id="greeting">Hola, <b>Ada</b><!----> y adiós.</p><p id="inline"><b>a</b> <i>b</i></p><ul><li>uno</li><li>dos</li></ul><em>abierto</em><section><h2>Título de Ada</h2><p>Cuerpo</p></section><pre>  uno\n  dos  </pre></main>')
	} finally {
		await cleanup()
	}
})

test('a formatted template hydrates the HTML of its one-line twin, updates its text and releases it', async () => {
	const { modules, cleanup } = await load({ Card: card, Formatted: formatted, OneLine: oneLine })
	const window = new Window()
	try {
		const root = window.document.createElement('main')
		const rendered = modules.OneLine!.renderWithState({})
		root.innerHTML = rendered.html
		const greeting = root.querySelector('#greeting')
		const button = root.querySelector('#save')
		const release = modules.Formatted!.hydrate(root as unknown as Element, {}, rendered.state)
		assert.equal(root.querySelector('#greeting'), greeting, 'hydration keeps the server nodes')
		assert.equal(root.querySelector('#save'), button)
		assert.equal(button!.textContent, 'Guardar', 'the accessible name has no formatting')
		;(button as unknown as HTMLButtonElement).click()
		assert.equal(greeting!.textContent, 'Hola, Grace y adiós.')
		assert.deepEqual(
			[...root.querySelectorAll('li')].map((item) => item.textContent),
			['uno', 'dos', 'tres'],
			'a row added after hydration condenses as the server rows',
		)
		assert.equal(root.querySelector('em'), null)
		assert.equal(root.querySelector('h2')!.textContent, 'Título de Grace')
		;(button as unknown as HTMLButtonElement).click()
		assert.equal(root.querySelector('em')!.textContent, 'abierto', 'a branch rendered on the client condenses too')
		release()
		;(button as unknown as HTMLButtonElement).click()
		assert.equal(root.querySelectorAll('li').length, 4, 'released: no update after cleanup')
		assert.notEqual(root.querySelector('em'), null)
	} finally {
		await window.happyDOM.close()
		await cleanup()
	}
})

test('condensing keeps source offsets: diagnostics point into the formatted text', () => {
	const source = '<script lang="ts"></script>\n<template>\n\t<p>\n\t\tHola   {}\n\t</p>\n</template>'
	assert.throws(
		() => compile(source, 'Offsets.meeko'),
		(error: unknown) => {
			assert.ok(error instanceof MeekoCompileError, String(error))
			assert.equal(error.diagnostic.code, 'MEEK009')
			assert.equal(error.diagnostic.location.offset, source.indexOf('{}'))
			return true
		},
	)
})
