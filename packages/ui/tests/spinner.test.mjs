import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'

import { spinnerRing } from '../dist/app/theme/base/spinner.js'
import { validateDefaults } from '../dist/defaults.js'
import { element, render } from './helpers/render-basic.mjs'

const page = (context, template, options) => render(context, ['Spinner'], template, options)

test('UISpinner is a status named by the loading message, with the ring of a busy button and no tone of its own', async (context) => {
	const html = await page(context, '<UISpinner />')
	const ring = element(html, 'span')
	assert.equal(ring.attributes.role, 'status')
	assert.equal(ring.attributes['aria-label'], 'Cargando')
	assert.equal(ring.attributes['aria-hidden'], undefined)
	for (const name of ['size-(--ui-spinner-size-md)', 'rounded-full', 'border-current', 'border-e-transparent', 'animate-spin', 'motion-reduce:animate-none']) assert.ok(ring.classes.includes(name), name)
	assert.ok(!ring.classes.some((name) => name.startsWith('tone-') || name === 'text-tone-9'), 'it inherits currentColor')
})

test('UISpinner label, size, color and decorative change the status and the box', async (context) => {
	const named = element(await page(context, '<UISpinner label="Guardando" size="lg" color="danger" class="mine" bind:ui="{ base: \'my-base\' }" />'), 'span')
	assert.equal(named.attributes['aria-label'], 'Guardando')
	for (const name of ['size-(--ui-spinner-size-lg)', 'tone-danger', 'text-tone-9', 'mine', 'my-base']) assert.ok(named.classes.includes(name), name)
	assert.ok(element(await page(context, '<UISpinner size="sm" color="auto" />'), 'span').classes.includes('tone-auto'))
	const decorative = element(await page(context, '<UISpinner decorative />'), 'span')
	assert.equal(decorative.attributes['aria-hidden'], 'true')
	assert.equal(decorative.attributes.role, undefined)
	assert.equal(decorative.attributes['aria-label'], undefined)
})

test('ui.defaults.spinner gives size, color, class and ui, the instance wins, and it is validated', async (context) => {
	const defaults = { spinner: { size: 'sm', color: 'success', class: 'app-spinner' } }
	validateDefaults(defaults)
	const themed = element(await page(context, '<UISpinner />', { defaults }), 'span')
	for (const name of ['size-(--ui-spinner-size-sm)', 'tone-success', 'app-spinner']) assert.ok(themed.classes.includes(name), name)
	assert.ok(element(await page(context, '<UISpinner size="lg" />', { defaults }), 'span').classes.includes('size-(--ui-spinner-size-lg)'))
	assert.throws(() => validateDefaults({ spinner: { size: 'xl' } }), /invalid defaults\.spinner\.size/)
})

test('the busy button paints the same ring as UISpinner: its aria-busy and aria-disabled classes are those of spinnerRing', async () => {
	const source = await readFile(new URL('../src/app/theme/base/button.ts', import.meta.url), 'utf8')
	const ring = spinnerRing.join(' ').split(' ')
	for (const prefix of ['aria-busy:before:', 'aria-disabled:before:']) {
		const painted = [...source.matchAll(new RegExp(`${prefix.replace(/[:]/g, '\\$&')}(?!size-)([\\w-]+)`, 'g'))].map(([, name]) => name)
		for (const name of ring.filter((name) => !name.startsWith('motion-reduce:'))) assert.ok(painted.includes(name), `${prefix}${name}`)
	}
	assert.match(source, /motion-reduce:aria-busy:before:animate-none/)
	assert.match(source, /motion-reduce:aria-disabled:before:animate-none/)
})
