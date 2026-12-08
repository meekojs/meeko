import assert from 'node:assert/strict'
import test from 'node:test'

import { validateDefaults } from '../dist/defaults.js'
import { element, render } from './helpers/render-basic.mjs'

// The internal <Icon> goes beside it: the external link draws it.
const page = (context, template, options) => render(context, ['TextLink', 'Icon'], template, options)

test('UITextLink with href is an <a> of text: the accent of the surface, underlined, with its content against the tag', async (context) => {
	const html = await page(context, '<UITextLink href="/privacy" id="legal">Privacidad</UITextLink>')
	assert.match(html, /^<a[^>]*>Privacidad<\/a>$/)
	const link = element(html, 'a')
	assert.equal(link.attributes.href, '/privacy')
	assert.equal(link.attributes.id, 'legal')
	assert.equal(link.attributes.target, undefined)
	for (const name of ['meeko-ui-component', 'tone-auto', 'text-tone-11', 'decoration-tone-7', 'underline', 'underline-offset-(--ui-underline-offset)', 'focus-visible:outline-ui-focus']) assert.ok(link.classes.includes(name), name)
	for (const name of ['min-h-(--ui-control-height-md)', 'inline-flex', 'p-(--ui-control-padding-md)']) assert.ok(!link.classes.includes(name), `no box of a control: ${name}`)
	assert.doesNotMatch(html, /<svg/)
})

test('UITextLink color, underline, size and weight change the look, and class and ui win', async (context) => {
	const html = await page(context, '<UITextLink href="/blog" color="muted" underline="hover" size="sm" weight="medium" class="mine" bind:ui="{ base: \'my-base\' }">Blog</UITextLink>')
	const link = element(html, 'a')
	for (const name of ['text-ui-muted', 'hover:text-ui-foreground', 'no-underline', 'hover:underline', 'text-sm', 'leading-normal', 'font-medium', 'mine', 'my-base']) assert.ok(link.classes.includes(name), name)
	const inherit = element(await page(context, '<UITextLink href="/a" color="inherit" underline="none">a</UITextLink>'), 'a')
	for (const name of ['text-inherit', 'decoration-current', 'no-underline']) assert.ok(inherit.classes.includes(name), name)
})

test('UITextLink to an absolute URL opens in a new tab, with an icon and a notice for screen readers', async (context) => {
	const html = await page(context, '<UITextLink href="https://example.com">Example</UITextLink>')
	const link = element(html, 'a')
	assert.equal(link.attributes.target, '_blank')
	assert.equal(link.attributes.rel, 'noopener noreferrer')
	assert.match(html, /^<a[^>]*>Example<svg[^>]*aria-hidden="true"[^>]*>.*<\/svg><span class="sr-only"[^>]*> \(se abre en una pestaña nueva\)<\/span><\/a>$/)
	assert.ok(element(html, 'svg').classes.includes('size-(--ui-icon-size-text)'))
	const labelled = await page(context, '<UITextLink href="https://example.com" externalLabel="(nueva ventana)">Example</UITextLink>')
	assert.match(labelled, /<span class="sr-only"[^>]*> \(nueva ventana\)<\/span>/)
})

test('UITextLink external false keeps an absolute URL in the tab, and external true opens any href in a new one', async (context) => {
	const own = await page(context, '<UITextLink href="https://meekojs.com" bind:external="false">Meeko</UITextLink>')
	assert.equal(element(own, 'a').attributes.target, undefined)
	assert.doesNotMatch(own, /<svg|sr-only/)
	const forced = element(await page(context, '<UITextLink href="/report.pdf" external>Informe</UITextLink>'), 'a')
	assert.equal(forced.attributes.target, '_blank')
	const mail = await page(context, '<UITextLink href="mailto:hola@example.com">hola@example.com</UITextLink>')
	assert.equal(element(mail, 'a').attributes.target, undefined, 'a mailto: is not external')
	const rel = element(await page(context, '<UITextLink href="https://example.com" rel="author">Autor</UITextLink>'), 'a')
	assert.equal(rel.attributes.rel, 'author', 'an explicit rel wins')
})

test('UITextLink start and end wrap their content beside the text, before the external icon', async (context) => {
	const html = await page(context, '<UITextLink href="https://example.com"><snippet name="start"><b>s</b></snippet>Texto<snippet name="end"><i>e</i></snippet></UITextLink>')
	assert.match(html, /^<a[^>]*><span class="[^"]*\bme-1\b[^"]*"[^>]*><b>s<\/b><\/span>Texto<span class="[^"]*\bms-1\b[^"]*"[^>]*><i>e<\/i><\/span><svg/)
})

test('ui.defaults.textLink gives class, ui, color and underline, the prop of the instance wins, and it is validated', async (context) => {
	const defaults = { textLink: { class: 'app-link', color: 'default', underline: 'hover', ui: { icon: 'app-icon' } } }
	validateDefaults(defaults)
	const html = await page(context, '<UITextLink href="https://example.com">x</UITextLink>', { defaults })
	const link = element(html, 'a')
	for (const name of ['app-link', 'text-ui-foreground', 'no-underline', 'hover:underline']) assert.ok(link.classes.includes(name), name)
	assert.ok(element(html, 'svg').classes.includes('app-icon'))
	const own = element(await page(context, '<UITextLink href="/a" underline="always">x</UITextLink>', { defaults }), 'a')
	assert.ok(own.classes.includes('underline') && !own.classes.includes('no-underline'))
	assert.throws(() => validateDefaults({ textLink: { size: 'sm' } }), /unknown option defaults\.textLink\.size/)
	assert.throws(() => validateDefaults({ textLink: { ui: { label: 'x' } } }), /unknown slot label/)
})

const notice = /<span class="sr-only"[^>]*> \(se abre en una pestaña nueva\)<\/span>/
const newTabLinks = [
	['UILink', '<UILink href="https://example.com" target="_blank">Docs</UILink>', '<UILink href="/docs">Docs</UILink>', '<UILink href="https://example.com" target="_blank" aria-label="Documentación">Docs</UILink>'],
	['UILinkCard', '<UILinkCard href="https://example.com" target="_blank" title="Docs" />', '<UILinkCard href="/docs" title="Docs" />', '<UILinkCard href="https://example.com" target="_blank" title="Docs" aria-label="Documentación" />'],
]
for (const [name, newTab, sameTab, labelled] of newTabLinks)
	test(`${name} that opens a new tab tells screen readers, and keeps an aria-label as the name`, async (context) => {
		const show = (template) => render(context, ['Link', 'LinkCard'], template)
		assert.match(await show(newTab), notice)
		assert.doesNotMatch(await show(sameTab), /sr-only/)
		const named = await show(labelled)
		assert.doesNotMatch(named, /sr-only/, 'the notice would not be read after an aria-label')
		assert.equal(element(named, 'a').attributes['aria-label'], 'Documentación')
	})
