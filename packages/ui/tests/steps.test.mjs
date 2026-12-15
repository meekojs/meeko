import assert from 'node:assert/strict'
import test from 'node:test'

import { stepsStatusTheme, stepsTheme } from '../dist/app/components/Steps/theme.js'
import { resolveUIMessages } from '../dist/app/utils/messages.js'
import { validateDefaults } from '../dist/defaults.js'
import { element, render } from './helpers/render-basic.mjs'

// The internal <Icon> goes beside it: the check of a completed step and the icon of a step draw it.
const page = (context, template, options) => render(context, ['Steps', 'Icon'], template, options)

const steps = `[{ title: 'Datos', description: 'Datos básicos' }, { title: 'Pago', icon: 'globe', date: '1 mar' }, { title: 'Envío' }]`
const plain = `[{ title: 'Datos', description: 'Datos básicos' }, { title: 'Pago' }, { title: 'Envío' }]`
const check = 'm3.5 8.5 3 3 6-7'

/** The markup of every <li> of the list, in order, and the opening tag of each. */
const itemsOf = (html) =>
	html
		.split(/<li\b/)
		.slice(1)
		.map((chunk) => '<li' + chunk.split('</li>')[0])
const tagOf = (chunk) => element(chunk, 'li')
/** The status of a step, read from the paint of its indicator. */
const statusOf = (chunk) => (/bg-tone-9 text-tone-contrast/.test(chunk) ? 'complete' : /border-tone-9 bg-tone-3/.test(chunk) ? 'current' : /border-ui-border-strong/.test(chunk) ? 'upcoming' : undefined)
/** How many spans of `chunk` have all of `classes`. */
const count = (chunk, ...classes) => [...chunk.matchAll(/<span\s[^>]*class="([^"]*)"/g)].filter(([, value]) => classes.every((name) => value.split(' ').includes(name))).length

test('the messages of the status of a step are in Spanish and English', () => {
	assert.deepEqual(resolveUIMessages('es').steps, { complete: 'Completado', current: 'Actual' })
	assert.deepEqual(resolveUIMessages('en').steps, { complete: 'Completed', current: 'Current' })
})

test('UISteps is an ordered list with one item per step, numbered, and a name that the caller gives', async (context) => {
	const html = await page(context, `<UISteps aria-label="Proceso" bind:items="${plain}" id="steps" />`)
	const list = element(html, 'ol')
	assert.equal(list.attributes['aria-label'], 'Proceso')
	assert.equal(list.attributes.id, 'steps')
	for (const name of ['flex', 'flex-col', 'md:flex-row', 'list-none', 'tone-primary', 'meeko-ui-component']) assert.ok(list.classes.includes(name), name)
	const items = itemsOf(html)
	assert.equal(items.length, 3)
	items.forEach((item, index) => assert.match(item, new RegExp(`<span[^>]*rounded-full[^>]*>${index + 1}\\s*</span>`), 'the indicator has its number'))
	assert.match(items[0], />Datos\s*</, 'the title')
	assert.match(items[0], />Datos básicos</)
})

test('current marks the steps before it complete, itself current and the rest upcoming; a status of its own wins', async (context) => {
	const [first, second, third] = itemsOf(await page(context, `<UISteps bind:current="1" bind:items="${steps}" />`))
	assert.deepEqual([first, second, third].map(statusOf), ['complete', 'current', 'upcoming'])
	assert.equal(tagOf(first).attributes['aria-current'], undefined)
	assert.equal(tagOf(second).attributes['aria-current'], 'step')
	assert.equal(tagOf(third).attributes['aria-current'], undefined)
	const none = itemsOf(await page(context, `<UISteps bind:items="${steps}" />`))
	assert.ok(none.every((item) => statusOf(item) === 'upcoming' && tagOf(item).attributes['aria-current'] === undefined))
	const explicit = itemsOf(await page(context, `<UISteps bind:current="0" bind:items="[{ title: 'A', status: 'complete' }, { title: 'B', status: 'complete' }, { title: 'C', status: 'current' }, { title: 'D' }]" />`))
	assert.deepEqual(explicit.map(statusOf), ['complete', 'complete', 'current', 'upcoming'])
})

