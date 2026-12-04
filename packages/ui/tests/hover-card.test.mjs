import assert from 'node:assert/strict'
import test from 'node:test'

import { createRoot, signal } from '../../meeko/dist/index.js'
import { createPopover, cssTime } from '../dist/app/utils/popover.js'
import { validateDefaults } from '../dist/defaults.js'
import { element, render } from './helpers/render-basic.mjs'

const page = (context, template, options) => render(context, ['Popover', 'HoverCard'], template, options)
const tags = (html, pattern) => [...html.matchAll(/<[a-z][^>]*>/g)].map(([value]) => value).filter((value) => pattern.test(value))

test('UIHoverCard renders a button trigger and a content in the top layer that describe nothing: it is supplementary', async (context) => {
	const html = await page(context, '<UIHoverCard class="mine" bind:triggerClass="\'own-trigger\'"><snippet name="trigger">@ana</snippet><a href="/ana">Perfil</a></UIHoverCard>')
	const trigger = element(html, 'button')
	assert.equal(trigger.attributes.type, 'button')
	assert.ok(trigger.attributes.id)
	for (const name of ['aria-describedby', 'aria-expanded', 'aria-haspopup', 'aria-controls', 'popovertarget', 'interestfor']) assert.equal(trigger.attributes[name], undefined, name)
	for (const name of ['underline', 'cursor-pointer', 'own-trigger']) assert.ok(trigger.classes.includes(name), name)
	const content = element(html, 'span')
	assert.equal(content.attributes.popover, 'hint')
	assert.equal(content.attributes.role, undefined, 'the content has no role')
	assert.equal(content.attributes['aria-label'], undefined)
	assert.ok(content.attributes.id)
	assert.match(content.tag, /data-meeko-popover/)
	// A surface in the top layer, wider than a tooltip, with the padding of a panel; placed below, centered.
	for (const name of ['ui-surface-raised', 'p-4', 'mine', '[position-area:bottom]', 'w-[min(var(--ui-hover-card-width),calc(100vw-var(--ui-space-8)))]']) assert.ok(content.classes.includes(name), name)
	for (const name of ['p-1', 'px-2', 'py-1']) assert.ok(!content.classes.includes(name), `no ${name}: it is not a list nor a tooltip`)
	assert.match(html, /<a href="\/ana">Perfil<\/a>/)
})

test('UIHoverCard with the anchor snippet hands over the id and nothing that would describe the link', async (context) => {
	const html = await page(context, '<UIHoverCard triggerId="ana-link" placement="right-start" bind:offset="12"><snippet name="anchor" params="trigger"><a href="/ana" bind="trigger">@ana</a></snippet>Hola</UIHoverCard>')
	const link = element(html, 'a')
	assert.equal(link.attributes.id, 'ana-link')
	assert.equal(link.attributes.href, '/ana')
	for (const name of ['aria-describedby', 'aria-expanded', 'aria-haspopup', 'interestfor']) assert.equal(link.attributes[name], undefined, name)
	assert.ok(!html.includes('<button'), 'no button of its own beside a trigger of the app')
	assert.ok(element(html, 'span').classes.includes('[position-area:right_span-bottom]'))
})

test('UIHoverCard with label is a named group, and with surface a surface of that color', async (context) => {
	const html = await page(context, '<UIHoverCard label="Perfil de Ana" surface="#7c3aed"><snippet name="trigger">@ana</snippet>Hola</UIHoverCard>')
	const content = element(html, 'span')
	assert.equal(content.attributes.role, 'group')
	assert.equal(content.attributes['aria-label'], 'Perfil de Ana')
	assert.ok(content.classes.includes('ui-surface'))
	assert.match(content.attributes.style ?? '', /--ui-surface-source: #7c3aed/)
})

test('ui.defaults.hoverCard gives class and ui, the instance wins, and it is validated', async (context) => {
	const defaults = { hoverCard: { class: 'app-card', ui: { trigger: 'app-trigger' } } }
	validateDefaults(defaults)
	const html = await page(context, '<UIHoverCard><snippet name="trigger">@ana</snippet>Hola</UIHoverCard>', { defaults })
	assert.ok(element(html, 'span').classes.includes('app-card'))
	assert.ok(element(html, 'button').classes.includes('app-trigger'))
	assert.throws(() => validateDefaults({ hoverCard: { ui: { nothing: 'x' } } }), /hoverCard/)
	assert.equal(tags(html, /popover=/).length, 1)
})

test('a hover card is a hint without the trigger of a tooltip, and the delays are CSS times', () => {
	const state = (options) => createRoot(() => createPopover({ mode: 'hint' }, signal(false), 'card', () => {}, options))
	const card = state({ card: true })
	assert.equal(card.role.value, undefined, 'the role of a tooltip is for text that describes')
	assert.equal(card.trigger.value['aria-describedby'], undefined)
	assert.equal(card.trigger.value.interestfor, undefined, 'the script opens it, not the browser: a tap and the focus inside would not behave')
	assert.equal(card.mode.value, 'hint')
	const tooltip = state({})
	assert.equal(tooltip.role.value, 'tooltip')
	assert.equal(tooltip.trigger.value.interestfor, 'card-content')
	assert.equal(cssTime('700ms'), 700)
	assert.equal(cssTime(' 0.7s '), 700)
	assert.equal(cssTime('.25s'), 250)
	assert.equal(cssTime('0ms'), 0)
	assert.equal(cssTime(''), undefined)
	assert.equal(cssTime('soon'), undefined)
	assert.equal(cssTime('var(--x)'), undefined)
})
