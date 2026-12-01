import assert from 'node:assert/strict'
import test from 'node:test'
import { chromium } from 'playwright-core'

import { startForms } from './helpers/forms-app.mjs'

/** The host of the toasts in <UIApp>; each toast is a child of it. */
const toasts = '[popover="manual"][aria-live="polite"] > div'

/**
 * A page where a card with its own surface calls `useToast()` and `useModal().confirm()`: UIApp paints both, so
 * only `surface` carries the context of the caller, and `color="auto"` is the one of the application.
 */
const page = `<script lang="ts">
import { useModal, useToast } from '@meekojs/ui/runtime'
const toast = useToast()
const modal = useModal()
</script>
<template>
<main id="contenido" style="padding:var(--ui-space-4);display:grid;gap:var(--ui-space-4)">
<UICard surface="#0f766e" title="Plan">
<UIButton id="surface-toast" on:click="() => toast.add({ text: 'Plan activado', surface: '#7c3aed', duration: 0 })">Aviso con superficie</UIButton>
<UIButton id="auto-toast" on:click="() => toast.add({ text: 'Plan automático', variant: 'solid', color: 'auto', duration: 0 })">Aviso auto</UIButton>
<UIButton id="plain-toast" on:click="() => toast.add({ text: 'Plan neutro', duration: 0 })">Aviso neutro</UIButton>
<UIButton id="surface-confirm" on:click="() => modal.confirm({ title: '¿Activar el plan?', description: 'Se cobra hoy.', surface: '#7c3aed' })">Confirmar con superficie</UIButton>
<UIButton id="plain-confirm" on:click="() => modal.confirm({ title: '¿Seguir?' })">Confirmar neutro</UIButton>
</UICard>
</main>
</template>`

/** Runs in the page: the background of the element as RGB, its custom source, and the contrast of its text on it. */
function measure(selector) {
	const canvas = globalThis.document.createElement('canvas')
	canvas.width = 1
	canvas.height = 1
	const context = canvas.getContext('2d', { willReadFrequently: true })
	const resolve = (color, backdrop) => {
		context.fillStyle = `rgb(${backdrop.join(' ')})`
		context.fillRect(0, 0, 1, 1)
		context.fillStyle = color
		context.fillRect(0, 0, 1, 1)
		const [red, green, blue] = context.getImageData(0, 0, 1, 1).data
		return [red, green, blue]
	}
	const luminance = (rgb) => {
		const [r, g, b] = rgb.map((channel) => {
			const value = channel / 255
			return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4
		})
		return 0.2126 * r + 0.7152 * g + 0.0722 * b
	}
	const root = globalThis.document.querySelector(selector)
	const style = globalThis.getComputedStyle(root)
	const own = resolve(style.backgroundColor, [255, 255, 255])
	const [lighter, darker] = [luminance(resolve(style.color, own)), luminance(own)].sort((a, b) => b - a)
	return { background: own.join(','), source: root.style.getPropertyValue('--ui-surface-source'), contrast: (lighter + 0.05) / (darker + 0.05) }
}

test('a toast and a confirmation take the surface they are given, not the one they are called from', { timeout: 120_000 }, async (context) => {
	const { origin } = await startForms(context, { port: 4569, page })
	const browser = await chromium.launch({ ...(process.env.MEEKO_CHROME_PATH ? { executablePath: process.env.MEEKO_CHROME_PATH } : { channel: 'chrome' }), headless: true })
	context.after(() => browser.close())
	const tab = await browser.newPage()
	const errors = []
	tab.on('pageerror', (error) => errors.push(error.message))
	tab.on('console', (message) => {
		if (message.type() === 'error') errors.push(message.text())
	})
	await tab.goto(origin, { waitUntil: 'networkidle' })
	for (const id of ['surface-toast', 'auto-toast', 'plain-toast']) await tab.locator(`#${id}`).click()
	const toast = (text) => tab.locator(toasts).filter({ hasText: text })
	for (const text of ['Plan activado', 'Plan automático', 'Plan neutro']) await toast(text).waitFor()
	const mark = (text, name) => toast(text).evaluate((element, value) => element.setAttribute('data-probe', value), name)
	await mark('Plan activado', 'surface')
	await mark('Plan automático', 'auto')
	await mark('Plan neutro', 'plain')
	const surface = await tab.evaluate(measure, '[data-probe="surface"]')
	const auto = await tab.evaluate(measure, '[data-probe="auto"]')
	const plain = await tab.evaluate(measure, '[data-probe="plain"]')
	// The toast with `surface` is a solid of that color, readable, and it is not the teal of the card it was called from.
	assert.equal(surface.source, '#7c3aed')
	assert.ok(surface.contrast >= 4.5, `surface toast contrast ${surface.contrast}`)
	const teal = await tab.evaluate(() => {
		const canvas = globalThis.document.createElement('canvas')
		canvas.width = 1
		canvas.height = 1
		const context = canvas.getContext('2d', { willReadFrequently: true })
		context.fillStyle = '#0f766e'
		context.fillRect(0, 0, 1, 1)
		return [...context.getImageData(0, 0, 1, 1).data.slice(0, 3)].join(',')
	})
	assert.notEqual(surface.background, teal, 'the toast does not take the surface of the card that called it')
	assert.notEqual(surface.background, plain.background, 'a surface toast differs from the default one')
	// `auto` resolves against UIApp, whose context is the page: it is the primary accent, not a color of the card.
	assert.notEqual(auto.background, surface.background)
	assert.notEqual(auto.background, teal)
	assert.ok(auto.contrast >= 4.5, `auto toast contrast ${auto.contrast}`)
	await tab.locator('#surface-confirm').click()
	await tab.locator('dialog[open]').waitFor()
	const dialog = await tab.evaluate(measure, 'dialog[open]')
	assert.equal(dialog.source, '#7c3aed')
	assert.equal(dialog.background, surface.background, 'the confirmation is the same surface as the toast')
	assert.ok(dialog.contrast >= 4.5, `confirmation contrast ${dialog.contrast}`)
	await tab.getByRole('button', { name: 'Cancelar', exact: true }).click()
	await tab.locator('dialog[open]').waitFor({ state: 'detached' })
	await tab.locator('#plain-confirm').click()
	await tab.locator('dialog[open]').waitFor()
	const neutral = await tab.evaluate(measure, 'dialog[open]')
	assert.equal(neutral.source, '', 'without surface it paints no custom source')
	assert.notEqual(neutral.background, dialog.background)
	assert.deepEqual(errors, [])
})
