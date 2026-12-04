import assert from 'node:assert/strict'
import test from 'node:test'

import { sidebarTheme } from '../dist/app/theme/index.js'
import { validateDefaults } from '../dist/defaults.js'
import { attribute, classes, tag, tags } from './helpers/group-render.mjs'
import { renderComponent as render } from './helpers/render-ssr.mjs'

const script = `
	const groups = [
		{ title: 'Trabajo', items: [
			{ label: 'Inicio', href: '/', icon: 'M2 2h12v12H2z' },
			{ label: 'Proyectos', href: '/projects', badge: 12, action: { label: 'Nuevo proyecto', icon: 'M8 3v10', onSelect() {} } },
			{ label: 'Salir', onSelect() {} },
		] },
		{ items: [{ label: 'Ajustes', href: '/settings', current: true }] },
	]
	const folded = signal(true)
`
// SidebarGroups imports its sibling SidebarItem: the helper only follows the imports of the folders above.
const renderComponent = (context, name, template, options = {}) => render(context, name, template, { ...options, also: ['SidebarItem'] })
const desktop = (html) => html.split('<dialog')[0]

test('UISidebar paints a navigation with a titled list per group, aria-current and the buttons of the items', async (context) => {
	const html = await renderComponent(context, 'Sidebar', '<Component bind:groups="groups" current="/projects" label="Principal" />', { script })
	const nav = tag(desktop(html), /^<nav\b/)
	assert.equal(attribute(nav, 'aria-label'), 'Principal')
	assert.match(html, /<p[^>]* id="[^"]*-title-0"[^>]*>\s*Trabajo\s*<\/p>/)
	const lists = tags(desktop(html), /^<ul\b/)
	assert.equal(lists.length, 2)
	assert.ok(attribute(lists[0], 'aria-labelledby')?.endsWith('-title-0'))
	assert.equal(attribute(lists[1], 'aria-labelledby'), undefined, 'a group without title has a list without name')
	// The page is the one of `current`, unless an item says otherwise.
	const links = tags(desktop(html), /^<a\b/)
	assert.deepEqual(
		links.map((link) => [attribute(link, 'href'), attribute(link, 'aria-current')]),
		[
			['/', undefined],
			['/projects', 'page'],
			['/settings', 'page'],
		],
	)
	// Without a destination an item is a button, and the action of the row is another one, outside the link.
	assert.ok(tags(desktop(html), /^<button\b/).some((button) => attribute(button, 'type') === 'button' && attribute(button, 'aria-label') === 'Nuevo proyecto'))
	assert.match(desktop(html), /<span[^>]*>\s*Salir\s*<\/span>/)
	assert.match(desktop(html), /<span[^>]*>\s*12\s*<\/span>/)
})

test('UISidebar expanded: state, fold button with aria-expanded and aria-controls, and the width of the recipe', async (context) => {
	const html = await renderComponent(context, 'Sidebar', '<Component bind:groups="groups" shortcut />', { script })
	const root = tag(html, /^<div[^>]*data-state=/)
	assert.equal(attribute(root, 'data-state'), 'expanded')
	assert.equal(attribute(root, 'data-side'), 'start')
	assert.equal(attribute(root, 'data-collapsible'), 'icon')
	assert.ok(classes(root).includes('w-(--ui-sidebar-width)'))
	const toggle = tag(html, /aria-controls=/)
	assert.equal(attribute(toggle, 'aria-expanded'), 'true')
	assert.equal(attribute(toggle, 'aria-label'), 'Plegar la barra lateral')
	assert.equal(attribute(toggle, 'aria-keyshortcuts'), 'Control+B Meta+B')
	assert.ok(html.includes(`id="${attribute(toggle, 'aria-controls')}"`), 'it controls the panel')
	// No tooltip when it is expanded: the text of the item is there.
	assert.doesNotMatch(desktop(html), /role="tooltip"/)
})

test('UISidebar collapsed is a rail the server paints: icons with a tooltip each, the text only for readers', async (context) => {
	const html = await renderComponent(context, 'Sidebar', '<Component bind:groups="groups" model:collapsed="folded" />', { script, also: [] })
	const root = tag(html, /^<div[^>]*data-state=/)
	assert.equal(attribute(root, 'data-state'), 'collapsed')
	assert.ok(classes(root).includes('w-(--ui-sidebar-width-icon)'))
	assert.ok(!classes(root).includes('w-(--ui-sidebar-width)'))
	const toggle = tag(html, /aria-controls=/)
	assert.equal(attribute(toggle, 'aria-expanded'), 'false')
	assert.equal(attribute(toggle, 'aria-label'), 'Desplegar la barra lateral')
	// One tooltip per item, with its label; the text of the link stays, hidden but readable.
	const tips = tags(desktop(html), /role="tooltip"/)
	assert.equal(tips.length, 4)
	assert.match(desktop(html), /role="tooltip"[^>]*>\s*Proyectos/)
	assert.ok(tags(desktop(html), /^<span[^>]*sr-only[^>]*>/).length >= 4)
	// The badge and the action leave the rail; an item without an icon shows its initial.
	assert.doesNotMatch(desktop(html), /aria-label="Nuevo proyecto"/)
	assert.match(desktop(html), /aria-hidden="true"[^>]*>\s*S\s*<\/span>/)
	// A folded link keeps its destination and its page.
	assert.equal(attribute(tag(desktop(html), /href="\/settings"/), 'aria-current'), 'page')
})

