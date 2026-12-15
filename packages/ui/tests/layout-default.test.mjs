import assert from 'node:assert/strict'
import test from 'node:test'

import { attribute, classes, renderGroup, tag, tags, wrapperOf } from './helpers/group-render.mjs'

/** Renders <UILayoutDefault> with `attributes` and the zones of `zones`, in SSR. */
const render = (context, attributes = '', zones = '', defaults) => renderGroup(context, ['LayoutDefault'], `<UILayoutDefault ${attributes}>${zones}<p>Body</p></UILayoutDefault>`, { defaults })

/** A class as written in the stylesheet: the markup escapes the `&` and `>` of the selectors. */
const decode = (value) => value.replaceAll('&amp;', '&').replaceAll('&gt;', '>')

const header = '<snippet name="header"><header>Brand</header></snippet>'
const footer = '<snippet name="footer"><footer>End</footer></snippet>'

test('UILayoutDefault: the content goes between the header and the footer and takes the rest of the column', async (context) => {
	const html = await render(context, '', header + footer)
	// The order of the document: skip link, header, content and footer.
	const order = ['Saltar al contenido', '<header>Brand</header>', '<p>Body</p>', '<footer>End</footer>'].map((text) => html.indexOf(text))
	assert.ok(order.every((at) => at >= 0) && order.every((at, index) => index === 0 || at > order[index - 1]), `the zones keep their order: ${order}`)
	// The content brings the landmarks: the zones are <div>, so a <header> never nests in another one.
	assert.equal(tags(html, /^<header\b/).length, 1)
	assert.equal(tags(html, /^<footer\b/).length, 1)
	assert.ok(classes(wrapperOf(html, '<p>Body</p>')).includes('flex-1'))
	assert.ok(classes(tag(html, /min-h-\(--ui-viewport-height\)/)).includes('flex-col'))
})

test('UILayoutDefault: without the header and footer snippets their zones are not painted', async (context) => {
	const html = await render(context)
	assert.equal(tags(html, /^<div\b/).length, 2, 'the root and the zone of the content')
	assert.ok(html.includes('<p>Body</p>'))
})

test('UILayoutDefault: the other attributes reach the root', async (context) => {
	const root = tag(await render(context, 'lang="es" data-shell="app"'), /min-h-\(--ui-viewport-height\)/)
	assert.equal(attribute(root, 'lang'), 'es')
	assert.equal(attribute(root, 'data-shell'), 'app')
})

test('UILayoutDefault: class, ui and ui.defaults reach their slots, the instance last', async (context) => {
	const defaults = { layoutDefault: { class: 'app-shell', ui: { main: 'app-main', header: 'app-header' } } }
	const html = await render(context, 'class="mine" bind:ui="{ main: \'my-main\', footer: \'my-footer\' }"', header + footer, defaults)
	const root = classes(tag(html, /min-h-\(--ui-viewport-height\)/))
	assert.ok(root.includes('app-shell') && root.includes('mine'))
	assert.ok(root.indexOf('app-shell') < root.indexOf('mine'), 'the class of the instance comes after the one of ui.defaults')
	const main = classes(wrapperOf(html, '<p>Body</p>'))
	assert.ok(main.includes('app-main') && main.includes('my-main'))
	assert.ok(classes(tag(html, /app-header/)).includes('shrink-0'))
	assert.ok(classes(tag(html, /my-footer/)).includes('shrink-0'))
})

test('UILayoutDefault: sticky and overlay place the header zone', async (context) => {
	for (const [attributes, present, absent, tracks] of [
		['', ['sticky', 'top-0'], ['fixed', 'absolute'], false],
		['bind:sticky="false"', [], ['sticky', 'fixed', 'absolute'], false],
		['overlay bind:sticky="false"', ['absolute', 'inset-x-0', 'top-0', '[&>*]:bg-transparent'], ['sticky', 'fixed'], false],
		['overlay', ['fixed', 'inset-x-0', 'top-0', 'group-not-data-scrolled/site:[&>*]:bg-transparent'], ['sticky', 'absolute', '[&>*]:bg-transparent'], true],
	]) {
		const html = await render(context, attributes, header)
		const zone = classes(tag(html, /^<div\b[^>]*z-\(--ui-z-sticky\)/)).map(decode)
		for (const value of present) assert.ok(zone.includes(value), `${attributes}: ${value}`)
		for (const value of absent) assert.ok(!zone.includes(value), `${attributes}: no ${value}`)
		// Only the fixed, transparent header needs to know that the page scrolled: its sentinel is the first child of the root.
		assert.equal(/<span[^>]*aria-hidden="true"/.test(html), tracks, attributes)
		assert.equal(attribute(tag(html, /^<div\b/), 'data-scrolled'), undefined, 'the page starts at the top')
	}
})

test('UILayoutDefault: an overlay header gives its height to the zone of the page, and without a header nothing', async (context) => {
	const offset = '[&>:first-child:is(main,section)]:[--ui-header-offset:var(--ui-header-height)]'
	for (const [attributes, zones, expected] of [
		['overlay', header, true],
		['overlay bind:sticky="false"', header, true],
		['', header, false],
		['overlay', '', false],
	])
		assert.equal(
			classes(wrapperOf(await render(context, attributes, zones), '<p>Body</p>'))
				.map(decode)
				.includes(offset),
			expected,
			`${attributes} ${zones}`,
		)
})
