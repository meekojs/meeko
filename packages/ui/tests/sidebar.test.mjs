import assert from 'node:assert/strict'
import test from 'node:test'

import { sidebarTheme } from '../dist/app/theme/index.js'
import { icons as builtinIcons } from '../dist/app/utils/icons.js'
import { offcanvasSidebarHint } from '../dist/app/utils/navigation.js'
import { validateDefaults } from '../dist/defaults.js'
import { attribute, classes, tag, tags, wrapperOf } from './helpers/group-render.mjs'
import { renderComponent } from './helpers/render-ssr.mjs'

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

test('the footer of UISidebar draws the only line over it: the first thing in it loses its own top border', async (context) => {
	const html = await renderComponent(context, 'Sidebar', '<Component bind:groups="groups"><snippet name="footer" params="collapsed"><div class="border-t">Ana</div></snippet></Component>', { script })
	const footer = tags(html, /^<div[^>]*class="[^"]*\bborder-t-ui-border\b/)[0]
	assert.ok(classes(footer).includes('border-t-(length:--ui-border-width)'))
	assert.ok(
		classes(footer)
			.map((value) => value.replaceAll('&gt;', '>').replaceAll('&amp;', '&'))
			.includes('[&>:first-child]:border-t-0'),
	)
})

test('UISidebar: the icon of an item is a name of the package or a stroke, and a name of a collection draws nothing', async (context) => {
	const icons = `const groups = [{ items: [{ label: 'A', href: '/a', icon: 'close' }, { label: 'B', href: '/b', icon: 'M2 2h4' }, { label: 'C', href: '/c', icon: 'lucide:pencil' }] }]`
	const html = await renderComponent(context, 'Sidebar', '<Component bind:groups="groups" collapsible="none" />', { script: icons })
	const drawn = [...html.matchAll(/<path d="([^"]*)"/g)].map(([, d]) => d)
	assert.ok(drawn.includes(builtinIcons.close) && drawn.includes('M2 2h4'))
	assert.ok(!drawn.includes('lucide:pencil'), 'a name is not a stroke: no broken <path>')
})

