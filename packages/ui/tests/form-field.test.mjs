// `bind:field` in the form components: the field of useForm (`form.field('x')`) gives the control its value, its id,
// its name, aria-invalid and aria-describedby, and <UIField> its id and its message. The form here is a real useForm
// whose errors and values come from the flash of a native submission, as the server publishes it while it renders.
// The browser part (typing writes the field's signal) is the `model` of the native control, the same as without UI.
import assert from 'node:assert/strict'
import { mkdir, mkdtemp, rm, symlink, unlink, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import test from 'node:test'
import { fileURLToPath, pathToFileURL } from 'node:url'

import { formFlashKey } from '../../meeko/dist/app/runtime/form-flash.js'
import { compile } from '../../meeko/dist/compiler.js'
import { checkApp } from '../../meeko/dist/framework/check-app.js'
import { prepareFrameworkTypes } from '../../meeko/dist/framework/check-project.js'
import { createRoot, provide } from '../../meeko/dist/index.js'
import { readComponent, relink } from './helpers/ui-source.mjs'

const components = ['Field', 'Input', 'Textarea', 'Checkbox', 'Switch', 'RadioGroup', 'SegmentedControl', 'Slider', 'InputOTP', 'Alert', 'FormErrors']

const script = `
import { signal } from "@meekojs/meeko"
import { useForm } from "@meekojs/meeko/framework"
const form = useForm({
	action: '/api/profile',
	initial: { email: '', bio: '', terms: false as boolean | undefined, news: false, plan: 'free', period: '7', volume: 5, code: '' },
	submit: () => undefined,
})
const explicit = signal('')
`

/** The flash of a native submission of `/api/profile` that failed with these issues and echoed these values. */
const flash = {
	action: '/api/profile',
	ok: false,
	code: 'INVALID_BODY',
	status: 400,
	issues: ['email', 'bio', 'terms', 'news', 'plan', 'period', 'volume', 'code'].map((path) => ({ path, message: `Revisa ${path}.` })),
	values: { email: 'ana@example.com', bio: 'Hola', terms: true, news: true, plan: 'pro', period: '30', volume: 8, code: '123456' },
}

/** Compiles the real components and a page that uses them, and renders it in SSR with the flash of a native form. */
async function render(context, template) {
	const parent = fileURLToPath(new URL('../.meeko/', import.meta.url))
	await mkdir(parent, { recursive: true })
	const directory = await mkdtemp(parent + 'form-field-')
	context.after(() => rm(directory, { recursive: true, force: true }))
	const runtime = (path) => JSON.stringify(new URL(`../../meeko/dist/${path}`, import.meta.url).href)
	const write = async (file, source) => {
		const code = compile(source, `${directory}/${file}.meeko`)
			.code.replaceAll('from "@meekojs/meeko/internal"', `from ${runtime('internal.js')}`)
			.replaceAll('from "@meekojs/meeko/framework"', `from ${runtime('app/composables/useForm.js')}`)
			.replaceAll('from "@meekojs/meeko"', `from ${runtime('index.js')}`)
			.replace(/from ["'](\.[^"']*)["']/g, (_, specifier) => relink(specifier, file))
		await writeFile(`${directory}/${file}.ts`, code)
	}
	await write('Icon', await readComponent('Icon'))
	for (const name of components) await write(name, await readComponent(name))
	const imports = components.map((name) => `import * as UI${name} from "./${name}.meeko"`).join('; ')
	await write('Page', `<script lang="ts">${imports};${script}</script><template>${template}</template>`)
	const page = await import(pathToFileURL(`${directory}/Page.ts`).href)
	const html = createRoot(() => {
		provide(formFlashKey, { flash, csrfToken: undefined })
		return page.renderToString({})
	})
	return html.replace(/<!--.*?-->/g, '').replace(/ data-meeko="\d+"/g, '')
}

const tags = (html, pattern) => [...html.matchAll(/<[a-z][^>]*>/g)].map(([value]) => value).filter((value) => pattern.test(value))
const tag = (html, pattern) => {
	const found = tags(html, pattern)[0]
	assert.ok(found, `no tag matches ${pattern} in ${html}`)
	return found
}
const attribute = (markup, name) => new RegExp(`\\s${name}="([^"]*)"`).exec(markup)?.[1]
const section = (html, id) => {
	const found = new RegExp(`<section id="${id}">([\\s\\S]*?)</section>`).exec(html)?.[1]
	assert.ok(found !== undefined, `no section ${id}`)
	return found
}

test('SSR: <UIField> and <UIInput> with bind:field take the id, the name, the value and the message of useForm', async (context) => {
	const html = await render(context, `<section id="field"><UIField bind:field="form.field('email')" label="Correo" hint="Lo usamos para entrar."><snippet name="default" params="id, describedBy"><UIInput type="email" bind:field="form.field('email')" bind:describedBy="describedBy" /></snippet></UIField></section>` + `<section id="alone"><UIInput bind:field="form.field('email')" /></section>` + `<section id="explicit"><UIInput id="own" name="own-name" describedBy="own-help" model="explicit" bind:field="form.field('email')" /></section>`)
	const field = section(html, 'field')
	const input = tag(field, /<input/)
	const id = attribute(input, 'id')
	assert.match(id, /-email$/, "the id of form.field('email')")
	assert.equal(attribute(tag(field, /<label/), 'for'), id, 'the label names the control')
	assert.equal(attribute(input, 'name'), 'email')
	assert.equal(attribute(input, 'value'), 'ana@example.com', "the field's signal, not the model")
	assert.equal(attribute(input, 'aria-invalid'), 'true')
	// The snippet's describedBy (the error and the hint) wins over the field's, which only names the error.
	assert.equal(attribute(input, 'aria-describedby'), `${id}-error ${id}-hint`)
	assert.match(field, new RegExp(`<p[^>]*role="alert"[^>]*id="${id}-error"[^>]*>\\s*Revisa email\\.\\s*</p>|<p[^>]*id="${id}-error"[^>]*role="alert"[^>]*>\\s*Revisa email\\.\\s*</p>`))
	assert.match(field, new RegExp(`<p[^>]*id="${id}-hint"[^>]*>\\s*Lo usamos para entrar\\.\\s*</p>`))

	const alone = tag(section(html, 'alone'), /<input/)
	assert.equal(attribute(alone, 'id'), id, 'the same field, the same id')
	assert.equal(attribute(alone, 'aria-describedby'), `${id}-error`, "without UIField, the field's describedBy")

	// The props win over the field: id, name and describedBy; the field's signal still replaces the model.
	const explicit = tag(section(html, 'explicit'), /<input/)
	assert.equal(attribute(explicit, 'id'), 'own')
	assert.equal(attribute(explicit, 'name'), 'own-name')
	assert.equal(attribute(explicit, 'aria-describedby'), 'own-help')
	assert.equal(attribute(explicit, 'aria-invalid'), 'true')
	assert.equal(attribute(explicit, 'value'), 'ana@example.com')
})

test('SSR: after a native submission <UIFormErrors> links each message to the id of its control', async (context) => {
	const html = await render(context, `<section id="summary"><UIFormErrors bind:form="form" bind:labels="{ email: 'Correo' }" /></section><section id="field"><UIInput bind:field="form.field('email')" /></section>`)
	const links = [...section(html, 'summary').matchAll(/<a[^>]*href="#([^"]*)"[^>]*>\s*([^<]*?)\s*<\/a>/g)].map(([, id, text]) => ({ id, text }))
	assert.equal(links.length, flash.issues.length)
	assert.deepEqual(links[0], { id: attribute(tag(section(html, 'field'), /<input/), 'id'), text: 'Correo: Revisa email.' })
	assert.equal(links[1].text, 'Revisa bio.', 'without a label, only the message')
})

test('SSR: <UIField> with `id` and `error` keeps them over the field', async (context) => {
	const html = await render(context, `<section id="field"><UIField id="mine" error="Mío." bind:field="form.field('email')" label="Correo" /></section>`)
	const field = section(html, 'field')
	assert.equal(attribute(tag(field, /<label/), 'for'), 'mine')
	assert.match(field, /<p[^>]*id="mine-error"[^>]*>\s*Mío\.\s*<\/p>/)
	assert.doesNotMatch(field, /Revisa email/)
})

test('SSR: <UIInputOTP> takes its value, id, name and error from the field, inside <UIField>', async (context) => {
	const html = await render(context, `<section id="field"><UIField bind:field="form.field('code')" label="Código"><snippet name="default" params="id, describedBy"><UIInputOTP bind:field="form.field('code')" /></snippet></UIField></section>` + `<section id="explicit"><UIInputOTP id="own" name="own-name" describedBy="own-help" model:value="explicit" bind:field="form.field('code')" /></section>`)
	const field = section(html, 'field')
	const input = tag(field, /<input/)
	const id = attribute(input, 'id')
	assert.match(id, /-code$/, "the id of form.field('code')")
	assert.equal(attribute(tag(field, /<label/), 'for'), id, 'the label names the real input')
	assert.equal(attribute(input, 'name'), 'code', 'the input is what the native form submits')
	assert.equal(attribute(input, 'value'), '123456', "the field's signal, not the model")
	assert.equal(attribute(input, 'aria-invalid'), 'true')
	assert.equal(attribute(input, 'aria-describedby'), `${id}-error`)
	assert.match(field, /<span[^>]*data-otp-slot[^>]*class="[^"]*\bborder-ui-invalid\b/, 'the boxes show the error too')
	assert.match(field, new RegExp(`<p[^>]*id="${id}-error"[^>]*>\\s*Revisa code\\.\\s*</p>`))
	const explicit = tag(section(html, 'explicit'), /<input/)
	assert.equal(attribute(explicit, 'id'), 'own')
	assert.equal(attribute(explicit, 'name'), 'own-name')
	assert.equal(attribute(explicit, 'aria-describedby'), 'own-help')
	assert.equal(attribute(explicit, 'value'), '123456')
})

