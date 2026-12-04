import type { CodeAction, Range } from 'vscode-languageserver/node'

import assert from 'node:assert/strict'
import { join, resolve } from 'node:path'
import { after, before, describe, test } from 'node:test'
import * as prettier from 'prettier'
import { TextDocument } from 'vscode-languageserver-textdocument'

import type { LanguageProject } from './language-server-workspace.ts'

import { checkSource } from '../src/check.ts'
import { codeActions } from '../src/language-server/features.ts'
import { setLocale } from '../src/language-server/l10n.ts'
import plugin from '../src/prettier.ts'
import { languageProject } from './language-server-workspace.ts'

const title = 'Generar campos desde el schema'

/** A component with `Input` as the input of the schema of `form`. */
function page(input: string, template: string, { options = "action: '/api/feedback',", script = '' }: { options?: string; script?: string } = {}): string {
	return `<script lang="ts">
	type Input = ${input}
	const schema = { '~standard': { version: 1 as const, vendor: 'test', validate: (value: unknown) => ({ value: value as Input }), types: undefined as { readonly input: Input; readonly output: Input } | undefined } }
	const form = useForm({
		schema,
		${options}
		initial: {} as never,
	})
${script}</script>

<template>
${template}</template>
`
}

const emptyTemplate = '\t<h1>Feedback</h1>\n'

