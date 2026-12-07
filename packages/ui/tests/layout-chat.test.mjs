import assert from 'node:assert/strict'
import test from 'node:test'

import { attribute, classes, renderGroup, tag, tags } from './helpers/group-render.mjs'

/** Renders <UILayoutChat> with `attributes` and the zones of `zones`, in SSR. */
const render = (context, attributes = '', zones = '', defaults) => renderGroup(context, ['LayoutChat'], `<UILayoutChat ${attributes}>${zones}<p>Messages</p></UILayoutChat>`, { defaults })

const header = '<snippet name="header"><strong>Chat</strong></snippet>'
const sidebar = '<snippet name="sidebar"><nav>Chats</nav></snippet>'
const composer = '<snippet name="composer"><form>Write</form></snippet>'

test('UILayoutChat: the page has one focusable main with its skip link, in the order sidebar, header, messages, composer', async (context) => {
	const html = await render(context, 'lang="es" data-shell="app"', sidebar + header + composer)
	assert.equal(tags(html, /^<main\b/).length, 1)
	const main = tag(html, /^<main\b/)
	assert.equal(attribute(main, 'id'), 'contenido')
	assert.equal(attribute(main, 'tabindex'), '-1')
	assert.equal(attribute(tag(html, /^<a\b/), 'href'), '#contenido')
	const root = tag(html, /^<div\b/)
	assert.ok(classes(root).includes('h-dvh') && classes(root).includes('overflow-hidden'))
	assert.equal(attribute(root, 'data-shell'), 'app')
	const order = ['Saltar al contenido', '<nav>Chats</nav>', '<strong>Chat</strong>', '<p>Messages</p>', '<form>Write</form>'].map((text) => html.indexOf(text))
	assert.ok(
		order.every((at, index) => at >= 0 && (index === 0 || at > order[index - 1])),
		`the zones keep their order: ${order}`,
	)
	// The sidebar is a child of the row, without a wrapper; the bar does not stick, because nothing scrolls under it.
	assert.ok(html.indexOf('<nav>Chats</nav>') < html.indexOf('<header'))
	assert.ok(!classes(tag(html, /^<header\b/)).includes('sticky'))
})

test('UILayoutChat: embedded fills its parent with a labelled section, without main or skip link', async (context) => {
	const html = await render(context, 'embedded label="Chat con Ana" mainId="x"')
	assert.equal(tags(html, /^<main\b/).length, 0)
	assert.equal(tags(html, /^<a\b/).length, 0)
	const section = tag(html, /^<section\b/)
	assert.equal(attribute(section, 'aria-label'), 'Chat con Ana')
	assert.equal(attribute(section, 'id'), undefined)
	assert.equal(attribute(section, 'tabindex'), undefined)
	assert.ok(classes(tag(html, /^<div\b/)).includes('h-full'))
	assert.ok(!classes(tag(html, /^<div\b/)).includes('h-dvh'))
	// Without a label the section has no name; mainId, mainLang and skipLabel only count on the page.
	assert.equal(attribute(tag(await render(context, 'embedded'), /^<section\b/), 'aria-label'), undefined)
})

test('UILayoutChat: mainId, mainLang and skipLabel', async (context) => {
	const html = await render(context, 'mainId="main" mainLang="en" skipLabel="Ir al texto"')
	assert.equal(attribute(tag(html, /^<main\b/), 'id'), 'main')
	assert.equal(attribute(tag(html, /^<main\b/), 'lang'), 'en')
	assert.equal(attribute(tag(html, /^<a\b/), 'href'), '#main')
	assert.match(html, /<a[^>]*>\s*Ir al texto\s*<\/a>/)
})

