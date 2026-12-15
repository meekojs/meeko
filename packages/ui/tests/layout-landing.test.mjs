import assert from 'node:assert/strict'
import test from 'node:test'

import { attribute, classes, renderGroup, tag, tags, wrapperOf } from './helpers/group-render.mjs'

/** Renders <UILayoutLanding> with `attributes` and the zones of `zones`, in SSR. */
const render = (context, attributes = '', zones = '', defaults) => renderGroup(context, ['LayoutLanding'], `<UILayoutLanding ${attributes}>${zones}<p>Body</p></UILayoutLanding>`, { defaults })

const action = '<snippet name="action"><a href="#buy">Buy</a></snippet>'
const footer = '<snippet name="footer"><footer>End</footer></snippet>'

test('UILayoutLanding: the content goes before the footer, without a width or a padding of its own', async (context) => {
	const html = await render(context, 'lang="es" data-shell="site"', footer)
	const order = ['Saltar al contenido', '<p>Body</p>', '<footer>End</footer>'].map((text) => html.indexOf(text))
	assert.ok(
		order.every((at, index) => at >= 0 && (index === 0 || at > order[index - 1])),
		`the zones keep their order: ${order}`,
	)
	// The root is a column at least as tall as the window.
	const root = tag(html, /^<div\b/)
	assert.equal(attribute(root, 'data-shell'), 'site')
	assert.ok(classes(root).includes('min-h-(--ui-viewport-height)') && classes(root).includes('flex-col') && classes(root).includes('relative'))
	assert.ok(!classes(wrapperOf(html, '<p>Body</p>')).some((value) => /^(max-w|p[xytb]?-)/.test(value)))
})

test('UILayoutLanding: without the action and footer snippets their zones are not painted', async (context) => {
	const bare = await render(context)
	assert.equal(tags(bare, /^<div\b/).length, 2, 'the root and the zone of the content')
	assert.equal(tags(await render(context, '', action), /^<div\b/).length, 3)
	assert.equal(tags(await render(context, '', footer), /^<div\b/).length, 3)
})

test('UILayoutLanding: the action goes between the content and the footer, stuck to the bottom of the window', async (context) => {
	const html = await render(context, '', action + footer)
	const order = ['<p>Body</p>', '<a href="#buy">Buy</a>', '<footer>End</footer>'].map((text) => html.indexOf(text))
	assert.ok(order[0] >= 0 && order[1] > order[0] && order[2] > order[1], `the zones keep their order: ${order}`)
	const bar = classes(wrapperOf(html, '<a href="#buy">Buy</a>'))
	assert.ok(bar.includes('sticky') && bar.includes('bottom-0'))
})

test('UILayoutLanding: class, ui and ui.defaults reach their slots, the instance last', async (context) => {
	const defaults = { layoutLanding: { class: 'site-shell', ui: { main: 'site-main', footer: 'site-footer' } } }
	const html = await render(context, 'class="mine" bind:ui="{ main: \'my-main\', action: \'my-action\' }"', action + footer, defaults)
	const root = classes(tag(html, /^<div\b/))
	assert.ok(root.includes('site-shell') && root.includes('mine') && root.indexOf('site-shell') < root.indexOf('mine'))
	assert.ok(classes(wrapperOf(html, '<p>Body</p>')).includes('site-main') && classes(wrapperOf(html, '<p>Body</p>')).includes('my-main'))
	assert.ok(classes(tag(html, /my-action/)).includes('sticky'))
	assert.ok(classes(tag(html, /site-footer/)).includes('shrink-0'))
})
