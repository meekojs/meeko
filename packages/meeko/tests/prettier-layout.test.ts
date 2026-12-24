import assert from 'node:assert/strict'
import test, { describe } from 'node:test'
import * as prettier from 'prettier'

import type { MeekoPrettierOptions } from '../src/prettier.ts'

import { compile } from '../src/compiler.ts'
import plugin from '../src/prettier.ts'

type FormatOptions = prettier.Options & MeekoPrettierOptions

const defaults: FormatOptions = {
	filepath: 'Component.meeko',
	htmlWhitespaceSensitivity: 'ignore',
	singleAttributePerLine: true,
	meekoIndentSections: true,
	useTabs: true,
	singleQuote: true,
	semi: false,
	endOfLine: 'auto',
	plugins: [plugin],
}

/** Formatea, comprueba que el resultado compila y que tres guardados más no lo cambian; devuelve el texto con LF. */
async function stable(source: string, options: FormatOptions = {}): Promise<string> {
	const settings = { ...defaults, ...options }
	const formatted = await prettier.format(source, settings)
	if (source.includes('\r\n')) assert.ok(!formatted.replaceAll('\r\n', '').includes('\n'), 'CRLF stays consistent')
	if (settings.filepath?.endsWith('.meeko')) compile(formatted, 'Component.meeko')
	for (let pass = 0; pass < 3; pass++) assert.equal(await prettier.format(formatted, settings), formatted, `save ${pass + 2}`)
	return formatted.replaceAll('\r\n', '\n')
}

/** Un componente con sólo `<script>`. */
const scriptOf = (code: string): string => `<script lang="ts">\n${code}\n</script>\n`