test('without current, explicit statuses make the first step that is not complete the current one, wherever it is', async (context) => {
	const status = async (items, attributes = '') => itemsOf(await page(context, `<UISteps ${attributes} bind:items="${items}" />`)).map(statusOf)
	assert.deepEqual(await status(`[{ title: 'A', status: 'complete' }, { title: 'B' }, { title: 'C', status: 'complete' }, { title: 'D' }]`), ['complete', 'current', 'complete', 'upcoming'], 'out of order: the pending one in the middle')
	assert.deepEqual(await status(`[{ title: 'A' }, { title: 'B', status: 'complete' }]`), ['current', 'complete'], 'the first one pending')
	assert.deepEqual(await status(`[{ title: 'A', status: 'complete' }, { title: 'B', status: 'upcoming' }, { title: 'C' }]`), ['complete', 'current', 'upcoming'], 'an upcoming one is pending too')
	assert.deepEqual(await status(`[{ title: 'A', status: 'complete' }, { title: 'B', status: 'complete' }]`), ['complete', 'complete'], 'all complete: none is current')
	// `current` of the list still decides when it is given, and without any status nothing changes.
	assert.deepEqual(await status(`[{ title: 'A', status: 'complete' }, { title: 'B' }, { title: 'C' }]`, 'bind:current="2"'), ['complete', 'complete', 'current'])
	assert.deepEqual(await status(`[{ title: 'A' }, { title: 'B' }]`), ['upcoming', 'upcoming'])
})

test('the status of a step is also text, hidden, after its title, and an upcoming step says nothing', async (context) => {
	const [first, second, third] = itemsOf(await page(context, `<UISteps bind:current="1" bind:items="${steps}" />`))
	assert.match(first, /<span class="sr-only"[^>]*>, Completado<\/span>/)
	assert.match(second, /<span class="sr-only"[^>]*>, Actual<\/span>/)
	assert.doesNotMatch(third, /sr-only/)
})

