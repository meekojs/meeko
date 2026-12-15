import assert from 'node:assert/strict'
import test from 'node:test'

import { attribute, classes, renderGroup, tag, tags } from './helpers/group-render.mjs'

/** Each layout and the components it is made of. */
const layouts = { Auth: ['LayoutAuth'], Blog: ['LayoutBlog', 'LayoutDefault', 'Disclosure'], Chat: ['LayoutChat'], Dashboard: ['LayoutDashboard'], Default: ['LayoutDefault'], Docs: ['LayoutDocs'], Landing: ['LayoutLanding'] }

for (const [name, components] of Object.entries(layouts)) {
	const render = (context, layout = '', page = '') => renderGroup(context, ['Page', ...components], `<UILayout${name} ${layout}><UIPage ${page}><p>Body</p></UIPage></UILayout${name}>`)

	test(`UILayout${name}: the page paints the only <main>, focusable, and the skip link leads to it`, async (context) => {
		const html = await render(context)
		const [main, ...others] = tags(html, /^<main\b/)
		assert.equal(others.length, 0)
		assert.equal(attribute(main, 'tabindex'), '-1')
		assert.equal(attribute(main, 'id'), 'contenido')
		// The skip link is the first link of the document.
		assert.equal(attribute(tag(html, /^<a\b/), 'href'), '#contenido')
		assert.match(html, /<a[^>]*>\s*Saltar al contenido\s*<\/a>/)
		assert.equal(tags(html, /\sid="contenido"/).length, 1)
	})

	test(`UILayout${name}: the shell is at least as tall as the window`, async (context) => {
		// A chat is exactly that tall: its messages scroll, not the document.
		assert.ok(classes(tag(await render(context), /^<div\b/)).includes(name === 'Chat' ? 'h-(--ui-viewport-height)' : 'min-h-(--ui-viewport-height)'))
	})

	test(`UILayout${name}: mainId and skipLabel change the skip link`, async (context) => {
		const html = await render(context, 'mainId="main" skipLabel="Ir al texto"', 'id="main"')
		assert.equal(attribute(tag(html, /^<main\b/), 'id'), 'main')
		assert.equal(attribute(tag(html, /^<a\b/), 'href'), '#main')
		assert.match(html, /<a[^>]*>\s*Ir al texto\s*<\/a>/)
	})
}

const renderPage = (context, attributes, defaults) => renderGroup(context, ['Page'], `<UIPage ${attributes}><p>Body</p></UIPage>`, { defaults })

test('UIPage: as="div" keeps the target of the skip link without a second landmark', async (context) => {
	const html = await renderPage(context, 'as="div" id="preview"')
	assert.equal(tags(html, /^<main\b/).length, 0)
	const page = tag(html, /^<div\b/)
	assert.equal(attribute(page, 'id'), 'preview')
	assert.equal(attribute(page, 'tabindex'), '-1')
})

test('UIPage: sets no width or padding, and fill takes the height that the layout leaves', async (context) => {
	const plain = classes(tag(await renderPage(context, ''), /^<main\b/))
	assert.ok(!plain.some((value) => /^(max-w|p[xytb]?-)/.test(value)))
	assert.ok(!plain.includes('flex-1'))
	const filled = classes(tag(await renderPage(context, 'fill'), /^<main\b/))
	for (const name of ['flex', 'flex-1', 'flex-col', 'min-h-0']) assert.ok(filled.includes(name), name)
})

test('UIPage: the other attributes, class, ui and ui.defaults reach the element, the instance last', async (context) => {
	const page = tag(await renderPage(context, `lang="en" data-page="orders" class="mine" bind:ui="{ base: 'my-base' }"`, { page: { class: 'app-page' } }), /^<main\b/)
	assert.equal(attribute(page, 'lang'), 'en')
	assert.equal(attribute(page, 'data-page'), 'orders')
	const names = classes(page)
	assert.ok(names.includes('app-page') && names.includes('my-base') && names.indexOf('app-page') < names.indexOf('mine'))
})
