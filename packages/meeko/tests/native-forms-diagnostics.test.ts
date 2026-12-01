import type { Diagnostic } from 'vscode-languageserver/node'

import ts from '@typescript/typescript6'
import assert from 'node:assert/strict'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { dirname, join, resolve } from 'node:path'
import { describe, test } from 'node:test'
import { TextDocument } from 'vscode-languageserver-textdocument'
import { DiagnosticSeverity } from 'vscode-languageserver/node'

import { hasErrors } from '../src/compiler/parser/sfc.ts'
import { checkApp } from '../src/framework/check-app.ts'
import { componentDiagnostics } from '../src/language-server/diagnostics.ts'
import { formActionEndpoints, formRouteOptions, nativeFormDiagnostics } from '../src/language-server/native-forms.ts'
import { nativeFormActions } from '../src/language-server/quick-fixes.ts'
import { languageProject } from './language-server-workspace.ts'

const filename = '/project/app/pages/feedback.meeko'

function component(script: string, template: string): string {
	return `<script lang="ts">\n${script}\n</script>\n\n<template>\n${template}\n</template>\n`
}

const csrf = `		<input
			type="hidden"
			name="_csrf"
			bind:value="form.csrfToken"
		/>`

/** A form that works without JavaScript, written by hand. */
const valid = `	<form
		method="post"
		action="/api/feedback"
		on:submit="form.submit"
	>
${csrf}
		<input
			model="form.fields.email"
			name="email"
		/>
	</form>`

const actionForm = `const form = useForm({ action: '/api/feedback', initial: { email: '', comment: '' } })`

/** Code and source text at the position of each diagnostic. */
function found(source: string): Array<[string, string]> {
	return nativeFormDiagnostics(source, filename).map((diagnostic) => [diagnostic.code, source.slice(diagnostic.location.offset, diagnostic.location.offset + 12)])
}

function codes(source: string): string[] {
	return nativeFormDiagnostics(source, filename).map((diagnostic) => diagnostic.code)
}