test('a completed step shows the check and the others the number, the icon of the step or a dot', async (context) => {
	const [done, current, upcoming] = itemsOf(await page(context, `<UISteps bind:current="1" bind:items="${steps}" />`))
	assert.match(done, new RegExp(`<path d="${check.replaceAll('.', '\\.')}"`))
	assert.doesNotMatch(done, />1\s*</)
	assert.match(current, /<svg[^>]*><path d="M8 14\.25A6\.25/, 'the icon of the package by its name')
	assert.match(upcoming, />3\s*</)
	const path = await page(context, `<UISteps bind:items="[{ title: 'A', icon: 'M2 2h12' }]" />`)
	assert.match(path, /<path d="M2 2h12"/, 'or the path of its own')
	const timeline = itemsOf(await page(context, `<UISteps variant="timeline" bind:items="[{ title: 'A' }, { title: 'B', icon: 'globe' }]" />`))
	assert.equal(count(timeline[0], 'size-[40%]', 'rounded-full', 'bg-current'), 1, 'a timeline without icon has a dot')
	const dots = itemsOf(await page(context, `<UISteps variant="dots" bind:items="[{ title: 'A', icon: 'globe' }]" />`))
	assert.doesNotMatch(dots[0], /<svg/, 'dots ignore the icon')
	assert.equal(count(dots[0], 'size-[40%]'), 1)
})

test('every step but the last has a connector, and the connector of a completed step is the tone', async (context) => {
	const items = itemsOf(await page(context, `<UISteps bind:current="1" bind:items="${steps}" />`))
	assert.deepEqual(
		items.map((item) => count(item, 'absolute', 'w-0.5')),
		[1, 1, 0],
	)
	assert.equal(count(items[0], 'absolute', 'bg-tone-9'), 1)
	assert.equal(count(items[1], 'absolute', 'bg-ui-border'), 1)
	assert.ok(items.every((item) => !/<svg(?![^>]*aria-hidden="true")/.test(item)))
	assert.equal([...items.join('').matchAll(/<span aria-hidden="true"/g)].length >= 5, true, 'the connectors and the indicators are decorative')
})

test('the indicator is painted by the status: solid, soft with a border of the tone, or neutral', () => {
	assert.match(stepsStatusTheme({ status: 'complete' }).indicator(), /bg-tone-9 text-tone-contrast/)
	assert.match(stepsStatusTheme({ status: 'current' }).indicator(), /border-tone-9 bg-tone-3 text-tone-11/)
	assert.match(stepsStatusTheme({ status: 'upcoming' }).indicator(), /border-ui-border-strong bg-ui-surface text-ui-muted/)
	assert.equal(stepsStatusTheme({ status: 'complete' }).connector(), 'bg-tone-9')
	assert.equal(stepsStatusTheme().connector(), 'bg-ui-border')
})

test('a timeline is vertical, whatever orientation says, and shows the date of each step', async (context) => {
	const html = await page(context, `<UISteps variant="timeline" orientation="horizontal" bind:items="${steps}" />`)
	const list = element(html, 'ol')
	assert.ok(!list.classes.includes('md:flex-row'))
	assert.match(html, /<span[^>]*class="[^"]*\btext-ui-muted\b[^"]*"[^>]*>1 mar<\/span>/)
	for (const item of itemsOf(html)) assert.ok(!tagOf(item).classes.includes('md:flex-1'))
	assert.ok(tagOf(itemsOf(html)[0]).classes.includes('pb-8'))
})

test('orientation vertical keeps a numbered list in a column', async (context) => {
	const list = element(await page(context, `<UISteps orientation="vertical" bind:items="${steps}" />`), 'ol')
	assert.ok(!list.classes.includes('md:flex-row'))
})

test('the list variant has a numeral, rows separated by a line and no indicator or connector, and aside takes the item and its index', async (context) => {
	const html = await page(context, `<UISteps variant="list" bind:items="${steps}"><snippet name="aside" params="item, index"><b>{item.title}:{index}</b></snippet></UISteps>`)
	const list = element(html, 'ol')
	assert.ok(!list.classes.includes('md:flex-row'))
	for (const name of ['border-ui-border', 'border-solid']) assert.ok(list.classes.includes(name), name)
	const items = itemsOf(html)
	assert.equal(items.length, 3)
	items.forEach((item, index) => {
		for (const name of ['grid', 'border-b-(length:--ui-border-width)', 'sm:grid-cols-[var(--ui-space-12)_minmax(0,1fr)_auto]']) assert.ok(tagOf(item).classes.includes(name), name)
		assert.match(item, new RegExp(`<span[^>]*text-tone-11[^>]*>${index + 1}\\s*</span>`))
		assert.equal(count(item, 'absolute'), 0, 'no connector')
		assert.equal(count(item, 'inline-flex', 'size-(--steps-indicator)'), 0, 'no indicator')
	})
	assert.match(items[1], /<b[^>]*>Pago:1<\/b>/)
	assert.doesNotMatch(await page(context, `<UISteps bind:items="${steps}" />`), /ms-auto/, 'no aside without the snippet')
})

test('the list variant shows the check in the numeral of a completed step, and every step carries its status in data-status', async (context) => {
	const items = itemsOf(await page(context, `<UISteps variant="list" bind:current="1" bind:items="${steps}" />`))
	assert.deepEqual(
		items.map((item) => tagOf(item).attributes['data-status']),
		['complete', 'current', 'upcoming'],
	)
	assert.ok(items[0].includes(check), 'the completed numeral is the check')
	assert.doesNotMatch(items[0], /text-tone-11[^>]*>\s*1\s*</)
	assert.match(items[1], /text-tone-11[^>]*>2\s*<\/span>/)
	assert.ok(!items[1].includes(check))
	const numbered = itemsOf(await page(context, `<UISteps bind:current="1" bind:items="${steps}" />`))
	assert.deepEqual(
		numbered.map((item) => tagOf(item).attributes['data-status']),
		['complete', 'current', 'upcoming'],
	)
})

test('color, size and the slots of ui reach the list, the indicators and the texts', async (context) => {
	const html = await page(context, `<UISteps color="success" size="sm" class="mine" bind:current="0" bind:items="${steps}" bind:ui="{ base: 'my-base', item: 'my-item', indicator: 'my-indicator', title: 'my-title', description: 'my-description', connector: 'my-connector' }" />`)
	const list = element(html, 'ol')
	for (const name of ['tone-success', '[--steps-indicator:var(--ui-space-6)]', 'mine', 'my-base']) assert.ok(list.classes.includes(name), name)
	for (const name of ['my-item', 'my-indicator', 'my-title', 'my-description', 'my-connector']) assert.match(html, new RegExp(`class="[^"]*\\b${name}\\b`), name)
})

test('the dots take their size from the variant', () => {
	assert.ok(stepsTheme({ variant: 'dots', size: 'md' }).base().includes('[--steps-indicator:var(--ui-space-4)]'))
	assert.ok(stepsTheme({ variant: 'dots', size: 'sm' }).base().includes('[--steps-indicator:calc(var(--ui-space-1)*3.5)]'))
	assert.ok(stepsTheme({ variant: 'numbered', size: 'md' }).base().includes('[--steps-indicator:var(--ui-space-8)]'))
})

test('ui.defaults.steps gives variant, orientation, size, color, class and ui, the instance wins, and it is validated', async (context) => {
	const defaults = { steps: { variant: 'dots', orientation: 'vertical', size: 'sm', color: 'info', class: 'app-steps', ui: { title: 'app-title' } } }
	validateDefaults(defaults)
	const themed = element(await page(context, `<UISteps bind:items="${steps}" />`, { defaults }), 'ol')
	assert.ok(!themed.classes.includes('md:flex-row'), 'vertical')
	for (const name of ['tone-info', 'app-steps', '[--steps-indicator:calc(var(--ui-space-1)*3.5)]']) assert.ok(themed.classes.includes(name), name)
	assert.match(await page(context, `<UISteps bind:items="${steps}" />`, { defaults }), /class="[^"]*\bapp-title\b/)
	const own = element(await page(context, `<UISteps variant="numbered" color="danger" bind:items="${steps}" />`, { defaults }), 'ol')
	assert.ok(own.classes.includes('tone-danger'))
	assert.ok(own.classes.includes('[--steps-indicator:var(--ui-space-6)]'), 'the size of the defaults, with the variant of the instance')
	assert.throws(() => validateDefaults({ steps: { variant: 'bars' } }), /invalid defaults\.steps\.variant/)
	assert.throws(() => validateDefaults({ steps: { ui: { rail: 'x' } } }), /unknown slot rail in defaults\.steps\.ui/)
})

test('the snippet content goes inside the column of the text, below the description, with the step and its position', async (context) => {
	const html = await page(context, `<UISteps variant="timeline" bind:items="${plain}"><snippet name="content" params="step, index"><p class="note">{step.title}#{index}</p></snippet><snippet name="aside" params="step"><b>{step.title}</b></snippet></UISteps>`)
	const [first] = itemsOf(html)
	const column = first.slice(first.indexOf('<div'), first.indexOf('</div>'))
	assert.match(column, /Datos básicos[\s\S]*<p class="note">Datos#0<\/p>/, 'the content comes after the description, in the column')
	assert.ok(!column.includes('<b>'), 'the aside is outside the column')
	assert.deepEqual(
		[...html.matchAll(/class="note">([^<]*)</g)].map((match) => match[1]),
		['Datos#0', 'Pago#1', 'Envío#2'],
	)
	assert.doesNotMatch(await page(context, `<UISteps bind:items="${plain}" />`), /class="note"/)
	const theme = (slot) => stepsTheme({ variant: 'timeline' })[slot]().split(' ')
	assert.ok(theme('item').includes('flex-wrap') && theme('aside').includes('min-w-0') && !theme('aside').includes('shrink-0'), 'the aside goes to the next line when it does not fit')
})
