import assert from 'node:assert/strict'
import test from 'node:test'

import { validateDefaults } from '../dist/defaults.js'
import { attribute, classes, renderGroup, tag, tags, wrapperOf } from './helpers/group-render.mjs'

/** Renders <UILayoutDashboard> with `attributes` and the zones of `zones`, in SSR. */
const render = (context, attributes = '', zones = '', defaults) => renderGroup(context, ['LayoutDashboard'], `<UILayoutDashboard ${attributes}>${zones}<p>Body</p></UILayoutDashboard>`, { defaults })

/** The zone of the content, which holds the box with its width. */
const zoneOf = (html) => wrapperOf(html, wrapperOf(html, '<p>Body</p>'))

const header = '<snippet name="header"><strong>Panel</strong></snippet>'
const sidebar = '<snippet name="sidebar"><nav>Menu</nav></snippet>'
const subheader = '<snippet name="subheader"><nav>Tabs</nav></snippet>'

test('UILayoutDashboard: the content comes after the sidebar and the top bar', async (context) => {
	const html = await render(context, 'lang="es" data-shell="app"', sidebar + header)
	const order = ['Saltar al contenido', '<nav>Menu</nav>', '<strong>Panel</strong>', '<p>Body</p>'].map((text) => html.indexOf(text))
	assert.ok(
		order.every((at, index) => at >= 0 && (index === 0 || at > order[index - 1])),
		`the zones keep their order: ${order}`,
	)
	// The sidebar is a child of the row, without a wrapper; the other attributes reach the root.
	assert.ok(html.indexOf('<nav>Menu</nav>') < html.indexOf('<header'))
	assert.equal(attribute(tag(html, /^<div\b/), 'data-shell'), 'app')
})

test('UILayoutDashboard: the header snippet paints a sticky <header> and without it or a sidebarId there is none', async (context) => {
	const html = await render(context, '', header)
	const bar = tag(html, /^<header\b/)
	assert.ok(classes(bar).includes('sticky') && classes(bar).includes('top-0'))
	assert.ok(!classes(bar).includes('sidebar:hidden'), 'with content, the bar is also shown on a wide screen')
	assert.match(html, /<header[^>]*>\s*<strong>Panel<\/strong>\s*<\/header>/)
	assert.equal(tags(await render(context), /^<header\b/).length, 0)
})

test('UILayoutDashboard: sidebarId paints the button of the drawer, only for narrow screens', async (context) => {
	const html = await render(context, 'sidebarId="menu"')
	const button = tag(html, /^<button\b/)
	assert.equal(attribute(button, 'command'), 'show-modal')
	assert.equal(attribute(button, 'commandfor'), 'menu-drawer')
	assert.equal(attribute(button, 'aria-label'), 'Abrir la barra lateral')
	assert.ok(classes(button).includes('sidebar:hidden'))
	// Without the header snippet the bar exists only for that button.
	assert.ok(classes(tag(html, /^<header\b/)).includes('sidebar:hidden'))
	const named = await render(context, 'sidebarId="menu" menuLabel="Menú"', header)
	assert.equal(attribute(tag(named, /^<button\b/), 'aria-label'), 'Menú')
	assert.ok(!classes(tag(named, /^<header\b/)).includes('sidebar:hidden'))
})

test('UILayoutDashboard: the subheader snippet is a full-width row under the title row, inside the sticky bar', async (context) => {
	const html = await render(context, 'sidebarId="menu"', header + subheader)
	const bar = /<header\b[\s\S]*?<\/header>/.exec(html)[0]
	assert.equal(tags(html, /^<header\b/).length, 1)
	assert.ok(classes(tag(bar, /^<header\b/)).includes('flex-wrap') && classes(tag(bar, /^<header\b/)).includes('sticky'))
	const order = ['<button', '<strong>Panel</strong>', 'Tabs'].map((text) => bar.indexOf(text))
	assert.ok(
		order.every((at, index) => at >= 0 && (index === 0 || at > order[index - 1])),
		`the menu button and the title come first: ${order}`,
	)
	assert.ok(classes(tag(bar, /<div\b[^>]*basis-full/)).includes('basis-full'), 'the row takes the whole width')
	assert.ok(classes(tag(bar, /^<button\b/)).includes('sidebar:hidden'), 'the menu button stays in the first row')
	assert.ok(!classes(tag(bar, /^<header\b/)).includes('sidebar:hidden'))
	// Without the header snippet the bar still exists, and on a wide screen too, because it has content.
	const alone = await render(context, '', subheader)
	assert.match(alone, /<header[^>]*>[\s\S]*Tabs[\s\S]*<\/header>/)
	assert.ok(!classes(tag(alone, /^<header\b/)).includes('sidebar:hidden'))
	const onlyMenu = await render(context, 'sidebarId="menu"', subheader)
	assert.ok(!classes(tag(onlyMenu, /^<header\b/)).includes('sidebar:hidden'))
	// Without it the bar does not wrap.
	assert.ok(!classes(tag(await render(context, '', header), /^<header\b/)).includes('flex-wrap'))
})

test('UILayoutDashboard: scroll chooses what scrolls', async (context) => {
	for (const [attributes, root, scrolls] of [
		['', 'min-h-(--ui-viewport-height)', false],
		['scroll="main"', 'h-(--ui-viewport-height)', true],
	]) {
		const html = await render(context, attributes)
		assert.ok(classes(tag(html, /^<div\b/)).includes(root), attributes)
		assert.equal(classes(zoneOf(html)).includes('overflow-y-auto'), scrolls, attributes)
		assert.equal(classes(tag(html, /^<div\b/)).includes('overflow-hidden'), scrolls, attributes)
	}
})