test('SSR: the textarea, the checkbox, the switch and the slider take their value and their attributes from the field', async (context) => {
	const html = await render(context, `<section id="bio"><UITextarea bind:field="form.field('bio')" /></section>` + `<section id="terms"><UICheckbox label="Acepto" bind:field="form.field('terms')" /></section>` + `<section id="news"><UISwitch label="Novedades" bind:field="form.field('news')" /></section>` + `<section id="volume"><UISlider label="Volumen" bind:field="form.field('volume')" /></section>`)
	const bio = section(html, 'bio')
	const textarea = tag(bio, /<textarea/)
	assert.match(attribute(textarea, 'id'), /-bio$/)
	assert.equal(attribute(textarea, 'name'), 'bio')
	assert.equal(attribute(textarea, 'aria-invalid'), 'true')
	assert.equal(attribute(textarea, 'aria-describedby'), `${attribute(textarea, 'id')}-error`)
	assert.match(bio, />Hola<\/textarea>/)

	for (const name of ['terms', 'news']) {
		const input = tag(section(html, name), /type="checkbox"/)
		assert.match(attribute(input, 'id'), new RegExp(`-${name}$`))
		assert.equal(attribute(input, 'name'), name)
		assert.match(input, /\schecked(?:=""|[\s>/])/, `${name}: the field's true`)
		assert.equal(attribute(input, 'aria-invalid'), 'true')
		assert.equal(attribute(input, 'aria-describedby'), `${attribute(input, 'id')}-error`)
	}

	const range = tag(section(html, 'volume'), /type="range"/)
	assert.match(attribute(range, 'id'), /-volume$/)
	assert.equal(attribute(range, 'name'), 'volume')
	assert.equal(attribute(range, 'value'), '8')
	assert.equal(attribute(range, 'aria-invalid'), 'true')
	assert.match(attribute(range, 'style'), /--slider-fill: 8%/, "the fill follows the field's value")
})

