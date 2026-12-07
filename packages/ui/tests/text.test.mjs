import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'

import { textTheme } from '../dist/app/components/Text/theme.js'
import { validateDefaults } from '../dist/defaults.js'
import { element, render } from './helpers/render-basic.mjs'

const page = (context, template, options) => render(context, ['Text'], template, options)

test('UIText is a <span> that inherits everything by default, with its content against the tags', async (context) => {
	const html = await page(context, '<UIText>Hola</UIText>')
	assert.match(html, /^<span[^>]*>Hola<\/span>$/)
	assert.deepEqual(element(html, 'span').classes, ['min-w-0'])
})

test('UIText as chooses the element and the other attributes reach it', async (context) => {
	const heading = await page(context, '<UIText as="h2" id="title" data-testid="t" aria-describedby="hint">Productos</UIText>')
	const tag = element(heading, 'h2')
	assert.equal(tag.attributes.id, 'title')
	assert.equal(tag.attributes['data-testid'], 't')
	assert.equal(tag.attributes['aria-describedby'], 'hint')
	assert.match(heading, /^<h2[^>]*>Productos<\/h2>$/)
	const label = element(await page(context, '<UIText as="label" for="email">Correo</UIText>'), 'label')
	assert.equal(label.attributes.for, 'email')
	const time = element(await page(context, '<UIText as="time" datetime="2026-12-06">6 dic</UIText>'), 'time')
	assert.equal(time.attributes.datetime, '2026-12-06')
})

test('UIText size is a step of the scale with its line height and tracking, or a role that reads its tokens', async (context) => {
	const step = element(await page(context, '<UIText size="md">x</UIText>'), 'span')
	for (const name of ['text-md', 'leading-snug', 'tracking-snug']) assert.ok(step.classes.includes(name), name)
	const role = element(await page(context, '<UIText as="h2" size="heading-md">x</UIText>'), 'h2')
	for (const name of ['text-(length:--ui-text-heading-md-size)', 'leading-(--ui-text-heading-md-line-height)', 'tracking-(--ui-text-heading-md-tracking)']) assert.ok(role.classes.includes(name), name)
})

test('UIText color, weight, font, align, wrap and truncate each add their class, and class wins over the recipe', async (context) => {
	const html = await page(context, '<UIText as="p" color="muted" weight="semibold" font="display" align="center" wrap="balance" truncate class="text-ui-foreground">x</UIText>')
	const text = element(html, 'p')
	for (const name of ['font-semibold', 'font-(family-name:--ui-font-display)', 'text-center', 'text-balance', 'truncate', 'text-ui-foreground']) assert.ok(text.classes.includes(name), name)
	assert.ok(!text.classes.includes('text-ui-muted'), 'the class of the consumer replaces the color of the recipe')
	const tone = element(await page(context, '<UIText color="danger">x</UIText>'), 'span')
	for (const name of ['tone-danger', 'text-tone-11']) assert.ok(tone.classes.includes(name), name)
})

test('every --ui-text-* and --ui-font-display token that the recipe reads is declared in tokens.css', async () => {
	const tokens = await readFile(new URL('../src/app/styles/tokens.css', import.meta.url), 'utf8')
	const sizes = ['body', 'lead', 'heading-sm', 'heading-md', 'heading-lg', 'heading-xl', 'display']
	const read = new Set()
	for (const size of sizes) for (const name of textTheme({ size }).match(/--ui-[\w-]+/g) ?? []) read.add(name)
	for (const name of textTheme({ font: 'display' }).match(/--ui-[\w-]+/g) ?? []) read.add(name)
	assert.equal(read.size, sizes.length * 3 + 1)
	for (const name of read) assert.match(tokens, new RegExp(`${name}:`), name)
})

test('ui.defaults.text gives class, and is validated', async (context) => {
	const defaults = { text: { class: 'app-text' } }
	validateDefaults(defaults)
	assert.ok(element(await page(context, '<UIText>x</UIText>', { defaults }), 'span').classes.includes('app-text'))
	assert.throws(() => validateDefaults({ text: { size: 'md' } }), /unknown option defaults\.text\.size/)
})
