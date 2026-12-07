import assert from 'node:assert/strict'
import test from 'node:test'

import { icons } from '../dist/app/utils/icons.js'
import { attribute, tag, tags } from './helpers/group-render.mjs'
import { renderComponent } from './helpers/render-ssr.mjs'

const page = (context, attributes = '', content = '') => renderComponent(context, 'Marker', `<Component ${attributes}>${content}</Component>`)

test('UIMarker is static text without a role, and its attributes reach the root', async (context) => {
	const html = await page(context, 'label="Ayer" id="dia" aria-label="Día"')
	const root = tag(html, /^<div/)
	assert.equal(attribute(root, 'role'), undefined)
	assert.equal(attribute(root, 'id'), 'dia')
	assert.equal(attribute(root, 'aria-label'), 'Día')
	assert.match(html, />\s*Ayer\s*</)
})

test('UIMarker status is a live region', async (context) => {
	assert.equal(attribute(tag(await page(context, 'status label="Escribiendo"'), /^<div/), 'role'), 'status')
})

test('UIMarker default snippet replaces the label', async (context) => {
	const html = await page(context, 'label="ignorada"', 'Ana se unió')
	assert.match(html, />\s*Ana se unió\s*</)
	assert.doesNotMatch(html, /ignorada/)
})

for (const [name, attributes, content, path] of [
	['an icon of the package by name', 'icon="info" label="Ana"', '', icons.info],
	['the path of its own icon', 'icon="M8 2v12" label="Ana"', '', 'M8 2v12'],
]) {
	test(`UIMarker draws ${name}, hidden from assistive technology`, async (context) => {
		const html = await page(context, attributes, content)
		assert.ok(tags(html, /^<span[^>]*aria-hidden="true"/).length >= 1, html)
		assert.ok(html.includes(`<path d="${path}"`), html)
	})
}

test('UIMarker icon snippet replaces the icon, hidden from assistive technology', async (context) => {
	const html = await page(context, 'icon="info" label="Ana"', '<snippet name="icon"><svg id="own" viewBox="0 0 16 16"><path d="M1 1" /></svg></snippet>')
	assert.match(html, /<span[^>]*aria-hidden="true"[^>]*>\s*<svg id="own"/)
	assert.ok(!html.includes(icons.info))
})

test('UIMarker indicators are decorative: three dots, or a spinner without a status role', async (context) => {
	const dots = await page(context, 'status indicator="dots" label="Pensando"')
	assert.match(dots, /aria-hidden="true"[^>]*><span><\/span><span><\/span><span><\/span><\/span>/)
	const spinner = await page(context, 'indicator="spinner" label="Pensando"')
	assert.equal(tags(spinner, /role="status"/).length, 0)
	assert.ok(tags(spinner, /aria-hidden="true"/).length >= 1)
	assert.doesNotMatch(await page(context, 'label="Pensando"'), /aria-hidden/)
})

test('UIMarker variants look different from each other', async (context) => {
	const looks = new Set()
	for (const variant of ['default', 'border', 'separator']) looks.add(attribute(tag(await page(context, `variant="${variant}" label="Ayer"`), /^<div/), 'class'))
	assert.equal(looks.size, 3)
})
