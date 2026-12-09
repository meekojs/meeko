import assert from 'node:assert/strict'
import test from 'node:test'

import { footerStrongLink, footerTheme } from '../dist/app/components/Footer/theme.js'
import { headerTheme } from '../dist/app/components/Header/theme.js'
import { validateDefaults } from '../dist/defaults.js'
import { attribute, classes, renderGroup, tag, tags } from './helpers/group-render.mjs'

const components = ['Icon', 'ItemLink', 'Brand', 'Drawer', 'Header', 'Footer']

const script = `
const items = [
	{ label: 'Inicio', href: '/', icon: 'M2 2h4' },
	{ label: 'Blog', href: '/blog' },
]
const groups = [
	{ title: 'Explorar', items: [{ label: 'Blog', href: '/blog' }] },
	{ title: 'Conversemos', description: 'Empieza por el contexto.', items: [{ label: 'Contacto', href: '/contacto', icon: 'M5 11 11 5', strong: true }] },
]
`

const render = (context, template) => renderGroup(context, components, template, { script })

test('the link of UIHeader leaves a gap for its icon, and UIFooter has the slots of the text of a column, the icon and the legal text', () => {
	assert.ok(headerTheme().link().split(' ').includes('gap-2'))
	assert.equal(footerStrongLink, 'font-medium')
	assert.ok(footerTheme().groupDescription().split(' ').includes('max-w-(--ui-prose-measure)'))
	assert.ok(footerTheme().icon().split(' ').includes('align-(--ui-icon-text-align)'))
	assert.equal(footerTheme().legalText(), '')
	assert.doesNotThrow(() => validateDefaults({ footer: { ui: { groupDescription: 'a', icon: 'b', legalText: 'c' } }, header: { ui: { link: 'd' } } }))
})

test('UIHeader passes its other attributes to the <header>: a data-theme makes it an island of a theme', { timeout: 30_000 }, async (context) => {
	const html = await render(context, '<UIHeader id="top" data-theme="dark" aria-describedby="hint" bind:items="items" />')
	const header = tag(html, /^<header/)
	assert.equal(attribute(header, 'id'), 'top')
	assert.equal(attribute(header, 'data-theme'), 'dark')
	assert.equal(attribute(header, 'aria-describedby'), 'hint')
	assert.ok(header.includes('data-pagefind-ignore'))
	assert.ok(classes(header).includes('sticky'), 'sticky by default')
	assert.ok(!classes(tag(await render(context, '<UIHeader bind:sticky="false" bind:items="items" />'), /^<header/)).includes('sticky'))
})

test('UIHeader takes the gutter of a container: md by default, none to leave it to ui.bar', { timeout: 30_000 }, async (context) => {
	const bar = (html) => tags(html, /^<div/)[0]
	assert.ok(classes(bar(await render(context, '<UIHeader bind:items="items" />'))).includes('px-[var(--ui-container-gutter,var(--ui-container-gutter-md))]'))
	const none = classes(bar(await render(context, '<UIHeader gutter="none" size="full" bind:items="items" />')))
	assert.ok(none.includes('px-[var(--ui-container-gutter,0)]'))
	assert.ok(none.includes('max-w-[var(--ui-container-max-width,none)]'), 'size full')
	const own = classes(bar(await render(context, '<UIHeader gutter="none" bind:ui="{ bar: \'px-4\' }" bind:items="items" />')))
	assert.ok(own.includes('px-4') && !own.includes('px-[var(--ui-container-gutter,0)]'), 'ui.bar wins over the gutter')
})

test('UIHeader draws the icon of a link before its text, in the bar and in the menu, and the icon snippet replaces it', { timeout: 30_000 }, async (context) => {
	const html = await render(context, '<UIHeader bind:items="items" />')
	assert.equal((html.match(/<svg[^>]*><path d="M2 2h4"/g) ?? []).length, 2, 'once in the bar and once in the menu')
	// The text follows the icon without a space.
	assert.match(html, /<a href="\/"[^>]*><svg[^>]*><path d="M2 2h4"[^>]*>(?:<\/path>)?<\/svg>Inicio<\/a>/)
	assert.match(html, /<a href="\/blog"[^>]*>Blog<\/a>/, 'a link without an icon has only its text')
	const withSnippet = await render(context, '<UIHeader bind:items="items"><snippet name="icon" params="item, menu"><i bind:data-menu="String(menu)">{item.icon}</i></snippet></UIHeader>')
	assert.doesNotMatch(withSnippet, /<path d="M2 2h4"/)
	assert.deepEqual(
		[...withSnippet.matchAll(/<i data-menu="(true|false)">M2 2h4<\/i>/g)].map((match) => match[1]),
		['false', 'true'],
	)
})

