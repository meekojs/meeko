import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import test from 'node:test'
import { fileURLToPath } from 'node:url'

import { retiredPageRedirect, retiredPages } from '../server/middleware/10-retired-pages.ts'

const pages = fileURLToPath(new URL('../app/pages', import.meta.url))
const exists = (path: string) => existsSync(`${pages}${path}.meeko`) || existsSync(`${pages}${path}/index.meeko`)
const redirect = (path: string, method = 'GET') => retiredPageRedirect(new Request(`https://ui.meekojs.com${path}`, { method }))

test('each retired page goes to one that exists', () => {
	for (const [from, to] of Object.entries(retiredPages)) {
		assert.equal(exists(from), false, `${from} is not retired`)
		assert.equal(exists(to), true, `${from} goes to ${to}`)
	}
})

for (const [path, location] of [
	['/components/switch', '/components/checkbox'],
	['/en/components/switch', '/en/components/checkbox'],
	['/components/switch/?from=mail', '/components/checkbox?from=mail'],
] as const) {
	test(`${path} moves for good to ${location}`, () => {
		const response = redirect(path)
		assert.equal(response?.status, 308)
		assert.equal(response.headers.get('location'), location)
	})
}

for (const path of ['/components/button', '/components', '/constructor', '//evil.example/components/switch']) {
	test(`${path} is not redirected`, () => assert.equal(redirect(path), undefined))
}

test('only a reading is redirected', () => assert.equal(redirect('/components/switch', 'POST'), undefined))
