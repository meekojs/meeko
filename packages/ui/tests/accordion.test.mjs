import assert from 'node:assert/strict'
import test from 'node:test'

import { accordionTheme } from '../dist/app/components/Accordion/theme.js'
import { disclosureTheme } from '../dist/app/components/Disclosure/theme.js'
import { accordionOpen, accordionToggle } from '../dist/app/utils/accordion.js'
import { renderComponent } from './helpers/render-ssr.mjs'

const items = `[{ value: 'shipping', title: 'Shipping' }, { value: 'returns', title: 'Returns' }, { value: 'gifts', title: 'Gifts', disabled: true }]`
const content = `<snippet name="item" params="item"><p bind:data-body="item.value">Body of {item.title}</p></snippet>`

test('an accordion is one <details> per item, all of the same group, with the title as its summary', { timeout: 30_000 }, async (context) => {
	const html = await renderComponent(context, 'Accordion', `<Component bind:items="${items}" aria-label="Help">${content}</Component>`)
	assert.equal([...html.matchAll(/<details\b/g)].length, 3)
	const names = [...html.matchAll(/<details\b[^>]*\sname="([^"]+)"/g)].map((match) => match[1])
	assert.equal(names.length, 3, 'every section carries the name of the native exclusive group')
	assert.equal(new Set(names).size, 1)
	assert.match(html, /^<div[^>]*aria-label="Help"/, 'the attributes reach the root')
	assert.match(html, /<summary[^>]*class="[^"]*list-none[^"]*"[^>]*>\s*<span[^>]*>\s*Shipping\s*<\/span>/)
	assert.match(html, /<p data-body="returns"[^>]*>Body of Returns<\/p>/, 'the content is in the document even if folded')
	assert.doesNotMatch(html, /<details[^>]*\sopen/, 'nothing is open without a model')
	assert.doesNotMatch(html, /<h[2-6]/, 'without headingLevel the title is text')
})

test('the model open sets which section is open, and a multiple accordion drops the shared name', { timeout: 30_000 }, async (context) => {
	const exclusive = await renderComponent(context, 'Accordion', `<Component model:open="signal('returns')" bind:items="${items}">${content}</Component>`)
	assert.equal([...exclusive.matchAll(/<details\b[^>]*\sopen/g)].length, 1)
	assert.match(exclusive, /<details(?=[^>]*\sopen)[^>]*>\s*<summary[\s\S]*?Returns/)
	const several = await renderComponent(context, 'Accordion', `<Component multiple model:open="signal(['shipping', 'returns'])" bind:items="${items}">${content}</Component>`)
	assert.equal([...several.matchAll(/<details\b[^>]*\sopen/g)].length, 2)
	assert.doesNotMatch(several, /<details\b[^>]*\sname=/, 'each section of a multiple accordion is independent')
})

test('a disabled section is out of the tab order and says so, and headingLevel wraps the title in a heading', { timeout: 30_000 }, async (context) => {
	const html = await renderComponent(context, 'Accordion', `<Component bind:items="${items}" bind:headingLevel="3">${content}</Component>`)
	assert.equal([...html.matchAll(/<h3\b/g)].length, 3)
	assert.match(html, /<summary(?=[^>]*aria-disabled="true")(?=[^>]*tabindex="-1")[^>]*>\s*<h3[^>]*>\s*Gifts/)
	assert.equal([...html.matchAll(/aria-disabled="true"/g)].length, 1)
})

test('layout, title snippet and the classes of the instance', { timeout: 30_000 }, async (context) => {
	const card = await renderComponent(context, 'Accordion', `<Component layout="card" class="mine" bind:ui="{ body: 'my-body' }" bind:items="${items}"><snippet name="title" params="item"><b>{item.title}!</b></snippet>${content}</Component>`)
	assert.match(card, /^<div class="[^"]*\brounded-lg\b[^"]* mine"/)
	assert.match(card, /class="[^"]*\bpb-4\b[^"]* my-body"/)
	assert.match(card, /<b[^>]*>Shipping!<\/b>/)
	assert.doesNotMatch(card, /Shipping<\/span>/)
	const divided = await renderComponent(context, 'Accordion', `<Component bind:items="${items}">${content}</Component>`)
	assert.doesNotMatch(divided, /\brounded-lg\b/)
	assert.match(divided, /^<div class="[^"]*\bborder-t-\(length:--ui-border-width\)/)
})

test('the summary of an accordion is that of a disclosure, with the focus inside the row', () => {
	const shared = ['cursor-pointer', 'list-none', 'items-center', 'text-ui-muted', 'hover:text-ui-foreground', '[&::-webkit-details-marker]:hidden']
	const accordion = accordionTheme().summary().split(' ')
	const disclosure = disclosureTheme().summary().split(' ')
	for (const name of shared) {
		assert.ok(accordion.includes(name), `accordion: ${name}`)
		assert.ok(disclosure.includes(name), `disclosure: ${name}`)
	}
	assert.ok(
		accordion.some((name) => name.startsWith('focus-visible:inset-ring')),
		'a row draws the ring inside',
	)
	assert.ok(
		disclosure.some((name) => name.startsWith('focus-visible:ring-')),
		'a lone summary draws it outside',
	)
})

test('the open values of a model, whatever its shape', () => {
	assert.deepEqual([...accordionOpen(null, false)], [])
	assert.deepEqual([...accordionOpen('a', false)], ['a'])
	assert.deepEqual([...accordionOpen(['a', 'b'], false)], ['a'], 'an exclusive accordion keeps the first')
	assert.deepEqual([...accordionOpen(['a', 'b'], true)], ['a', 'b'])
	assert.deepEqual([...accordionOpen('a', true)], ['a'])
	assert.deepEqual([...accordionOpen(undefined, true)], [])
})

test('a toggle event updates the model: exclusive keeps the new choice, multiple adds and removes', () => {
	// Exclusive: opening another replaces it; the old one reports its closing and must not undo it.
	assert.equal(accordionToggle(null, 'a', true, false, false), 'a')
	assert.equal(accordionToggle('a', 'b', true, false, false), 'b')
	assert.equal(accordionToggle('b', 'a', false, false, true), 'b', 'the section that the browser closed does not clear the model while another is open')
	assert.equal(accordionToggle('a', 'a', false, false, false), null, 'closing the open section leaves none')
	assert.equal(accordionToggle('a', 'a', true, false, false), 'a')
	// Multiple.
	assert.deepEqual(accordionToggle([], 'a', true, true, false), ['a'])
	assert.deepEqual(accordionToggle(['a'], 'b', true, true, true), ['a', 'b'])
	assert.deepEqual(accordionToggle(['a', 'b'], 'a', false, true, true), ['b'])
	const same = ['a']
	assert.equal(accordionToggle(same, 'a', true, true, false), same, 'no change keeps the same array')
	assert.deepEqual(accordionToggle(null, 'a', true, true, false), ['a'])
})

test('a disclosure takes a name to join the native exclusive group', { timeout: 30_000 }, async (context) => {
	const named = await renderComponent(context, 'Disclosure', '<Component summary="More" name="faq"><p>Inside</p></Component>')
	assert.match(named, /<details[^>]*\sname="faq"/)
	const plain = await renderComponent(context, 'Disclosure', '<Component summary="More"><p>Inside</p></Component>')
	assert.doesNotMatch(plain, /\sname=/)
})
