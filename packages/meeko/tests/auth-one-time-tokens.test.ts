import assert from 'node:assert/strict'
import { DatabaseSync } from 'node:sqlite'
import test from 'node:test'

import type { OneTimeTokenQuery, OneTimeTokenRecord, OneTimeTokenStore, SqlOneTimeTokenDriver, SqlOneTimeTokenRow } from '../src/auth.ts'

import { MemoryOneTimeTokenStore, OneTimeTokens, RedisOneTimeTokenStore, SqlOneTimeTokenStore } from '../src/auth.ts'
import { RedisSessionStore, SessionManager } from '../src/framework-server.ts'
import { encodeBase64Url } from '../src/server/runtime/base64url.ts'
import { FakeRedis, FakeRedisServer } from './helpers/fake-redis.ts'

// ---------------------------------------------------------------------------------------------
// A Redis double that runs the semantics of the three Lua scripts of RedisOneTimeTokenStore, line
// by line, synchronously inside `eval` (as Redis runs a script without interleaving), with keys
// that expire by `PX` on an injectable clock. tests/auth-redis.integration.ts runs the real
// scripts against a Redis server when MEEKO_REDIS_URL is set.
// ---------------------------------------------------------------------------------------------

class FakeTokenRedis {
	readonly strings = new Map<string, { value: string; expiresAt: number }>()
	readonly zsets = new Map<string, { members: Map<string, number>; expiresAt: number }>()
	readonly scripts: string[] = []
	readonly keysSeen: string[] = []
	down = false
	clock: () => number = Date.now

	private alive<T extends { expiresAt: number }>(map: Map<string, T>, key: string): T | undefined {
		const entry = map.get(key)
		if (entry && entry.expiresAt <= this.clock()) {
			map.delete(key)
			return undefined
		}
		return entry
	}
	private exists(key: string): boolean {
		return this.alive(this.strings, key) !== undefined || this.alive(this.zsets, key) !== undefined
	}
	private remove(key: string): number {
		const had = this.exists(key)
		this.strings.delete(key)
		this.zsets.delete(key)
		return had ? 1 : 0
	}
	private zrange(key: string): string[] {
		const set = this.alive(this.zsets, key)
		if (!set) return []
		// Ascending score, ties by member, as ZRANGE.
		return [...set.members].sort(([a, x], [b, y]) => x - y || (a < b ? -1 : a > b ? 1 : 0)).map(([member]) => member)
	}
	private zrem(key: string, member: string): void {
		const set = this.alive(this.zsets, key)
		set?.members.delete(member)
		if (set && set.members.size === 0) this.zsets.delete(key)
	}
	private pttl(key: string): number {
		const entry = this.alive(this.zsets, key) ?? this.alive(this.strings, key)
		if (!entry) return -2
		return entry.expiresAt === Number.POSITIVE_INFINITY ? -1 : entry.expiresAt - this.clock()
	}