describe('MEEK146–MEEK150: native forms', () => {
	test('a form written by hand that posts its fields reports nothing', () => {
		assert.deepEqual(codes(component(actionForm, valid)), [])
	})

	test('MEEK146: a control bound to a field without its name, or with another one', () => {
		const source = component(actionForm, valid.replace('name="email"', 'name="mail"').replace('	</form>', '		<textarea model="form.fields.comment"></textarea>\n	</form>'))
		assert.deepEqual(found(source), [
			['MEEK146', '<input\n\t\t\tmo'],
			['MEEK146', '<textarea mo'],
		])
		const [first] = nativeFormDiagnostics(source, filename)
		assert.equal(first!.severity, 'warning')
		assert.match(first!.message, /`email` de `form`.*`mail`.*`\/api\/feedback`/)
	})

	test('MEEK146 follows useField and X.field, and is silent when a spread or bind:field gives the name', () => {
		const script = `${actionForm}\nconst email = useField(form, 'email')\nconst comment = form.field('comment')`
		const bound = valid.replace('model="form.fields.email"\n\t\t\tname="email"', 'model="email.value"')
		assert.deepEqual(codes(component(script, bound)), ['MEEK146'])
		assert.deepEqual(codes(component(script, valid.replace('name="email"', 'name="x"').replace('model="form.fields.email"', 'model="comment.value"'))), ['MEEK146'])
		// The attrs of the field give `id` and `name`; another spread or bind:name may give it too.
		for (const attributes of ['bind="email.attrs.value"', 'bind="form.field(\'email\').attrs.value"', 'bind="other"', 'bind:name="dynamic"', 'disabled', 'form="other"']) {
			assert.deepEqual(codes(component(script, bound.replace('model="email.value"', `model="email.value"\n\t\t\t${attributes}`))), [], attributes)
		}
		// A field component gets its name from bind:field.
		assert.deepEqual(codes(component(script, valid.replace(/<input\n\t\t\tmodel="form\.fields\.email"\n\t\t\tname="email"\n\t\t\/>/, '<Field bind:field="email" /><Field bind:field="form.field(\'comment\')" />'))), [])
	})

	test('MEEK146 binds a nested path to the field `address.city` and expects name="address.city"', () => {
		const script = `const form = useForm({ action: '/api/feedback', initial: { address: { city: '', zip: '' }, comment: '' } })\nconst city = useField(form, 'address.city')\nconst zip = form.field('address.zip')`
		const nested = valid.replace('model="form.fields.email"\n\t\t\tname="email"', 'model="city.value"\n\t\t\tname="address.city"')
		assert.deepEqual(codes(component(script, nested)), [])
		assert.deepEqual(codes(component(script, nested.replace('model="city.value"', 'model="form.field(\'address.city\').value"'))), [])
		assert.deepEqual(codes(component(script, nested.replace('model="city.value"', 'model="zip.value"').replace('name="address.city"', 'name="address.zip"'))), [])
		// The `name` of the leaf, or of the parent, is not the path of the field.
		for (const written of ['city', 'address', 'address.zip']) {
			const source = component(script, nested.replace('name="address.city"', `name="${written}"`))
			assert.deepEqual(found(source), [['MEEK146', '<input\n\t\t\tmo']], written)
			assert.match(nativeFormDiagnostics(source, filename)[0]!.message, new RegExp(`\`address\\.city\` de \`form\`.*\`${written.replace('.', '\\.')}\``), written)
		}
		assert.match(nativeFormDiagnostics(component(script, nested.replace('\n\t\t\tname="address.city"', '')), filename)[0]!.message, /`address\.city` de `form`, pero no tiene `name`/)
		// The attrs of a nested field carry its dotted path as the name.
		assert.deepEqual(codes(component(script, nested.replace('name="address.city"', 'bind="city.attrs.value"'))), [])
		assert.deepEqual(codes(component(script, nested.replace('name="address.city"', 'bind="form.field(\'address.city\').attrs.value"'))), [])
	})

	test('MEEK147: method and action of the <form>, unless formAttrs gives them', () => {
		assert.deepEqual(codes(component(actionForm, valid.replace('method="post"', 'method="get"'))), ['MEEK147'])
		assert.deepEqual(codes(component(actionForm, valid.replace('method="post"', 'method="POST"'))), [])
		assert.deepEqual(codes(component(actionForm, valid.replace('\t\tmethod="post"\n', ''))), ['MEEK147'])
		assert.deepEqual(codes(component(actionForm, valid.replace('\t\taction="/api/feedback"\n', ''))), ['MEEK147'])
		const different = component(actionForm, valid.replace('action="/api/feedback"', 'action="/api/other"'))
		assert.deepEqual(found(different), [['MEEK147', '<form\n\t\tmeth']])
		assert.match(nativeFormDiagnostics(different, filename)[0]!.message, /`\/api\/other`.*`form`.*`\/api\/feedback`/)
		const attrs = valid.replace('\t\tmethod="post"\n\t\taction="/api/feedback"\n', '\t\tbind="form.formAttrs.value"\n')
		assert.deepEqual(codes(component(actionForm, attrs)), [])
		// A dynamic action, or one of the form that is not a literal, cannot be compared.
		assert.deepEqual(codes(component(actionForm, valid.replace('action="/api/feedback"', 'bind:action="target"'))), [])
		assert.deepEqual(codes(component('const form = useForm({ action: `/api/posts/${id}`, initial: {} })', valid.replace('action="/api/feedback"', 'action="/api/posts/1"'))), [])
	})

	test('MEEK148: a <form> without the hidden _csrf field', () => {
		const source = component(actionForm, valid.replace(csrf, ''))
		assert.deepEqual(found(source), [['MEEK148', '<form\n\t\tmeth']])
		// A component, `<render>` or `html` inside the form may render it: nothing can be said.
		for (const content of ['<CsrfField />', '<render snippet="fields" />', '<div html="extra"></div>', '<input bind="hidden" />']) {
			assert.deepEqual(codes(component(actionForm, valid.replace(csrf, `\t\t${content}`))), [], content)
		}
		// Inside a <template> or the content of a component, the input is found.
		assert.deepEqual(codes(component(actionForm, valid.replace(csrf, `\t\t<template if:when="ready">${csrf}</template>`))), [])
		assert.deepEqual(codes(component(actionForm, valid.replace(csrf, `\t\t<Card>${csrf}</Card>`))), [])
	})

	test('MEEK149: a file input without multipart/form-data', () => {
		const files = valid.replace('	</form>', '		<input\n			type="file"\n			name="avatar"\n		/>\n	</form>')
		assert.deepEqual(found(component(actionForm, files)), [['MEEK149', '<input\n\t\t\tty']])
		assert.deepEqual(codes(component(actionForm, files.replace('method="post"', 'method="post"\n\t\tenctype="multipart/form-data"'))), [])
		assert.deepEqual(codes(component(actionForm, files.replace('\t\tmethod="post"\n\t\taction="/api/feedback"\n', '\t\tbind="form.formAttrs.value"\n'))), [])
		// The content of a component goes where it places it.
		assert.deepEqual(codes(component(actionForm, valid.replace('	</form>', '		<Panel><input type="file" /></Panel>\n	</form>'))), [])
	})

	test('MEEK150: a form with a schema, no novalidate and a control with a static native constraint, with or without action', () => {
		const schema = `const form = useForm({ schema: feedbackSchema, initial: { email: '' }, submit: save })`
		const plain = `	<form on:submit="form.submit">\n		<input\n			model="form.fields.email"\n			required\n		/>\n	</form>`
		const diagnostics = nativeFormDiagnostics(component(schema, plain), filename)
		assert.deepEqual(
			diagnostics.map((diagnostic) => [diagnostic.code, diagnostic.severity, diagnostic.location.line]),
			[['MEEK150', 'warning', 6]],
		)
		assert.match(diagnostics[0]!.message, /`form`.*`novalidate`.*`required`/)
		assert.equal(hasErrors(diagnostics), false)
		// Each static constraint counts, and the message names the first one.
		for (const constraint of ['pattern="[a-z]+"', 'min="1"', 'max="5"', 'minlength="3"', 'maxlength="40"', 'type="email"', 'type="url"', 'type="NUMBER"']) {
			const found = nativeFormDiagnostics(component(schema, plain.replace('required', constraint)), filename)
			assert.deepEqual(
				found.map((diagnostic) => diagnostic.code),
				['MEEK150'],
				constraint,
			)
			assert.ok(found[0]!.message.includes(constraint), constraint)
		}
		assert.deepEqual(codes(component(schema, plain.replace('<input', '<select').replace('/>', '></select>'))), ['MEEK150'])
		// No constrained control, only a dynamic one, or one that is not validated.
		for (const control of ['', 'bind:required="strict.value"', 'type="text"', 'required\n\t\t\tdisabled', 'required\n\t\t\tbind:disabled="busy.value"', 'type="hidden"\n\t\t\trequired', 'bind:type="kind.value"\n\t\t\trequired', 'bind="attrs"\n\t\t\trequired']) {
			assert.deepEqual(codes(component(schema, plain.replace('required', control))), [], control)
		}
		// A constraint inside a component goes where the component places it.
		assert.deepEqual(codes(component(schema, `	<form on:submit="form.submit">\n		<Field><input required /></Field>\n	</form>`)), [])
		assert.deepEqual(codes(component(schema, plain.replace('<form', '<form novalidate'))), [])
		assert.deepEqual(codes(component(schema, plain.replace('<form', '<form bind:novalidate="off.value"'))), [])
		assert.deepEqual(codes(component(schema.replace('schema: feedbackSchema', 'schema: undefined'), plain)), [])
		assert.deepEqual(codes(component(schema.replace('schema: feedbackSchema, ', ''), plain)), [])
		const withAction = `const form = useForm({ action: '/api/feedback', schema: v.object({}), initial: { email: '' } })`
		const constrained = valid.replace('name="email"', 'name="email"\n\t\t\ttype="email"')
		assert.deepEqual(codes(component(withAction, constrained)), ['MEEK150'])
		assert.deepEqual(codes(component(withAction, valid)), [])
		assert.deepEqual(codes(component(withAction, constrained.replace('\t\tmethod="post"\n\t\taction="/api/feedback"\n', '\t\tbind="form.formAttrs.value"\n'))), [])
	})

	test('a form without action gets none of MEEK146–MEEK149, and a <form> not tied to the form gets nothing', () => {
		const local = `const form = useForm({ initial: { email: '' }, submit: save })`
		assert.deepEqual(codes(component(local, `	<form on:submit="form.submit">\n		<input model="form.fields.email" />\n	</form>`)), [])
		for (const submit of ['other', 'handlers[0]', 'props.form.submit', '() => send()']) {
			assert.deepEqual(codes(component(actionForm, `	<form on:submit="${submit}">\n		<input model="form.fields.email" />\n	</form>`)), [], submit)
		}
		// A spread on the <form>, options that cannot be read, or a useForm that is not Meeko's.
		assert.deepEqual(codes(component(actionForm, `	<form bind="attrs" on:submit="form.submit"><input model="form.fields.email" /></form>`)), [])
		for (const script of ['const form = useForm(options)', 'const form = useForm({ ...options })', 'const form = useForm({ action: route, initial: {} })', `import { useForm } from 'other-forms'\n${actionForm}`, `function useForm(options: object) { return options as any }\n${actionForm}`]) {
			assert.deepEqual(codes(component(script, `	<form on:submit="form.submit">\n		<input model="form.fields.email" />\n	</form>`)), [], script)
		}
	})

	test('a <form> belongs to the form through an arrow or a function of the script that submits it', () => {
		const template = (submit: string) => `	<form on:submit="${submit}">\n		<input model="form.fields.email" />\n	</form>`
		const script = `${actionForm}\nasync function save(event: Event) {\n  await form.trySubmit(event)\n}\nconst send = () => save(new Event('submit'))`
		for (const submit of ['form.trySubmit', '(event) => form.submit(event)', 'save', 'send', '(event) => save(event)']) {
			assert.deepEqual(codes(component(script, template(submit))), ['MEEK146', 'MEEK147', 'MEEK148'], submit)
		}
	})
})

