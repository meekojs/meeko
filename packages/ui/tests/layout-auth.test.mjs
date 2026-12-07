import assert from 'node:assert/strict'
import test from 'node:test'

import { attribute, classes, renderGroup, tag, tags } from './helpers/group-render.mjs'

/** Renders <UILayoutAuth> with `attributes` and the zones of `zones`, in SSR. */
const render = (context, attributes = '', zones = '', defaults) => renderGroup(context, ['LayoutAuth'], `<UILayoutAuth ${attributes}>${zones}<form>Form</form></UILayoutAuth>`, { defaults })

const zone = (name, text) => `<snippet name="${name}">${text}</snippet>`
const everything = zone('header', '<nav>Top</nav>') + zone('brand', '<b>Brand</b>') + zone('heading', '<h1>Title</h1>') + zone('footer', '<p>Terms</p>') + zone('aside', '<q>Quote</q>')

/** A class as written in the stylesheet: the markup escapes the `&` and `>` of the selectors. */
const decode = (value) => value.replaceAll('&amp;', '&').replaceAll('&gt;', '>')

/** The classes of the opening tag that holds `marker`, decoded. */
const classesOf = (html, marker) => classes(tag(html, new RegExp(marker))).map(decode)

test('UILayoutAuth: one focusable main with its skip link and the zones in document order', async (context) => {
	const html = await render(context, 'layout="split" mainId="main" mainLang="en" skipLabel="Ir al formulario"', everything)
	assert.equal(tags(html, /^<main\b/).length, 1)
	const main = tag(html, /^<main\b/)
	assert.equal(attribute(main, 'id'), 'main')
	assert.equal(attribute(main, 'lang'), 'en')
	assert.equal(attribute(main, 'tabindex'), '-1')
	assert.equal(attribute(tag(html, /^<a\b/), 'href'), '#main')
	const order = ['Ir al formulario', '<nav>Top</nav>', '<b>Brand</b>', '<h1>Title</h1>', '<form>Form</form>', '<p>Terms</p>', '<q>Quote</q>'].map((text) => html.indexOf(text))
	assert.ok(
		order.every((at, index) => at >= 0 && (index === 0 || at > order[index - 1])),
		`the zones keep their order: ${order}`,
	)
	// The header is outside the main, the footer inside it, the aside after it.
	assert.ok(html.indexOf('<nav>Top</nav>') < html.indexOf('<main'))
	assert.ok(html.indexOf('<p>Terms</p>') < html.indexOf('</main>') && html.indexOf('</main>') < html.indexOf('<aside'))
})

test('UILayoutAuth: without its snippets the zones are not painted', async (context) => {
	const html = await render(context)
	assert.equal(tags(html, /^<aside\b/).length, 0)
	assert.ok(!html.includes('Brand') && !html.includes('Title') && !html.includes('Terms'))
	// The root, the body, the column, the panel and the content remain: no header, brand, heading or footer.
	assert.equal(tags(html, /^<div\b/).length, 5)
})

test('UILayoutAuth: the aside exists only in split with its snippet, on the side asideSide', async (context) => {
	const halves = 'desktop:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]'
	for (const [attributes, zones, present, formColumn, asideColumn] of [
		['', everything, false],
		['layout="centered" asideSide="start"', everything, false],
		['layout="split"', zone('brand', '<b>Brand</b>'), false],
		['layout="split"', everything, true, 'desktop:col-start-1', 'desktop:col-start-2'],
		['layout="split" asideSide="end"', everything, true, 'desktop:col-start-1', 'desktop:col-start-2'],
		['layout="split" asideSide="start"', everything, true, 'desktop:col-start-2', 'desktop:col-start-1'],
	]) {
		const html = await render(context, attributes, zones)
		assert.equal(tags(html, /^<aside\b/).length, present ? 1 : 0, `${attributes}: aside`)
		assert.equal(classesOf(html, 'flex-1 flex-col').includes(halves), present, `${attributes}: halves`)
		const column = classesOf(html, 'pt-\\[max')
		assert.equal(column.includes(formColumn ?? 'none'), present, `${attributes}: form column`)
		if (present) {
			const aside = classesOf(html, '<aside|max-desktop:hidden')
			for (const name of [asideColumn, 'desktop:sticky', 'desktop:top-0', 'desktop:h-dvh', 'max-desktop:hidden']) assert.ok(aside.includes(name), `${attributes}: ${name}`)
		}
	}
})

