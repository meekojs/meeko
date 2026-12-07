import assert from 'node:assert/strict'
import test from 'node:test'

import { statusDotTheme } from '../dist/app/components/StatusDot/theme.js'
import { validateDefaults } from '../dist/defaults.js'
import { element, render } from './helpers/render-basic.mjs'

const page = (context, template, options) => render(context, ['StatusDot'], template, options)

test('UIStatusDot is a decorative success dot by default: aria-hidden, round, step 9 of its tone and no ring', async (context) => {
	const html = await page(context, '<UIStatusDot />')
	const dot = element(html, 'span')
	assert.equal(dot.attributes['aria-hidden'], 'true')
	for (const name of ['rounded-full', 'inline-flex', 'shrink-0', 'bg-tone-9', 'tone-success', 'size-2']) assert.ok(dot.classes.includes(name), name)
	assert.ok(!dot.classes.some((name) => name.startsWith('shadow-')), 'no halo')
	assert.doesNotMatch(html.slice(html.indexOf('>') + 1), /<span/, 'no ring and no text')
})

test('UIStatusDot label is a text for screen readers and takes the dot out of aria-hidden', async (context) => {
	const html = await page(context, '<UIStatusDot label="En línea" />')
	assert.equal(element(html, 'span').attributes['aria-hidden'], undefined)
	assert.match(html, /<span[^>]*class="sr-only"[^>]*>En línea<\/span>/)
})

test('UIStatusDot color and size choose the tone and the diameter', async (context) => {
	const primary = element(await page(context, '<UIStatusDot color="primary" size="lg" />'), 'span')
	for (const name of ['tone-primary', 'size-2.5']) assert.ok(primary.classes.includes(name), name)
	assert.ok(!primary.classes.includes('tone-success'))
	assert.ok(element(await page(context, '<UIStatusDot size="sm" color="auto" />'), 'span').classes.includes('size-1.5'))
	assert.ok(element(await page(context, '<UIStatusDot color="neutral" />'), 'span').classes.includes('tone-neutral'))
})

test('UIStatusDot glow adds a halo of step 8 and pulse a ring that only moves without reduced motion', async (context) => {
	const glowing = element(await page(context, '<UIStatusDot glow />'), 'span')
	assert.ok(glowing.classes.includes('shadow-[0_0_0.75rem_var(--ui-tone-8)]'))
	const html = await page(context, '<UIStatusDot pulse bind:ui="{ ping: \'my-ping\' }" />')
	const ring = element(html.slice(html.indexOf('>') + 1), 'span')
	assert.equal(ring.attributes['aria-hidden'], 'true')
	for (const name of ['absolute', 'inset-0', 'rounded-full', 'bg-tone-9', 'motion-safe:animate-ping', 'my-ping']) assert.ok(ring.classes.includes(name), name)
	assert.ok(!ring.classes.includes('animate-ping'), 'the animation is behind motion-safe')
})

test('UIStatusDot sends the other attributes to the dot and merges class and ui.base', async (context) => {
	const dot = element(await page(context, '<UIStatusDot id="state" title="Estado" class="mine" bind:ui="{ base: \'my-base\' }" />'), 'span')
	assert.equal(dot.attributes.id, 'state')
	assert.equal(dot.attributes.title, 'Estado')
	for (const name of ['mine', 'my-base']) assert.ok(dot.classes.includes(name), name)
})

test('the recipe has the slots base and ping, and no pointer state', () => {
	const { base, ping } = statusDotTheme({ color: 'danger', pulse: true })
	assert.ok(base().includes('tone-danger'))
	assert.ok(ping().includes('motion-safe:animate-ping'))
	assert.doesNotMatch(base() + ping(), /hover:|active:/)
})

test('ui.defaults.statusDot gives color, size, class and ui, the instance wins, and it is validated', async (context) => {
	const defaults = { statusDot: { color: 'info', size: 'lg', class: 'app-dot', ui: { ping: 'app-ping' } } }
	validateDefaults(defaults)
	const themed = element(await page(context, '<UIStatusDot />', { defaults }), 'span')
	for (const name of ['tone-info', 'size-2.5', 'app-dot']) assert.ok(themed.classes.includes(name), name)
	const own = element(await page(context, '<UIStatusDot color="danger" size="sm" />', { defaults }), 'span')
	for (const name of ['tone-danger', 'size-1.5']) assert.ok(own.classes.includes(name), name)
	assert.match(await page(context, '<UIStatusDot pulse />', { defaults }), /app-ping/)
	assert.throws(() => validateDefaults({ statusDot: { size: 'xl' } }), /invalid defaults\.statusDot\.size/)
	assert.throws(() => validateDefaults({ statusDot: { pulse: true } }), /unknown option defaults\.statusDot\.pulse/)
})
