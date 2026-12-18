import assert from 'node:assert/strict'
import test from 'node:test'

import { menubarTheme } from '../dist/app/components/Menubar/theme.js'
import { menubarChecked, menubarKeys, menubarStop, menubarView, nextMenubarChecked, nextMenubarRadio } from '../dist/app/utils/menubar.js'
import { builtinMessages } from '../dist/app/utils/messages.js'
import { validateDefaults } from '../dist/defaults.js'
import { attribute, classes, renderGroup, tag, tags } from './helpers/group-render.mjs'

const components = ['Icon', 'Kbd', 'MenubarList', 'Menubar']

const script = `
const menus = [
	{
		label: 'Archivo',
		items: [
			{ label: 'Nuevo', shortcut: ['Ctrl', 'N'] },
			{ type: 'checkbox', name: 'grid', label: 'Cuadrícula' },
			{ separator: true },
			{ group: 'Zoom', items: [{ type: 'radio', name: 'zoom', value: '100', label: '100 %' }, { type: 'radio', name: 'zoom', value: '200', label: '200 %' }] },
			{ label: 'Compartir', items: [{ label: 'Enlace', href: '/enlace' }] },
			{ label: 'Docs', href: '/docs', target: '_blank' },
			{ label: 'Eliminar', color: 'danger', disabled: true },
		],
	},
	{ label: 'Editar', disabled: true, items: [{ label: 'Copiar' }] },
]
const checked = signal({ grid: true })
const radio = signal({ zoom: '200' })
`
const template = '<UIMenubar label="Aplicación" model:checked="checked" model:radio="radio" bind:menus="menus" />'

test('menubarView gives every list, trigger and submenu a stable id and splits the entries into runs', () => {
	const view = menubarView(
		[
			{
				label: 'A',
				items: [{ label: 'Uno' }, { label: 'Dos' }, { separator: true }, { group: 'G', items: [{ type: 'checkbox', name: 'x', label: 'Tres' }] }, { label: 'Sub', items: [{ label: 'Cuatro' }] }],
			},
			{ label: 'B', disabled: true, items: [] },
		],
		'bar',
	)
	assert.equal(view.length, 2)
	assert.equal(view[0].triggerId, 'bar-t0')
	assert.equal(view[0].list.id, 'bar-m0')
	assert.equal(view[0].list.labelledBy, 'bar-t0')
	assert.deepEqual(
		view[0].list.blocks.map((block) => [block.kind, block.label, block.rows.length]),
		[
			['section', undefined, 2],
			['separator', undefined, 0],
			['section', 'G', 1],
			['section', undefined, 1],
		],
	)
	assert.equal(view[0].list.indicator, true, 'a checkbox gives the list an indicator column')
	const [sub] = view[0].list.submenus
	assert.equal(sub.role, 'menuitem')
	assert.equal(sub.submenu?.sub, true)
	assert.equal(sub.submenu?.labelledBy, sub.id)
	assert.equal(sub.submenu?.id, `${sub.id}-menu`)
	assert.equal(view[1].list.indicator, false)
	// The same data gives the same ids, which is what lets the server and the browser agree.
	assert.deepEqual(menubarView([{ label: 'A', items: [{ label: 'Uno' }] }], 'x'), menubarView([{ label: 'A', items: [{ label: 'Uno' }] }], 'x'))
})

test('menubarView tells actions, links, checkboxes and radios apart, and only an enabled link keeps its destination', () => {
	const [menu] = menubarView(
		[
			{
				label: 'A',
				items: [{ label: 'Acción' }, { label: 'Enlace', href: '/a', target: '_blank' }, { label: 'Muerto', href: '/b', disabled: true }, { type: 'checkbox', name: 'c', label: 'Casilla' }, { type: 'radio', name: 'r', value: '1', label: 'Radio' }],
			},
		],
		'bar',
	)
	const rows = menu.list.blocks[0].rows
	assert.deepEqual(
		rows.map((row) => [row.kind, row.role, row.anchor]),
		[
			['action', 'menuitem', false],
			['link', 'menuitem', true],
			['link', 'menuitem', true],
			['checkbox', 'menuitemcheckbox', false],
			['radio', 'menuitemradio', false],
		],
	)
	assert.equal(rows[1].rel, 'noopener noreferrer')
	assert.equal(rows[2].link, undefined, 'a disabled link goes nowhere')
})

