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
	assert.match(html, /<a(?=[^>]*\shref="\/ana")(?=[^>]*\starget="_blank")(?=[^>]*\srel="noopener noreferrer")(?=[^>]*class="[^"]*after:absolute[^"]*after:inset-0)[^>]*>\s*Ana<span class="sr-only"[^>]*> \(se abre en una pestaña nueva\)<\/span><\/a>/)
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

test('with type="button" the title is a button stretched over the row that answers the pointer, and the actions stay outside it', { timeout: 30_000 }, async (context) => {
	const html = await renderComponent(context, 'Item', `<Component type="button" title="Ana" description="Design">${actions}</Component>`)
	assert.match(html, /<button(?=[^>]*\stype="button")(?=[^>]*class="[^"]*after:absolute[^"]*after:inset-0)[^>]*>\s*Ana\s*<\/button>/)
	assert.doesNotMatch(html, /<a\b/)
	assert.doesNotMatch(html, /aria-pressed/, 'an action button without selected is not a toggle')
	assert.match(html, /^<div[^>]*class="[^"]*hover:bg-ui-hover/)
	assert.match(html, /<\/button>[\s\S]*<button type="button">Invite<\/button>/, 'the actions come after the stretched button, not inside it')
})

test('selected marks the chosen row: aria-pressed on a button, aria-current="true" on a link, and the tone of color', { timeout: 30_000 }, async (context) => {
	const pressed = await renderComponent(context, 'Item', '<Component type="button" title="Ana" color="primary" bind:selected="true" />')
	assert.match(pressed, /<button[^>]*\saria-pressed="true"/)
	assert.match(pressed, /^<div class="(?=[^"]*\btone-primary\b)(?=[^"]*\bbg-tone-3\b)(?=[^"]*hover:bg-tone-4)[^"]*"/)
	assert.doesNotMatch(pressed, /hover:bg-ui-hover/, 'the neutral hover does not paint over a tinted selection')
	const released = await renderComponent(context, 'Item', '<Component type="button" title="Luis" bind:selected="false" />')
	assert.match(released, /<button[^>]*\saria-pressed="false"/)
	assert.doesNotMatch(released, /bg-ui-selected|bg-tone-3/)
	const linked = await renderComponent(context, 'Item', '<Component href="/ana" title="Ana" bind:selected="true" />')
	assert.match(linked, /<a(?=[^>]*\shref="\/ana")(?=[^>]*\saria-current="true")/)
	assert.match(linked, /^<div class="[^"]*\bbg-ui-selected\b/, 'without color, the neutral background of the selection')
	const unlinked = await renderComponent(context, 'Item', '<Component href="/ana" title="Ana" />')
	assert.doesNotMatch(unlinked, /aria-current/)
	assert.ok(itemTheme({ selected: true, variant: 'outline', color: 'success' }).base().split(' ').includes('border-tone-7'))
	assert.doesNotMatch(itemTheme({ color: 'success' }).base(), /bg-tone-3/, 'the color tints only a selected row')
})

test('headingLevel makes the title a heading, and as an article or a list item', { timeout: 30_000 }, async (context) => {
	const heading = await renderComponent(context, 'Item', '<Component as="article" href="/ana" title="Ana" bind:headingLevel="3" />')
	assert.match(heading, /^<article\b/)
	assert.match(heading, /<h3[^>]*class="[^"]*\bfont-medium\b[^"]*"[^>]*>\s*<a\b[^>]*>\s*Ana\s*<\/a>\s*<\/h3>/)
	const paragraph = await renderComponent(context, 'Item', '<Component title="Ana" />')
	assert.match(paragraph, /<p[^>]*>\s*Ana\s*<\/p>/)
	assert.doesNotMatch(paragraph, /<h[1-6]\b/)
})

test('the snippets title, meta, description and footer take the place of the text or join it', { timeout: 30_000 }, async (context) => {
	const html = await renderComponent(context, 'Item', '<Component href="/ana" description="Ignored"><snippet name="title">Ana <em>P.</em></snippet><snippet name="meta"><time datetime="2026-12-01">1 dic</time></snippet><snippet name="description">From <strong>Madrid</strong></snippet><snippet name="footer"><span data-badge="1">New</span></snippet></Component>')
	assert.match(html, /<a\b[^>]*>\s*Ana <em>P\.<\/em>\s*<\/a>/, 'the title snippet goes inside the link')
	assert.match(html, /<div[^>]*class="[^"]*\btext-xs\b[^"]*"[^>]*>\s*<time datetime="2026-12-01">1 dic<\/time>/)
	assert.match(html, /<div[^>]*class="[^"]*\btext-ui-muted\b[^"]*"[^>]*>\s*From <strong>Madrid<\/strong>/)
	assert.doesNotMatch(html, /Ignored/, 'the description snippet replaces the prop')
	assert.match(html, /<div[^>]*class="[^"]*\brelative\b[^"]*\bflex-wrap\b[^"]*"[^>]*>\s*<span data-badge="1">New<\/span>/)
	assert.match(html, /<\/a>[\s\S]*<span data-badge="1">/, 'the footer is after the link, above it')
})

test('size lg, orientation split and mediaVariant choose the recipe, and the side padding follows --ui-item-padding-x', () => {
	const large = itemTheme({ size: 'lg' })
	assert.ok(large.base().split(' ').includes('px-[var(--ui-item-padding-x,var(--ui-space-6))]'))
	assert.ok(large.title().split(' ').includes('font-semibold'))
	assert.ok(itemTheme().base().split(' ').includes('px-[var(--ui-item-padding-x,var(--ui-space-4))]'))
	const split = itemTheme({ orientation: 'split' })
	assert.ok(split.content().split(' ').includes('sm:grid'))
	assert.ok(split.description().split(' ').includes('sm:col-start-2'))
	assert.ok(itemTheme({ mediaVariant: 'plain' }).media().split(' ').includes('size-auto'))
	assert.ok(!itemTheme({ mediaVariant: 'plain' }).media().includes('--ui-item-media-size'), 'a plain medium has its own size')
	assert.ok(itemTheme({ mediaVariant: 'icon' }).media().split(' ').includes('bg-ui-control'))
	assert.ok(itemTheme({ mediaVariant: 'avatar' }).media().split(' ').includes('rounded-full'))
	assert.equal(itemTheme({ size: 'sm' }).base({ class: 'px-0' }).match(/\bpx-/g).length, 1, 'a class of the instance replaces the side padding')
})

test('a group can be an ordered list with a name, closed by lines, in columns and flush with the text around it', { timeout: 30_000 }, async (context) => {
	const html = await renderComponent(context, 'ItemGroup', '<Component as="ol" label="Steps" bordered flush bind:columns="2"><Item as="li" title="One" /><Item as="li" title="Two" /></Component>', { also: ['Item'] })
	assert.match(html, /^<ol(?=[^>]*\srole="list")(?=[^>]*\saria-label="Steps")[^>]*class="(?=[^"]*\bmd:grid-cols-2\b)(?=[^"]*\bborder-y-\(length:--ui-border-width\))(?=[^"]*\[--ui-item-padding-x:0\])/)
	assert.match(html, /^<ol[^>]*class="[^"]*\[&amp;&gt;\*\]:border-t-ui-border/, 'in a grid every cell opens with its line')
	assert.doesNotMatch(html, /^<ol[^>]*class="[^"]*:not\(:last-child\)/, 'and none draws the line under it')
	assert.match(html, /^<ol[^>]*class="[^"]*\bborder-t-0\b/, 'the first line is the one of the list')
	assert.equal([...html.matchAll(/<li\b/g)].length, 2)
	const spaced = itemGroupTheme({ layout: 'spaced', columns: 3 })
	assert.ok(spaced.split(' ').includes('lg:grid-cols-3'))
	assert.doesNotMatch(spaced, /border-t-ui-border|border-b-ui-border/, 'a spaced grid has no lines')
	assert.match(itemGroupTheme(), /\[&>:not\(:last-child\)\]:border-b-ui-border/, 'one divided column keeps its lines')
})
