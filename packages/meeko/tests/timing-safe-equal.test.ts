import assert from 'node:assert/strict'
import test from 'node:test'

import { MemorySessionStore, SessionManager } from '../src/framework-server.ts'
import { timingSafeEqual } from '../src/shared/timing-safe-equal.ts'

const bytes = (...values: number[]): Uint8Array => new Uint8Array(values)

for (const [name, left, right, equal] of [
	['equal strings', 'abc', 'abc', true],
	['a different last character', 'abc', 'abd', false],
	['a prefix', 'abc', 'abcd', false],
	['two empty strings', '', '', true],
	['a letter and its accented form', 'ñ', 'n', false],
	['lone surrogates, which UTF-8 would encode alike', '\ud800', '\ud801', false],
	['equal bytes', bytes(1, 2, 3), bytes(1, 2, 3), true],
	['a different first byte', bytes(0, 2, 3), bytes(1, 2, 3), false],
	['fewer bytes', bytes(1, 2), bytes(1, 2, 0), false],
	['an absent secret', undefined, undefined, false],
	['a missing header', null, 'abc', false],
	['a string and its bytes', 'a', bytes(97), false],
] as const) {
	test(`timingSafeEqual: ${name}`, () => {
		assert.equal(timingSafeEqual(left, right), equal)
		assert.equal(timingSafeEqual(right, left), equal)
	})
}

test('a session whose stored record has no CSRF token refuses every mutation, also with an empty header', async () => {
	const origin = 'https://app.example'
	const store = new MemorySessionStore<unknown>()
	const manager = new SessionManager({ store, secure: false, allowedOrigins: [origin] })
	for (const [name, csrfToken, sent, allowed] of [
		['current', 'token', 'token', true],
		['forged', 'token', 'tokem', false],
		['absent', 'token', undefined, false],
		['blank', '', '', false],
	] as const) {
		const id = name.padEnd(43, '-')
		await store.set({ id, csrfToken, data: {}, createdAt: Date.now(), expiresAt: Date.now() + 60_000 })
		const request = new Request(`${origin}/api/x`, { method: 'POST', headers: { origin, cookie: `meeko.sid=${id}`, ...(sent === undefined ? {} : { 'x-meeko-csrf': sent }) } })
		const session = await manager.load(request)
		assert.ok(session.current, name)
		const check = (): void => manager.assertMutationAllowed(request, session)
		if (allowed) assert.doesNotThrow(check, name)
		else assert.throws(check, /INVALID_CSRF/, name)
	}
	await manager.close()
})