test('UIHeader keeps the popover menu by default and with menuMode="drawer" paints it as a titled modal panel with a close button', { timeout: 30_000 }, async (context) => {
	const popover = await render(context, '<UIHeader bind:items="items" />')
	assert.doesNotMatch(popover, /<dialog/)
	assert.equal(attribute(tag(popover, /popover="auto"/), 'popover'), 'auto')
	assert.equal(attribute(tag(popover, /popovertarget=/), 'popovertarget'), attribute(tag(popover, /popover="auto"/), 'id'))

	const html = await render(context, '<UIHeader menuMode="drawer" menuSide="end" menuLabel="Secciones" bind:items="items" />')
	assert.doesNotMatch(html, /popover=|popovertarget=/, 'no popover left')
	const dialog = tag(html, /^<dialog\b/)
	const toggle = tag(html, /command="show-modal"/)
	assert.equal(attribute(toggle, 'commandfor'), attribute(dialog, 'id'), 'the menu button opens the panel')
	assert.equal(attribute(toggle, 'aria-haspopup'), 'dialog')
	assert.equal(attribute(toggle, 'aria-label'), 'Secciones')
	// The panel is named by its visible title, which is the label of the menu, and it has a close button.
	assert.match(html, new RegExp(`<h2[^>]* id="${attribute(dialog, 'aria-labelledby')}"[^>]*>\\s*Secciones\\s*</h2>`))
	assert.equal(attribute(tag(html, /command="close"/), 'aria-label'), 'Cerrar panel')
	// Its links are in the panel as well as in the bar.
	assert.match(html.slice(html.indexOf('<dialog')), /<a href="\/blog"[^>]*>Blog<\/a>/)
	const panel = await render(context, '<UIHeader menuMode="drawer" bind:items="items"><snippet name="menu"><button>Entrar</button></snippet></UIHeader>')
	assert.match(panel.slice(panel.indexOf('<dialog')), /<button>Entrar<\/button>/, 'the menu snippet goes inside the panel')
})

test('UIFooter: the text of a column, a strong link and an icon glued to its text', { timeout: 30_000 }, async (context) => {
	const html = await render(context, '<UIFooter bind:groups="groups" />')
	assert.match(html, /<p class="[^"]*">Conversemos<\/p><p class="[^"]*max-w-\(--ui-prose-measure\)[^"]*">Empieza por el contexto\.<\/p><ul/)
	assert.equal((html.match(/Empieza por el contexto/g) ?? []).length, 1, 'only the column with a description has it')
	const contact = tag(html, /^<a href="\/contacto"/)
	assert.ok(classes(contact).includes('font-medium'), 'strong')
	assert.ok(!classes(tag(html, /^<a href="\/blog"/)).includes('font-medium'))
	// No space between the text and the icon: the hover would underline it.
	assert.match(html, /<a href="\/contacto"[^>]*>Contacto<span class="[^"]*ms-1[^"]*"><svg[^>]*><path d="M5 11 11 5"[^>]*>(?:<\/path>)?<\/svg><\/span><\/a>/)
	const withSnippet = await render(context, '<UIFooter bind:groups="groups"><snippet name="icon" params="item"><i>{item.icon}</i></snippet></UIFooter>')
	assert.match(withSnippet, />Contacto<span class="[^"]*"><i>M5 11 11 5<\/i><\/span><\/a>/)
})

test('UIFooter passes its attributes, takes a gutter and gives a class to the legal text only when asked', { timeout: 30_000 }, async (context) => {
	const html = await render(context, '<UIFooter id="pie" data-theme="dark" gutter="none" bind:groups="groups"><snippet name="legal"><span>© 2026</span></snippet></UIFooter>')
	const footer = tag(html, /^<footer/)
	assert.equal(attribute(footer, 'id'), 'pie')
	assert.equal(attribute(footer, 'data-theme'), 'dark')
	assert.ok(classes(tags(html, /^<div/)[0]).includes('px-[var(--ui-container-gutter,0)]'))
	assert.match(html, /<div><span>© 2026<\/span><\/div>/, 'without ui.legalText the wrapper has no class')
	const spread = await render(context, '<UIFooter bind:groups="groups" bind:ui="{ legalText: \'flex flex-1 justify-between\' }"><snippet name="legal"><span>© 2026</span></snippet></UIFooter>')
	assert.match(spread, /<div class="flex flex-1 justify-between"><span>© 2026<\/span><\/div>/)
})

test('UIFooter gives each of its navigations a name of its own, and the row of items keeps `label` when there are no columns', { timeout: 30_000 }, async (context) => {
	const names = (html) => tags(html, /^<nav/).map((value) => attribute(value, 'aria-label'))
	// [template, aria-label of each <nav>]
	const cases = [
		['<UIFooter bind:groups="groups" bind:items="items" />', ['Enlaces del pie', 'Enlaces legales']],
		['<UIFooter bind:groups="groups" bind:items="items" label="Mapa" legalLabel="Aviso" />', ['Mapa', 'Aviso']],
		['<UIFooter bind:items="items" label="Mapa" />', ['Mapa']],
		['<UIFooter bind:items="items" />', ['Enlaces del pie']],
	]
	for (const [template, expected] of cases) assert.deepEqual(names(await render(context, template)), expected, template)
})

test('the links of UIHeader and UIFooter that open a new tab carry a notice for screen readers', { timeout: 30_000 }, async (context) => {
	const script = "const items = [{ label: 'Docs', href: 'https://example.com', target: '_blank' }, { label: 'Blog', href: '/blog' }]; const groups = [{ title: 'Más', items }]"
	for (const template of ['<UIHeader bind:items="items" />', '<UIFooter bind:groups="groups" />']) {
		const html = await renderGroup(context, components, template, { script })
		const notices = html.match(/<span class="sr-only"[^>]*> \(se abre en una pestaña nueva\)<\/span>/g) ?? []
		// The header paints its links twice (bar and menu), the footer once; the link to the same tab never has one.
		assert.equal(notices.length, template.includes('Header') ? 2 : 1, template)
		assert.match(html, /<a href="\/blog"[^>]*>Blog<\/a>/)
	}
})
