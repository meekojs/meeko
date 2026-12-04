import assert from 'node:assert/strict'
import test from 'node:test'

import { itemGroupTheme } from '../dist/app/components/Item/Group/theme.js'
import { itemTheme } from '../dist/app/components/Item/theme.js'
import { renderComponent } from './helpers/render-ssr.mjs'

const media = '<snippet name="media"><svg data-media="icon" aria-hidden="true" /></snippet>'
const actions = '<snippet name="actions"><button type="button">Invite</button></snippet>'

test('an item without a destination is a div with its medium, title, description and actions', { timeout: 30_000 }, async (context) => {
	const html = await renderComponent(context, 'Item', `<Component title="Ana" description="Design" id="row">${media}${actions}<p data-extra="1">More</p></Component>`)
	assert.match(html, /^<div[^>]*\sid="row"/)
	assert.doesNotMatch(html, /<a\b/, 'no link, no anchor')
	assert.match(html, /<div[^>]*class="[^"]*\bflex-none\b[^"]*"[^>]*>\s*<svg data-media="icon"/)
	assert.match(html, /<p[^>]*class="[^"]*\bfont-medium\b[^"]*"[^>]*>\s*Ana\s*<\/p>/)
	assert.match(html, /<p[^>]*class="[^"]*\btext-ui-muted\b[^"]*"[^>]*>\s*Design\s*<\/p>/)
	assert.match(html, /<div[^>]*class="[^"]*\brelative\b[^"]*"[^>]*>\s*<button type="button">Invite<\/button>/)
	assert.match(html, /<p data-extra="1"[^>]*>More<\/p>/)
	assert.doesNotMatch(html, /hover:bg-ui-hover/, 'a row that is not a link does not answer the pointer')
})

test('an item with href is a link stretched over the row, and its actions stay outside the link', { timeout: 30_000 }, async (context) => {
	const html = await renderComponent(context, 'Item', `<Component href="/ana" title="Ana" description="Design" target="_blank">${actions}</Component>`)
	assert.match(html, /<a(?=[^>]*\shref="\/ana")(?=[^>]*\starget="_blank")(?=[^>]*\srel="noopener noreferrer")(?=[^>]*class="[^"]*after:absolute[^"]*after:inset-0)[^>]*>\s*Ana\s*<\/a>/)
	assert.match(html, /^<div[^>]*class="[^"]*\brelative\b[^"]*hover:bg-ui-hover/)
	assert.equal([...html.matchAll(/<a\b/g)].length, 1)
	// No interactive element inside the link: the button is after it.
	assert.doesNotMatch(html, /<a\b[^>]*>(?:(?!<\/a>)[\s\S])*<button/)
	assert.match(html, /<\/a>[\s\S]*<button type="button">Invite<\/button>/)
	assert.match(html, /<a[^>]*class="[^"]*focus-visible:after:outline-solid/, 'the ring is drawn on the row, not on the title')
})

test('variant and size choose the recipe, and ui and class add to it', { timeout: 30_000 }, async (context) => {
	assert.ok(itemTheme({ variant: 'outline' }).base().split(' ').includes('border-ui-border'))
	assert.ok(itemTheme({ variant: 'muted' }).base().split(' ').includes('bg-ui-panel'))
	assert.ok(itemTheme({ size: 'sm' }).media().split(' ').includes('size-(--ui-item-media-size-sm)'))
	assert.ok(itemTheme().base().split(' ').includes('border-transparent'), 'every variant has a border, so none moves the content')
	const html = await renderComponent(context, 'Item', `<Component title="Ana" variant="muted" size="sm" class="mine" bind:ui="{ title: 'my-title' }">${media}</Component>`)
	assert.match(html, /^<div class="[^"]*\bbg-ui-panel\b[^"]*\bgap-3\b[^"]* mine"/)
	assert.match(html, /<p[^>]*class="[^"]*\bfont-medium\b[^"]* my-title"/)
})

test('a group is a list of rows: a <ul role="list"> whose items are <li>, and rows that touch lose their corners', { timeout: 30_000 }, async (context) => {
	const html = await renderComponent(context, 'ItemGroup', '<Component aria-label="Team"><Item as="li" title="Ana" /><Item as="li" title="Luis" href="/luis" /></Component>', { also: ['Item'] })
	assert.match(html, /^<ul(?=[^>]*\srole="list")(?=[^>]*\saria-label="Team")[^>]*class="[^"]*\bflex-col\b/)
	assert.equal([...html.matchAll(/<li\b/g)].length, 2)
	assert.doesNotMatch(html, /<div[^>]*class="[^"]*\bborder-transparent\b/, 'the rows of a list are not divs')
	assert.match(html, /^<ul[^>]*class="[^"]*\[--ui-item-radius:0\]/, 'the group takes the corners of its rows')
	assert.match(html, /<li[^>]*class="[^"]*\brounded-\[var\(--ui-item-radius,var\(--ui-radius-md\)\)\]/, 'and a row reads them from the group')
	assert.match(html, /^<ul[^>]*class="[^"]*\[&amp;&gt;:not\(:last-child\)\]:border-b-ui-border/)
})

test('a spaced group keeps the corners of its rows, a card is a box, and an item alone is a div', async (context) => {
	const spaced = await renderComponent(context, 'ItemGroup', '<Component layout="spaced"><Item as="li" title="Ana" variant="outline" /></Component>', { also: ['Item'] })
	assert.match(spaced, /<ul[^>]*class="[^"]*\bgap-2\b/)
	assert.doesNotMatch(spaced, /--ui-item-radius:0/)
	const alone = await renderComponent(context, 'Item', '<Component title="Ana" />')
	assert.match(alone, /^<div\b/)
	const card = await renderComponent(context, 'ItemGroup', '<Component layout="card"><Item as="li" title="Ana" /></Component>', { also: ['Item'] })
	assert.match(card, /^<ul[^>]*class="(?=[^"]*\brounded-lg\b)(?=[^"]*\boverflow-hidden\b)(?=[^"]*\[--ui-item-radius:0\])/)
	assert.ok(itemGroupTheme({ layout: 'card' }).split(' ').includes('rounded-lg'))
})
