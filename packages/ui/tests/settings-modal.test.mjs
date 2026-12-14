import assert from 'node:assert/strict'
import test from 'node:test'

import { attribute, renderGroup, tag, tags, wrapperOf } from './helpers/group-render.mjs'

const groups = [
	{
		title: 'Tu cuenta',
		sections: [
			{ value: 'account', label: 'Cuenta', description: 'Tu nombre y cómo entras.', icon: 'person' },
			{ value: 'security', label: 'Seguridad' },
		],
	},
	{ sections: [{ value: 'billing', label: 'Facturación' }] },
]
const script = `const groups = ${JSON.stringify(groups)}; const open = signal(true); const closed = signal(false); const section = signal(undefined); const billing = signal('billing'); const gone = signal('gone')`
const contents = '<snippet name="section-account"><p>Contenido de la cuenta</p></snippet><snippet name="section" params="section"><p>Contenido común de {section.label}</p></snippet>'
const page = (context, attributes = 'model="open"', options = {}) => renderGroup(context, ['SettingsModal'], `<UISettingsModal title="Configuración" bind:groups="groups" ${attributes}>${contents}</UISettingsModal>`, { script, ...options })
const currentButton = (html) => tags(html, /^<button[^>]* aria-current="page"/)

test('UISettingsModal: the sections go in a named navigation, in lists named by the title of their group', async (context) => {
	const html = await page(context)
	assert.equal(attribute(tag(html, /^<nav/), 'aria-label'), 'Secciones de la configuración')
	const [named, plain] = tags(html, /^<ul/)
	assert.equal(attribute(named, 'aria-labelledby'), attribute(wrapperOf(html, 'Tu cuenta'), 'id'))
	assert.equal(attribute(plain, 'aria-labelledby'), undefined, 'a group without title has no name')
	assert.equal(attribute(tag(html, /^<section/), 'aria-labelledby'), attribute(tag(html, /^<h3/), 'id'))
})

for (const [name, attributes, label, content] of [
	['without a section, the first one, in its own snippet', 'model="open" model:section="section"', 'Cuenta', 'Contenido de la cuenta'],
	['the section of the model, in the common snippet', 'model="open" model:section="billing"', 'Facturación', 'Contenido común de Facturación'],
	['a section that is not in the groups falls back to the first one', 'model="open" model:section="gone"', 'Cuenta', 'Contenido de la cuenta'],
]) {
	test(`UISettingsModal: ${name}`, async (context) => {
		const html = await page(context, attributes)
		assert.match(html, new RegExp(`<h3[^>]*>${label}</h3>`))
		assert.ok(html.includes(content))
		assert.equal(html.match(/Contenido/g).length, 1, 'only the chosen section is mounted')
		assert.equal(currentButton(html).length, 1)
		assert.match(html.slice(html.indexOf(currentButton(html)[0])), new RegExp(`^<button[\\s\\S]*?<span[^>]*>${label}</span>`))
	})
}

test('UISettingsModal: closed, it does not mount any section', async (context) => {
	const html = await page(context, 'model="closed"')
	assert.ok(html.includes('Seguridad'), 'the navigation is there')
	assert.doesNotMatch(html, /Contenido/)
})

test('UISettingsModal: ui and the defaults reach the slots of the dialog and its own', async (context) => {
	const html = await page(context, `model="open" class="own-dialog" bind:ui="{ body: 'own-body', nav: 'own-nav' }"`, { defaults: { settingsModal: { ui: { panel: 'own-panel' } } } })
	for (const [element, name] of [
		['dialog', 'own-dialog'],
		['div', 'own-body'],
		['nav', 'own-nav'],
		['section', 'own-panel'],
	])
		assert.equal(tags(html, new RegExp(`^<${element}[^>]*\\b${name}\\b`)).length, 1, name)
	assert.match(attribute(tag(html, /^<dialog/), 'class'), /--ui-settings-modal-width/)
	assert.doesNotMatch(attribute(tag(html, /^<dialog/), 'class'), /--ui-modal-width/, 'its width replaces the one of the modal')
})

test('UISettingsModal: the name of the navigation follows the locale and can be changed', async (context) => {
	assert.equal(attribute(tag(await page(context, undefined, { locale: 'en' }), /^<nav/), 'aria-label'), 'Settings sections')
	assert.equal(attribute(tag(await page(context, 'model="open" navLabel="Ajustes"'), /^<nav/), 'aria-label'), 'Ajustes')
})
