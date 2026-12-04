import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import test from 'node:test'
import { createClient } from 'redis'

import { OneTimeTokens, RedisOneTimeTokenStore } from '../src/auth.ts'
import { RedisSessionStore, SessionManager } from '../src/framework-server.ts'

// Runs the real Lua scripts of RedisOneTimeTokenStore, which tests/auth-one-time-tokens.test.ts
// covers with a double. Like tests/redis.integration.ts:
// MEEKO_REDIS_URL=redis://127.0.0.1:6379 pnpm exec tsx --test tests/auth-redis.integration.ts
const url = process.env.MEEKO_REDIS_URL

test('RedisOneTimeTokenStore issues, consumes once, bounds, revokes and expires on real Redis', { skip: !url }, async () => {
	if (!url) throw new Error('MEEKO_REDIS_URL is required')
	const client = createClient({ url, socket: { reconnectStrategy: false } })
	client.on('error', () => {
		/* Connection errors are asserted at the call site. */
	})
	await client.connect()
	const second = client.duplicate()
	second.on('error', () => {})
	await second.connect()
	const prefix = `meeko:test:${randomUUID()}:`
	try {
		const one = new OneTimeTokens({ store: new RedisOneTimeTokenStore(client, { prefix }), production: true, maxPendingPerSubject: 3 })
		const two = new OneTimeTokens({ store: new RedisOneTimeTokenStore(second, { prefix }), production: true, maxPendingPerSubject: 3 })

		// Single use across two connections.
		for (let round = 0; round < 5; round++) {
			const { token } = await one.issue({ purpose: 'magic-link', subject: `user_${round}`, data: { round } })
			const results = await Promise.all(Array.from({ length: 30 }, (_, index) => (index % 2 ? one : two).consume(token, { purpose: 'magic-link' })))
			const winners = results.filter(Boolean)
			assert.equal(winners.length, 1)
			assert.deepEqual(winners[0]?.data, { round })
		}

		// Another purpose or subject does not spend the token.
		const kept = await one.issue({ purpose: 'email-verification', subject: 'ada' })
		assert.equal(await two.consume(kept.token, { purpose: 'password-reset' }), undefined)
		assert.equal(await two.consume(kept.token, { purpose: 'email-verification', subject: 'eve' }), undefined)
		assert.equal((await two.consume(kept.token, { purpose: 'email-verification', subject: 'ada' }))?.subject, 'ada')

		// The oldest pending tokens of a subject and purpose go first.
		const resets = []
		for (let index = 0; index < 5; index++) {
			resets.push(await one.issue({ purpose: 'password-reset', subject: 'ada' }))
			await new Promise((done) => setTimeout(done, 2))
		}
		const link = await one.issue({ purpose: 'magic-link', subject: 'ada' })
		const alive = await Promise.all(resets.map(async ({ token }) => (await two.peek(token, { purpose: 'password-reset' })) !== undefined))
		assert.deepEqual(alive, [false, false, true, true, true])

		// Revocation by purpose, then all.
		assert.equal(await two.revokeSubject('ada', 'password-reset'), 3)
		assert.ok(await one.peek(link.token, { purpose: 'magic-link' }))
		assert.equal(await two.revokeSubject('ada'), 1)
		assert.equal(await one.consume(link.token, { purpose: 'magic-link' }), undefined)

		// Redis expires the token with PX.
		const short = await one.issue({ purpose: 'magic-link', subject: 'eve', ttlMs: 50 })
		await new Promise((done) => setTimeout(done, 120))
		assert.equal(await two.consume(short.token, { purpose: 'magic-link' }), undefined)

		// No key carries a subject in clear.
		const keys = await client.keys(`${prefix}*`)
		assert.ok(
			keys.every((key) => /^ott:(?:token|subject):[A-Za-z0-9_-]{43}$/.test(key.slice(prefix.length))),
			keys.join('\n'),
		)
	} finally {
		const keys = await client.keys(`${prefix}*`)
		if (keys.length) await client.del(keys)
		await second.quit()
		await client.quit()
	}
})

test('RedisOneTimeTokenStore and RedisSessionStore share a prefix and a subject without a key clash on real Redis', { skip: !url }, async () => {
	if (!url) throw new Error('MEEKO_REDIS_URL is required')
	const client = createClient({ url, socket: { reconnectStrategy: false } })
	client.on('error', () => {})
	await client.connect()
	const prefix = `meeko:test:${randomUUID()}:`
	try {
		const sessions = new SessionManager({ store: new RedisSessionStore(client, { prefix }), production: true, secure: false })
		const tokens = new OneTimeTokens({ store: new RedisOneTimeTokenStore(client, { prefix }), production: true })
		// The same subject in both: before 1.15 both indexes were `<prefix>subject:<digest>`, a set and a sorted set.
		const session = await (await sessions.load(new Request('http://localhost/'))).create({}, { subject: 'ada' })
		const { token } = await tokens.issue({ purpose: 'magic-link', subject: 'ada' })
		await (await sessions.load(new Request('http://localhost/'))).create({}, { subject: 'ada' })
		await tokens.issue({ purpose: 'magic-link', subject: 'ada' })
		assert.equal((await sessions.listSessions('ada')).length, 2)
		assert.equal((await tokens.consume(token, { purpose: 'magic-link', subject: 'ada' }))?.subject, 'ada')
		assert.equal(await tokens.revokeSubject('ada'), 1)
		assert.equal(await sessions.revokeSubject('ada', { except: session.familyId! }), 1)
	} finally {
		const keys = await client.keys(`${prefix}*`)
		if (keys.length) await client.del(keys)
		await client.quit()
	}
})