test('a UISidebar group with `only` is in the wide bar or in the drawer, and one without it is in both', async (context) => {
	const only = `const groups = [
		{ items: [{ label: 'Siempre', href: '/' }] },
		{ only: 'bar', items: [{ label: 'SoloBarra', href: '/bar' }] },
		{ only: 'drawer', items: [{ label: 'SoloCajon', href: '/drawer' }] },
	]`
	const html = await renderComponent(context, 'Sidebar', '<Component bind:groups="groups" />', { script: only })
	const wide = desktop(html)
	const narrow = html.slice(wide.length)
	for (const [part, expected] of [
		[wide, ['Siempre', 'SoloBarra']],
		[narrow, ['Siempre', 'SoloCajon']],
	]) {
		for (const label of ['Siempre', 'SoloBarra', 'SoloCajon']) assert.equal(part.includes(label), expected.includes(label), label)
	}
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

const nested = `
	const groups = [
		{ items: [
			{ label: 'Inicio', href: '/', icon: 'M2 2h12v12H2z' },
			{ label: 'Ajustes', icon: 'M1 1h2', badge: 'Nuevo', children: [{ label: 'Perfil', href: '/profile' }, { label: 'Salir', onSelect() {} }] },
			{ label: 'Archivo', children: [{ label: 'Viejo', href: '/old' }] },
			{ label: 'Ayuda', open: true, children: [{ label: 'Guía', href: '/guide' }] },
		] },
	]
	const folded = signal(true)
`

test('UISidebar submenus are native <details>: open with `open` or with the current page, its children in a list of their own', async (context) => {
	const html = desktop(await renderComponent(context, 'Sidebar', '<Component bind:groups="groups" current="/profile" />', { script: nested }))
	const details = tags(html, /^<details\b/)
	assert.equal(details.length, 3)
	assert.deepEqual(
		details.map((element) => attribute(element, 'open') !== undefined),
		[true, false, true],
		'the one with the current page and the one with `open` start open',
	)
	const summaries = tags(html, /^<summary\b/)
	assert.equal(attribute(summaries[0], 'data-current'), '', 'the summary of the submenu with the current page is marked')
	assert.equal(attribute(summaries[1], 'data-current'), undefined)
	// The summary carries the icon, the text, the badge and the chevron; the children keep their kind and their page.
	assert.match(html, /<summary[^>]*>\s*<svg[^>]*>\s*<path d="M1 1h2"[\s\S]*?Ajustes[\s\S]*?Nuevo[\s\S]*?<\/summary>/)
	assert.equal(attribute(tag(html, /href="\/profile"/), 'aria-current'), 'page')
	assert.match(html, /<button[^>]*>\s*<span[^>]*>\s*Salir\s*<\/span>/)
	assert.ok(tags(html, /^<ul\b/).length >= 4, 'each submenu has a list of its own')
	assert.ok(classes(tags(html, /^<ul\b/)[1]).includes('border-s-ui-border'))
})

test('UISidebar submenus on the rail: a button that opens their children in a popover, without tooltip', async (context) => {
	const html = desktop(await renderComponent(context, 'Sidebar', '<Component bind:groups="groups" model:collapsed="folded" />', { script: nested }))
	assert.doesNotMatch(html, /<details\b/)
	const triggers = tags(html, /popovertarget=/)
	assert.equal(triggers.length, 3)
	const first = triggers[0]
	assert.equal(attribute(first, 'type'), 'button')
	assert.equal(attribute(first, 'aria-expanded'), 'false')
	const flyout = tag(html, new RegExp(`^<span[^>]*id="${attribute(first, 'popovertarget')}"`))
	assert.equal(attribute(flyout, 'popover'), 'auto')
	assert.ok(classes(flyout).includes('min-w-(--ui-sidebar-width)'))
	// A closed panel must keep the UA display: none of [popover], so the grid only applies while it is open.
	assert.ok(classes(flyout).includes('open:grid'))
	assert.ok(!classes(flyout).includes('grid'))
	// Its text stays for a reader on the button, and the flyout repeats it as a title; its children are expanded rows.
	assert.match(html, /popovertarget=[^>]*>[\s\S]*?<span[^>]*sr-only[^>]*>\s*Ajustes\s*<\/span>/)
	assert.match(html, /<p aria-hidden="true"[^>]*>\s*Ajustes\s*<\/p>/)
	assert.ok(!classes(tag(html, /href="\/profile"/)).includes('sr-only'))
	assert.match(html, /<span[^>]*>\s*Perfil\s*<\/span>/)
	// One tooltip per plain item only.
	assert.equal(tags(html, /role="tooltip"/).length, 1)
})

test('UISidebar `icon` snippet paints the icon of each item that has one, also in submenus', async (context) => {
	const html = desktop(await renderComponent(context, 'Sidebar', '<Component bind:groups="groups"><snippet name="icon" params="item"><i class="named">{item.icon}</i></snippet></Component>', { script: nested }))
	assert.equal((html.match(/<i class="named"[^>]*>M2 2h12v12H2z<\/i>/g) ?? []).length, 1)
	assert.equal((html.match(/<i class="named"[^>]*>M1 1h2<\/i>/g) ?? []).length, 1)
	assert.doesNotMatch(html, /<path d="M2 2h12v12H2z"/, 'the snippet replaces the SVG of the path')
	assert.match(html, /<span[^>]*>\s*Inicio\s*<\/span>/, 'the text stays')
})

test('UISidebar `bar` false: no button in the row and nothing of the sidebar there on a narrow screen', async (context) => {
	const html = await renderComponent(context, 'Sidebar', '<Component id="menu" bind:bar="false" bind:groups="groups" />', { script })
	assert.doesNotMatch(html, /command="show-modal"/)
	assert.equal(attribute(tag(html, /^<dialog\b/), 'id'), 'menu-drawer', 'the drawer that a button of the app opens')
	const root = tag(html, /^<div[^>]*data-state=/)
	assert.ok(classes(root).includes('max-sidebar:contents'))
	assert.ok(!classes(root).includes('max-sidebar:block'))
	const bar = tag(html, /^<div[^>]*class="[^"]*\bnot-has-\[\*\]:max-sidebar:hidden\b/)
	assert.ok(classes(bar).includes('max-sidebar:contents'))
	assert.ok(!classes(bar).includes('max-sidebar:flex'))
	assert.ok(sidebarTheme({ bar: false }).base().includes('max-sidebar:contents'))
	assert.ok(!sidebarTheme().base().includes('max-sidebar:contents'))
})

test('an item of UISidebar that opens a new tab carries a notice for screen readers', async (context) => {
	const html = await renderComponent(context, 'Sidebar', '<Component bind:groups="groups" />', { script: "const groups = [{ items: [{ label: 'Docs', href: 'https://example.com', target: '_blank' }, { label: 'Inicio', href: '/' }] }]" })
	const links = tags(desktop(html), /^<a\b/)
	assert.equal(links.length, 2)
	assert.match(desktop(html), /Docs<\/span>\s*<span class="sr-only"[^>]*> \(se abre en una pestaña nueva\)<\/span><\/a>/)
	assert.equal((desktop(html).match(/sr-only/g) ?? []).length, 1)
})

test('an offcanvas sidebar without a shortcut gets a development hint, and nothing else does', () => {
	const cases = [
		['offcanvas', undefined, true],
		['offcanvas', false, true],
		['offcanvas', true, false],
		['offcanvas', 'k', false],
		['icon', undefined, false],
		['none', undefined, false],
		[undefined, undefined, false],
	]
	for (const [collapsible, shortcut, hints] of cases) assert.equal(offcanvasSidebarHint(collapsible, shortcut) !== undefined, hints, `${collapsible} ${shortcut}`)
	assert.match(offcanvasSidebarHint('offcanvas', undefined), /shortcut/)
})

/** A sidebar with a brand, two accounts and a user with a menu. */
const identityScript = `${script}
	const brand = { name: 'Meeko', href: '/', image: { src: '/logo.svg', width: 24, height: 24 } }
	const one = { items: [{ value: 'acme', label: 'Acme', description: 'Plan Pro' }] }
	const two = { items: [...one.items, { value: 'globex', label: 'Globex', disabled: true }], current: 'acme', actions: [{ label: 'Crear cuenta', href: '/new' }] }
	const person = { name: 'Ana Pérez', description: 'ana@example.com' }
	const user = { ...person, menu: [{ label: 'Cerrar sesión', onSelect() {} }] }
`
const renderIdentity = async (context, attributes) => desktop(await renderComponent(context, 'Sidebar', `<Component bind:groups="groups" ${attributes} />`, { script: identityScript }))
const menuTriggers = (html) => tags(html, /^<button\b[^>]*aria-haspopup="menu"/).map((button) => attribute(button, 'aria-label'))

test('UISidebar `accounts` and `user` are the triggers of their menus, named after who they are', async (context) => {
	const html = await renderIdentity(context, 'bind:accounts="two" bind:user="user"')
	assert.deepEqual(menuTriggers(html), ['Acme. Cambiar de cuenta', 'Ana Pérez. Tu cuenta'])
	const accounts = tags(html, /role="menuitemradio"/)
	assert.deepEqual(
		accounts.map((item) => [attribute(item, 'aria-checked'), attribute(item, 'aria-disabled')]),
		[
			['true', undefined],
			['false', 'true'],
		],
	)
	// The actions come after the accounts, and the menu of the user is at the foot.
	assert.ok(html.indexOf('Globex') < html.indexOf('Crear cuenta') && html.indexOf('Crear cuenta') < html.indexOf('ana@example.com'))
})

test('UISidebar: with one account and a user without menu there is nothing to open', async (context) => {
	const html = await renderIdentity(context, 'bind:accounts="one" bind:user="person"')
	assert.deepEqual(menuTriggers(html), [])
	for (const text of ['Acme', 'Plan Pro', 'Ana Pérez', 'ana@example.com']) assert.ok(html.includes(text), text)
})

for (const [name, attributes, seen] of [
	['alone, with its name', 'bind:brand="brand"', true],
	['beside an account, only with its logo', 'bind:brand="brand" bind:accounts="two"', false],
]) {
	test(`UISidebar \`brand\` ${name}`, async (context) => {
		const html = await renderIdentity(context, attributes)
		assert.ok(html.includes('/logo.svg'))
		assert.equal(classes(wrapperOf(html, 'Meeko</span>')).includes('sr-only'), !seen)
	})
}

test('UISidebar on the rail keeps the pictures of the account and the user, with the same names, and no brand', async (context) => {
	const html = await renderIdentity(context, 'model:collapsed="folded" bind:brand="brand" bind:accounts="two" bind:user="user"')
	assert.deepEqual(menuTriggers(html), ['Acme. Cambiar de cuenta', 'Ana Pérez. Tu cuenta'])
	assert.ok(!html.includes('/logo.svg'))
	assert.ok(html.indexOf('aria-expanded="false" aria-controls') < html.indexOf('Acme. Cambiar'), 'the account is under the header, not in it')
})

test('UISidebar `header` takes the place of the brand and the accounts', async (context) => {
	const html = await renderComponent(context, 'Sidebar', '<Component bind:brand="brand" bind:accounts="two"><snippet name="header">Propia</snippet></Component>', { script: identityScript })
	assert.ok(html.includes('Propia') && !html.includes('Acme') && !html.includes('/logo.svg'))
})

test('UISidebar: the drawer of the narrow screens is never folded, even with the panel folded', async (context) => {
	const html = await renderComponent(context, 'Sidebar', '<Component model:collapsed="folded" bind:groups="groups" />', { script })
	const [panel, drawer] = tags(html, /^<nav\b/).map(classes)
	assert.ok(panel.includes('justify-items-center') && !drawer.includes('justify-items-center'))
})