test('SSR: the radio groups take the name, the value and the error of the field; `name` wins', async (context) => {
	const html = await render(context, `<section id="plan"><UIRadioGroup legend="Plan" bind:field="form.field('plan')" bind:options="[{ value: 'free', label: 'Gratis' }, { value: 'pro', label: 'Pro' }]" /></section>` + `<section id="period"><UISegmentedControl legend="Periodo" bind:field="form.field('period')" bind:options="[{ value: '7', label: '7 días' }, { value: '30', label: '30 días' }]" /></section>` + `<section id="named"><UIRadioGroup legend="Plan" name="own" bind:field="form.field('plan')" bind:options="[{ value: 'free', label: 'Gratis' }]" /></section>`)
	for (const [name, chosen] of [
		['plan', 'pro'],
		['period', '30'],
	]) {
		const group = section(html, name)
		const radios = tags(group, /type="radio"/)
		assert.equal(radios.length, 2)
		for (const radio of radios) {
			assert.equal(attribute(radio, 'name'), name)
			assert.equal(attribute(radio, 'aria-invalid'), 'true')
		}
		assert.deepEqual(
			radios.filter((radio) => /\schecked(?:=""|[\s>/])/.test(radio)).map((radio) => attribute(radio, 'value')),
			[chosen],
		)
		assert.match(attribute(tag(group, /<fieldset/), 'aria-describedby'), new RegExp(`-${name}-error$`))
	}
	assert.equal(attribute(tag(section(html, 'named'), /type="radio"/), 'name'), 'own')
})