/** The fixes of the diagnostics of a source, as the editor offers them, and the text after each one. */
function fixes(source: string): Array<{ code: string; title: string; text: string }> {
	const document = TextDocument.create('file:///project/app/pages/feedback.meeko', 'meeko', 1, source)
	const diagnostics = nativeFormDiagnostics(source, filename).map((item): Diagnostic => ({
		range: { start: document.positionAt(item.location.offset), end: document.positionAt(item.location.offset + 1) },
		message: item.message,
		code: item.code,
		source: 'Meeko',
	}))
	return nativeFormActions(document, diagnostics).map((action) => ({
		code: String(action.diagnostics![0]!.code),
		title: action.title,
		text: TextDocument.applyEdits(document, Object.values(action.edit!.changes!)[0]!),
	}))
}

describe('quick fixes of native forms', () => {
	test('MEEK146 sets the name, or uses the attrs of the field variable', () => {
		const script = `${actionForm}\nconst email = useField(form, 'email')`
		const [rename, attrs] = fixes(component(script, valid.replace('name="email"', 'name="mail"')))
		assert.equal(rename!.title, 'Poner name="email"')
		assert.equal(rename!.text, component(script, valid))
		assert.equal(attrs!.title, 'Usar bind="email.attrs.value"')
		assert.equal(attrs!.text, component(script, valid.replace('name="email"', 'bind="email.attrs.value"')))
		// Without a name, it is added one per line; without a field variable there is only one fix.
		const missing = fixes(component(actionForm, valid.replace('\n\t\t\tname="email"', '')))
		assert.deepEqual(
			missing.map((fix) => fix.title),
			['Poner name="email"'],
		)
		assert.equal(missing[0]!.text, component(actionForm, valid))
		assert.equal(fixes(component(actionForm, valid.replace('<input\n\t\t\tmodel="form.fields.email"\n\t\t\tname="email"\n\t\t/>', '<input model="form.fields.email" />')))[0]!.text, component(actionForm, valid))
	})

	test('MEEK146 sets the dotted path of a nested field as the name', () => {
		const script = `const form = useForm({ action: '/api/feedback', initial: { address: { city: '' } } })\nconst city = useField(form, 'address.city')`
		const template = valid.replace('model="form.fields.email"\n\t\t\tname="email"', 'model="city.value"\n\t\t\tname="city"')
		const [rename, attrs] = fixes(component(script, template))
		assert.equal(rename!.title, 'Poner name="address.city"')
		assert.equal(rename!.text, component(script, template.replace('name="city"', 'name="address.city"')))
		assert.equal(attrs!.title, 'Usar bind="city.attrs.value"')
	})

	test('MEEK147 replaces method, action and enctype with formAttrs', () => {
		const [fix] = fixes(component(actionForm, valid.replace('method="post"', 'method="get"\n\t\tenctype="text/plain"')))
		assert.equal(fix!.title, 'Usar bind="form.formAttrs.value"')
		assert.equal(fix!.text, component(actionForm, valid.replace('\t\tmethod="post"\n\t\taction="/api/feedback"\n', '\t\tbind="form.formAttrs.value"\n')))
	})

	test('MEEK148 inserts the _csrf input as the first child, with the indentation of the template', () => {
		const [fix] = fixes(component(actionForm, valid.replace(`${csrf}\n`, '')))
		assert.equal(fix!.title, 'Añadir el campo oculto _csrf')
		assert.equal(fix!.text, component(actionForm, valid))
	})

	test('MEEK149 adds enctype and MEEK150 adds novalidate', () => {
		const files = valid.replace('	</form>', '		<input\n			type="file"\n			name="avatar"\n		/>\n	</form>')
		const [enctype] = fixes(component(actionForm, files))
		assert.equal(enctype!.title, 'Añadir enctype="multipart/form-data"')
		assert.equal(enctype!.text, component(actionForm, files.replace('on:submit="form.submit"', 'on:submit="form.submit"\n\t\tenctype="multipart/form-data"')))
		const schema = `const form = useForm({ schema: feedbackSchema, initial: { email: '' }, submit: save })`
		const [novalidate] = fixes(component(schema, '	<form on:submit="form.submit">\n		<input required />\n	</form>'))
		assert.equal(novalidate!.title, 'Añadir novalidate')
		assert.equal(novalidate!.text, component(schema, '	<form\n		on:submit="form.submit"\n		novalidate\n	>\n		<input required />\n	</form>'))
	})
})