	async get(key: string): Promise<string | null> {
		if (this.down) throw new Error('The client is closed')
		this.keysSeen.push(key)
		return this.alive(this.strings, key)?.value ?? null
	}
	async set(key: string, value: string, options: { PX: number }): Promise<unknown> {
		this.strings.set(key, { value, expiresAt: this.clock() + options.PX })
		return 'OK'
	}
	async del(key: string): Promise<unknown> {
		return this.remove(key)
	}
	async eval(script: string, options: { keys: string[]; arguments: string[] }): Promise<unknown> {
		if (this.down) throw new Error('The client is closed')
		const name = /^-- (meeko:[\w:-]+)/.exec(script)?.[1] ?? 'unknown'
		this.scripts.push(name)
		this.keysSeen.push(...options.keys)
		const [key1, key2] = options.keys
		const argv = options.arguments
		if (name === 'meeko:ott:insert') {
			if (this.exists(key1!)) return 0
			const same: string[] = []
			for (const member of this.zrange(key2!)) {
				if (!this.exists(argv[5]! + member.slice(0, 43))) this.zrem(key2!, member)
				else if (member.slice(44) === argv[6]) same.push(member)
			}
			for (let index = 0; index < same.length - Number(argv[4]) + 1; index++) {
				this.remove(argv[5]! + same[index]!.slice(0, 43))
				this.zrem(key2!, same[index]!)
			}
			this.strings.set(key1!, { value: argv[0]!, expiresAt: this.clock() + Number(argv[1]) })
			let set = this.alive(this.zsets, key2!)
			if (!set) {
				set = { members: new Map(), expiresAt: Number.POSITIVE_INFINITY }
				this.zsets.set(key2!, set)
			}
			set.members.set(argv[2]!, Number(argv[3]))
			if (this.pttl(key2!) < Number(argv[1])) set.expiresAt = this.clock() + Number(argv[1])
			return 1
		}
		if (name === 'meeko:ott:consume') {
			const raw = this.alive(this.strings, key1!)?.value
			if (raw === undefined) return null
			const record = JSON.parse(raw) as { purpose: string; subject: string; expiresAt: number }
			if (record.purpose !== argv[0] || (argv[1] !== '' && record.subject !== argv[1])) return null
			this.remove(key1!)
			if (record.expiresAt <= Number(argv[2])) return null
			return raw
		}
		if (name === 'meeko:ott:revoke') {
			let removed = 0
			for (const member of this.zrange(key1!)) {
				if (argv[0] === '' || member.slice(44) === argv[0]) {
					removed += this.remove(argv[1]! + member.slice(0, 43))
					this.zrem(key1!, member)
				}
			}
			return removed
		}
		throw new Error(`Unexpected Redis script ${name}`)
	}
}

// ---------------------------------------------------------------------------------------------
// The SQLite statements of docs/framework-auth-accounts.md, run on node:sqlite.
// ---------------------------------------------------------------------------------------------

const sqliteSchema = `
CREATE TABLE IF NOT EXISTS meeko_one_time_tokens (
  digest TEXT PRIMARY KEY,
  purpose TEXT NOT NULL,
  subject TEXT NOT NULL,
  data_json TEXT,
  created_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL
) WITHOUT ROWID;
CREATE INDEX IF NOT EXISTS meeko_one_time_tokens_subject ON meeko_one_time_tokens (subject, purpose, created_at);
CREATE INDEX IF NOT EXISTS meeko_one_time_tokens_expires_at ON meeko_one_time_tokens (expires_at);
`
const columns = 'digest, purpose, subject, data_json AS dataJson, created_at AS createdAt, expires_at AS expiresAt'

function sqliteDriver(db: DatabaseSync): SqlOneTimeTokenDriver {
	db.exec(sqliteSchema)
	const insert = db.prepare('INSERT INTO meeko_one_time_tokens (digest, purpose, subject, data_json, created_at, expires_at) VALUES (?, ?, ?, ?, ?, ?)')
	const trim = db.prepare('DELETE FROM meeko_one_time_tokens WHERE subject = ?1 AND purpose = ?2 AND digest NOT IN (SELECT digest FROM meeko_one_time_tokens WHERE subject = ?1 AND purpose = ?2 ORDER BY created_at DESC, digest DESC LIMIT ?3)')
	const consume = db.prepare(`DELETE FROM meeko_one_time_tokens WHERE digest = ?1 AND purpose = ?2 AND expires_at > ?3 AND (?4 IS NULL OR subject = ?4) RETURNING ${columns}`)
	const find = db.prepare(`SELECT ${columns} FROM meeko_one_time_tokens WHERE digest = ?1 AND purpose = ?2 AND expires_at > ?3 AND (?4 IS NULL OR subject = ?4)`)
	const revoke = db.prepare('DELETE FROM meeko_one_time_tokens WHERE subject = ?1 AND (?2 IS NULL OR purpose = ?2)')
	const expired = db.prepare('DELETE FROM meeko_one_time_tokens WHERE expires_at <= ?')
	return {
		async insert(row, maxPending) {
			db.exec('BEGIN IMMEDIATE')
			try {
				insert.run(row.digest, row.purpose, row.subject, row.dataJson, row.createdAt, row.expiresAt)
				trim.run(row.subject, row.purpose, maxPending)
				db.exec('COMMIT')
			} catch (error) {
				db.exec('ROLLBACK')
				throw error
			}
		},
		consume: async (digest, purpose, subject, now) => consume.get(digest, purpose, now, subject) as SqlOneTimeTokenRow | undefined,
		find: async (digest, purpose, subject, now) => find.get(digest, purpose, now, subject) as SqlOneTimeTokenRow | undefined,
		revokeSubject: async (subject, purpose) => Number(revoke.run(subject, purpose).changes),
		deleteExpired: async (now) => Number(expired.run(now).changes),
		close: async () => db.close(),
	}
}

