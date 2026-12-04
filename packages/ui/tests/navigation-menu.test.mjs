import assert from 'node:assert/strict'
import test from 'node:test'

import { navigationMenuColumns as columnClasses, navigationMenuTheme } from '../dist/app/components/NavigationMenu/theme.js'
import { builtinMessages } from '../dist/app/utils/messages.js'
import { navigationMenuColumns, navigationMenuView, navigationMenuWait } from '../dist/app/utils/navigation-menu.js'
import { validateDefaults } from '../dist/defaults.js'
import { attribute, classes, renderGroup, tag, tags } from './helpers/group-render.mjs'

const components = ['Icon', 'ItemLink', 'NavigationMenu']

const script = `
const items = [
	{ label: 'Inicio', href: '/' },
	{ label: 'Producto', columns: 2, items: [{ label: 'Componentes', description: 'Con teclado y sin JavaScript.', href: '/components', icon: 'M2 2h4' }, { label: 'Temas', href: '/themes', target: '_blank' }] },
	{ label: 'Blog', href: '/blog', current: true },
]
`

test('navigationMenuView tells links from panels and gives each panel its ids and columns', () => {
	const view = navigationMenuView(
		[
			{ label: 'A', href: '/a' },
			{ label: 'B', columns: 3, items: [{ label: 'B1', href: '/b1' }] },
			{ label: 'C', columns: 9, items: [] },
		],
		'nav',
	)
	assert.deepEqual(
		view.map((entry) => [entry.panel === undefined, entry.columns]),
		[
			[true, 1],
			[false, 3],
			[false, 1],
		],
	)
	assert.equal(view[1].triggerId, 'nav-t1')
	assert.equal(view[1].panelId, 'nav-p1')
	assert.equal(navigationMenuColumns(2), 2)
	assert.equal(navigationMenuColumns('2'), 1)
	assert.equal(navigationMenuColumns(undefined), 1)
})

test('the waits of openOnHover are milliseconds, and what is not a wait is none', () => {
	assert.equal(navigationMenuWait(undefined, 150), 150)
	assert.equal(navigationMenuWait(80, 150), 80)
	assert.equal(navigationMenuWait(Number.NaN, 150), 0)
	assert.equal(navigationMenuWait(-5, 150), 0)
	assert.equal(navigationMenuWait(Number.POSITIVE_INFINITY, 150), 0)
})

test('UINavigationMenu is a nav with a list: links of the first level work as they are, and a panel is a button with a popover', { timeout: 30_000 }, async (context) => {
	const html = await renderGroup(context, components, '<UINavigationMenu label="Principal" current="/" bind:items="items" />', { script })
	const nav = tag(html, /^<nav/)
	assert.equal(attribute(nav, 'aria-label'), 'Principal')
	assert.doesNotMatch(html, /role="menu/, 'it is a disclosure navigation, not a menu')
	assert.equal(tags(html, /^<ul/).length, 2, 'the list of the bar and the grid of the panel')
	assert.equal(tags(html, /data-navigation-item/).length, 3)
	// The links of the first level are anchors: they work without JavaScript, and the current one says so.
	const home = tag(html, /^<a href="\/"/)
	assert.equal(attribute(home, 'aria-current'), 'page')
	assert.doesNotMatch(tag(html, /^<a href="\/components"/), /aria-current/)
	// The button of a panel is a native invoker with the disclosure attributes.
	const trigger = tag(html, /data-navigation-trigger/)
	assert.equal(attribute(trigger, 'type'), 'button')
	assert.equal(attribute(trigger, 'aria-expanded'), 'false')
	assert.equal(attribute(trigger, 'aria-controls'), attribute(trigger, 'popovertarget'))
	assert.doesNotMatch(trigger, /aria-haspopup/, 'a disclosure does not claim to be a menu')
	const panel = tag(html, /data-navigation-panel/)
	assert.equal(attribute(panel, 'popover'), 'auto')
	assert.equal(attribute(panel, 'id'), attribute(trigger, 'popovertarget'))
	assert.ok(classes(panel).includes(columnClasses[2].panel), 'the width of two columns')
	assert.ok(classes(panel).includes('p-2'), 'the padding of the panel wins over the one of the popover')
	assert.ok(!classes(panel).includes('p-1'))
})

test('the entries of a panel are rows of UIItem with a title that is a link, its description and its icon', { timeout: 30_000 }, async (context) => {
	const html = await renderGroup(context, components, '<UINavigationMenu bind:items="items" />', { script })
	const link = tag(html, /^<a href="\/components"/)
	assert.ok(classes(link).includes('after:absolute'), 'the link is stretched over the row')
	assert.match(html, /<a href="\/components"[^>]*>Componentes<\/a><\/p><p[^>]*>Con teclado y sin JavaScript\.<\/p>/)
	assert.match(html, /<svg[^>]*><path d="M2 2h4">/, 'the icon in the medium of the row')
	const themes = tag(html, /^<a href="\/themes"/)
	assert.equal(attribute(themes, 'target'), '_blank')
	assert.equal(attribute(themes, 'rel'), 'noopener noreferrer')
	// The flag of its own decides if a link is the current page, whatever the path.
	assert.match(html, /<a[^>]*aria-current="page"[^>]*>Blog<\/a>/)
})

test('ui.defaults.navigationMenu adds classes, the slots are the ones of the recipe and the default label comes from the messages', { timeout: 30_000 }, async (context) => {
	assert.doesNotThrow(() => validateDefaults({ navigationMenu: { class: 'mine', ui: { trigger: 'my-trigger' } } }))
	assert.throws(() => validateDefaults({ navigationMenu: { ui: { nope: 'x' } } }))
	assert.deepEqual(Object.keys(navigationMenuTheme.slots).sort(), ['base', 'chevron', 'description', 'entry', 'grid', 'icon', 'item', 'link', 'list', 'panel', 'title', 'trigger'])
	const html = await renderGroup(context, components, '<UINavigationMenu bind:items="items" />', { script, defaults: { navigationMenu: { class: 'mine', ui: { trigger: 'my-trigger', link: 'my-link' } } } })
	const nav = tag(html, /^<nav/)
	assert.ok(classes(nav).includes('mine'))
	assert.equal(attribute(nav, 'aria-label'), builtinMessages.es.navigationMenu.label)
	assert.ok(classes(tag(html, /data-navigation-trigger/)).includes('my-trigger'))
	assert.ok(classes(tag(html, /^<a href="\/"/)).includes('my-link'))
	assert.equal(builtinMessages.es.navigationMenu.label, 'Navegación principal')
	assert.equal(builtinMessages.en.navigationMenu.label, 'Main navigation')
})

test('a panel snippet replaces the grid of links', { timeout: 30_000 }, async (context) => {
	const html = await renderGroup(context, components, '<UINavigationMenu bind:items="items"><snippet name="panel" params="item"><p data-featured>{item.label}</p></snippet></UINavigationMenu>', { script })
	assert.match(html, /<p data-featured[^>]*>Producto<\/p>/)
	assert.equal(tags(html, /^<ul/).length, 1, 'no grid')
})
