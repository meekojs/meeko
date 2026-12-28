import type { TestContext } from 'node:test'

import assert from 'node:assert/strict'
import test from 'node:test'

import type { SearchOptions } from '../app/utils/search.ts'

import { searchDocs } from '../app/utils/search.ts'

const groups = { guides: 'Guías', reference: 'Referencia' }
const spanish: SearchOptions = { locale: 'es', groups }

/** Answers every request with `rows`, and keeps the addresses asked. */
function serve(context: TestContext, rows: readonly object[]): string[] {
	const original = globalThis.fetch
	const requested: string[] = []
	globalThis.fetch = async (url) => {
		requested.push(String(url))
		return Response.json(rows)
	}
	context.after(() => {
		globalThis.fetch = original
	})
	return requested
}

const row = (url: string, title: string, excerpt: string, sections: readonly { url: string; title: string; excerpt: string }[] = []) => ({ url, title, excerpt, sections })

test('search asks the server in the locale of the page', async (context) => {
	const requested = serve(context, [])
	await searchDocs(' hidratacion ', { locale: 'en', groups })
	await searchDocs('hidratacion', spanish)
	assert.deepEqual(requested, ['/api/docs/search?q=hidratacion&locale=en', '/api/docs/search?q=hidratacion'])
})

test('search gives each page and then its sections as commands, grouped by guides and reference', async (context) => {
	serve(context, [
		row('/docs/framework', 'Framework', 'Las rutas.', [{ url: '/docs/framework#rutas', title: 'Rutas', excerpt: 'Rutas' }]),
		row('/en/docs/reference/signal', 'signal · Referencia de Meeko · Meeko', 'Una señal.'),
	])
	assert.deepEqual(await searchDocs('rutas', spanish), [
		{ label: 'Framework', description: 'Las rutas.', group: 'Guías', href: '/docs/framework' },
		{ label: 'Framework › Rutas', group: 'Guías', href: '/docs/framework#rutas' },
		{ label: 'signal', description: 'Una señal.', group: 'Referencia', href: '/en/docs/reference/signal' },
	])
})

test('search starts a long excerpt just before the word, with or without accents', async (context) => {
	const excerpt = 'Un texto largo que habla de muchas cosas antes de llegar a la hidratación del <script> de la página.'
	serve(context, [row('/docs/hydrate', 'Hydrate', excerpt)])
	const [result] = await searchDocs('hidratacion', spanish)
	assert.equal(result?.description, '…antes de llegar a la hidratación del <script> de la página.')
})

test('search returns no commands for an empty response', async (context) => {
	serve(context, [])
	assert.deepEqual(await searchDocs('sin coincidencias', spanish), [])
})