interface Fixture {
	readonly name: string
	readonly store: OneTimeTokenStore
	/** Another store over the same storage, like a second instance. */
	readonly twin: OneTimeTokenStore
	readonly setClock: (clock: () => number) => void
}

function fixtures(): Fixture[] {
	const memory = new MemoryOneTimeTokenStore()
	const redis = new FakeTokenRedis()
	const db = new DatabaseSync(':memory:')
	const sql = new SqlOneTimeTokenStore(sqliteDriver(db), { closeDriver: true })
	return [
		{ name: 'memory', store: memory, twin: memory, setClock: () => {} },
		{ name: 'redis', store: new RedisOneTimeTokenStore(redis, { prefix: 'app:test:' }), twin: new RedisOneTimeTokenStore(redis, { prefix: 'app:test:' }), setClock: (clock) => (redis.clock = clock) },
		{ name: 'sqlite', store: sql, twin: new SqlOneTimeTokenStore(sqliteDriver(db)), setClock: () => {} },
	]
}

function clock(start = Date.UTC(2026, 11, 1)): { now: () => number; advance: (ms: number) => void } {
	let current = start
	return { now: () => current, advance: (ms) => (current += ms) }
}

const tokenShape = /^[A-Za-z0-9_-]{43}$/

for (const fixture of fixtures()) {
	test(`${fixture.name}: issue gives a 256-bit base64url token whose digest, not the token, is stored`, async () => {
		const time = clock()
		fixture.setClock(time.now)
		const seen: OneTimeTokenRecord[] = []
		const spy: OneTimeTokenStore = { ...bind(fixture.store), insert: (record, max) => (seen.push(record), fixture.store.insert(record, max)) }
		const tokens = new OneTimeTokens({ store: spy, now: time.now })
		const issued = await tokens.issue({ purpose: 'password-reset', subject: 'user_1', data: { from: 'web' } })
		assert.match(issued.token, tokenShape)
		assert.equal(issued.expiresAt, time.now() + 60 * 60 * 1000)
		assert.equal(seen.length, 1)
		const digest = encodeBase64Url(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(issued.token))))
		assert.equal(seen[0]!.digest, digest)
		assert.ok(!JSON.stringify(seen[0]).includes(issued.token))
		const second = await tokens.issue({ purpose: 'password-reset', subject: 'user_1' })
		assert.notEqual(second.token, issued.token)
	})

	test(`${fixture.name}: consume returns the subject and data once; a second consume gets undefined`, async () => {
		const time = clock()
		fixture.setClock(time.now)
		const tokens = new OneTimeTokens({ store: fixture.store, now: time.now })
		const { token, expiresAt } = await tokens.issue({ purpose: 'email-verification', subject: 'user_2', data: { email: 'ada@example.com', nested: { list: [1, true, null] } } })
		assert.deepEqual(await tokens.peek(token, { purpose: 'email-verification' }), { subject: 'user_2', data: { email: 'ada@example.com', nested: { list: [1, true, null] } }, expiresAt })
		assert.deepEqual(await tokens.consume(token, { purpose: 'email-verification' }), { subject: 'user_2', data: { email: 'ada@example.com', nested: { list: [1, true, null] } }, expiresAt })
		assert.equal(await tokens.consume(token, { purpose: 'email-verification' }), undefined)
		assert.equal(await tokens.peek(token, { purpose: 'email-verification' }), undefined)
		const bare = await tokens.issue({ purpose: 'magic-link', subject: 'user_2' })
		assert.deepEqual(await tokens.consume(bare.token, { purpose: 'magic-link' }), { subject: 'user_2', data: undefined, expiresAt: bare.expiresAt })
	})

	test(`${fixture.name}: of many concurrent consumes from two instances, exactly one wins`, async () => {
		const time = clock()
		fixture.setClock(time.now)
		const one = new OneTimeTokens({ store: fixture.store, now: time.now })
		const two = new OneTimeTokens({ store: fixture.twin, now: time.now })
		for (let round = 0; round < 5; round++) {
			const { token } = await one.issue({ purpose: 'magic-link', subject: `user_${round}` })
			const results = await Promise.all(Array.from({ length: 40 }, (_, index) => (index % 2 ? one : two).consume(token, { purpose: 'magic-link' })))
			assert.equal(results.filter(Boolean).length, 1, `round ${round}`)
		}
	})

	test(`${fixture.name}: a token is valid until just before expiresAt with an injectable clock`, async () => {
		const time = clock()
		fixture.setClock(time.now)
		const tokens = new OneTimeTokens({ store: fixture.store, now: time.now, ttlMs: 60_000 })
		const early = await tokens.issue({ purpose: 'magic-link', subject: 'user_3' })
		const late = await tokens.issue({ purpose: 'magic-link', subject: 'user_3', ttlMs: 120_000 })
		time.advance(59_999)
		assert.ok(await tokens.peek(early.token, { purpose: 'magic-link' }))
		assert.ok(await tokens.consume(early.token, { purpose: 'magic-link' }))
		const expiring = await tokens.issue({ purpose: 'magic-link', subject: 'user_3', ttlMs: 1 })
		time.advance(1)
		assert.equal(await tokens.peek(expiring.token, { purpose: 'magic-link' }), undefined)
		assert.equal(await tokens.consume(expiring.token, { purpose: 'magic-link' }), undefined)
		time.advance(59_999)
		assert.ok(await tokens.consume(late.token, { purpose: 'magic-link' }))
	})

	test(`${fixture.name}: another purpose or subject gets undefined and does not spend the token`, async () => {
		const time = clock()
		fixture.setClock(time.now)
		const tokens = new OneTimeTokens({ store: fixture.store, now: time.now })
		const { token } = await tokens.issue({ purpose: 'email-verification', subject: 'user_4' })
		assert.equal(await tokens.consume(token, { purpose: 'password-reset' }), undefined)
		assert.equal(await tokens.consume(token, { purpose: 'email-verification', subject: 'user_5' }), undefined)
		assert.equal(await tokens.peek(token, { purpose: 'email-verification', subject: 'user_5' }), undefined)
		assert.equal((await tokens.consume(token, { purpose: 'email-verification', subject: 'user_4' }))?.subject, 'user_4')
	})

	test(`${fixture.name}: unknown, used, expired, foreign and malformed tokens are indistinguishable`, async () => {
		const time = clock()
		fixture.setClock(time.now)
		const tokens = new OneTimeTokens({ store: fixture.store, now: time.now, ttlMs: 1000 })
		const used = await tokens.issue({ purpose: 'magic-link', subject: 'user_6' })
		await tokens.consume(used.token, { purpose: 'magic-link' })
		const expired = await tokens.issue({ purpose: 'magic-link', subject: 'user_6' })
		const foreign = await tokens.issue({ purpose: 'invitation', subject: 'user_6' })
		time.advance(1000)
		const fresh = await tokens.issue({ purpose: 'invitation', subject: 'user_6' })
		const candidates: unknown[] = [encodeBase64Url(crypto.getRandomValues(new Uint8Array(32))), used.token, expired.token, foreign.token, fresh.token, '', 'short', `${fresh.token}x`, fresh.token.slice(1), `${fresh.token.slice(0, 42)}!`, 42, null, undefined, { token: fresh.token }]
		for (const candidate of candidates) assert.strictEqual(await tokens.consume(candidate as string, { purpose: 'magic-link' }), undefined)
	})

	test(`${fixture.name}: revokeSubject drops pending tokens, all or of one purpose`, async () => {
		const time = clock()
		fixture.setClock(time.now)
		const tokens = new OneTimeTokens({ store: fixture.store, now: time.now })
		const resets = [await tokens.issue({ purpose: 'password-reset', subject: 'user_7' }), await tokens.issue({ purpose: 'password-reset', subject: 'user_7' })]
		const link = await tokens.issue({ purpose: 'magic-link', subject: 'user_7' })
		const other = await tokens.issue({ purpose: 'password-reset', subject: 'user_8' })
		assert.equal(await tokens.revokeSubject('user_7', 'password-reset'), 2)
		for (const reset of resets) assert.equal(await tokens.consume(reset.token, { purpose: 'password-reset' }), undefined)
		assert.ok(await tokens.peek(link.token, { purpose: 'magic-link' }))
		assert.ok(await tokens.peek(other.token, { purpose: 'password-reset' }))
		assert.equal(await tokens.revokeSubject('user_7'), 1)
		assert.equal(await tokens.consume(link.token, { purpose: 'magic-link' }), undefined)
		assert.ok(await tokens.consume(other.token, { purpose: 'password-reset' }))
		assert.equal(await tokens.revokeSubject('nobody'), 0)
	})

	test(`${fixture.name}: past maxPendingPerSubject the oldest token of that subject and purpose stops working`, async () => {
		const time = clock()
		fixture.setClock(time.now)
		const tokens = new OneTimeTokens({ store: fixture.store, now: time.now, maxPendingPerSubject: 3 })
		const issued = []
		for (let index = 0; index < 5; index++) {
			issued.push(await tokens.issue({ purpose: 'password-reset', subject: 'user_9' }))
			time.advance(1)
		}
		const other = await tokens.issue({ purpose: 'magic-link', subject: 'user_9' })
		const alive = await Promise.all(issued.map(async ({ token }) => (await tokens.peek(token, { purpose: 'password-reset' })) !== undefined))
		assert.deepEqual(alive, [false, false, true, true, true])
		assert.ok(await tokens.peek(other.token, { purpose: 'magic-link' }))
	})
}

