import assert from 'node:assert/strict'
import test from 'node:test'

import { attribute, renderGroup, tag, tags } from './helpers/group-render.mjs'

const accounts = [
	{ value: 'acme', label: 'Acme', description: 'Plan Pro' },
	{ value: 'globex', label: 'Globex', description: 'Plan Free' },
	{ value: 'initech', label: 'Initech', disabled: true },
]
const data = (value) => `bind:items='${JSON.stringify(value)}'`
const page = (context, attributes = '', script = '') => renderGroup(context, ['AccountSwitcher'], `<UIAccountSwitcher ${attributes} />`, { script })
/** The text of the markup, as a reader would join it. */
const text = (html) =>
	html
		.replace(/<[^>]+>/g, ' ')
		.replace(/\s+/g, ' ')
		.trim()

test('UIAccountSwitcher: the row says which account is in use and opens the panel, which marks that account', async (context) => {
	const html = await page(context, `bind:current="${'accounts[0]'}" ${data(accounts)}`, `const accounts = ${JSON.stringify(accounts)}`)
	const trigger = tag(html, /^<button[^>]*data-account-switcher-trigger/)
	assert.equal(attribute(trigger, 'aria-label'), 'Acme. Cambiar de cuenta')
	assert.equal(attribute(trigger, 'aria-haspopup'), 'dialog')
	assert.ok(attribute(trigger, 'popovertarget'), 'the panel opens without JavaScript')
	assert.equal(attribute(tag(html, /^<ul/), 'aria-label'), 'Cambiar de cuenta')
	const options = tags(html, /^<button[^>]*data-account-option/)
	assert.deepEqual(
		options.map((option) => attribute(option, 'aria-current')),
		['true', undefined, undefined],
	)
	assert.ok(options[2].includes(' disabled'), 'an account that cannot be chosen is disabled')
	assert.match(text(html), /Acme Plan Pro .*Acme Plan Pro Cuenta actual .*Globex Plan Free .*Initech/, 'the row and then the list, with the mark of the account in use as text')
})

for (const [name, attributes, pattern] of [
	['loading, without accounts', 'loading', /role="status"[^>]*>[\s\S]*Cargando/],
	['failing, with a button to try again', 'error', /role="alert"[^>]*>[\s\S]*No se pudieron cargar las cuentas\.[\s\S]*Reintentar/],
	['failing with its own text', `error="Sin conexión"`, /role="alert"[^>]*>[\s\S]*Sin conexión/],
	['empty', '', /No hay cuentas\./],
	['empty with a text of its own', 'emptyText="Aún no tienes cuentas"', /Aún no tienes cuentas/],
]) {
	test(`UIAccountSwitcher: ${name}`, async (context) => {
		const html = await page(context, attributes)
		assert.match(html, pattern)
		assert.equal(tags(html, /^<ul/).length, 0, 'no list without accounts')
	})
}

test('UIAccountSwitcher: with accounts, loading keeps the list and marks it busy', async (context) => {
	const html = await page(context, `loading ${data(accounts)}`)
	assert.equal(attribute(tag(html, /^<ul/), 'aria-busy'), 'true')
	assert.doesNotMatch(html, /role="status"/)
})

for (const [name, attributes, search] of [
	['below the limit, without a search field', data(accounts), false],
	['at the limit given by searchFrom, with one', `searchFrom="3" ${data(accounts)}`, true],
	['always with searchFrom 0', `searchFrom="0" ${data(accounts)}`, true],
	['at 8 accounts by default', data(Array.from({ length: 8 }, (_, index) => ({ value: String(index), label: `Cuenta ${index}` }))), true],
]) {
	test(`UIAccountSwitcher: ${name}`, async (context) => {
		const html = await page(context, attributes)
		assert.equal(tags(html, /^<input/).length, search ? 1 : 0)
		if (search) assert.equal(attribute(tag(html, /^<input/), 'aria-label'), 'Buscar una cuenta')
	})
}

test('UIAccountSwitcher: createLabel adds the last action, and without current the row asks to choose one', async (context) => {
	const html = await page(context, `createLabel="Crear espacio" ${data(accounts)}`)
	assert.match(html, /<button[^>]*>[\s\S]*Crear espacio\s*<\/button>/)
	assert.equal(attribute(tag(html, /^<button[^>]*data-account-switcher-trigger/), 'aria-label'), 'Elegir una cuenta. Cambiar de cuenta')
	assert.doesNotMatch(await page(context, data(accounts)), /Crear espacio/)
})

test('UIAccountSwitcher: its texts follow the locale of the document and the label of the panel can be changed', async (context) => {
	const html = await renderGroup(context, ['AccountSwitcher'], '<UIAccountSwitcher />', { locale: 'en' })
	assert.match(html, /No accounts\./)
	assert.equal(attribute(tag(html, /^<button[^>]*data-account-switcher-trigger/), 'aria-label'), 'Choose an account. Switch account')
	const own = await page(context, 'label="Cambiar de restaurante"')
	assert.equal(attribute(tag(own, /^<button[^>]*data-account-switcher-trigger/), 'aria-label'), 'Elegir una cuenta. Cambiar de restaurante')
})
