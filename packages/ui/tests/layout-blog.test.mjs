import assert from 'node:assert/strict'
import test from 'node:test'

import { attribute, classes, renderGroup, tag, tags } from './helpers/group-render.mjs'

/** Renders <UILayoutBlog> with `attributes` and the zones of `zones`, in SSR. */
const render = (context, attributes = '', zones = '', defaults) => renderGroup(context, ['LayoutBlog', 'LayoutLanding'], `<UILayoutBlog ${attributes}>${zones}<p>Body</p></UILayoutBlog>`, { defaults })

const zone = (name, text) => `<snippet name="${name}">${text}</snippet>`
const everything = zone('header', '<header>Top</header>') + zone('heading', '<h1>Title</h1>') + zone('aside', '<nav>Index</nav>') + zone('after', '<p>Next</p>') + zone('footer', '<footer>End</footer>')

/** A class as written in the stylesheet: the markup escapes the `&` and `>` of the selectors. */
const decode = (value) => value.replaceAll('&amp;', '&').replaceAll('&gt;', '>')

/** The classes of the opening tag that holds `marker`, decoded. */
const classesOf = (html, marker) => classes(tag(html, new RegExp(marker))).map(decode)

test('UILayoutBlog: one focusable main with its skip link and the zones in reading order', async (context) => {
	const html = await render(context, 'mainId="main" mainLang="en" skipLabel="Ir al texto"', everything)
	assert.equal(tags(html, /^<main\b/).length, 1)
	const main = tag(html, /^<main\b/)
	assert.equal(attribute(main, 'id'), 'main')
	assert.equal(attribute(main, 'lang'), 'en')
	assert.equal(attribute(main, 'tabindex'), '-1')
	assert.equal(attribute(tag(html, /^<a\b/), 'href'), '#main')
	const order = ['Ir al texto', '<header>Top</header>', '<h1>Title</h1>', '<p>Body</p>', '<nav>Index</nav>', '<p>Next</p>', '<footer>End</footer>'].map((text) => html.indexOf(text))
	assert.ok(
		order.every((at, index) => at >= 0 && (index === 0 || at > order[index - 1])),
		`the zones keep their order: ${order}`,
	)
	// The aside is a landmark of the main; the heading and the body are inside the article, what comes after is not.
	assert.ok(html.indexOf('<h1>Title</h1>') < html.indexOf('</article>') && html.indexOf('</article>') < html.indexOf('<nav>Index</nav>'))
	assert.ok(html.indexOf('<p>Next</p>') > html.indexOf('</article>'))
})

test('UILayoutBlog: the content is an article, or a div with as="div"; without the zones their elements are not painted', async (context) => {
	assert.equal(tags(await render(context), /^<article\b/).length, 1)
	const list = await render(context, 'as="div"')
	assert.equal(tags(list, /^<article\b/).length, 0)
	assert.ok(classesOf(list, 'grid-cols-subgrid').includes('row-span-2'))
	const bare = await render(context)
	assert.equal(tags(bare, /^<aside\b/).length, 0)
	assert.ok(!bare.includes('Index') && !bare.includes('Title'))
	// Only the root, the body, the content and the main's own wrappers remain: no zones of the shell, no heading, no after.
	assert.equal(tags(bare, /^<div\b/).length, 3)
})

test('UILayoutBlog: the columns follow the aside and its side; below desktop there is one', async (context) => {
	const reading = 'minmax(0,var(--ui-layout-blog-width))'
	const aside = zone('aside', '<nav>Index</nav>')
	const single = `grid-cols-[${reading}]`
	for (const [attributes, zones, columns, asideColumn, contentColumn] of [
		['', '', [single], undefined, undefined],
		['', aside, [`grid-cols-[${reading}_var(--ui-page-aside-width)]`, `max-desktop:${single}`], 'desktop:col-start-2', undefined],
		['asideSide="start"', aside, [`grid-cols-[var(--ui-page-aside-width)_${reading}]`, `max-desktop:${single}`], 'desktop:col-start-1', 'desktop:col-start-2'],
		// Without the aside the side has nothing to place.
		['asideSide="start"', '', [single], undefined, undefined],
	]) {
		const html = await render(context, attributes, zones)
		const body = classesOf(html, 'justify-center')
		for (const value of columns) assert.ok(body.includes(value), `${attributes} ${zones}: ${value}`)
		const content = classesOf(html, 'row-start-2 min-w-0')
		assert.equal(content.includes('desktop:col-start-2'), contentColumn !== undefined, `${attributes} ${zones}: content`)
		if (asideColumn) {
			const side = classesOf(html, 'max-desktop:hidden')
			assert.ok(side.includes(asideColumn) && side.includes('sticky') && side.includes('top-(--ui-header-height)'))
		}
	}
})