describe('Prettier layout of a .meeko file', () => {
	for (const printWidth of [80, 800]) {
		for (const newline of ['\n', '\r\n']) {
			const name = `width ${printWidth}, ${newline === '\n' ? 'LF' : 'CRLF'}`

			test(`indents multiline objects and interpolations and starts a callback next to its quote with ${name}`, async () => {
				const source = `<template>
<button on:click="(event)=>{
event.preventDefault();
submit({type:mode,value:data});
}" bind:class="{
active: ready,
disabled: busy
}">{format({
label: name,
value: count.value
})}</button>
</template>`.replaceAll('\n', newline)
				const result = await stable(source, { printWidth })
				assert.ok(result.includes('on:click="(event) => {\n\t\t\tevent.preventDefault()'))
				assert.ok(result.includes('bind:class="{\n\t\t\tactive: ready,\n\t\t\tdisabled: busy,\n\t\t}"'))
				assert.ok(result.includes('format({\n\t\t\t\tlabel: name,\n\t\t\t\tvalue: count.value,\n\t\t\t})'))
			})

			test(`formats ternaries and preserves expression comments with ${name}`, async () => {
				const source = `<template>
<div bind:title="(
// Estado de acceso
ready?'Acceso disponible para el usuario actual':'Acceso pendiente de autorización'
)">{/* Total */ items.reduce((total,item)=>total+item.price,0)}</div>
</template>`.replaceAll('\n', newline)
				const result = await stable(source, { printWidth })
				assert.match(result, /\/\/ Estado de acceso\n\s+ready/)
				assert.match(result, /\? 'Acceso disponible para el usuario actual'/)
				assert.match(result, /: 'Acceso pendiente de autorización'/)
				assert.match(result, /\/\* Total \*\//)
				assert.match(result, /\(total, item\) => total \+ item\.price/)
			})

			test(`attaches leading comments and collapses excessive blank lines with ${name}`, async () => {
				const source = `<template>
<section>
<header>Encabezado</header>



<!-- Formulario -->


<form><button>Enviar</button></form>


<!-- Elementos -->

<div each:of="items" each:as="item">{item}</div>

<AuthCard>
<!-- Acciones -->

<snippet name="footer"><button if:when="ready">Entrar</button></snippet>
</AuthCard>
</section>
</template>`.replaceAll('\n', newline)
				const result = await stable(source, { printWidth })
				assert.match(result, /<\/header>\n\n\t\t<!-- Formulario -->\n\t\t<form>/)
				assert.match(result, /<!-- Elementos -->\n\t\t<div/)
				assert.match(result, /<!-- Acciones -->\n\t\t\t<snippet/)
				assert.doesNotMatch(result, /\n[\t ]*\n[\t ]*\n/)
			})
		}
	}

	test('attaches section comments and prettier-ignore while preserving the ignored code', async () => {
		const ignored = '<script lang="ts">\nconst   value=1\n</script>'
		const source = `<!-- prettier-ignore -->\n\n\n${ignored}\n\n\n<!-- Vista -->\n\n\n<template>\n<p>{value}</p>\n</template>\n\n\n<!-- Estilos -->\n\n<style>p{color:red}</style>`
		const result = await stable(source, { printWidth: 800 })
		assert.ok(result.startsWith(`<!-- prettier-ignore -->\n${ignored}`))
		assert.match(result, /<\/script>\n\n<!-- Vista -->\n<template>/)
		assert.match(result, /<\/template>\n\n<!-- Estilos -->\n<style>/)
		assert.doesNotMatch(result, /\n{3}/)
	})

	test('preserves literal content, ignored subtrees, inline comments and comment bodies', async () => {
		const literal = '<pre><b><!-- Literal -->\n\n<i>contenido</i></b></pre>'
		const ignored = '<div   class="raw"><b><!-- Ignorado -->\n\n<i>contenido</i></b></div>'
		const comment = '<!--\n  Una nota\n\n  con separación interna\n-->'
		const source = `<template>\n${literal}\n<textarea>  una\n\n  nota  </textarea>\n\n<!-- prettier-ignore -->\n\n${ignored}\n\n${comment}\n\n<form></form>\n<p>Antes <!-- Inline -->\n\n<strong>después</strong></p>\n</template>`
		const result = await stable(source, { printWidth: 800, htmlWhitespaceSensitivity: 'css' })
		assert.ok(result.includes(literal))
		assert.ok(result.includes(ignored))
		assert.match(result, /<textarea>\n? {2}una\n\n {2}nota {2}<\/textarea>/)
		assert.ok(result.includes(comment))
		assert.match(result, /<!-- prettier-ignore -->\n\s*<div {3}class="raw">/)
		assert.match(result, /<!-- Inline -->\n\n/)
	})

	test('comments that move onto their own line are stable from the first save', async () => {
		const cases = [
			'<p><strong>a</strong><!-- note -->\n\n<em>b</em></p>',
			'<section><div>a</div><!-- note -->\n\n<form>b</form></section>',
			'<p><!-- note -->\n\n<em>b</em></p>',
			'<section><!-- note -->\n\n<div>b</div></section>',
			'<section><div>a</div>\n<!-- one -->\n\n<!-- two -->\n\n<div>b</div></section>',
		]
		for (const htmlWhitespaceSensitivity of ['ignore', 'css', 'strict'] as const) {
			for (const printWidth of [20, 80, 800]) {
				for (const source of cases) await stable(`<template>\n${source}\n</template>`, { htmlWhitespaceSensitivity, printWidth })
			}
		}
	})

	test('formats short conditional chains as expressions and keeps comments attached to their branch', async () => {
		const source = '<template>\n<p if="ready&&allowed">Listo</p>\n\n<!-- Carga -->\n\n<p else-if="loading||pending">Cargando</p>\n<p else>Vacío</p>\n</template>'
		const result = await stable(source, { printWidth: 800 })
		assert.match(result, /if="ready && allowed"/)
		assert.match(result, /<!-- Carga -->\n\t<p else-if="loading \|\| pending">/)
		assert.match(result, /<p else>Vacío<\/p>/)
	})

	test('formats the event of a model, a name with two colons, as any event', async () => {
		const source = `<script lang="ts">\nimport { signal } from "@meekojs/meeko"\nimport * as AppInput from "./AppInput.meeko"\nconst name = signal("")\n</script>\n\n<template>\n<AppInput   bind:modelValue="name.value" on:update:modelValue="(next)=>{name.value=next}" />\n</template>\n`
		const formatted = await stable(source, { htmlWhitespaceSensitivity: 'css', printWidth: 800 })
		assert.match(formatted, /bind:modelValue="name\.value"/)
		assert.match(formatted, /on:update:modelValue="\(next\) => \{\n\s*name\.value = next\n\s*\}"/)
		assert.match(compile(formatted, 'Component.meeko').code, /"onUpdate:modelValue":/)
	})

	test('keeps hyphenated snippet names, as cell-<key> of a generic table', async () => {
		const source = `<script lang="ts">\nimport * as Grid from "./Grid.meeko"\nconst users = [{ id: 1, email: "ada@x.io" }]\n</script>\n\n<template>\n<Grid bind:rows="users"><snippet name="cell-email" params="row,value"><a>{value}</a></snippet><snippet name="header-created-at">On</snippet></Grid>\n</template>\n`
		const formatted = await stable(source, { htmlWhitespaceSensitivity: 'css', printWidth: 800 })
		assert.match(formatted, /<snippet\s+name="cell-email"/)
		assert.match(formatted, /name="header-created-at"/)
	})
})

test('a <caption> keeps its text and its interpolations on one line, like a cell', async () => {
	const source = '<template>\n\t<table>\n\t\t<caption class="x">Precio por unidad · {choice.value}</caption>\n\t</table>\n</template>\n'
	for (const htmlWhitespaceSensitivity of ['css', 'ignore'] as const) assert.equal(await stable(source, { htmlWhitespaceSensitivity }), source)
})

describe('Prettier hugs the function of an event attribute', () => {
	const cases: ReadonlyArray<readonly [name: string, attribute: string, expected: string]> = [
		['an arrow function with a body', 'on:click="() => { a() }"', 'on:click="() => {\n\t\ta()\n\t}"'],
		['a function expression', 'on:input="function(){ a() }"', 'on:input="function () {\n\t\ta()\n\t}"'],
		['an expression body, which fits in the attribute', 'on:click="(event)=>go(event)"', 'on:click="(event) => go(event)"'],
		['a call, which is not a function', 'on:click="go()"', 'on:click="go()"'],
	]
	for (const [name, attribute, expected] of cases) {
		test(`starts ${name} next to the quote`, async () => {
			const result = await stable(`<template>\n<button ${attribute}>x</button>\n</template>\n`, { meekoIndentSections: false })
			assert.ok(result.includes(expected), result)
		})
	}

	test('leaves a function in another attribute under its own indentation', async () => {
		const result = await stable('<template>\n<List bind:render="() => { a() }" />\n</template>\n', { meekoIndentSections: false })
		assert.match(result, /bind:render="\n\t+\(\) => \{/)
	})
})

describe('meekoPreserveExpressionBreaks', () => {
	const cases: ReadonlyArray<readonly [name: string, source: string, kept: string, joined: string]> = [
		['a ternary split before its ?', 'const a = open\n\t? "x"\n\t: "y"', 'const a = open\n\t? "x"\n\t: "y"', 'const a = open ? "x" : "y"'],
		['a method chain split before its first .', 'const b = list\n\t.filter(Boolean)\n\t.map(String)', 'const b = list\n\t.filter(Boolean)\n\t.map(String)', 'const b = list.filter(Boolean).map(String)'],
		['a call split before its first argument', 'const c = make(\n\ta, b)', 'const c = make(\n\ta,\n\tb,\n)', 'const c = make(a, b)'],
		['a new expression split before its first argument', 'const d = new Box(\n\ta)', 'const d = new Box(\n\ta,\n)', 'const d = new Box(a)'],
	]
	const options = { filepath: 'file.ts', printWidth: 800, useTabs: true, semi: false, singleQuote: false, plugins: [plugin] } satisfies FormatOptions

	for (const [name, source, kept, joined] of cases) {
		test(`keeps ${name}`, async () => {
			assert.equal(await stable(`${source}\n`, { ...options, meekoPreserveExpressionBreaks: true }), `${kept}\n`)
		})
		test(`leaves ${name} to Prettier by default`, async () => {
			assert.equal(await stable(`${source}\n`, options), `${joined}\n`)
		})
	}

	test('joins what the source does not split', async () => {
		const source = 'const a = open ? "x" : "y"\nconst b = list.filter(Boolean).map(String)\nconst c = make(a, b)\nconst d = make(a, (x) => {\n\treturn x\n})\n'
		assert.equal(await stable(source, { ...options, meekoPreserveExpressionBreaks: true }), source)
	})

	test('applies to the script and the template expressions of a .meeko file', async () => {
		const source = `${scriptOf('const a = open\n\t? 1\n\t: 2')}\n<template>\n<p bind:title="open\n? 1 : 2">{open\n? 1 : 2}</p>\n</template>\n`
		const kept = await stable(source, { ...defaults, printWidth: 800, meekoPreserveExpressionBreaks: true })
		assert.match(kept, /const a = open\n\t+\? 1\n\t+: 2/)
		assert.match(kept, /bind:title="\n\t+open\n\t+\? 1\n\t+: 2\n\t+"/)
		assert.match(kept, /\{\n\t+open\n\t+\? 1\n\t+: 2\n\t+\}/)
		const joined = await stable(source, { ...defaults, printWidth: 800 })
		assert.match(joined, /const a = open \? 1 : 2/)
		assert.match(joined, /bind:title="open \? 1 : 2"/)
	})

	test('is declared as a boolean option off by default', () => {
		const option = plugin.options?.meekoPreserveExpressionBreaks as { type?: string; default?: unknown } | undefined
		assert.deepEqual({ type: option?.type, default: option?.default }, { type: 'boolean', default: false })
	})
})

describe('meekoBreakBlockChildren', () => {
	const options: FormatOptions = { printWidth: 800, meekoBreakBlockChildren: true }
	const templateOf = (content: string): string => `<template>\n\t${content.replaceAll('\n', '\n\t')}\n</template>\n`

	const broken: Array<[name: string, source: string, expected: string]> = [
		['a single component', '<header><MeekoLink to="/">Meeko</MeekoLink></header>', '<header>\n\t<MeekoLink to="/">Meeko</MeekoLink>\n</header>'],
		['a single element without content', '<main><img src="a.png" /></main>', '<main>\n\t<img src="a.png" />\n</main>'],
		['nested blocks', '<ul><li><a href="/">a</a></li></ul>', '<ul>\n\t<li>\n\t\t<a href="/">a</a>\n\t</li>\n</ul>'],
	]
	for (const [name, source, expected] of broken) {
		test(`puts ${name} on its own line`, async () => {
			assert.equal(await stable(templateOf(source), options), templateOf(expected))
		})
	}

	const kept: Array<[name: string, source: string]> = [
		['a text', '<p>Hello</p>'],
		['a text with an inline element', '<p>Hello <b>world</b></p>'],
		['an interpolation next to an element', '<p>{1 + 1}<b>x</b></p>'],
		['the content of an inline element', '<span><b>x</b></span>'],
		['the content of a component', '<MeekoLink to="/"><b>x</b></MeekoLink>'],
		['preformatted content', '<pre><b>x</b></pre>'],
		['ignored code', '<!-- prettier-ignore -->\n<div><b>x</b></div>'],
	]
	for (const [name, source] of kept) {
		test(`leaves ${name} to Prettier`, async () => {
			assert.equal(await stable(templateOf(source), options), await stable(templateOf(source), { printWidth: 800 }))
		})
	}

	for (const htmlWhitespaceSensitivity of ['css', 'strict'] as const) {
		test(`adds no whitespace with htmlWhitespaceSensitivity "${htmlWhitespaceSensitivity}"`, async () => {
			const source = templateOf('<header><MeekoLink to="/">Meeko</MeekoLink></header>')
			assert.equal(await stable(source, { ...options, htmlWhitespaceSensitivity }), source)
		})
	}

	test('is a boolean option off by default', async () => {
		const source = templateOf('<header><MeekoLink to="/">Meeko</MeekoLink></header>')
		const option = plugin.options?.meekoBreakBlockChildren as { type?: string; default?: unknown } | undefined
		assert.deepEqual({ type: option?.type, default: option?.default }, { type: 'boolean', default: false })
		assert.equal(await stable(source, { printWidth: 800 }), source)
	})
})