/** The store's methods bound to it, to spread into a spy. */
function bind(store: OneTimeTokenStore): OneTimeTokenStore {
	return { persistent: store.persistent, insert: (r, m) => store.insert(r, m), consume: (d, q) => store.consume(d, q), find: (d, q) => store.find(d, q), revokeSubject: (s, p) => store.revokeSubject(s, p) }
}

test('production refuses a store that is not persistent, as SessionManager does', () => {
	assert.throws(() => new OneTimeTokens({ store: new MemoryOneTimeTokenStore(), production: true }), /Persistent one-time token storage is required in production/)
	assert.doesNotThrow(() => new OneTimeTokens({ store: new RedisOneTimeTokenStore(new FakeTokenRedis(), { prefix: 'p:' }), production: true }))
	assert.doesNotThrow(() => new OneTimeTokens({ store: new SqlOneTimeTokenStore(sqliteDriver(new DatabaseSync(':memory:'))), production: true }))
	assert.doesNotThrow(() => new OneTimeTokens({ store: new MemoryOneTimeTokenStore(), production: false }))
})

test('issue validates purpose, subject, data and ttl before touching the store', async () => {
	let inserts = 0
	const store: OneTimeTokenStore = { ...bind(new MemoryOneTimeTokenStore()), insert: async () => void inserts++ }
	const tokens = new OneTimeTokens({ store })
	const bad: Array<[Record<string, unknown>, RegExp]> = [
		[{ purpose: '', subject: 'u' }, /purpose/],
		[{ purpose: 'has space', subject: 'u' }, /purpose/],
		[{ purpose: '-leading', subject: 'u' }, /purpose/],
		[{ purpose: 'x'.repeat(65), subject: 'u' }, /purpose/],
		[{ purpose: 'reset', subject: '' }, /subject/],
		[{ purpose: 'reset', subject: 'u'.repeat(257) }, /subject/],
		[{ purpose: 'reset', subject: 7 }, /subject/],
		[{ purpose: 'reset', subject: 'u', data: [] }, /plain JSON object/],
		[{ purpose: 'reset', subject: 'u', data: { when: new Date() } }, /plain JSON object/],
		[{ purpose: 'reset', subject: 'u', data: { missing: undefined } }, /plain JSON object/],
		[{ purpose: 'reset', subject: 'u', data: { n: Number.NaN } }, /plain JSON object/],
		[{ purpose: 'reset', subject: 'u', data: { big: 'x'.repeat(5000) } }, /4096 bytes/],
		[{ purpose: 'reset', subject: 'u', ttlMs: 0 }, /ttlMs/],
		[{ purpose: 'reset', subject: 'u', ttlMs: 1.5 }, /ttlMs/],
		[{ purpose: 'reset', subject: 'u', ttlMs: 31 * 24 * 60 * 60 * 1000 }, /ttlMs/],
	]
	for (const [options, message] of bad) await assert.rejects(tokens.issue(options as never), message, JSON.stringify(options))
	const cyclic: Record<string, unknown> = {}
	cyclic.self = cyclic
	await assert.rejects(tokens.issue({ purpose: 'reset', subject: 'u', data: cyclic as never }), /plain JSON object/)
	assert.equal(inserts, 0)
	assert.throws(() => new OneTimeTokens({ store, ttlMs: -1 }), RangeError)
	assert.throws(() => new OneTimeTokens({ store, maxPendingPerSubject: 0 }), RangeError)
	assert.throws(() => new OneTimeTokens({ store, maxPendingPerSubject: 101 }), RangeError)
	await assert.rejects(tokens.consume('x', { purpose: 'not valid' }), TypeError)
	await assert.rejects(tokens.revokeSubject(''), TypeError)
})

