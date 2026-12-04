import assert from 'node:assert/strict'
import test from 'node:test'

import { validateDefaults } from '../dist/defaults.js'
import { element, render } from './helpers/render-basic.mjs'

const page = (context, template, options) => render(context, ['Kbd'], template, options)

test('UIKbd with the default snippet is one <kbd> with the box of a key, the one of the command palette', async (context) => {
	const html = await page(context, '<UIKbd><snippet name="default">Esc</snippet></UIKbd>')
	const key = element(html, 'kbd')
	for (const name of ['rounded-xs', 'border-ui-border', 'bg-ui-panel', 'font-mono', 'text-ui-muted', 'text-sm']) assert.ok(key.classes.includes(name), name)
	assert.match(html, /^<kbd[^>]*>Esc<\/kbd>$/)
})

test('UIKbd size sm lowers the text and a class and ui reach the box', async (context) => {
	const html = await page(context, '<UIKbd size="sm" class="mine" bind:ui="{ base: \'my-base\' }"><snippet name="default">K</snippet></UIKbd>')
	const key = element(html, 'kbd')
	for (const name of ['text-xs', 'mine', 'my-base']) assert.ok(key.classes.includes(name), name)
	assert.ok(!key.classes.includes('text-sm'))
})

test('UIKbd with keys is a <kbd> of <kbd>, one per key, with a separator hidden from assistive technology', async (context) => {
	const html = await page(context, "<UIKbd bind:keys=\"['Ctrl', 'Shift', 'K']\" />")
	assert.match(html, /^<kbd[^>]*>.*<\/kbd>$/)
	assert.equal(html.match(/<kbd/g)?.length, 4, 'the outer one and three keys')
	assert.deepEqual(
		[...html.matchAll(/<kbd[^>]*>([^<]+)<\/kbd>/g)].map(([, text]) => text),
		['Ctrl', 'Shift', 'K'],
	)
	assert.equal(html.match(/<span[^>]*aria-hidden="true"[^>]*>\+<\/span>/g)?.length, 2, 'a separator between keys, none before the first')
	const outer = element(html, 'kbd')
	assert.ok(outer.classes.includes('inline-flex'))
	assert.ok(!outer.classes.includes('bg-ui-panel'), 'the combination has no box of its own')
	assert.ok(html.match(/<kbd[^>]*>Ctrl/)?.[0].includes('bg-ui-panel'))
})

test('UIKbd separator changes the text between the keys, and one key has no separator', async (context) => {
	const html = await page(context, '<UIKbd bind:keys="[\'g\', \'i\']" separator="then" />')
	assert.match(html, /<span[^>]*aria-hidden="true"[^>]*>then<\/span>/)
	assert.doesNotMatch(await page(context, '<UIKbd bind:keys="[\'⌘\']" />'), /<span/)
})

test('ui.defaults.kbd gives size, class and ui, the instance wins, and it is validated', async (context) => {
	const defaults = { kbd: { size: 'sm', class: 'app-kbd' } }
	validateDefaults(defaults)
	const themed = element(await page(context, '<UIKbd><snippet name="default">K</snippet></UIKbd>', { defaults }), 'kbd')
	assert.ok(themed.classes.includes('text-xs') && themed.classes.includes('app-kbd'))
	const own = element(await page(context, '<UIKbd size="md"><snippet name="default">K</snippet></UIKbd>', { defaults }), 'kbd')
	assert.ok(own.classes.includes('text-sm'))
	assert.throws(() => validateDefaults({ kbd: { size: 'lg' } }), /invalid defaults\.kbd\.size/)
})