test('the shortcut is a list of keys, a text is one key, and the models change without mutating', () => {
	assert.deepEqual(menubarKeys(['Ctrl', 'N']), ['Ctrl', 'N'])
	assert.deepEqual(menubarKeys('F2'), ['F2'])
	assert.deepEqual(menubarKeys(undefined), [])
	assert.deepEqual(menubarKeys(''), [])
	const checked = { grid: true }
	assert.equal(menubarChecked(checked, 'grid'), true)
	assert.equal(menubarChecked(checked, 'ruler'), false)
	assert.equal(menubarChecked(undefined, 'grid'), false)
	assert.deepEqual(nextMenubarChecked(checked, 'grid'), { grid: false })
	assert.deepEqual(nextMenubarChecked(checked, 'ruler'), { grid: true, ruler: true })
	assert.deepEqual(checked, { grid: true })
	const radio = { zoom: '100' }
	assert.deepEqual(nextMenubarRadio(radio, 'zoom', '200'), { zoom: '200' })
	assert.deepEqual(nextMenubarRadio(undefined, 'zoom', '200'), { zoom: '200' })
	assert.deepEqual(radio, { zoom: '100' })
})

test('menubarStop picks the menu that Tab reaches', () => {
	assert.equal(menubarStop([true, false, false], undefined), 1)
	assert.equal(menubarStop([false, false], 1), 1)
	// A focused menu that became disabled is not a stop.
	assert.equal(menubarStop([true, false], 0), 1)
	assert.equal(menubarStop([true, true], undefined), -1)
})

test('UIMenubar renders a menubar of menuitem triggers that each open their menu, with no tabindex until it hydrates', { timeout: 30_000 }, async (context) => {
	const html = await renderGroup(context, components, template, { script })
	const bar = tag(html, /^<div role="menubar"/)
	assert.equal(attribute(bar, 'aria-label'), 'Aplicación')
	assert.ok(classes(bar).includes('inline-flex'))
	const triggers = tags(html, /data-menubar-trigger/)
	assert.equal(triggers.length, 2)
	for (const trigger of triggers) {
		assert.equal(attribute(trigger, 'role'), 'menuitem')
		assert.equal(attribute(trigger, 'aria-haspopup'), 'menu')
		assert.equal(attribute(trigger, 'aria-expanded'), 'false')
		assert.equal(attribute(trigger, 'type'), 'button')
		assert.equal(attribute(trigger, 'popovertarget'), attribute(trigger, 'aria-controls'))
		// Before hydrating every menu enters the Tab order: the roving tabindex needs the script.
		assert.equal(attribute(trigger, 'tabindex'), undefined)
	}
	assert.match(triggers[1], /\sdisabled/)
	// Each trigger opens a native popover with the menu role that the trigger names.
	const menus = tags(html, /^<div popover="auto" role="menu"/)
	assert.equal(menus.length, 3, 'two menus and one submenu')
	assert.equal(attribute(menus[0], 'id'), attribute(triggers[0], 'popovertarget'))
	assert.equal(attribute(menus[0], 'aria-labelledby'), attribute(triggers[0], 'id'))
	assert.ok(classes(menus[0]).includes('min-w-[var(--ui-menu-min-width,var(--ui-page-aside-width))]'), 'the look of the list of UIMenu')
	assert.equal(attribute(menus[0], 'tabindex'), '-1')
	assert.doesNotMatch(menus[0], /data-menubar-sub/)
	assert.match(menus[1], /data-menubar-sub/)
	assert.ok(classes(menus[1]).includes('[position-area:right_span-bottom]'), 'a submenu opens beside its item')
})