test('UISidebar `collapsible`: offcanvas leaves the tab order, none never folds and has no button', async (context) => {
	const off = await renderComponent(context, 'Sidebar', '<Component collapsible="offcanvas" bind:groups="groups" model:collapsed="folded" />', { script })
	const root = tag(off, /^<div[^>]*data-state=/)
	assert.equal(attribute(root, 'data-state'), 'collapsed')
	assert.ok(classes(root).includes('invisible') && classes(root).includes('w-0'))
	assert.doesNotMatch(desktop(off), /role="tooltip"/, 'it is not a rail: nothing to point at')
	const none = await renderComponent(context, 'Sidebar', '<Component collapsible="none" bind:groups="groups" model:collapsed="folded" />', { script })
	assert.equal(attribute(tag(none, /^<div[^>]*data-state=/), 'data-state'), 'expanded', 'a sidebar that does not fold is never folded')
	assert.doesNotMatch(desktop(none), /aria-controls=/)
})

test('UISidebar on the end side: the border, the order and the side of the drawer', async (context) => {
	const html = await renderComponent(context, 'Sidebar', '<Component side="end" bind:groups="groups" />', { script })
	const root = tag(html, /^<div[^>]*data-state=/)
	assert.equal(attribute(root, 'data-side'), 'end')
	assert.ok(classes(root).includes('order-last'))
	assert.ok(classes(root).includes('border-s-ui-border'))
})

test('UISidebar carries its narrow screens in a UIDrawer with the button that opens it', async (context) => {
	const html = await renderComponent(context, 'Sidebar', '<Component bind:groups="groups"><snippet name="header" params="collapsed"><b>Marca</b></snippet><snippet name="footer" params="collapsed"><i>Ana</i></snippet></Component>', { script })
	const open = tag(html, /command="show-modal"/)
	assert.equal(attribute(open, 'aria-label'), 'Abrir la barra lateral')
	assert.equal(attribute(open, 'aria-haspopup'), 'dialog')
	const dialog = tag(html, /^<dialog\b/)
	assert.equal(attribute(open, 'commandfor'), attribute(dialog, 'id'))
	// The groups, the header and the footer are in the panel and in the drawer; the drawer's ones are a navigation too.
	assert.equal(tags(html, /^<nav\b/).length, 2)
	assert.equal((html.match(/<b[^>]*>Marca<\/b>/g) ?? []).length, 2)
	assert.equal((html.match(/<i[^>]*>Ana<\/i>/g) ?? []).length, 2)
	// The bar is only for narrow screens, and the panel only for wide ones.
	assert.equal(tags(html, /^<div[^>]*class="[^"]*\bmax-sidebar:flex\b/).length, 1)
	assert.ok(tags(html, /^<div[^>]*class="[^"]*\bmax-sidebar:hidden\b/).length >= 1, 'the panel leaves below the breakpoint')
})

test('UISidebar `item` and `trigger` snippets replace the inside of the item and the button of the bar', async (context) => {
	const html = await renderComponent(
		context,
		'Sidebar',
		`<Component bind:groups="groups">
			<snippet name="item" params="item, current"><em>{item.label}{current ? '*' : ''}</em></snippet>
			<snippet name="trigger" params="id"><button type="button" bind:commandfor="id" command="show-modal">Menú propio</button></snippet>
		</Component>`,
		{ script },
	)
	assert.match(desktop(html), /<em[^>]*>Inicio<\/em>/)
	assert.match(desktop(html), /<em[^>]*>Ajustes\*<\/em>/)
	assert.match(html, /Menú propio/)
	assert.doesNotMatch(html, /aria-label="Abrir la barra lateral"/)
})

test('UISidebar: ui.defaults, the recipe and the messages', async () => {
	assert.doesNotThrow(() => validateDefaults({ sidebar: { class: 'x', ui: { link: 'y' } } }))
	assert.ok(sidebarTheme().base().includes('sticky'))
	const rail = sidebarTheme({ collapsed: true, collapsible: 'icon' })
	assert.ok(rail.label().includes('sr-only'))
	assert.ok(rail.badge().includes('hidden'))
	assert.ok(!sidebarTheme({ collapsed: true, collapsible: 'none' }).label().includes('sr-only'))
	assert.ok(sidebarTheme({ side: 'end' }).base().includes('order-last'))
})