test('UILayoutBlog: headingSpan places the heading in the reading column or across both', async (context) => {
	const heading = zone('heading', '<h1>Title</h1>') + zone('aside', '<nav>Index</nav>')
	for (const [attributes, present, absent] of [
		['', [], ['col-span-full']],
		['asideSide="start"', ['desktop:col-start-2'], ['col-span-full']],
		['headingSpan="full"', ['col-span-full'], ['desktop:col-start-2']],
		['headingSpan="full" asideSide="start"', ['col-span-full'], ['desktop:col-start-2']],
	]) {
		const value = classesOf(await render(context, attributes, heading), 'row-start-1 mb-10')
		for (const name of present) assert.ok(value.includes(name), `${attributes}: ${name}`)
		for (const name of absent) assert.ok(!value.includes(name), `${attributes}: no ${name}`)
	}
})

test('UILayoutBlog: width and gutter set the reading column and its margin', async (context) => {
	for (const [attributes, width, gutter] of [
		['', 'md', 'md'],
		['width="lg" gutter="lg"', 'lg', 'lg'],
		['width="sm" gutter="none"', 'sm', 'none'],
	]) {
		const body = classesOf(await render(context, attributes), 'justify-center')
		assert.ok(body.includes(`[--ui-layout-blog-width:var(--ui-container-max-width,var(--ui-container-${width}))]`), `${attributes}: width`)
		const padding = gutter === 'none' ? 'px-[var(--ui-container-gutter,0)]' : `px-[var(--ui-container-gutter,var(--ui-container-gutter-${gutter}))]`
		assert.ok(body.includes(padding), `${attributes}: gutter`)
	}
})

test('UILayoutBlog: sticky reaches the header zone of the shell', async (context) => {
	const header = zone('header', '<header>Top</header>')
	assert.ok(classesOf(await render(context, '', header), 'z-\\(--ui-z-sticky\\)').includes('sticky'))
	assert.ok(!classesOf(await render(context, 'bind:sticky="false"', header), 'z-\\(--ui-z-sticky\\)').includes('sticky'))
})

test('UILayoutBlog: class, ui and ui.defaults reach their slots, the instance last', async (context) => {
	const defaults = { layoutBlog: { class: 'site-shell', ui: { body: 'site-body', main: 'site-main', footer: 'site-footer' } } }
	const ui = "{ body: 'my-body', article: 'my-article', heading: 'my-heading', content: 'my-content', aside: 'my-aside', after: 'my-after', main: 'my-main', header: 'my-header' }"
	const html = await render(context, `data-shell="blog" class="mine" bind:ui="${ui}"`, everything, defaults)
	const root = tag(html, /^<div\b/)
	assert.equal(attribute(root, 'data-shell'), 'blog')
	assert.ok(classes(root).includes('site-shell') && classes(root).includes('mine') && classes(root).indexOf('site-shell') < classes(root).indexOf('mine'))
	for (const [marker, own] of [
		['my-body', 'grid'],
		['my-article', 'grid-cols-subgrid'],
		['my-heading', 'mb-10'],
		['my-content', 'row-start-2'],
		['my-aside', 'sticky'],
		['my-after', 'mt-16'],
		['my-main', 'flex-1'],
		['my-header', 'shrink-0'],
		['site-footer', 'shrink-0'],
	]) {
		assert.ok(classesOf(html, marker).includes(own), marker)
	}
	assert.ok(classesOf(html, 'my-body').includes('site-body') && classesOf(html, 'my-main').includes('site-main'))
})