test('a malformed token never reaches the store', async () => {
	let calls = 0
	const count = async (): Promise<undefined> => void calls++
	const store: OneTimeTokenStore = { persistent: false, insert: async () => {}, consume: count, find: count, revokeSubject: async () => 0 }
	const tokens = new OneTimeTokens({ store })
	for (const token of ['', 'a'.repeat(42), 'a'.repeat(44), `${'a'.repeat(42)}=`, 'a'.repeat(10_000)]) {
		assert.equal(await tokens.consume(token, { purpose: 'reset' }), undefined)
		assert.equal(await tokens.peek(token, { purpose: 'reset' }), undefined)
	}
	assert.equal(calls, 0)
})

test('store failures reject (fail closed) without the token in the error', async () => {
	const redis = new FakeTokenRedis()
	const tokens = new OneTimeTokens({ store: new RedisOneTimeTokenStore(redis, { prefix: 'app:test:' }) })
	const { token } = await tokens.issue({ purpose: 'reset', subject: 'user_1' })
	redis.down = true
	for (const action of [() => tokens.consume(token, { purpose: 'reset' }), () => tokens.peek(token, { purpose: 'reset' }), () => tokens.issue({ purpose: 'reset', subject: 'user_1' }), () => tokens.revokeSubject('user_1')]) {
		await assert.rejects(action(), (error: Error) => !error.message.includes(token) && !(error.stack ?? '').includes(token))
	}
	redis.down = false
	assert.ok(await tokens.consume(token, { purpose: 'reset' }))
})