describe('language server: generate fields from the schema', () => {
	let workspace: LanguageProject
	let counter = 0

	before(async () => {
		workspace = await languageProject('lsp-generate-fields-', {})
	})

	after(async () => {
		await workspace?.dispose()
	})

	/** The actions at the `useForm` of `source`, and what each one leaves, like the editor applies it. */
	async function open(source: string, at = 'useForm', only?: readonly string[]): Promise<{ actions: CodeAction[]; apply(action: CodeAction): string }> {
		const context = await workspace.open(`app/pages/page${counter++}.meeko`, source)
		const position = context.at(at)
		const range: Range = { start: position, end: position }
		const actions = codeActions(context, range, [], {}, only).filter((action) => action.title === title || action.title === 'Generate fields from the schema')
		return { actions, apply: (action) => TextDocument.applyEdits(context.document, action.edit!.changes![context.document.uri]!) }
	}

	/** The component after the action, which must be offered once. */
	async function generated(source: string): Promise<string> {
		const { actions, apply } = await open(source)
		assert.equal(actions.length, 1, `one action: ${JSON.stringify(actions.map((action) => action.title))}`)
		assert.equal(actions[0]!.kind, 'refactor.rewrite')
		return apply(actions[0]!)
	}

	/** Part of the text between two markers. */
	const between = (text: string, from: string, to: string): string => text.slice(text.indexOf(from), text.indexOf(to) + to.length)

	/** What `prettier` and `meeko check` say of a generated component: nothing to change, nothing to report. */
	async function assertClean(text: string): Promise<void> {
		const formatted = await prettier.format(text, { filepath: 'Component.meeko', plugins: [plugin], useTabs: true, tabWidth: 2, singleQuote: true, semi: false, printWidth: 800, singleAttributePerLine: true, htmlWhitespaceSensitivity: 'css', meekoIndentSections: true, endOfLine: 'auto' } as never)
		assert.equal(formatted, text, 'the formatter changes nothing')
		const diagnostics = await checkSource(text, join(resolve('examples/counter'), `Generated${counter++}.meeko`))
		assert.deepEqual(
			diagnostics.map((item) => `${item.code}: ${item.message}`),
			[],
		)
	}

	test('text, checkbox and select fields in a new form, with the _csrf of a static action', { timeout: 120_000 }, async () => {
		const text = await generated(page("{ name: string; agree: boolean; plan: 'free' | 'pro' }", emptyTemplate))
		assert.equal(
			text,
			page("{ name: string; agree: boolean; plan: 'free' | 'pro' }", emptyTemplate, {
				script: `	const name = useField(form, 'name')
	const agree = useField(form, 'agree')
	const plan = useField(form, 'plan')
`,
			}).replace(
				'</template>',
				`	<form
		bind="form.formAttrs.value"
		on:submit="form.submit"
	>
		<input
			type="hidden"
			name="_csrf"
			bind:value="form.csrfToken"
		/>
		<label bind:for="name.id">Name</label>
		<input
			model="name.value"
			bind="name.attrs.value"
		/>
		<p
			if:when="name.error.value"
			bind:id="name.errorId"
		>
			{name.error.value}
		</p>
		<input
			type="checkbox"
			model="agree.value"
			bind="agree.attrs.value"
		/>
		<label bind:for="agree.id">Agree</label>
		<p
			if:when="agree.error.value"
			bind:id="agree.errorId"
		>
			{agree.error.value}
		</p>
		<label bind:for="plan.id">Plan</label>
		<select
			model="plan.value"
			bind="plan.attrs.value"
		>
			<option value="free">free</option>
			<option value="pro">pro</option>
		</select>
		<p
			if:when="plan.error.value"
			bind:id="plan.errorId"
		>
			{plan.error.value}
		</p>
		<button type="submit">Enviar</button>
	</form>
</template>`,
			),
		)
		await assertClean(text)
	})

	test('the title is in the language of the editor', async () => {
		setLocale('en')
		try {
			const { actions } = await open(page('{ name: string }', emptyTemplate))
			assert.deepEqual(
				actions.map((action) => action.title),
				['Generate fields from the schema'],
			)
			const text = TextDocument.applyEdits(TextDocument.create('file:///x', 'meeko', 1, page('{ name: string }', emptyTemplate)), actions[0]!.edit!.changes![Object.keys(actions[0]!.edit!.changes!)[0]!]!)
			assert.match(text, /<button type="submit">Submit<\/button>/)
		} finally {
			setLocale()
		}
	})

	test('a boolean | undefined key is a checkbox, a string literal union a select and a string alias an input', { timeout: 120_000 }, async () => {
		const text = await generated(page("{ agree?: boolean; lang: 'es' | 'en' | 'pt-BR'; slug: Lowercase<string>; mail: `${string}@${string}` }", emptyTemplate))
		assert.match(text, /<input\n\t\t\ttype="checkbox"\n\t\t\tmodel="agree\.value"\n\t\t\tbind="agree\.attrs\.value"\n\t\t\/>\n\t\t<label bind:for="agree\.id">Agree<\/label>/)
		assert.match(text, /<select\n\t\t\tmodel="lang\.value"\n\t\t\tbind="lang\.attrs\.value"\n\t\t>\n\t\t\t<option value="es">es<\/option>\n\t\t\t<option value="en">en<\/option>\n\t\t\t<option value="pt-BR">pt-BR<\/option>\n\t\t<\/select>/)
		assert.match(text, /<input\n\t\t\tmodel="slug\.value"\n\t\t\tbind="slug\.attrs\.value"\n\t\t\/>/)
		assert.match(text, /<input\n\t\t\tmodel="mail\.value"/)
		assert.match(text, /const lang = useField\(form, 'lang'\)/)
		await assertClean(text)
	})

	test('labels are the humanized keys, and a nullable or optional text field needs a hand-written control', async () => {
		const text = await generated(page('{ firstName: string; ZIPCode: string; billing_address: string; nick?: string; note: string | null; mode?: "a" | "b" }', emptyTemplate))
		for (const label of ['First name', 'Zip code', 'Billing address']) assert.ok(text.includes(`>${label}</label>`), label)
		// `model` on a text control or a select needs a Signal<string>.
		assert.ok(text.includes('<!-- TODO: nick (string | undefined) -->'))
		assert.ok(text.includes('<!-- TODO: note (string | null) -->'))
		assert.ok(text.includes('<!-- TODO: mode ("a" | "b" | undefined) -->'))
		assert.ok(!text.includes("useField(form, 'nick')"))
	})

	test('the fields go into the existing <form> of the form, after its content, with the _csrf first', { timeout: 120_000 }, async () => {
		const template = `	<h1>Feedback</h1>
	<form
		bind="form.formAttrs.value"
		on:submit="form.submit"
	>
		<button type="submit">Send</button>
	</form>
	<footer>End</footer>
`
		const text = await generated(page('{ name: string }', template))
		assert.equal(
			between(text, '<form', '</form>'),
			`<form
		bind="form.formAttrs.value"
		on:submit="form.submit"
	>
		<input
			type="hidden"
			name="_csrf"
			bind:value="form.csrfToken"
		/>
		<button type="submit">Send</button>
		<label bind:for="name.id">Name</label>
		<input
			model="name.value"
			bind="name.attrs.value"
		/>
		<p
			if:when="name.error.value"
			bind:id="name.errorId"
		>
			{name.error.value}
		</p>
	</form>`,
		)
		assert.equal(text.match(/<form/g)!.length, 1)
		assert.ok(text.endsWith('\t<footer>End</footer>\n</template>\n'))
		await assertClean(text)
	})

	test('an existing form found through a handler of the script, an empty one and one on a single line', async () => {
		const handler = `	<form on:submit="send">
	</form>
`
		const viaHandler = await generated(page('{ name: string }', handler, { script: '\tconst send = (event: Event) => form.submit(event)\n' }))
		assert.equal(viaHandler.match(/<form/g)!.length, 1)
		assert.match(viaHandler, /<form on:submit="send">\n\t\t<input\n\t\t\ttype="hidden"\n\t\t\tname="_csrf"\n\t\t\tbind:value="form\.csrfToken"\n\t\t\/>\n\t\t<label bind:for="name\.id">Name<\/label>[\s\S]*<\/p>\n\t<\/form>/)
		const oneLine = await generated(page('{ name: string }', '\t<form on:submit="form.submit"></form>\n'))
		assert.equal(oneLine.match(/<form/g)!.length, 1)
		assert.match(oneLine, /<form on:submit="form\.submit">\n\t\t<input\n\t\t\ttype="hidden"[\s\S]*<\/p>\n\t<\/form>\n<\/template>/)
		assert.ok(!oneLine.includes('<form on:submit="form.submit">\n\t\t<input\n\t\t\ttype="hidden"\n\t\t\tname="_csrf"\n\t\t\tbind:value="form.csrfToken"\n\t\t/>\n\n'))
	})

	test('a form of another useForm is not the form of this one: the fields go in a new <form>', async () => {
		const template = `	<form on:submit="other.submit">
		<p>Other</p>
	</form>
`
		const text = await generated(page('{ name: string }', template, { script: '\tconst other = useForm({ initial: { q: "" }, submit: () => undefined })\n' }))
		assert.equal(text.match(/<form/g)!.length, 2)
		assert.ok(text.indexOf('<form\n\t\tbind="form.formAttrs.value"') > text.indexOf('<p>Other</p>'))
	})

	test('no _csrf without a static action, and none when the form already has one', async () => {
		const withoutAction = await generated(page('{ name: string }', emptyTemplate, { options: 'submit: () => undefined,' }))
		assert.ok(!withoutAction.includes('_csrf'))
		assert.ok(withoutAction.includes('<form\n\t\tbind="form.formAttrs.value"\n\t\ton:submit="form.submit"\n\t>\n\t\t<label bind:for="name.id">'))
		const dynamic = await generated(page('{ name: string }', emptyTemplate, { options: 'action: `/api/${"feedback"}`,' }))
		assert.ok(!dynamic.includes('_csrf'), 'an action that is not a literal')
		const template = `	<form
		bind="form.formAttrs.value"
		on:submit="form.submit"
	>
		<input
			type="hidden"
			name="_csrf"
			bind:value="form.csrfToken"
		/>
	</form>
`
		const withCsrf = await generated(page('{ name: string }', template))
		assert.equal(withCsrf.match(/_csrf/g)!.length, 1)
	})

	test('fields that already have a control are skipped, whichever way it is bound', { timeout: 120_000 }, async () => {
		const template = `	<form
		bind="form.formAttrs.value"
		on:submit="form.submit"
	>
		<input
			type="hidden"
			name="_csrf"
			bind:value="form.csrfToken"
		/>
		<input model="form.fields.name" />
		<input model="email.value" />
		<AppField bind:field="phone" />
		<input bind="city.attrs.value" />
		<input model="form.field('zip').value" />
	</form>
`
		const script = `	const email = useField(form, 'email')
	const phone = useField(form, 'phone')
	const city = form.field('city')
`
		const text = await generated(page('{ name: string; email: string; phone: string; city: string; zip: string; street: string }', template, { script }))
		assert.equal(text.match(/useField\(form, /g)!.length, 3, 'only the street is new')
		assert.ok(text.includes("const street = useField(form, 'street')"))
		for (const bound of ['name', 'email', 'phone', 'city', 'zip']) assert.ok(!text.includes(`bind:for="${bound}.id"`), bound)
		assert.ok(text.includes('<label bind:for="street.id">Street</label>'))
	})

	test('a variable that exists keeps its name, and the control is generated if the form lacks it', async () => {
		const template = '\t<form on:submit="form.submit">\n\t\t<input\n\t\t\ttype="hidden"\n\t\t\tname="_csrf"\n\t\t\tbind:value="form.csrfToken"\n\t\t/>\n\t</form>\n'
		const text = await generated(page('{ email: string; name: string }', template, { script: "\tconst mail = useField(form, 'email')\n" }))
		assert.ok(!text.includes("useField(form, 'email')\n\tconst"), 'no second variable for email')
		assert.equal(text.match(/useField\(form, 'email'\)/g)!.length, 1)
		assert.ok(text.includes('<label bind:for="mail.id">Email</label>'))
		assert.ok(text.includes('model="mail.value"'))
		assert.ok(text.includes("const name = useField(form, 'name')"))
	})

	test('running the action again offers nothing: every field has its control or its TODO', async () => {
		const first = await generated(page('{ name: string; age: number }', emptyTemplate))
		assert.ok(first.includes('<!-- TODO: age (number) -->'))
		const { actions } = await open(first)
		assert.deepEqual(actions, [])
	})

	test('an object becomes the fields of its paths, with the variable named after the whole path', { timeout: 120_000 }, async () => {
		const input = '{ title: string; address: { street: string; geo: { lat: string; lng: string }; main: boolean } }'
		const text = await generated(page(input, emptyTemplate))
		assert.ok(text.includes("\tconst title = useField(form, 'title')\n\tconst addressStreet = useField(form, 'address.street')\n\tconst addressGeoLat = useField(form, 'address.geo.lat')\n\tconst addressGeoLng = useField(form, 'address.geo.lng')\n\tconst addressMain = useField(form, 'address.main')\n"))
		assert.ok(text.includes('<label bind:for="addressGeoLat.id">Address geo lat</label>'))
		assert.ok(text.includes('<input\n\t\t\ttype="checkbox"\n\t\t\tmodel="addressMain.value"'))
		assert.ok(!text.includes("useField(form, 'address')"), 'the object has no control of its own')
		await assertClean(text)
	})

	test('a path deeper than the five segments of Paths, and an optional object, stop at a TODO', async () => {
		const deep = await generated(page('{ a: { b: { c: { d: { e: string; f: { g: string } } } } } }', emptyTemplate))
		assert.ok(deep.includes("useField(form, 'a.b.c.d.e')"))
		assert.ok(deep.includes('<!-- TODO: a.b.c.d.f ({ g: string; }) -->'))
		const optional = await generated(page('{ address?: { city: string } }', emptyTemplate))
		assert.ok(optional.includes("useField(form, 'address.city')"))
	})

	test('an array of objects becomes a useFieldArray with its rows, a remove button and an add button', { timeout: 120_000 }, async () => {
		const text = await generated(page("{ items: { name: string; done: boolean; kind: 'a' | 'b'; note?: string; detail: { text: string } }[] }", emptyTemplate))
		assert.ok(text.includes("\tconst items = useFieldArray(form, 'items')\n"))
		assert.ok(!text.includes("useField(form, 'items"))
		assert.equal(
			text.slice(text.indexOf('<p if:when="items.error.value">'), text.indexOf('\n\t\t<button type="submit">')),
			`<p if:when="items.error.value">{items.error.value}</p>
		<fieldset
			each:of="items.rows.value"
			each:as="row"
			each:key="row.key"
		>
			<label bind:for="row.field('name').id">Name</label>
			<input
				model="row.field('name').value"
				bind="row.field('name').attrs.value"
			/>
			<p
				if:when="row.field('name').error.value"
				bind:id="row.field('name').errorId"
			>
				{row.field('name').error.value}
			</p>
			<input
				type="checkbox"
				model="row.field('done').value"
				bind="row.field('done').attrs.value"
			/>
			<label bind:for="row.field('done').id">Done</label>
			<p
				if:when="row.field('done').error.value"
				bind:id="row.field('done').errorId"
			>
				{row.field('done').error.value}
			</p>
			<label bind:for="row.field('kind').id">Kind</label>
			<select
				model="row.field('kind').value"
				bind="row.field('kind').attrs.value"
			>
				<option value="a">a</option>
				<option value="b">b</option>
			</select>
			<p
				if:when="row.field('kind').error.value"
				bind:id="row.field('kind').errorId"
			>
				{row.field('kind').error.value}
			</p>
			<!-- TODO: items[].note (string | undefined) -->
			<label bind:for="row.field('detail.text').id">Detail text</label>
			<input
				model="row.field('detail.text').value"
				bind="row.field('detail.text').attrs.value"
			/>
			<p
				if:when="row.field('detail.text').error.value"
				bind:id="row.field('detail.text').errorId"
			>
				{row.field('detail.text').error.value}
			</p>
			<button
				type="button"
				on:click="row.remove"
			>
				Quitar
			</button>
		</fieldset>
		<button
			type="button"
			on:click="() => items.push({ name: '', done: false, kind: 'a', detail: { text: '' } })"
		>
			Añadir
		</button>`,
		)
		await assertClean(text)
	})

	test('an array of anything else, and an array inside a row, are TODOs', async () => {
		const text = await generated(page('{ tags: string[]; pair: [string, string]; items: { name: string; subs: { x: string }[] }[]; empty: {}[] }', emptyTemplate))
		assert.ok(text.includes('<!-- TODO: tags (string[]) -->'))
		assert.ok(text.includes('<!-- TODO: pair ([string, string]) -->'))
		assert.ok(text.includes('<!-- TODO: items[].subs ({ x: string; }[]) -->'))
		assert.ok(text.includes('<!-- TODO: empty ({}[]) -->'))
		assert.ok(text.includes('on:click="() => items.push({ name: \'\', subs: [] })"'))
		assert.ok(!text.includes("useFieldArray(form, 'tags')"))
		assert.ok(!text.includes("useFieldArray(form, 'empty')"))
	})

	test('an array whose rows the form already paints is left alone, and one with a variable keeps it', async () => {
		const painted = `	<form on:submit="form.submit">
		<fieldset
			each:of="rows.rows.value"
			each:as="row"
			each:key="row.key"
		>
			<input model="row.field('name').value" />
		</fieldset>
	</form>
`
		const done = page('{ items: { name: string }[]; title: string }', painted, { script: "\tconst rows = useFieldArray(form, 'items')\n" })
		const text = await generated(done)
		assert.equal(text.match(/useFieldArray/g)!.length, 1)
		assert.ok(!text.includes('items.push'))
		const unpainted = await generated(page('{ items: { name: string }[] }', '\t<form on:submit="form.submit"></form>\n', { script: "\tconst rows = useFieldArray(form, 'items')\n" }))
		assert.equal(unpainted.match(/useFieldArray/g)!.length, 1)
		assert.ok(unpainted.includes('each:of="rows.rows.value"'))
		assert.ok(unpainted.includes('on:click="() => rows.push({ name: \'\' })"'))
	})

	test('number, Date, File and the rest are TODO comments, with their type', async () => {
		const text = await generated(page("{ age: number; born: Date; photo: File; big: bigint; either: string | number; unknown: unknown; fn: () => void; ok: string; when: 'a' | 1 }", emptyTemplate))
		for (const todo of ['age (number)', 'born (Date)', 'photo (File)', 'big (bigint)', 'either (string | number)', 'unknown (unknown)', 'fn (() => void)', "when (1 | 'a')"]) {
			assert.ok(text.includes(`<!-- TODO: ${todo.replace("'a'", '"a"')} -->`), `${todo}\n${text}`)
		}
		assert.equal(text.match(/useField\(/g)!.length, 1, 'only the string has a variable')
		assert.ok(!text.includes('model="age.value"'))
	})

	test('the add button gives each type of the row its empty value', async () => {
		const text = await generated(page("{ rows: { s: string; b: boolean; l: 'x' | 'y'; n: number; d: Date; o?: string; m: { k: string; j: number }; a: string[]; z: string | undefined; q: string | null }[] }", emptyTemplate))
		assert.ok(text.includes("on:click=\"() => rows.push({ s: '', b: false, l: 'x', n: 0, d: new Date(), m: { k: '', j: 0 }, a: [], z: '', q: '' })\""), text)
	})

	test('a key that is not an identifier, a reserved word or already a name gets a safe variable', { timeout: 120_000 }, async () => {
		const input = "{ 'first-name': string; class: string; form: string; name: string; aB: string; a: { b: string } }"
		const script = '\tconst name = 1\n\tconst nameField = 2\n\tconsole.log(name, nameField)\n'
		const text = await generated(page(input, emptyTemplate, { script }))
		assert.ok(text.includes("const firstName = useField(form, 'first-name')"))
		assert.ok(text.includes("const classField = useField(form, 'class')"))
		assert.ok(text.includes("const formField = useField(form, 'form')"), 'form is the useForm')
		assert.ok(!text.includes("useField(form, 'name')"), 'name and nameField are both taken')
		assert.ok(text.includes('<!-- TODO: name (no free name) -->'))
		assert.ok(text.includes("const aB = useField(form, 'aB')"))
		assert.ok(text.includes("const aBField = useField(form, 'a.b')"), 'a.b would be aB too')
		assert.ok(text.includes('bind:for="classField.id"'))
		assert.ok(text.includes('<label bind:for="firstName.id">First name</label>'))
		await assertClean(text.replace(/\n\tconst name = 1\n\tconst nameField = 2\n\tconsole\.log\(name, nameField\)/, ''))
	})

	test('a key that a path cannot carry is a TODO', async () => {
		const text = await generated(page("{ ok: string; 'a b': string; 'x<y': string }", emptyTemplate))
		assert.ok(text.includes('<!-- TODO: x<y (unsupported key) -->'))
		assert.ok(!text.includes("useField(form, 'x<y')"))
		assert.ok(!text.includes('--> -->'))
	})

	test('a name used anywhere in the script is taken, a property name is not', async () => {
		const script = '\tfunction go() {\n\t\tconst name = 1\n\t\treturn name\n\t}\n\tconst data = { title: go() }\n'
		const text = await generated(page('{ title: string; name: string }', emptyTemplate, { script }))
		assert.ok(text.includes("const title = useField(form, 'title')"), 'title is only a property name')
		assert.ok(text.includes("const nameField = useField(form, 'name')"), 'name is declared inside a function')
	})

	test('the edit follows the style of the script and the template: spaces, semicolons and double quotes', async () => {
		const source = `<script lang="ts">
  type Input = { name: string; tags: { label: string }[] };
  const schema = { "~standard": { version: 1 as const, vendor: "test", validate: (value: unknown) => ({ value: value as Input }), types: undefined as { readonly input: Input; readonly output: Input } | undefined } };
  const form = useForm({
    schema,
    action: "/api/feedback", // the route
    initial: {} as never,
  }); // done
</script>

<template>
  <div>
    <p>Hi</p>
  </div>
</template>
`
		const text = await generated(source)
		assert.ok(text.includes(`  }); // done\n  const name = useField(form, "name");\n  const tags = useFieldArray(form, "tags");\n</script>`), text)
		assert.ok(text.includes('  </div>\n  <form\n    bind="form.formAttrs.value"\n    on:submit="form.submit"\n  >\n    <input\n      type="hidden"'))
		assert.ok(text.includes('    <label bind:for="name.id">Name</label>\n    <input\n      model="name.value"'))
		assert.ok(text.endsWith('  </form>\n</template>\n'))
	})

	test('a template without a trailing line, or an empty one, still gets the form', async () => {
		const compact = page('{ name: string }', '').replace('<template>\n</template>', '<template><p>Hi</p></template>')
		const text = await generated(compact)
		assert.match(text, /<template><p>Hi<\/p>\n\t<form\n\t\tbind="form\.formAttrs\.value"/)
		assert.ok(text.endsWith('\t</form>\n</template>\n'))
		const empty = await generated(page('{ name: string }', '').replace('<template>\n</template>', '<template></template>'))
		assert.match(empty, /<template>\n\t<form\n/)
		assert.ok(empty.endsWith('\t</form>\n</template>\n'))
	})

	test('it keeps CRLF line endings', async () => {
		const text = await generated(page('{ name: string }', emptyTemplate).replaceAll('\n', '\r\n'))
		assert.ok(!/[^\r]\n/.test(text), 'every line break is CRLF')
		assert.ok(text.includes("\tconst name = useField(form, 'name')\r\n</script>"))
	})

	test('it is offered on the useForm statement, not elsewhere, and as a refactoring', async () => {
		const source = page('{ name: string }', emptyTemplate)
		assert.equal((await open(source, 'schema,')).actions.length, 1, 'inside a multi-line useForm')
		assert.equal((await open(source, 'action:')).actions.length, 1)
		assert.equal((await open(source, '<h1>')).actions.length, 0, 'in the template')
		assert.equal((await open(source, 'type Input')).actions.length, 0, 'on another statement')
		assert.equal((await open(source, 'useForm', ['quickfix'])).actions.length, 0, 'a client that wants only quick fixes')
		assert.equal((await open(source, 'useForm', ['refactor'])).actions.length, 1)
		assert.equal((await open(source, 'useForm', ['refactor.rewrite'])).actions.length, 1)
	})

	test('it is not offered without a schema, with an input that is not an object, or with no fields', async () => {
		const withoutSchema = `<script lang="ts">
	const form = useForm({ initial: { name: '' }, submit: () => undefined })
</script>

<template>
	<h1>Hi</h1>
</template>
`
		assert.deepEqual((await open(withoutSchema)).actions, [])
		assert.deepEqual((await open(page('Record<string, unknown>', emptyTemplate))).actions, [], 'an index signature has no keys')
		assert.deepEqual((await open(page('{}', emptyTemplate))).actions, [], 'no fields')
		assert.deepEqual((await open(page('any', emptyTemplate))).actions, [], 'an input that is not known')
		assert.deepEqual((await open(page('string[]', emptyTemplate))).actions, [], 'an array is not a record of fields')
		const untyped = page('{ name: string }', emptyTemplate).replace("version: 1 as const, vendor: 'test', ", '').replace('const schema = {', 'const schema: any = {')
		assert.deepEqual((await open(untyped)).actions, [], 'a schema of type any')
		const notTop = `<script lang="ts">
	type Input = { name: string }
	const schema = { '~standard': { version: 1 as const, vendor: 'test', validate: (value: unknown) => ({ value: value as Input }), types: undefined as { readonly input: Input; readonly output: Input } | undefined } }
	function make() {
		const form = useForm({ schema, submit: () => undefined, initial: {} as never })
		return form
	}
	const made = make()
</script>

<template>
	<h1>Hi</h1>
</template>
`
		assert.deepEqual((await open(notTop, 'useForm')).actions, [], 'a form that is not at the top level of the script')
	})

	test('it needs the useField of Meeko and a component with a script', async () => {
		const own = await open(page('{ name: string }', emptyTemplate, { script: '\tfunction useField(form: unknown, name: string) { return name }\n' }))
		assert.deepEqual(own.actions, [])
		const implicit = '<template>\n\t<h1>Hi</h1>\n</template>\n'
		const context = await workspace.open('app/pages/implicit.meeko', implicit)
		assert.deepEqual(
			codeActions(context, { start: { line: 0, character: 0 }, end: { line: 0, character: 0 } }, []).filter((action) => action.title === title),
			[],
		)
	})

	test('a form for each useForm of the component: only the one under the cursor', async () => {
		const source = page('{ name: string }', emptyTemplate, { script: '\tconst second = useForm({ schema, submit: () => undefined, initial: {} as never })\n' })
		const { actions, apply } = await open(source, 'const second')
		assert.equal(actions.length, 1)
		const text = apply(actions[0]!)
		assert.ok(text.includes("const name = useField(second, 'name')"))
		assert.ok(text.includes('bind="second.formAttrs.value"'))
		assert.ok(!text.includes('_csrf'), 'the second form has no action')
		assert.ok(!text.includes('useField(form'))
	})
})