test('UIMenubar paints items, shortcuts, separators, labelled groups, checkboxes, radios and submenus with their ARIA', { timeout: 30_000 }, async (context) => {
	const html = await renderGroup(context, components, template, { script })
	assert.deepEqual(
		tags(html, /^<button\b(?=[^>]*\brole="menuitem(?:checkbox|radio)?")(?![^>]*\baria-haspopup)/).map((item) => attribute(item, 'role')),
		['menuitem', 'menuitemcheckbox', 'menuitemradio', 'menuitemradio', 'menuitem', 'menuitem'],
		'the buttons of both menus, in order, but the one that opens the submenu',
	)
	// Checkbox and radios follow the models.
	assert.equal(attribute(tag(html, /role="menuitemcheckbox"/), 'aria-checked'), 'true')
	assert.deepEqual(
		tags(html, /role="menuitemradio"/).map((radio) => attribute(radio, 'aria-checked')),
		['false', 'true'],
	)
	// The list has a column for the indicator, so every item keeps its width; a check is drawn only in the one that is on.
	assert.equal([...html.matchAll(/<span class="flex size-\(--ui-icon-size-sm\) flex-none items-center justify-center">/g)].length, 7)
	assert.equal([...html.matchAll(/class="size-1\.5 rounded-full bg-current"/g)].length, 1)
	// The shortcut is a combination of <kbd>.
	assert.equal([...html.matchAll(/<kbd class="meeko-ui-component[^"]*">(Ctrl|N)<\/kbd>/g)].length, 2)
	assert.match(html, /aria-hidden="true"[^>]*>\+<\/span>/)
	// A separator and a group with its label.
	assert.equal(tags(html, /^<div role="separator"/).length, 1)
	const group = tag(html, /^<div role="group"/)
	assert.match(html, new RegExp(`<span role="presentation" id="${attribute(group, 'aria-labelledby')}"[^>]*>Zoom</span>`))
	// An item that opens a submenu says so and points at it; its list is named by the item.
	const opener = tag(html, /^<button\b(?=[^>]*\bid="[^"]*-i\d+")(?=[^>]*\baria-haspopup="menu")/)
	assert.equal(attribute(opener, 'aria-expanded'), 'false')
	assert.equal(attribute(opener, 'popovertarget'), attribute(opener, 'aria-controls'))
	const submenu = tag(html, /data-menubar-sub/)
	assert.equal(attribute(submenu, 'id'), attribute(opener, 'popovertarget'))
	assert.equal(attribute(submenu, 'aria-labelledby'), attribute(opener, 'id'))
	// A disabled item is marked and still colored; a link is an <a>.
	const disabled = tag(html, /aria-disabled="true"/)
	assert.ok(classes(disabled).includes('tone-danger'), 'the color of UIMenu')
	const links = tags(html, /^<a\b(?=[^>]*\brole="menuitem")/)
	assert.equal(links.length, 2)
	assert.equal(attribute(links[0], 'rel'), 'noopener noreferrer')
	assert.equal(attribute(links[0], 'tabindex'), '-1')
})

test('ui.defaults.menubar adds classes, its slots are the ones the recipe has and the default label comes from the messages', { timeout: 30_000 }, async (context) => {
	assert.doesNotThrow(() => validateDefaults({ menubar: { class: 'mine', ui: { trigger: 'my-trigger' } } }))
	assert.throws(() => validateDefaults({ menubar: { ui: { nope: 'x' } } }))
	assert.deepEqual(Object.keys(menubarTheme.slots).sort(), ['base', 'chevron', 'dot', 'group', 'groupLabel', 'icon', 'indicator', 'item', 'label', 'menu', 'separator', 'shortcut', 'submenu', 'trigger', 'wrapper'])
	const html = await renderGroup(context, components, '<UIMenubar bind:menus="menus" />', { script, defaults: { menubar: { class: 'mine', ui: { trigger: 'my-trigger' } } } })
	const bar = tag(html, /^<div role="menubar"/)
	assert.ok(classes(bar).includes('mine'))
	assert.equal(attribute(bar, 'aria-label'), builtinMessages.es.menubar.label)
	assert.ok(classes(tag(html, /data-menubar-trigger/)).includes('my-trigger'))
	assert.equal(builtinMessages.es.menubar.label, 'Menú de la aplicación')
	assert.equal(builtinMessages.en.menubar.label, 'Application menu')
})