test('a corrupt record or data rejects instead of granting', async () => {
	const redis = new FakeTokenRedis()
	const store = new RedisOneTimeTokenStore(redis, { prefix: 'app:test:' })
	const tokens = new OneTimeTokens({ store })
	const { token } = await tokens.issue({ purpose: 'reset', subject: 'user_1', data: { a: 1 } })
	const [key, entry] = [...redis.strings].find(([name]) => name.startsWith('app:test:ott:token:'))!
	redis.strings.set(key, { ...entry, value: JSON.stringify({ ...JSON.parse(entry.value), data: '{broken' }) })
	await assert.rejects(tokens.peek(token, { purpose: 'reset' }), /Corrupt one-time token record/)
	redis.strings.set(key, { ...entry, value: JSON.stringify({ purpose: 'reset', subject: 'user_1', createdAt: 'x', expiresAt: 'y' }) })
	await assert.rejects(tokens.peek(token, { purpose: 'reset' }), /Corrupt one-time token record/)

	// A faulty custom store that returns a record of another purpose grants nothing.
	const lying: OneTimeTokenStore = {
		persistent: true,
		insert: async () => {},
		consume: async (digest: string, query: OneTimeTokenQuery) => ({ digest, purpose: 'other', subject: 's', createdAt: query.now, expiresAt: query.now + 1000 }),
		find: async (digest: string, query: OneTimeTokenQuery) => ({ digest, purpose: query.purpose, subject: 's', createdAt: 0, expiresAt: query.now }),
		revokeSubject: async () => 0,
	}
	const strict = new OneTimeTokens({ store: lying })
	assert.equal(await strict.consume(token, { purpose: 'reset' }), undefined)
	assert.equal(await strict.peek(token, { purpose: 'reset' }), undefined)
})