describe('pathnames of form actions', () => {
	const api = [
		{ kind: 'api', file: 'a', pathname: '/api/posts/[id]', method: 'POST', clientKey: 'posts.byId' },
		{ kind: 'api', file: 'b', pathname: '/api/posts/new', method: 'POST', clientKey: 'posts.new' },
		{ kind: 'api', file: 'c', pathname: '/api/posts/[id]', method: 'GET', clientKey: 'posts.byId' },
		{ kind: 'api', file: 'd', pathname: '/api/files/[...path]', method: 'POST', clientKey: 'files' },
	] as const
	test('a dynamic segment matches a concrete value and a static segment wins', () => {
		const files = (action: string) => formActionEndpoints(api, action).map((endpoint) => endpoint.file)
		assert.deepEqual(files('/api/posts/42'), ['a'])
		assert.deepEqual(files('/api/posts/new?draft=1'), ['b'])
		assert.deepEqual(files('/api/files/a/b'), ['d'])
		assert.deepEqual(files('/api/files'), [])
		assert.deepEqual(files('/api/posts'), [])
	})

	test('the form option of a route is read statically', () => {
		const read = (text: string) => {
			const file = ts.createSourceFile('route.ts', `(${text})`, ts.ScriptTarget.Latest, true)
			return formRouteOptions((file.statements[0] as ts.ExpressionStatement).expression)
		}
		assert.deepEqual(read('true'), { files: false })
		assert.equal(read('false'), undefined)
		assert.deepEqual(read('{ files: true, echo: ["comment"], redirect: () => "/gracias" }'), { files: true, echo: ['comment'], redirect: true })
		assert.deepEqual(read('{ files: allow }'), { files: undefined })
		assert.deepEqual(read('options'), { files: undefined })
	})
})

