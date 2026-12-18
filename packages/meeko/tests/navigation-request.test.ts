import assert from 'node:assert/strict'
import test from 'node:test'

import type { ClientComponent } from '../src/app/runtime/client.ts'
import type { PageRoute } from '../src/server/runtime/framework-render.ts'

import { createRouteManifest } from '../src/app/runtime/router.ts'
import { isNavigationRequest } from '../src/framework-server.ts'
import { usePage } from '../src/server/composables/usePage.ts'
import { createFrameworkHandler } from '../src/server/runtime/framework-render.ts'
import { definePageBody } from '../src/server/runtime/page-body.ts'

const origin = 'https://example.test'

const cases: ReadonlyArray<readonly [name: string, headers: Record<string, string>, navigation: boolean]> = [
	['the data request of the browser client', { accept: 'application/meeko+json' }, true],
	['the data request with a charset parameter', { accept: 'application/meeko+json; charset=utf-8' }, true],
	['an Accept list that includes it', { accept: 'text/html, application/meeko+json;q=0.9' }, true],
	['a full document load', { accept: 'text/html,application/xhtml+xml,*/*;q=0.8' }, false],
	['a request without Accept', {}, false],
	['plain JSON', { accept: 'application/json' }, false],
	['a similar media type', { accept: 'application/meeko, text/meeko+json' }, false],
	['a header that only looks like the signal', { 'x-meeko-navigation': '1', 'sec-fetch-mode': 'navigate' }, false],
]

test('isNavigationRequest tells the browser client data request from a full load', () => {
	for (const [name, headers, navigation] of cases) {
		assert.equal(isNavigationRequest(new Request(`${origin}/page`, { headers })), navigation, name)
	}
})

const component = (render: (props: Record<string, unknown>) => string): ClientComponent => ({
	renderWithState: (props) => ({ html: render(props), state: {} }),
	renderToString: render,
	hydrateScope: () => () => {},
})

test('usePage().navigation is false on a document load and true on the data request of a navigation', async () => {
	const route = definePageBody(undefined, async () => ({ data: { navigation: usePage().navigation } }), false) as PageRoute
	const handler = createFrameworkHandler({
		routes: createRouteManifest([{ id: '/', file: 'index.meeko', layouts: [], sidecar: 'index.route' }]),
		loadPage: async () => component((props) => `<p>${String((props.data as { navigation: boolean }).navigation)}</p>`),
		loadRoute: async () => route,
	})
	const document = await handler(new Request(`${origin}/`, { headers: { accept: 'text/html' } }))
	assert.match(await document.text(), /<p>false<\/p>/)
	const payload = await handler(new Request(`${origin}/`, { headers: { accept: 'application/meeko+json' } }))
	assert.deepEqual(((await payload.json()) as { props: { data: unknown } }).props.data, { navigation: true })
})
