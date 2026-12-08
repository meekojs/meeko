// In the browser: a read-only field does not look like an editable one (the panel background, the arrow, nothing under the
// pointer), and a disabled or editable field keeps its own look.
import assert from 'node:assert/strict'
import test from 'node:test'

import { launchBrowser } from './helpers/browser.mjs'
import { startForms } from './helpers/forms-app.mjs'

const page = `<script lang="ts">
import { signal } from '@meekojs/meeko'
const text = signal('Ana')
</script>
<template>
<main id="contenido">
<UIInput aria-label="Editable" model="text" />
<UIInput aria-label="Lectura" readonly model="text" />
<UIInput aria-label="Deshabilitado" disabled readonly model="text" />
<UITextarea aria-label="Nota" readonly model="text" />
<UISelect label="Plan" bind:options="['Personal']" />
</main>
</template>`

test('a read-only field takes the panel background, shows the arrow and stays the same under the pointer', { timeout: 180_000 }, async (context) => {
	const { origin } = await startForms(context, { port: 4737, page })
	const browser = await launchBrowser()
	context.after(() => browser.close())
	const tab = await browser.newPage()
	await tab.goto(origin, { waitUntil: 'networkidle' })
	await tab.waitForFunction(() => globalThis.performance.getEntriesByName('meeko-hydration').length > 0)
	const look = (locator) => locator.evaluate((element) => ({ background: globalThis.getComputedStyle(element).backgroundColor, cursor: globalThis.getComputedStyle(element).cursor }))
	const panel = await tab.evaluate(() => {
		const probe = globalThis.document.createElement('div')
		probe.style.backgroundColor = 'var(--ui-panel)'
		globalThis.document.body.append(probe)
		const color = globalThis.getComputedStyle(probe).backgroundColor
		probe.remove()
		return color
	})
	const editable = await look(tab.getByLabel('Editable'))
	const readonly = tab.getByLabel('Lectura')
	assert.deepEqual(await look(readonly), { background: panel, cursor: 'default' })
	assert.notEqual(editable.background, panel, 'it differs from the editable field')
	await readonly.hover()
	assert.equal((await look(readonly)).background, panel, 'the pointer changes nothing')
	assert.deepEqual(await look(tab.getByLabel('Nota')), { background: panel, cursor: 'default' }, 'the textarea too')
	const disabled = await look(tab.getByLabel('Deshabilitado'))
	assert.equal(disabled.cursor, 'not-allowed')
	assert.equal(disabled.background, editable.background, 'disabled keeps the look of a field')
	assert.equal((await look(tab.getByRole('combobox', { name: 'Plan' }))).background, editable.background, 'the trigger of a select is no read-only field')
})