test('RedisOneTimeTokenStore keeps subjects out of key names, names its scripts and checks its prefix', async () => {
	const redis = new FakeTokenRedis()
	const tokens = new OneTimeTokens({ store: new RedisOneTimeTokenStore(redis, { prefix: '{app}:prod:' }) })
	const { token } = await tokens.issue({ purpose: 'reset', subject: 'ada@example.com' })
	await tokens.consume(token, { purpose: 'reset' })
	await tokens.revokeSubject('ada@example.com')
	assert.deepEqual(redis.scripts, ['meeko:ott:insert', 'meeko:ott:consume', 'meeko:ott:revoke'])
	assert.ok(
		redis.keysSeen.every((key) => /^\{app\}:prod:ott:(?:token|subject):[A-Za-z0-9_-]{43}$/.test(key) && !key.includes(token)),
		redis.keysSeen.join('\n'),
	)
	for (const prefix of ['', 'app', 'app :x:', 'with space:']) assert.throws(() => new RedisOneTimeTokenStore(redis, { prefix }), /prefix/)
})

test('RedisOneTimeTokenStore can share its prefix with RedisSessionStore: every key of the tokens lives under ott:', async () => {
	const prefix = 'app:prod:'
	const tokenRedis = new FakeTokenRedis()
	const tokens = new OneTimeTokens({ store: new RedisOneTimeTokenStore(tokenRedis, { prefix }) })
	await tokens.issue({ purpose: 'reset', subject: 'user-1' })
	const sessionServer = new FakeRedisServer()
	const sessionClient = new FakeRedis(sessionServer, {})
	sessionClient.connected = true
	const sessions = new SessionManager({ store: new RedisSessionStore(sessionClient, { prefix }), secure: false })
	await (await sessions.load(new Request('https://example.test/'))).create({}, { subject: 'user-1' })
	await sessions.rateLimit('login', 60_000)
	const sessionKeys = new Set([...sessionServer.records.keys(), ...sessionServer.sets.keys()])
	assert.ok(
		[...sessionKeys].some((key) => key.startsWith(`${prefix}subject:`)),
		'the session index of user-1',
	)
	assert.ok(
		tokenRedis.keysSeen.some((key) => key.startsWith(`${prefix}ott:subject:`)),
		'the token index of the same user',
	)
	// Session keys are `<prefix><43-character id>`, `family:`, `subject:`, `ratelimit:` and `revoked`: none starts with `ott:`.
	assert.ok([...sessionKeys].every((key) => !key.startsWith(`${prefix}ott:`)))
	assert.ok(tokenRedis.keysSeen.every((key) => key.startsWith(`${prefix}ott:`) && !sessionKeys.has(key)))
	// The WebAuthn challenges live under `webauthn:`, which neither store uses.
	assert.ok([...sessionKeys, ...tokenRedis.keysSeen].every((key) => !key.startsWith(`${prefix}webauthn:`)))
})

