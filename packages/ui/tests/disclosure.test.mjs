import assert from 'node:assert/strict'
import test from 'node:test'

import { renderComponent } from './helpers/render-ssr.mjs'

for (const [name, attributes, opened] of [
	['by default', '', false],
	['as a plain prop', 'open', true],
	['bound to an expression', 'bind:open="true"', true],
	['bound to false', 'bind:open="false"', false],
	['by its model', `model:open="signal(true)"`, true],
	['closed by its model', `model:open="signal(false)"`, false],
]) {
	test(`UIDisclosure is ${opened ? 'open' : 'closed'} ${name}, with its content in the document`, { timeout: 30_000 }, async (context) => {
		const html = await renderComponent(context, 'Disclosure', `<Component summary="Detalles" ${attributes}><p>Cuerpo</p></Component>`)
		assert.equal(/<details\b[^>]*\sopen/.test(html), opened)
		assert.match(html, /<summary[^>]*>\s*Detalles/)
		assert.match(html, /<p>Cuerpo<\/p>/)
	})
}
