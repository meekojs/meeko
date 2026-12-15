import assert from 'node:assert/strict'
import test from 'node:test'

import { footerStrongLink, footerTheme } from '../dist/app/components/Footer/theme.js'
import { headerTheme } from '../dist/app/components/Header/theme.js'
import { resolveUIMessages } from '../dist/app/utils/messages.js'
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

const render = (context, template, defaults) => renderGroup(context, components, template, { script, defaults })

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
	assert.ok(classes(bar(await render(context, '<UIHeader bind:items="items" />'))).includes('[--ui-container-padding:var(--ui-container-gutter,var(--ui-container-gutter-md))]'))
	const none = classes(bar(await render(context, '<UIHeader gutter="none" size="full" bind:items="items" />')))
	assert.ok(none.includes('[--ui-container-padding:var(--ui-container-gutter,calc(var(--ui-space-1)*0))]'))
	assert.ok(none.includes('[--ui-container-size:var(--ui-container-max-width,100%)]'), 'size full')
	const own = classes(bar(await render(context, '<UIHeader gutter="none" bind:ui="{ bar: \'px-4\' }" bind:items="items" />')))
	assert.ok(own.includes('px-4') && !own.includes('px-(--ui-container-padding)'), 'ui.bar wins over the gutter')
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
	assert.ok(classes(tags(html, /^<div/)[0]).includes('[--ui-container-padding:var(--ui-container-gutter,calc(var(--ui-space-1)*0))]'))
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

/** The markup of the small-screen menu of a header, by mode: [template, defaults, mode that results]. */
const menuModes = [
	['<UIHeader bind:items="items" />', undefined, 'dropdown'],
	['<UIHeader menuMode="dropdown" bind:items="items" />', undefined, 'dropdown'],
	['<UIHeader menuMode="drawer" bind:items="items" />', undefined, 'drawer'],
	['<UIHeader bind:items="items" />', { header: { menuMode: 'drawer' } }, 'drawer'],
	['<UIHeader menuMode="dropdown" bind:items="items" />', { header: { menuMode: 'drawer' } }, 'dropdown'],
]

test('UIHeader menuMode: the menu is a popover under the bar or a drawer, the instance wins over ui.defaults', { timeout: 30_000 }, async (context) => {
	for (const [template, defaults, mode] of menuModes) {
		const html = await render(context, template, defaults)
		const label = `${template} ${JSON.stringify(defaults)}`
		assert.equal(tags(html, /^<div[^>]* popover/).length, mode === 'dropdown' ? 1 : 0, label)
		assert.equal(tags(html, /^<dialog/).length, mode === 'drawer' ? 1 : 0, label)
		const toggle = tag(html, /^<button[^>]*menu/)
		assert.equal(attribute(toggle, 'popovertarget') !== undefined, mode === 'dropdown', label)
		assert.equal(attribute(toggle, 'command'), mode === 'drawer' ? 'show-modal' : undefined, label)
	}
})

test('UIHeader menuMode="drawer" opens a modal dialog with a title, a close button and the links, and the toggle points to it', { timeout: 30_000 }, async (context) => {
	const html = await render(context, '<UIHeader menuMode="drawer" bind:items="items"><snippet name="menu"><button>Entrar</button></snippet></UIHeader>')
	const dialog = tag(html, /^<dialog/)
	const toggle = tag(html, /^<button[^>]*command=/)
	// The toggle opens the dialog by `command`, so it works before hydration, and says so to a screen reader.
	assert.equal(attribute(toggle, 'commandfor'), attribute(dialog, 'id'))
	assert.equal(attribute(toggle, 'aria-haspopup'), 'dialog')
	assert.equal(attribute(toggle, 'aria-label'), 'Menú')
	// The dialog is named by its visible title, and its close button has its own text.
	assert.match(html, new RegExp(`<h2 id="${attribute(dialog, 'aria-labelledby')}"[^>]*>Menú</h2>`))
	const close = tag(html, /^<button[^>]*command="close"/)
	assert.equal(attribute(close, 'aria-label'), 'Cerrar menú')
	assert.equal(attribute(close, 'commandfor'), attribute(dialog, 'id'))
	const inside = html.slice(html.indexOf('<dialog'), html.indexOf('</dialog>'))
	assert.match(inside, /<nav aria-label="Menú"[^>]*><a href="\/"[^>]*>.*Inicio<\/a><a href="\/blog"[^>]*>Blog<\/a><\/nav>/)
	assert.match(inside, /<button>Entrar<\/button>/, 'the menu snippet is inside the dialog')
	// A custom menuLabel names the toggle, the title and the navigation.
	assert.match(await render(context, '<UIHeader menuMode="drawer" menuLabel="Secciones" bind:items="items" />'), /<h2 [^>]*>Secciones<\/h2>/)
	// The panel enters by the side of the menu button unless menuSide says otherwise, and ui.menu goes to the dialog.
	assert.ok(classes(dialog).includes('end-0'), 'menuSide="end" by default')
	const start = tag(await render(context, '<UIHeader menuMode="drawer" menuSide="start" bind:ui="{ menu: \'max-w-xs\' }" bind:items="items" />'), /^<dialog/)
	assert.ok(classes(start).includes('start-0'))
	assert.ok(classes(start).includes('max-w-xs'))
})

test('UIHeader menuMode="drawer": ui reaches the parts of the panel', { timeout: 30_000 }, async (context) => {
	const html = await render(context, `<UIHeader menuMode="drawer" bind:ui="{ menuHeading: 'own-heading', menuTitle: 'own-title', menuClose: 'own-close', menuBody: 'own-body' }" bind:items="items" />`)
	for (const [element, name] of [
		['div', 'own-heading'],
		['h2', 'own-title'],
		['button', 'own-close'],
		['div', 'own-body'],
	])
		assert.equal(tags(html, new RegExp(`^<${element}[^>]*\\b${name}\\b`)).length, 1, name)
})

test('the texts of the menu of a header are in ui.messages, in both languages', () => {
	assert.equal(resolveUIMessages('es').header.close, 'Cerrar menú')
	assert.equal(resolveUIMessages('en').header.close, 'Close menu')
})

test('ui.defaults.header.menuMode accepts the two modes and rejects another', () => {
	for (const menuMode of ['dropdown', 'drawer']) assert.doesNotThrow(() => validateDefaults({ header: { menuMode } }))
	assert.throws(() => validateDefaults({ header: { menuMode: 'sheet' } }), /invalid defaults\.header\.menuMode/)
})