test('a subject with an unpaired surrogate is refused: Redis could never consume its token', async () => {
	const tokens = new OneTimeTokens({ store: new MemoryOneTimeTokenStore() })
	for (const subject of ['\ud800', 'user-\udc00']) await assert.rejects(tokens.issue({ purpose: 'reset', subject }), /well-formed/)
	assert.ok((await tokens.issue({ purpose: 'reset', subject: 'user-😀' })).token)
})

test('RedisOneTimeTokenStore gives the subject index the lifetime of its longest token', async () => {
	const redis = new FakeTokenRedis()
	const time = clock()
	redis.clock = time.now
	const tokens = new OneTimeTokens({ store: new RedisOneTimeTokenStore(redis, { prefix: 'p:' }), now: time.now })
	await tokens.issue({ purpose: 'invitation', subject: 'u', ttlMs: 10_000 })
	await tokens.issue({ purpose: 'reset', subject: 'u', ttlMs: 1000 })
	const [index] = [...redis.zsets.values()]
	assert.equal(index!.expiresAt, time.now() + 10_000)
	time.advance(10_000)
	assert.equal(redis.zsets.size, 1)
	assert.equal(await tokens.revokeSubject('u'), 0)
	assert.equal(redis.zsets.size, 0)
})

test('SqlOneTimeTokenStore needs every required driver method, converts bigint text and deletes expired rows', async () => {
	assert.throws(() => new SqlOneTimeTokenStore({} as SqlOneTimeTokenDriver), /must implement insert/)
	const db = new DatabaseSync(':memory:')
	const driver = sqliteDriver(db)
	const time = clock()
	const store = new SqlOneTimeTokenStore({
		...driver,
		find: async (...args) => {
			const row = await driver.find(...args)
			return row && { ...row, createdAt: String(row.createdAt), expiresAt: String(row.expiresAt) }
		},
	})
	const tokens = new OneTimeTokens({ store, now: time.now })
	const { token, expiresAt } = await tokens.issue({ purpose: 'reset', subject: 'u', ttlMs: 1000 })
	assert.equal((await tokens.peek(token, { purpose: 'reset' }))?.expiresAt, expiresAt)
	await tokens.issue({ purpose: 'reset', subject: 'v', ttlMs: 5000 })
	assert.equal(await store.deleteExpired(time.now() + 1000), 1)
	assert.equal((db.prepare('SELECT count(*) AS n FROM meeko_one_time_tokens').get() as { n: number }).n, 1)
	await assert.rejects(new SqlOneTimeTokenStore({ ...driver, revokeSubject: async () => Number.NaN }).revokeSubject('u', undefined), /must resolve a count/)
	const withoutCleanup = new SqlOneTimeTokenStore({ insert: driver.insert, consume: driver.consume, find: driver.find, revokeSubject: driver.revokeSubject })
	assert.equal(await withoutCleanup.deleteExpired(), 0)
	await store.close()
	assert.ok(db.isOpen, 'without closeDriver the store leaves the connection open')
	await new SqlOneTimeTokenStore(driver, { closeDriver: true }).close()
	assert.ok(!db.isOpen)
})

test('MemoryOneTimeTokenStore stays within maxEntries and drops expired records', async () => {
	const store = new MemoryOneTimeTokenStore({ maxEntries: 3 })
	const time = clock()
	const tokens = new OneTimeTokens({ store, now: time.now, ttlMs: 1000 })
	const issued = []
	for (let index = 0; index < 5; index++) issued.push(await tokens.issue({ purpose: 'reset', subject: `user_${index}` }))
	const alive = await Promise.all(issued.map(async ({ token }) => (await tokens.peek(token, { purpose: 'reset' })) !== undefined))
	assert.deepEqual(alive, [false, false, true, true, true])
	assert.throws(() => new MemoryOneTimeTokenStore({ maxEntries: 0 }), RangeError)
	await store.close()
	assert.equal(await tokens.peek(issued[4]!.token, { purpose: 'reset' }), undefined)
})
