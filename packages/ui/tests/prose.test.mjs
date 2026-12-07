import assert from 'node:assert/strict'
import test from 'node:test'

import { attribute, tag } from './helpers/group-render.mjs'
import { renderComponent } from './helpers/render-ssr.mjs'

const page = async (context, attributes = '', content = '') => (await renderComponent(context, 'Prose', `<Component ${attributes}>${content}</Component>`, { script: "import { trustHtml } from '@meekojs/meeko'" })).trim()

test('UIProse is a div with the public class that wraps its markup', async (context) => {
	const html = await page(context, '', '<h2>Instalación</h2><p>Añade el paquete.</p>')
	assert.match(html, /^<div[^>]*class="[^"]*\bmeeko-ui-prose\b[^"]*"[^>]*>\s*<h2>Instalación<\/h2><p>Añade el paquete\.<\/p>\s*<\/div>$/)
})

for (const element of ['article', 'section']) {
	test(`UIProse as ${element} renders that element`, async (context) => {
		const html = await page(context, `as="${element}"`, '<p>Texto</p>')
		assert.match(html, new RegExp(`^<${element}[^>]*meeko-ui-prose[^>]*>[\\s\\S]*</${element}>$`))
	})
}

test('UIProse html paints the trusted markup, and wins over the snippet', async (context) => {
	const html = await page(context, `bind:html="trustHtml('<h2 id=&quot;a&quot;>Hola</h2>')"`, '<p>ignorado</p>')
	assert.match(html, /<h2 id="a">Hola<\/h2>/)
	assert.doesNotMatch(html, /ignorado/)
})

test('UIProse adds its class after its own and passes the other attributes to the root', async (context) => {
	const html = await page(context, 'class="mine" id="doc" aria-labelledby="titulo"')
	const root = tag(html, /^<div/)
	assert.match(attribute(root, 'class'), /^meeko-ui-prose mine$/)
	assert.equal(attribute(root, 'id'), 'doc')
	assert.equal(attribute(root, 'aria-labelledby'), 'titulo')
})
