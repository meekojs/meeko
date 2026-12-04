import assert from 'node:assert/strict'
import test from 'node:test'

import { builtinMessages } from '../dist/app/utils/messages.js'
import { validateDefaults } from '../dist/defaults.js'
import { element, render } from './helpers/render-basic.mjs'

const page = (context, template, options) => render(context, ['Icon', 'Popover', 'Menu', 'Kbd', 'ContextMenu'], template, options)
const attribute = (markup, name) => new RegExp(`\\s${name}="([^"]*)"`).exec(markup)?.[1]
const tags = (html, pattern) => [...html.matchAll(/<[a-z][^>]*>/g)].map(([value]) => value).filter((value) => pattern.test(value))

const items = `[
	{ label: 'Renombrar', value: 'rename', shortcut: 'F2', icon: 'M2 2h4' },
	{ label: 'Copiar', shortcut: 'Ctrl+Shift+C' },
	{ label: 'Ajustes', href: '/settings' },
	{ label: 'Archivar', disabled: true },
	{ separator: true },
	{ label: 'Eliminar', color: 'danger' },
]`

test('UIContextMenu renders the zone and the list of UIMenu, closed, with a point as its trigger', { timeout: 60_000 }, async (context) => {
	const html = await page(context, `<UIContextMenu class="mine" bind:items="${items}"><p>Zona</p></UIContextMenu>`)
	const zone = element(html, 'div')
	assert.ok(zone.classes.includes('block') && zone.classes.includes('mine'))
	assert.equal(zone.attributes.tabindex, undefined, 'the zone is not a tab stop by itself')
	assert.match(html, /<div[^>]*><p>Zona<\/p><\/div>/)
	const menu = tags(html, /role="menu"/)[0]
	assert.match(menu, /^<span/)
	assert.equal(attribute(menu, 'popover'), 'auto')
	assert.equal(attribute(menu, 'aria-label'), builtinMessages.es.contextMenu.label)
	assert.equal(attribute(menu, 'aria-labelledby'), undefined, 'the point has no name to lend')
	// It tries the opposite corner too, and does not catch the pointer while it leaves.
	for (const name of ['[position-try-fallbacks:flip-block,flip-inline,flip-block_flip-inline]', 'not-open:pointer-events-none']) assert.ok(attribute(menu, 'class').split(' ').includes(name), name)
	const point = tags(html, /data-menu=/)[0]
	assert.match(point, /^<span/)
	assert.equal(attribute(point, 'aria-hidden'), 'true')
	assert.equal(attribute(point, 'data-menu'), attribute(menu, 'id'))
	for (const name of ['fixed', 'size-0', 'pointer-events-none']) assert.ok(attribute(point, 'class').split(' ').includes(name), name)
	assert.equal(attribute(point, 'popovertarget'), undefined)
	assert.equal(attribute(point, 'aria-haspopup'), undefined)
	// The same items as UIMenu: actions, links, disabled ones and separators.
	assert.equal(tags(html, /role="menuitem"/).length, 5)
	assert.equal(tags(html, /role="separator"/).length, 1)
	assert.equal(attribute(tags(html, /role="menuitem"/)[2], 'href'), '/settings')
	assert.equal(attribute(tags(html, /role="menuitem"/)[3], 'aria-disabled'), 'true')
})

test('UIContextMenu shows the shortcut of an item with UIKbd, one key per part', { timeout: 60_000 }, async (context) => {
	const html = await page(context, `<UIContextMenu bind:items="${items}"><p>Zona</p></UIContextMenu>`)
	assert.match(html, /<span[^>]*>Renombrar<\/span><kbd[^>]*><kbd[^>]*>F2<\/kbd><\/kbd>/)
	assert.deepEqual(
		[...html.matchAll(/<kbd[^>]*>([^<]+)<\/kbd>/g)].map(([, text]) => text),
		['F2', 'Ctrl', 'Shift', 'C'],
	)
	assert.match(html, /<svg[^>]*aria-hidden="true"[^>]*>\s*<path d="M2 2h4"/, 'the icon of an item')
})

test('UIContextMenu with focusable puts the zone in the tab order, with the ring of the focus', { timeout: 60_000 }, async (context) => {
	const html = await page(context, '<UIContextMenu focusable disabled bind:items="[{ label: \'Uno\' }]" label="Acciones de la fila"><p>Zona</p></UIContextMenu>')
	const zone = element(html, 'div')
	assert.equal(zone.attributes.tabindex, '0')
	assert.ok(zone.classes.includes('rounded-md'))
	assert.ok(zone.classes.some((name) => name.startsWith('focus-visible:outline')))
	assert.equal(attribute(tags(html, /role="menu"/)[0], 'aria-label'), 'Acciones de la fila')
})

test('the snippet item replaces the inside of an item of UIContextMenu', { timeout: 60_000 }, async (context) => {
	const html = await page(context, '<UIContextMenu bind:items="[{ label: \'Uno\', shortcut: \'F2\' }]"><p>Zona</p><snippet name="item" params="item"><b>{item.label}!</b></snippet></UIContextMenu>')
	assert.match(html, /role="menuitem"[^>]*><b[^>]*>Uno!<\/b><\/button>/)
	assert.ok(!html.includes('<kbd'))
})

test('ui.defaults.contextMenu gives class and ui, and it is validated; the messages are in both languages', { timeout: 60_000 }, async (context) => {
	const defaults = { contextMenu: { class: 'app-zone', ui: { menu: 'app-menu', anchor: 'app-point' } } }
	validateDefaults(defaults)
	const html = await page(context, '<UIContextMenu bind:items="[{ label: \'Uno\' }]"><p>Zona</p></UIContextMenu>', { defaults })
	assert.ok(element(html, 'div').classes.includes('app-zone'))
	assert.ok(
		attribute(tags(html, /role="menu"/)[0], 'class')
			.split(' ')
			.includes('app-menu'),
	)
	assert.ok(
		attribute(tags(html, /data-menu=/)[0], 'class')
			.split(' ')
			.includes('app-point'),
	)
	assert.throws(() => validateDefaults({ contextMenu: { ui: { nothing: 'x' } } }), /contextMenu/)
	assert.equal(builtinMessages.es.contextMenu.label, 'Menú contextual')
	assert.equal(builtinMessages.en.contextMenu.label, 'Context menu')
})