test('UILayoutChat: sidebarId paints the button of the drawer, only for narrow screens, and the header is the same as the dashboard one', async (context) => {
	const html = await render(context, 'sidebarId="chats"')
	const button = tag(html, /^<button\b/)
	assert.equal(attribute(button, 'command'), 'show-modal')
	assert.equal(attribute(button, 'commandfor'), 'chats-drawer')
	assert.equal(attribute(button, 'aria-label'), 'Abrir la barra lateral')
	assert.ok(classes(button).includes('sidebar:hidden'))
	assert.ok(classes(tag(html, /^<header\b/)).includes('sidebar:hidden'), 'without the header snippet the bar exists only for the button')
	const named = await render(context, 'sidebarId="chats" menuLabel="Menú"', header)
	assert.equal(attribute(tag(named, /^<button\b/), 'aria-label'), 'Menú')
	assert.ok(!classes(tag(named, /^<header\b/)).includes('sidebar:hidden'))
	assert.equal(tags(await render(context), /^<header\b/).length, 0)
})

test('UILayoutChat: the composer zone exists only with its snippet, anchored below the messages', async (context) => {
	assert.ok(!(await render(context)).includes('pb-[max('))
	const html = await render(context, '', composer)
	const zone = tag(html, /pb-\[max\(/)
	assert.ok(classes(zone).includes('shrink-0'))
	assert.ok(classes(zone).includes('pb-[max(var(--ui-space-4),env(safe-area-inset-bottom))]'))
	assert.ok(classes(zone).includes('px-(--ui-layout-chat-margin)'))
})

test('UILayoutChat: width and gutter set the side margin of the column and the messages take it as their padding', async (context) => {
	const lookup = (value) => `[--ui-layout-chat-${value}`
	const html = await render(context, '')
	// The column computes the margin; the zone of the messages hands it to the list of <UIMessageScroller>.
	const column = classes(tag(html, /--ui-layout-chat-margin:max/))
	assert.ok(column.includes('[--ui-layout-chat-margin:max(var(--ui-layout-chat-gutter),calc((100%_-_var(--ui-layout-chat-width))/2))]'))
	assert.ok(classes(tag(html, /^<main\b/)).includes('[--ui-message-scroller-padding-inline:var(--ui-layout-chat-margin)]'))
	for (const [attributes, width, gutter] of [
		['', 'var(--ui-container-max-width,var(--ui-container-md))', 'var(--ui-container-gutter,var(--ui-container-gutter-md))'],
		['width="xl" gutter="lg"', 'var(--ui-container-max-width,var(--ui-container-xl))', 'var(--ui-container-gutter,var(--ui-container-gutter-lg))'],
		['width="full" gutter="none"', 'var(--ui-container-max-width,100%)', 'var(--ui-container-gutter,calc(var(--ui-space-1)*0))'],
	]) {
		const found = classes(tag(await render(context, attributes), /--ui-layout-chat-margin:max/))
		assert.ok(found.includes(`${lookup('width')}:${width}]`), `${attributes}: ${found}`)
		assert.ok(found.includes(`${lookup('gutter')}:${gutter}]`), `${attributes}: ${found}`)
	}
})

test('UILayoutChat: class, ui and ui.defaults reach their slots, the instance last', async (context) => {
	const defaults = { layoutChat: { class: 'app-shell', ui: { main: 'app-main', header: 'app-header' } } }
	const html = await render(context, "class=\"mine\" bind:ui=\"{ main: 'my-main', column: 'my-column', composer: 'my-composer' }\"", header + composer, defaults)
	const root = classes(tag(html, /^<div\b/))
	assert.ok(root.includes('app-shell') && root.includes('mine') && root.indexOf('app-shell') < root.indexOf('mine'))
	assert.ok(classes(tag(html, /^<main\b/)).includes('app-main') && classes(tag(html, /^<main\b/)).includes('my-main'))
	assert.ok(classes(tag(html, /my-column/)).includes('flex-col'))
	assert.ok(classes(tag(html, /my-composer/)).includes('shrink-0'))
	assert.ok(classes(tag(html, /^<header\b/)).includes('app-header'))
})