test('SSR: without `field`, the controls keep their model and attributes as before', async (context) => {
	const html = await render(context, `<section id="plain"><UIInput id="q" name="q" model="explicit" /><UICheckbox label="Sí" name="yes" /><UIRadioGroup legend="Plan" bind:options="[{ value: 'free', label: 'Gratis' }]" /></section>`)
	const plain = section(html, 'plain')
	const input = tag(plain, /<input(?![^>]*type="(?:checkbox|radio)")/)
	assert.equal(attribute(input, 'id'), 'q')
	assert.equal(attribute(input, 'name'), 'q')
	assert.equal(attribute(input, 'value'), '')
	assert.equal(attribute(input, 'aria-invalid'), undefined)
	assert.equal(attribute(input, 'aria-describedby'), undefined)
	const checkbox = tag(plain, /type="checkbox"/)
	assert.equal(attribute(checkbox, 'id'), undefined)
	assert.equal(attribute(checkbox, 'name'), 'yes')
	assert.doesNotMatch(checkbox, /\schecked(?:=""|[\s>/])/)
	const radio = tag(plain, /type="radio"/)
	assert.ok(attribute(radio, 'name'), 'a generated name')
	assert.equal(attribute(radio, 'aria-invalid'), undefined)
	assert.equal(attribute(tag(plain, /<fieldset/), 'aria-describedby'), undefined)
})

/** An application with `@meekojs/ui` and these files, as a consumer that installed the package. */
async function createApp(context, pages) {
	const packageRoot = fileURLToPath(new URL('..', import.meta.url))
	const parent = join(packageRoot, '.meeko')
	await mkdir(parent, { recursive: true })
	const root = await mkdtemp(join(parent, 'form-field-app-'))
	const link = join(root, 'node_modules', '@meekojs', 'ui')
	// The link goes first, so removing the application never walks into the package.
	context.after(async () => {
		await unlink(link).catch(() => undefined)
		await rm(root, { recursive: true, force: true })
	})
	const files = {
		'package.json': JSON.stringify({ name: 'form-field-app', private: true, type: 'module' }),
		'meeko.config.ts': "import { defineMeekoConfig } from '@meekojs/meeko/framework'\nexport default defineMeekoConfig({ modules: ['@meekojs/ui'] })\n",
		'app/app.meeko': '<template><MeekoOutlet /></template>\n',
		...pages,
	}
	for (const [file, source] of Object.entries(files)) {
		await mkdir(dirname(join(root, file)), { recursive: true })
		await writeFile(join(root, file), source)
	}
	await mkdir(join(root, 'node_modules', '@meekojs'), { recursive: true })
	await symlink(packageRoot, link, 'junction')
	return root
}

