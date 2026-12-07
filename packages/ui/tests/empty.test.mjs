import assert from 'node:assert/strict'
import test from 'node:test'

import { attribute, tag } from './helpers/group-render.mjs'
import { renderComponent } from './helpers/render-ssr.mjs'

const page = (context, attributes = '', content = '') => renderComponent(context, 'Empty', `<Component ${attributes}>${content}</Component>`)

test('UIEmpty without props says there are no results, in the language of the messages', async (context) => {
	const html = await page(context)
	assert.match(html, /<p[^>]*>\s*No hay resultados\.\s*<\/p>/)
	assert.equal([...html.matchAll(/<p\b/g)].length, 1, 'no description without one')
})

test('UIEmpty shows its title and its description', async (context) => {
	const html = await page(context, 'title="Sin pedidos" description="Crea el primero para verlo aquí."')
	assert.match(html, /<p[^>]*>\s*Sin pedidos\s*<\/p>/)
	assert.match(html, /<p[^>]*>\s*Crea el primero para verlo aquí\.\s*<\/p>/)
	assert.doesNotMatch(html, /No hay resultados/)
})

test('UIEmpty title snippet replaces the title, the default snippet follows it and the actions are grouped', async (context) => {
	const html = await page(context, 'title="ignorado"', '<snippet name="title"><b>Propio</b></snippet><snippet name="default"><i>Cuerpo</i></snippet><snippet name="actions"><button>Crear</button></snippet>')
	assert.match(html, /<p[^>]*>\s*<b>Propio<\/b>\s*<\/p>/)
	assert.doesNotMatch(html, /ignorado/)
	assert.ok(html.indexOf('<i>Cuerpo</i>') > html.indexOf('Propio'))
	assert.match(html, /<div[^>]*>\s*<button>Crear<\/button>\s*<\/div>\s*<\/div>$/)
})

test('UIEmpty panel layout looks different from the inline one', async (context) => {
	const inline = attribute(tag(await page(context), /^<div/), 'class')
	const panel = attribute(tag(await page(context, 'layout="panel"'), /^<div/), 'class')
	assert.notEqual(panel, inline)
})

test('UIEmpty surface is a solid of any color, through the surface source', async (context) => {
	const html = await page(context, 'surface="#7c3aed"')
	const root = tag(html, /^<div/)
	assert.match(attribute(root, 'style'), /--ui-surface-source:\s*#7c3aed/)
	assert.match(attribute(root, 'class'), /ui-surface/)
	assert.doesNotMatch(attribute(tag(await page(context), /^<div/), 'style') ?? '', /surface-source/)
})
