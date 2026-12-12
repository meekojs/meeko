import assert from 'node:assert/strict'
import test from 'node:test'

import { attribute, classes, renderGroup, tag, tags } from './helpers/group-render.mjs'

const post = { href: '/blog/one', title: 'One', description: 'First.', date: '2026-12-12', readingMinutes: 4, author: { name: 'Ana', href: '/about' }, tags: [{ label: 'AI', href: '/blog?tag=ai' }, { label: 'Web' }], image: { src: '/one.webp', width: 1280, height: 800 } }
const bare = { href: '/blog/two', title: 'Two' }

/** Renders <UIBlogPosts> with `posts` and `attributes`, in SSR. */
const renderPosts = (context, posts, attributes = '', options = {}, content = '') => renderGroup(context, ['BlogPosts'], `<UIBlogPosts bind:posts="posts" ${attributes}>${content}</UIBlogPosts>`, { script: `const posts = ${JSON.stringify(posts)}`, ...options })

/** Renders <UIBlogArticle> with `attributes` and `content`, in SSR. */
const renderArticle = (context, attributes = '', content = '<p>Body</p>', options = {}) => renderGroup(context, ['BlogArticle'], `<UIBlogArticle title="One" ${attributes}>${content}</UIBlogArticle>`, options)

test('UIBlogPosts: each entry is an article whose only link of its own is the title', async (context) => {
	const html = await renderPosts(context, [post, bare], 'label="Posts"')
	assert.equal(attribute(tag(html, /^<ul\b/), 'aria-label'), 'Posts')
	assert.equal(tags(html, /^<article\b/).length, 2)
	assert.match(html, /<h2[^>]*><a[^>]*href="\/blog\/one"[^>]*>One<\/a><\/h2>/)
	assert.deepEqual(
		tags(html, /^<a\b/).map((link) => attribute(link, 'href')),
		['/about', '/blog/one', '/blog?tag=ai', '/blog/two'],
	)
	assert.equal(attribute(tag(html, /^<a\b[^>]*\/blog\/one/), 'title'), undefined)
})

test('UIBlogPosts: the facts are written in the language of the document, and the missing ones are not painted', async (context) => {
	const html = await renderPosts(context, [post])
	assert.match(html, /<time datetime="2026-12-12"[^>]*>12 de diciembre de 2026<\/time>/)
	assert.ok(html.includes('4 min de lectura'))
	const english = await renderPosts(context, [post], '', { locale: 'en' })
	assert.ok(english.includes('December 12, 2026') && english.includes('4 min read'))
	const empty = await renderPosts(context, [bare, { ...bare, date: 'soon' }])
	assert.ok(!/<time|<img|<p\b|Etiquetas/.test(empty))
})

test('UIBlogPosts: the image is decorative unless it has an alt, keeps its room and loads late after the first entry', async (context) => {
	const images = tags(await renderPosts(context, [post, { ...post, image: { ...post.image, alt: 'A page' } }]), /^<img\b/)
	assert.deepEqual(
		images.map((image) => [attribute(image, 'alt') ?? '', attribute(image, 'loading'), attribute(image, 'width')]),
		[
			['', 'eager', '1280'],
			['A page', 'lazy', '1280'],
		],
	)
})

test('UIBlogPosts: layout, featured and headingLevel place the entries, and ui.defaults gives the layout', async (context) => {
	const html = await renderPosts(context, [post, bare], 'layout="grid" featured bind:headingLevel="3"')
	const [first, second] = tags(html, /^<article\b/).map(classes)
	assert.ok(first.includes('col-span-full') && !second.includes('col-span-full'))
	assert.equal(tags(html, /^<h3\b/).length, 2)
	const list = async (attributes) => classes(tag(await renderPosts(context, [bare], attributes, { defaults: { blogPosts: { layout: 'grid' } } }), /^<ul\b/))
	assert.ok((await list('')).includes('@blog-medium/posts:grid-cols-2'))
	assert.ok(!(await list('layout="list"')).includes('@blog-medium/posts:grid-cols-2'))
})

test('UIBlogPosts: without entries it says so, with its text, emptyText or the empty snippet', async (context) => {
	for (const [attributes, content, expected] of [
		['', '', 'Todavía no hay entradas.'],
		['emptyText="Nada por aquí"', '', 'Nada por aquí'],
		['', '<snippet name="empty"><a href="/blog">Todas</a></snippet>', '<a href="/blog">Todas</a>'],
	]) {
		const html = await renderPosts(context, [], attributes, {}, content)
		assert.ok(html.includes(expected), expected)
		assert.equal(tags(html, /^<ul\b/).length, 0)
	}
})

test('UIBlogArticle: the article is named after its title and keeps the reading order', async (context) => {
	const html = await renderArticle(context, `id="entry" description="Summary" date="2026-12-12" bind:readingMinutes="4" bind:author="{ name: 'Ana' }" bind:tags="[{ label: 'AI' }]" bind:image="{ src: '/one.webp', width: 1280, height: 800 }"`, '<snippet name="breadcrumb"><nav>Blog</nav></snippet><snippet name="actions"><button>Share</button></snippet><p>Body</p><snippet name="footer"><p>About</p></snippet>')
	const root = tag(html, /^<article\b/)
	assert.equal(attribute(root, 'id'), 'entry')
	assert.equal(attribute(root, 'aria-labelledby'), attribute(tag(html, /^<h1\b/), 'id'))
	const order = ['<nav>Blog</nav>', '>One</h1>', 'Summary', '12 de diciembre de 2026', '<button>Share</button>', '/one.webp', '<p>Body</p>', '> AI<', '<p>About</p>'].map((text) => html.indexOf(text))
	assert.ok(
		order.every((at, index) => at >= 0 && (index === 0 || at > order[index - 1])),
		`the parts keep their order: ${order}`,
	)
})

test('UIBlogArticle: only the title and the body are required; class and ui reach their slots', async (context) => {
	const html = await renderArticle(context, 'bind:headingLevel="2" class="mine" bind:ui="{ body: \'my-body\' }"', undefined, { defaults: { blogArticle: { class: 'app-article' } } })
	assert.equal(tags(html, /^<(?:img|footer|time|ul)\b/).length, 0)
	assert.equal(tags(html, /^<h2\b/).length, 1)
	const root = classes(tag(html, /^<article\b/))
	assert.ok(root.includes('app-article') && root.indexOf('app-article') < root.indexOf('mine'))
	assert.ok(classes(tag(html, /my-body/)).includes('min-w-0'))
})

test('UIPostMeta: paints the author, the date and the reading time that there are, on the line of the blog, and nothing without them', async (context) => {
	const full = await renderGroup(context, ['PostMeta'], '<UIPostMeta date="2026-12-12" bind:readingMinutes="4" bind:author="{ name: \'Ana\' }" class="mine" />')
	assert.match(full, /<time datetime="2026-12-12"[^>]*>12 de diciembre de 2026<\/time>/)
	assert.ok(full.includes('Ana') && full.includes('4 min de lectura'))
	assert.ok(classes(tag(full, /^<div\b/)).includes('mine'))
	const partial = await renderGroup(context, ['PostMeta'], '<UIPostMeta bind:readingMinutes="4" />')
	assert.ok(partial.includes('4 min de lectura') && !partial.includes('<time'))
	assert.equal((await renderGroup(context, ['PostMeta'], '<UIPostMeta />')).trim(), '')
})
