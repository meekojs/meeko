import assert from 'node:assert/strict'
import test from 'node:test'

import { sectionHeaderTheme } from '../dist/app/components/SectionHeader/theme.js'
import { renderComponent } from './helpers/render-ssr.mjs'

test('a section header is an h2 with its eyebrow, its description and its actions, in the order of reading', { timeout: 30_000 }, async (context) => {
	const html = await renderComponent(context, 'SectionHeader', '<Component title="Plans" eyebrow="Pricing" description="Change whenever you want." headingId="plans" data-test="1"><snippet name="actions"><button type="button">Buy</button></snippet></Component>')
	assert.match(html, /^<div(?=[^>]*\sdata-test="1")[^>]*class="[^"]*\bflex-col\b/)
	assert.match(html, /<h2(?=[^>]*\sid="plans")[^>]*class="[^"]*text-\(length:--ui-text-heading-md-size\)[^"]*"[^>]*>\s*Plans\s*<\/h2>/)
	assert.match(html, /<p[^>]*class="[^"]*\btext-ui-accent-text\b[^"]*"[^>]*>\s*Pricing\s*<\/p>[\s\S]*<h2/, 'the eyebrow comes before the title')
	assert.match(html, /<\/h2>\s*<p[^>]*class="[^"]*\btext-ui-muted\b[^"]*"[^>]*>\s*Change whenever you want\.\s*<\/p>/)
	assert.match(html, /<\/p>\s*<\/div>\s*<div[^>]*class="[^"]*\bsm:flex-row\b[^"]*"[^>]*>\s*<button type="button">Buy<\/button>/, 'the actions come after the text')
})

test('headingLevel, size, align and as change the heading and the block', { timeout: 30_000 }, async (context) => {
	const html = await renderComponent(context, 'SectionHeader', '<Component as="header" title="Notes" size="sm" align="center" bind:headingLevel="3" />')
	assert.match(html, /^<header[^>]*class="[^"]*\bitems-center\b[^"]*\btext-center\b/)
	assert.match(html, /<h3[^>]*class="[^"]*text-\(length:--ui-text-heading-sm-size\)/)
	assert.doesNotMatch(html, /<p\b/, 'without description nor eyebrow, only the heading')
	const display = await renderComponent(context, 'SectionHeader', '<Component title="Meeko" size="display" bind:headingLevel="1" />')
	assert.match(display, /<h1[^>]*class="[^"]*text-\(length:--ui-text-display-size\)/)
})

test('the title keeps a measure of its own, centered with align="center", and ui.title can lift it', { timeout: 30_000 }, async (context) => {
	const start = await renderComponent(context, 'SectionHeader', '<Component title="Plans" />')
	assert.match(start, /<h2[^>]*class="[^"]*\bmax-w-\(--ui-heading-measure\)/)
	assert.doesNotMatch(start, /<h2[^>]*class="[^"]*\bmx-auto\b/)
	const centered = await renderComponent(context, 'SectionHeader', '<Component title="Plans" align="center" />')
	assert.match(centered, /<h2[^>]*class="[^"]*\bmx-auto\b/)
	const lifted = await renderComponent(context, 'SectionHeader', `<Component title="Plans" bind:ui="{ title: 'max-w-none' }" />`)
	const heading = lifted.match(/<h2[^>]*class="([^"]*)"/)[1].split(' ')
	assert.ok(heading.includes('max-w-none') && !heading.includes('max-w-(--ui-heading-measure)'))
})

test('in split the description, the metadata and the actions form the right column', { timeout: 30_000 }, async (context) => {
	const html = await renderComponent(context, 'SectionHeader', '<Component layout="split" title="Base" description="Text"><snippet name="meta"><span data-meta="1">2026</span></snippet><snippet name="actions"><a href="/more">More</a></snippet></Component>')
	assert.match(html, /^<div[^>]*class="[^"]*\blg:grid-cols-2\b/)
	assert.match(html, /<\/h2>\s*<\/div>\s*<div[^>]*class="[^"]*\bflex-col\b[^"]*"[^>]*>\s*<p[^>]*>\s*Text\s*<\/p>\s*<div[^>]*>\s*<span data-meta="1">2026<\/span>\s*<\/div>\s*<div[^>]*>\s*<a href="\/more">More<\/a>/)
	assert.equal([...html.matchAll(/Text/g)].length, 1, 'the description is written once')
	const bare = await renderComponent(context, 'SectionHeader', '<Component layout="split" title="Base" />')
	assert.equal([...bare.matchAll(/<div\b/g)].length, 2, 'without description, metadata or actions there is no right column: the root and the text')
})

test('the snippets eyebrow, description and leading replace or precede the text, and ui adds classes to the slots', { timeout: 30_000 }, async (context) => {
	const html = await renderComponent(context, 'SectionHeader', `<Component title="Orders" eyebrow="Ignored" description="Ignored too" class="mine" bind:ui="{ title: 'my-title' }"><snippet name="leading"><a href="/back">Back</a></snippet><snippet name="eyebrow"><span data-live="1">Live</span></snippet><snippet name="description">With <strong>markup</strong></snippet></Component>`)
	assert.doesNotMatch(html, /Ignored/)
	assert.match(html, /^<div[^>]*class="[^"]* mine"/)
	assert.match(html, /<div[^>]*>\s*<a href="\/back">Back<\/a>\s*<\/div>\s*<div[^>]*>\s*<div[^>]*>\s*<span data-live="1">Live<\/span>/, 'leading goes before the text, then the eyebrow')
	assert.match(html, /<h2[^>]*class="[^"]* my-title"/)
	assert.match(html, /With <strong>markup<\/strong>/)
})

test('the recipe centers only a stacked block and fixes the rhythm by size', () => {
	assert.ok(sectionHeaderTheme({ align: 'center' }).base().split(' ').includes('text-center'))
	assert.ok(!sectionHeaderTheme({ align: 'center', layout: 'inline' }).base().split(' ').includes('text-center'))
	assert.ok(sectionHeaderTheme({ layout: 'split' }).description().split(' ').includes('mt-0'))
	assert.ok(sectionHeaderTheme({ size: 'xl' }).title().split(' ').includes('text-(length:--ui-text-heading-xl-size)'))
	assert.ok(sectionHeaderTheme().title().split(' ').includes('text-ui-foreground'))
})

test('the snippet title goes inside the heading, in place of the prop', { timeout: 30_000 }, async (context) => {
	const html = await renderComponent(context, 'SectionHeader', '<Component headingId="news" title="Ignored"><snippet name="title">What is <em>new</em></snippet></Component>')
	assert.match(html, /<h2(?=[^>]*\sid="news")[^>]*>\s*What is <em>new<\/em>\s*<\/h2>/)
	assert.doesNotMatch(html, /Ignored/)
})