test('UILayoutDashboard: width, gutter and flush shape the content', async (context) => {
	const content = async (attributes) => classes(wrapperOf(await render(context, attributes), '<p>Body</p>'))
	const spaced = await content('')
	assert.ok(spaced.includes('pt-8') && spaced.includes('pb-12'))
	assert.ok(spaced.includes('[--ui-container-padding:var(--ui-container-gutter,var(--ui-container-gutter-md))]'))
	assert.ok(spaced.includes('[--ui-container-size:var(--ui-container-max-width,100%)]'), 'the content is as wide as the window by default')
	const narrow = await content('width="lg" gutter="lg"')
	assert.ok(narrow.includes('[--ui-container-size:var(--ui-container-max-width,var(--ui-container-lg))]'))
	assert.ok(narrow.includes('[--ui-container-padding:var(--ui-container-gutter,var(--ui-container-gutter-lg))]'))
	const flush = await content('flush')
	assert.ok(flush.includes('min-h-0'), 'a screen that fills the height does not grow over <main>')
	assert.ok(flush.includes('flex-1') && flush.includes('[--ui-container-padding:var(--ui-container-gutter,calc(var(--ui-space-1)*0))]'))
	assert.ok(!flush.includes('pt-8') && !flush.includes('pb-12'))
})

test('UILayoutDashboard: the top bar takes the side margin of the content', async (context) => {
	for (const [attributes, gutter] of [
		['', 'md'],
		['gutter="sm"', 'sm'],
		['gutter="lg" width="lg"', 'lg'],
		['gutter="lg" flush', 'lg'],
		// Without a margin for the content, the controls of the bar still keep off the edge.
		['gutter="none"', 'md'],
	]) {
		const bar = classes(tag(await render(context, attributes, header), /^<header\b/))
		assert.ok(bar.includes(`[--ui-container-padding:var(--ui-container-gutter,var(--ui-container-gutter-${gutter}))]`), attributes)
		assert.deepEqual(
			bar.filter((name) => name.startsWith('px-')),
			['px-(--ui-container-padding)'],
			attributes,
		)
	}
})

test('UILayoutDashboard: class, ui and ui.defaults reach their slots, the instance last', async (context) => {
	const defaults = { layoutDashboard: { class: 'app-shell', ui: { main: 'app-main', header: 'app-header' } } }
	const html = await render(context, 'class="mine" bind:ui="{ main: \'my-main\', column: \'my-column\' }"', header, defaults)
	const root = classes(tag(html, /^<div\b/))
	assert.ok(root.includes('app-shell') && root.includes('mine') && root.indexOf('app-shell') < root.indexOf('mine'))
	assert.ok(classes(zoneOf(html)).includes('app-main') && classes(zoneOf(html)).includes('my-main'))
	assert.ok(classes(tag(html, /my-column/)).includes('flex-col'))
	assert.ok(classes(tag(html, /^<header\b/)).includes('app-header'))
})

test('UILayoutDashboard `sidebar` paints the sidebar and ties the button of the top bar to its drawer', async (context) => {
	const html = await render(context, `bind:sidebar="{ label: 'Principal', groups: [{ items: [{ label: 'Inicio', href: '/' }] }], user: { name: 'Ana Pérez' } }"`, header)
	const drawer = attribute(tag(html, /^<dialog\b/), 'id')
	const button = tag(/<header\b[\s\S]*?<\/header>/.exec(html)[0], /^<button\b/)
	assert.equal(attribute(button, 'commandfor'), drawer)
	assert.equal(tags(html, /command="show-modal"/).length, 1, 'the sidebar leaves its own button to the top bar')
	assert.ok(html.includes('Ana Pérez') && html.indexOf('Inicio') < html.indexOf('<p>Body</p>'))
})

test('UILayoutDashboard: the sidebar snippet wins over the `sidebar` prop', async (context) => {
	const html = await render(context, `bind:sidebar="{ label: 'De la prop' }"`, sidebar)
	assert.ok(html.includes('<nav>Menu</nav>') && !html.includes('De la prop'))
})

test('UILayoutDashboard: only with scroll="main" is the zone of the content the one that the router scrolls', async (context) => {
	const marked = (html) => tags(html, /\bdata-meeko-scroll\b/).length
	const main = await render(context, 'scroll="main"')
	assert.equal(attribute(zoneOf(main), 'data-meeko-scroll'), '')
	assert.deepEqual([marked(main), marked(await render(context))], [1, 0])
})

test('UILayoutDashboard: align="start" keeps a content with a width at the start of the column; center, the default, centers it, and ui.defaults sets it', async (context) => {
	const zone = async (attributes, defaults) => classes(wrapperOf(await render(context, attributes, '', defaults), '<p>Body</p>'))
	const centered = await zone('width="lg"')
	assert.ok(centered.includes('mx-auto') && !centered.includes('mx-0'))
	for (const [attributes, defaults] of [
		['width="lg" align="start"', undefined],
		['width="lg"', { layoutDashboard: { align: 'start' } }],
	]) {
		const start = await zone(attributes, defaults)
		assert.ok(start.includes('mx-0') && !start.includes('mx-auto'), attributes)
		assert.ok(start.includes('max-w-(--ui-container-size)'), 'the width still applies')
	}
	assert.ok((await zone('width="lg" align="center"', { layoutDashboard: { align: 'start' } })).includes('mx-auto'), 'the instance wins')
	assert.throws(() => validateDefaults({ layoutDashboard: { align: 'end' } }), /invalid defaults\.layoutDashboard\.align/)
})