test('UILayoutAuth: variant card puts the panel on the card recipe, the page on the muted surface and the footer outside', async (context) => {
	const plain = await render(context, '', everything)
	assert.ok(!classesOf(plain, 'min-h-dvh').includes('ui-surface-neutral'))
	assert.ok(!classesOf(plain, 'gap-\\(--ui-space-6\\)').includes('ui-surface-raised'))
	const html = await render(context, 'variant="card"', everything)
	assert.ok(classesOf(html, 'min-h-dvh').includes('ui-surface-neutral'))
	const panel = classesOf(html, 'ui-surface-raised')
	for (const name of ['p-(--card-padding)', '[--card-padding:var(--ui-space-6)]', 'border-ui-border', 'bg-ui-surface']) assert.ok(panel.includes(name), name)
	// The brand, the heading and the form are inside the panel; the footer is not.
	const start = html.indexOf('ui-surface-raised')
	const end = html.indexOf('<p>Terms</p>')
	assert.ok(html.indexOf('<b>Brand</b>') > start && html.indexOf('<form>Form</form>') > start)
	assert.ok(html.lastIndexOf('</div>', end) > html.indexOf('<form>Form</form>'), 'the footer is after the panel closes')
})

test('UILayoutAuth: width, gutter and align set the column, its margin and the alignment of the text', async (context) => {
	const main = (html) => classesOf(html, 'max-w-\\[var\\(--ui-layout-auth-width,26rem\\)\\]')
	assert.ok(!main(await render(context)).some((name) => name.startsWith('[--ui-layout-auth-width')))
	for (const [attributes, width, gutter, align] of [
		['', undefined, 'md', 'center'],
		['width="sm" gutter="none" align="start"', 'sm', 'none', 'start'],
		['width="lg" gutter="lg"', 'lg', 'lg', 'center'],
	]) {
		const html = await render(context, attributes, everything)
		if (width) assert.ok(main(html).includes(`[--ui-layout-auth-width:var(--ui-container-${width})]`), `${attributes}: width`)
		const padding = gutter === 'none' ? 'px-[var(--ui-container-gutter,0)]' : `px-[var(--ui-container-gutter,var(--ui-container-gutter-${gutter}))]`
		assert.ok(classesOf(html, 'pt-\\[max').includes(padding), `${attributes}: gutter`)
		for (const marker of ['min-w-0 items-center', 'min-w-0 text-', 'text-sm']) assert.ok(classesOf(html, marker).includes(`text-${align}`), `${attributes}: ${marker} text-${align}`)
	}
})

test('UILayoutAuth: class, ui and ui.defaults reach their slots, the instance last', async (context) => {
	const defaults = { layoutAuth: { class: 'site-shell', ui: { column: 'site-column', main: 'site-main' } } }
	const ui = "{ body: 'my-body', column: 'my-column', header: 'my-header', main: 'my-main', panel: 'my-panel', brand: 'my-brand', heading: 'my-heading', content: 'my-content', footer: 'my-footer', aside: 'my-aside' }"
	const html = await render(context, `layout="split" data-shell="auth" class="mine" bind:ui="${ui}"`, everything, defaults)
	const root = tag(html, /^<div\b/)
	assert.equal(attribute(root, 'data-shell'), 'auth')
	assert.ok(classes(root).includes('site-shell') && classes(root).includes('mine') && classes(root).indexOf('site-shell') < classes(root).indexOf('mine'))
	for (const [marker, own] of [
		['my-body', 'flex-1'],
		['my-column', 'flex-1'],
		['my-header', 'shrink-0'],
		['my-main', 'm-auto'],
		['my-panel', 'flex-col'],
		['my-brand', 'items-center'],
		['my-heading', 'min-w-0'],
		['my-content', 'min-w-0'],
		['my-footer', 'text-sm'],
		['my-aside', 'desktop:sticky'],
	]) {
		assert.ok(classesOf(html, marker).includes(own), marker)
	}
	assert.ok(classesOf(html, 'my-column').includes('site-column') && classesOf(html, 'my-main').includes('site-main'))
})
