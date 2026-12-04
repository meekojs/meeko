import assert from 'node:assert/strict'
import test from 'node:test'

import { scrollAreaTheme } from '../dist/app/components/ScrollArea/theme.js'
import { renderComponent } from './helpers/render-ssr.mjs'

test('a scroll area is a plain box with the thin native scrollbar, without a region role', { timeout: 30_000 }, async (context) => {
	const html = await renderComponent(context, 'ScrollArea', '<Component><p>Long text</p></Component>')
	assert.match(html, /^<div[^>]*class="(?=[^"]*\boverscroll-contain\b)(?=[^"]*\[scrollbar-width:thin\])(?=[^"]*\[scrollbar-color:var\(--ui-scroll-area-thumb,var\(--ui-border-strong\)\)_var\(--ui-scroll-area-track,transparent\)\])(?=[^"]*\boverflow-y-auto\b)(?=[^"]*\boverflow-x-hidden\b)/)
	assert.doesNotMatch(html, /role=|tabindex=|aria-label=/, 'with nothing focusable and no name, it adds no semantics of its own')
	assert.match(html, /<p[^>]*>Long text<\/p>/)
})

test('with a label it is a region that the keyboard reaches', { timeout: 30_000 }, async (context) => {
	const html = await renderComponent(context, 'ScrollArea', '<Component label="Changelog" id="log"><p>Long text</p></Component>')
	assert.match(html, /^<div(?=[^>]*\srole="region")(?=[^>]*\saria-label="Changelog")(?=[^>]*\stabindex="0")(?=[^>]*\sid="log")[^>]*>/)
	assert.match(html, /^<div[^>]*class="[^"]*focus-visible:outline-solid/, 'the focus ring of the context')
	const labelled = await renderComponent(context, 'ScrollArea', '<Component aria-labelledby="title"><p>Long text</p></Component>')
	assert.match(labelled, /^<div(?=[^>]*\srole="region")(?=[^>]*\saria-labelledby="title")(?=[^>]*\stabindex="0")/, 'a name from another element is also a name')
})

test('orientation and maxHeight pick from the scale of tokens, and the class of the instance wins', { timeout: 30_000 }, async (context) => {
	const horizontal = await renderComponent(context, 'ScrollArea', '<Component orientation="horizontal" maxHeight="lg" class="rounded-md border">x</Component>')
	assert.match(horizontal, /^<div class="(?=[^"]*\boverflow-x-auto\b)(?=[^"]*\boverflow-y-hidden\b)(?=[^"]*\bmax-h-\(--ui-scroll-area-max-height-lg\))[^"]*\brounded-md border"/)
	const both = scrollAreaTheme({ orientation: 'both', maxHeight: 'sm' }).split(' ')
	assert.ok(both.includes('overflow-auto') && both.includes('max-h-(--ui-scroll-area-max-height-sm)'))
	assert.ok(
		!scrollAreaTheme()
			.split(' ')
			.some((name) => name.startsWith('max-h-')),
		'no maximum height by default',
	)
	assert.ok(scrollAreaTheme({ class: 'overscroll-auto' }).split(' ').includes('overscroll-auto'))
	assert.ok(!scrollAreaTheme({ class: 'overscroll-auto' }).split(' ').includes('overscroll-contain'))
})