const formScript = `<script lang="ts">
	const form = useForm({
		initial: { email: '', bio: '', terms: undefined as boolean | undefined, news: false, plan: 'free' as 'free' | 'pro', period: '7', volume: 5, code: '', age: null as number | null, quantity: '' },
		submit: (values) => values,
	})
	const count = signal<number | null>(null)
	const countText = signal('')
</script>
`

test('meeko check: every form component takes `form.field` of its type (`<UINumberInput>` by its `modelAs`), <UIField> needs `id` or `field`, and <UIAutoField> a `field` and a known `control`', { timeout: 180_000 }, async (context) => {
	const valid = [
		`<UIField bind:field="form.field('email')" label="Correo"><snippet name="default" params="id, describedBy"><UIInput type="email" bind:field="form.field('email')" bind:describedBy="describedBy" /></snippet></UIField>`,
		`<UITextarea bind:field="form.field('bio')" />`,
		`<UICheckbox label="Acepto" bind:field="form.field('terms')" />`,
		`<UISwitch label="Novedades" bind:field="form.field('news')" />`,
		`<UIRadioGroup legend="Plan" bind:field="form.field('plan')" bind:options="[{ value: 'free', label: 'Gratis' }]" />`,
		`<UISegmentedControl legend="Periodo" bind:field="form.field('period')" bind:options="[{ value: '7', label: '7 días' }]" />`,
		`<UISlider label="Volumen" bind:field="form.field('volume')" />`,
		`<UIInputOTP bind:field="form.field('code')" />`,
		`<UINumberInput bind:field="form.field('age')" />`,
		`<UINumberInput modelAs="string" bind:field="form.field('quantity')" />`,
		`<UINumberInput model="count" />`,
		`<UINumberInput modelAs="string" model="countText" />`,
		`<UIAutoField bind:field="form.field('email')" label="Correo" type="email" />`,
		`<UIFormErrors bind:form="form" bind:labels="{ email: 'Correo' }" />`,
		`<UIAutoField bind:field="form.field('plan')" label="Plan" control="select" bind:options="['free', 'pro']" />`,
	]
	const invalid = [`<UIInput bind:field="form.field('volume')" />`, `<UIField label="Sin control" />`, `<UICheckbox label="Acepto" bind:field="form.field('email')" />`, `<UIInputOTP bind:field="form.field('volume')" />`, `<UINumberInput modelAs="string" bind:field="form.field('age')" />`, `<UINumberInput bind:field="form.field('quantity')" />`, `<UINumberInput modelAs="string" model="count" />`, `<UINumberInput model="countText" />`, `<UIAutoField label="Sin campo" />`, `<UIAutoField bind:field="form.field('email')" label="Correo" control="slider" />`]
	const root = await createApp(context, {
		'app/pages/index.meeko': `${formScript}<template>\n${valid.map((line) => `\t${line}`).join('\n')}\n</template>\n`,
		'app/pages/invalid.meeko': `${formScript}<template>\n${invalid.map((line) => `\t${line}`).join('\n')}\n</template>\n`,
	})
	await prepareFrameworkTypes(root)
	const diagnostics = (await checkApp(root)).filter((item) => item.severity !== 'warning')
	const describe = (items) => JSON.stringify(items.map((item) => `${item.filename.replaceAll('\\', '/').split('/app/')[1]}:${item.location.line}: ${item.code} ${item.message.slice(0, 160)}`))
	const inPage = (item, page) => item.filename.replaceAll('\\', '/').endsWith(`/pages/${page}.meeko`)
	assert.deepEqual(
		diagnostics.filter((item) => !inPage(item, 'invalid')),
		[],
		describe(diagnostics),
	)
	// Every invalid line has its own error: the template starts on the line after the script and its <template>.
	const offset = formScript.split('\n').length + 1
	const lines = new Set(diagnostics.filter((item) => inPage(item, 'invalid')).map((item) => item.location.line))
	invalid.forEach((source, index) => assert.ok(lines.has(index + offset), `${source} must be a type error: ${describe(diagnostics)}`))
})