const uploadPage = component(
	`const form = useForm({ action: '/api/posts/42', initial: { title: '' } })\nconst avatar = useForm({ action: '/api/avatar', initial: {} })`,
	`	<form
		bind="form.formAttrs.value"
		on:submit="form.submit"
	>
		<input
			type="hidden"
			name="_csrf"
			bind:value="form.csrfToken"
		/>
		<input
			type="file"
			name="cover"
		/>
	</form>
	<form
		bind="avatar.formAttrs.value"
		on:submit="avatar.submit"
	>
		<input
			type="hidden"
			name="_csrf"
			bind:value="avatar.csrfToken"
		/>
		<input
			type="file"
			name="image"
		/>
	</form>`,
)

const routes: Record<string, string> = {
	'server/api/posts/[id].post.ts': 'export default defineApiRoute({ params, body, response, form: { echo: ["title"] }, handler: () => ({}) })\n',
	'server/api/avatar.post.ts': 'export default defineApiRoute({ body, response, form: { files: true }, handler: () => ({}) })\n',
}

test('meeko check reports MEEK149 for a file input whose route does not declare files, and the warnings of the forms', { timeout: 120_000 }, async () => {
	await mkdir(resolve('.meeko'), { recursive: true })
	const root = await mkdtemp(resolve('.meeko/native-forms-check-'))
	const write = async (path: string, text: string): Promise<void> => {
		await mkdir(dirname(join(root, path)), { recursive: true })
		await writeFile(join(root, path), text)
	}
	try {
		for (const [path, text] of Object.entries(routes)) await write(path, text)
		await write('app/pages/upload.meeko', uploadPage)
		await write('app/pages/contact.meeko', component(`const form = useForm({ action: '/api/avatar', schema: contactSchema, initial: { name: '' } })`, '	<form on:submit="form.submit">\n		<input\n			model="form.fields.name"\n			maxlength="80"\n		/>\n	</form>'))
		const diagnostics = (await checkApp(root)).filter((diagnostic) => /^MEEK1(4[6-9]|50)$/.test(diagnostic.code))
		const page = (name: string) => join(root, 'app', 'pages', name)
		assert.deepEqual(
			diagnostics.map((diagnostic) => [diagnostic.code, diagnostic.severity, diagnostic.filename, diagnostic.location.line]).sort(),
			[
				['MEEK146', 'warning', page('contact.meeko'), 7],
				['MEEK147', 'warning', page('contact.meeko'), 6],
				['MEEK148', 'warning', page('contact.meeko'), 6],
				['MEEK149', 'warning', page('upload.meeko'), 16],
				['MEEK150', 'warning', page('contact.meeko'), 6],
			],
			JSON.stringify(diagnostics),
		)
		const [route] = diagnostics.filter((diagnostic) => diagnostic.code === 'MEEK149')
		assert.match(route!.message, /`\/api\/posts\/42`.*server\/api\/posts\/\[id\]\.post\.ts.*FILES_NOT_ALLOWED/)
		assert.equal(hasErrors(diagnostics), false)
	} finally {
		await rm(root, { recursive: true, force: true })
	}
})

test('the editor reports MEEK149 of the route and offers no fix for it', { timeout: 120_000 }, async () => {
	const workspace = await languageProject('lsp-native-forms-', { ...routes, 'app/pages/upload.meeko': uploadPage })
	try {
		const context = await workspace.open('app/pages/upload.meeko')
		const diagnostics = (await componentDiagnostics(workspace.project, context.document, workspace.file('app/pages/upload.meeko'), () => undefined)).filter((item) => /^MEEK1(4[6-9]|50)$/.test(String(item.code)))
		assert.deepEqual(
			diagnostics.map((item) => [item.code, item.severity, context.document.getText(item.range)]),
			[['MEEK149', DiagnosticSeverity.Warning, '<input']],
			JSON.stringify(diagnostics),
		)
		assert.deepEqual(nativeFormActions(context.document, diagnostics), [])
	} finally {
		await workspace.dispose()
	}
})
