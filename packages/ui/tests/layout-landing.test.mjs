import assert from 'node:assert/strict'
import test from 'node:test'

import { attribute, classes, renderGroup, tag, tags, wrapperOf } from './helpers/group-render.mjs'

/** Renders <UILayoutLanding> with `attributes` and the zones of `zones`, in SSR. */
const render = (context, attributes = '', zones = '', defaults) => renderGroup(context, ['LayoutLanding'], `<UILayoutLanding ${attributes}>${zones}<p>Body</p></UILayoutLanding>`, { defaults })

/** A class as written in the stylesheet: the markup escapes the `&` and `>` of the selectors. */
const decode = (value) => value.replaceAll('&amp;', '&').replaceAll('&gt;', '>')

const header = '<snippet name="header"><header>Top</header></snippet>'
const footer = '<snippet name="footer"><footer>End</footer></snippet>'

test('UILayoutLanding: the content goes between the header and the footer, without a width or a padding of its own', async (context) => {
	const html = await render(context, 'lang="es" data-shell="site"', header + footer)
	const order = ['Saltar al contenido', '<header>Top</header>', '<p>Body</p>', '<footer>End</footer>'].map((text) => html.indexOf(text))
	assert.ok(
		order.every((at, index) => at >= 0 && (index === 0 || at > order[index - 1])),
		`the zones keep their order: ${order}`,
	)
	// The root is a column at least as tall as the window.
	const root = tag(html, /^<div\b/)
	assert.equal(attribute(root, 'data-shell'), 'site')
	assert.ok(classes(root).includes('min-h-dvh') && classes(root).includes('flex-col') && classes(root).includes('relative'))
	assert.ok(!classes(wrapperOf(html, '<p>Body</p>')).some((value) => /^(max-w|p[xytb]?-)/.test(value)))
})

test('UILayoutLanding: without the header and footer snippets their zones are not painted', async (context) => {
	const bare = await render(context)
	assert.equal(tags(bare, /^<div\b/).length, 2, 'the root and the zone of the content')
	assert.equal(tags(await render(context, '', header), /^<div\b/).length, 3)
	assert.equal(tags(await render(context, '', footer), /^<div\b/).length, 3)
})

test('UILayoutLanding: sticky and overlay place the header zone', async (context) => {
	for (const [attributes, present, absent, tracks] of [
		['', ['sticky', 'top-0'], ['fixed', 'absolute'], false],
		['bind:sticky="false"', [], ['sticky', 'fixed', 'absolute'], false],
		['overlay bind:sticky="false"', ['absolute', 'inset-x-0', 'top-0', '[&>*]:bg-transparent'], ['sticky', 'fixed'], false],
		['overlay', ['fixed', 'inset-x-0', 'top-0', 'group-not-data-scrolled/landing:[&>*]:bg-transparent'], ['sticky', 'absolute', '[&>*]:bg-transparent'], true],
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

test('UILayoutLanding: class, ui and ui.defaults reach their slots, the instance last', async (context) => {
	const defaults = { layoutLanding: { class: 'site-shell', ui: { main: 'site-main', footer: 'site-footer' } } }
	const html = await render(context, 'class="mine" bind:ui="{ main: \'my-main\', header: \'my-header\' }"', header + footer, defaults)
	const root = classes(tag(html, /^<div\b/))
	assert.ok(root.includes('site-shell') && root.includes('mine') && root.indexOf('site-shell') < root.indexOf('mine'))
	assert.ok(classes(wrapperOf(html, '<p>Body</p>')).includes('site-main') && classes(wrapperOf(html, '<p>Body</p>')).includes('my-main'))
	assert.ok(classes(tag(html, /my-header/)).includes('shrink-0'))
	assert.ok(classes(tag(html, /site-footer/)).includes('shrink-0'))
})
