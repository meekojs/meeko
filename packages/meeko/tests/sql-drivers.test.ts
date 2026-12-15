import assert from 'node:assert/strict'
import { DatabaseSync } from 'node:sqlite'
import test from 'node:test'

import type { McpOAuthGrant, SessionRecord } from '../src/framework-server.ts'

import { OneTimeTokens, SqlOneTimeTokenStore } from '../src/auth.ts'
import { createApiKey, createSqlDrivers, sqlAuthSchema, SqlSessionStore, verifyApiKey } from '../src/framework-server.ts'

// The statements are PostgreSQL. node:sqlite runs them after a small translation (`$n` to `?n`, casts
// removed, `GREATEST` to `MAX`, `OFFSET` with a `LIMIT`), so the tests check what each statement does,
// not only its text. The proof of the dialect itself, against a real server, is in
// packages/docs-content/tests/core-postgres.test.ts. It answers like `pg`: `bigint` columns arrive as text.
const BIGINT_COLUMNS = new Set(['created_at', 'expires_at', 'last_seen_at', 'idle_ms', 'signed_in_at', 'window_ends_at', 'last_used_at', 'revoked_at', 'access_expires_at'])

function translate(text: string): string {
	return text
		.replaceAll(/::\w+/g, '')
		.replaceAll(/\$(\d+)/g, '?$1')
		.replaceAll('GREATEST(', 'MAX(')
		.replaceAll(/ OFFSET (\?\d+)/g, ' LIMIT -1 OFFSET $1')
}

/** Binds the values of the highest `?n` the statement mentions: SQLite refuses extra values. */
function run(database: DatabaseSync, text: string, params: unknown[]): Record<string, unknown>[] {
	const sql = translate(text)
	const used = Math.max(0, ...[...sql.matchAll(/\?(\d+)/g)].map((match) => Number(match[1])))
	return database.prepare(sql).all(...(params.slice(0, used) as never[])) as Record<string, unknown>[]
}

function postgres() {
	const database = new DatabaseSync(':memory:')
	database.exec(sqlAuthSchema)
	const calls: { text: string; params: unknown[] }[] = []
	const query = async (text: string, params: unknown[]) => {
		calls.push({ text, params })
		const cte = /^WITH inserted AS \((INSERT [\s\S]*?)\) (DELETE [\s\S]*)$/.exec(text)
		// SQLite has no data-modifying CTE. In PostgreSQL the DELETE sees the table as it was before the INSERT
		// of the same statement, so the emulation runs the DELETE first.
		const rows = cte ? (run(database, cte[2]!, params), run(database, cte[1]!, params)) : run(database, text, params)
		return { rows: rows.map((row) => Object.fromEntries(Object.entries(row).map(([key, value]) => [key, BIGINT_COLUMNS.has(key) && value !== null ? String(value) : value]))) }
	}
	return { database, calls, query }
}

const now = Date.now()

function record(id: string, overrides: Partial<SessionRecord<{ user: string }>> = {}): SessionRecord<{ user: string }> {
	return { id, familyId: id, csrfToken: `csrf-${id}`, data: { user: 'ada' }, createdAt: now, expiresAt: now + 3_600_000, ...overrides }
}

/** A grant whose code is still pending. */
function mcpGrant(overrides: Partial<McpOAuthGrant> = {}): McpOAuthGrant {
	return { id: 'grant-1', clientId: 'client-1', userId: 'user-1', scopes: ['mcp'], resource: 'https://shop.example/api/mcp', digest: 'code', expiresAt: now + 60_000, redirectUri: 'https://claude.ai/cb', codeChallenge: 'challenge', accessDigest: undefined, accessExpiresAt: undefined, createdAt: now, ...overrides }
}

function sessionStore() {
	const db = postgres()
	const drivers = createSqlDrivers({ query: db.query })
	return { ...db, drivers, store: new SqlSessionStore<{ user: string }>(drivers.sessions) }
}

// Session ids and digests in the schema are not validated by the store; the tests use plain ones.
test('createSqlDrivers needs a query function', () => {
	assert.throws(() => createSqlDrivers({} as never), /query/)
})

test('every statement binds its values as parameters, whatever the input', async () => {
	const { calls, store, drivers } = sessionStore()
	const hostile = `x'; DROP TABLE meeko_sessions; --`
	await store.set(record('hostile-id', { subject: hostile, userAgent: hostile }))
	await store.get(hostile)
	await store.listSubject!(hostile)
	await store.revokeSubject!(hostile, hostile)
	await store.trimSubject!(hostile, 1, hostile)
	await store.touch!(hostile, now)
	await store.rateLimit!(hostile, 1000)
	await store.revokeFamily(hostile)
	await drivers.oneTimeTokens.insert({ digest: hostile, purpose: hostile, subject: hostile, dataJson: hostile, createdAt: now, expiresAt: now + 1 }, 3)
	await drivers.oneTimeTokens.revokeSubject(hostile, hostile)
	await drivers.apiKeys.insert({ id: hostile, client: hostile, digest: hostile, permissions: [hostile], createdAt: now })
	await drivers.apiKeys.find(hostile)
	await drivers.apiKeys.list(hostile)
	await drivers.apiKeys.touch(hostile, now)
	await drivers.apiKeys.revoke(hostile, now)
	await drivers.mcpOAuth.insertClient({ id: hostile, name: hostile, redirectUris: [hostile], createdAt: now }, 10)
	await drivers.mcpOAuth.findClient(hostile)
	await drivers.mcpOAuth.insertGrant(mcpGrant({ id: hostile, userId: hostile }))
	await drivers.mcpOAuth.findGrant(hostile)
	await drivers.mcpOAuth.replaceGrant(mcpGrant({ id: hostile }), hostile)
	await drivers.mcpOAuth.deleteGrant(hostile)
	assert.ok(calls.length >= 10)
	for (const { text, params } of calls) {
		assert.ok(!text.includes('DROP TABLE'), text)
		assert.ok(
			params.every((param) => param !== undefined),
			text,
		)
		const placeholders = new Set([...text.matchAll(/\$(\d+)/g)].map((match) => Number(match[1])))
		assert.equal(placeholders.size, params.length, `${text} binds ${params.length} values`)
	}
})

test('session records round-trip with text bigints and survive a restart', async () => {
	const { store, query } = sessionStore()
	const created = record('a', { subject: 'user-1', lastSeenAt: now + 5, idleMs: 60_000, userAgent: 'Firefox', signedInAt: now - 10 })
	await store.set(created)
	const reopened = new SqlSessionStore<{ user: string }>(createSqlDrivers({ query }).sessions)
	assert.deepEqual(await reopened.get('a'), { ...created, ttlMs: 3_600_000 })
	assert.equal(await reopened.get('missing'), undefined)
})

test('an expired session is deleted when read', async () => {
	const { store, database } = sessionStore()
	const alive = Date.now()
	await store.set(record('short', { createdAt: alive, expiresAt: alive + 1000 }))
	database.prepare('UPDATE meeko_sessions SET expires_at = ?').run(alive - 1)
	assert.equal(await store.get('short'), undefined)
	assert.equal(database.prepare('SELECT count(*) AS n FROM meeko_sessions').get()!.n, 0)
})

test('replace rotates the id inside its family once, and only before it expires', async () => {
	const { store } = sessionStore()
	await store.set(record('old', { familyId: 'family' }))
	assert.equal(await store.replace('old', record('new', { familyId: 'family' })), true)
	assert.equal(await store.get('old'), undefined)
	assert.equal((await store.get('new'))?.familyId, 'family')
	// A second rotation from the old id finds nothing.
	assert.equal(await store.replace('old', record('newer', { familyId: 'family' })), false)
	// Another family's id never moves.
	assert.equal(await store.replace('new', record('stolen', { familyId: 'other' })), false)
	await store.set(record('short', { familyId: 'short-family', createdAt: now, expiresAt: Date.now() + 50 }))
	assert.equal(await store.replace('short', record('short2', { familyId: 'short-family' })), true)
})

test('an id cannot change family and a family holds one active id', async () => {
	const { store } = sessionStore()
	await store.set(record('a', { familyId: 'family' }))
	await assert.rejects(store.set(record('a', { familyId: 'other' })), /cannot change family/)
	await assert.rejects(store.set(record('b', { familyId: 'family' })))
	await store.set(record('a', { familyId: 'family', csrfToken: 'rotated' }))
	assert.equal((await store.get('a'))?.csrfToken, 'rotated')
})

test('revokeFamily deletes the family by any previous handle', async () => {
	const { store } = sessionStore()
	await store.set(record('a', { familyId: 'family' }))
	await store.revokeFamily('family')
	assert.equal(await store.get('a'), undefined)
})

test('user sessions: list, revoke except one family, trim to the most recent and touch', async () => {
	const { store } = sessionStore()
	const future = Date.now() + 3_600_000
	for (const [id, seen] of [
		['a', 1],
		['b', 2],
		['c', 3],
	] as const) {
		await store.set(record(id, { subject: 'user-1', createdAt: seen, expiresAt: future, lastSeenAt: seen }))
	}
	await store.set(record('other', { subject: 'user-2', expiresAt: future }))
	assert.deepEqual((await store.listSubject!('user-1')).map((session) => session.id).sort(), ['a', 'b', 'c'])
	assert.deepEqual(await store.trimSubject!('user-1', 2, 'a'), ['b'])
	assert.equal(await store.touch!('c', 10), true)
	assert.equal(await store.touch!('c', 4), true)
	assert.equal((await store.get('c'))?.lastSeenAt, 10, 'activity never goes back')
	assert.equal(await store.touch!('gone', 10), false)
	assert.deepEqual((await store.revokeSubject!('user-1', 'a')).sort(), ['c'])
	assert.deepEqual(
		(await store.listSubject!('user-1')).map((session) => session.id),
		['a'],
	)
	assert.deepEqual(await store.revokeSubject!('user-1'), ['a'])
	assert.equal((await store.get('other'))?.subject, 'user-2')
})

test('replace lets a family take a subject only when it has none', async () => {
	const { store } = sessionStore()
	await store.set(record('a', { familyId: 'family' }))
	assert.equal(await store.replace('a', record('b', { familyId: 'family', subject: 'user-1' })), true)
	assert.equal(await store.replace('b', record('c', { familyId: 'family', subject: 'user-2' })), false)
})

test('rateLimit counts a fixed window, restarts it when it ends and keeps a key per hash', async () => {
	const { store, database } = sessionStore()
	const first = await store.rateLimit!('login:203.0.113.9', 60_000)
	assert.equal(first.count, 1)
	assert.ok(first.resetInMs > 0 && first.resetInMs <= 60_000)
	assert.equal((await store.rateLimit!('login:203.0.113.9', 60_000)).count, 2)
	assert.equal((await store.rateLimit!('login:other', 60_000)).count, 1)
	const keys = database.prepare('SELECT key FROM meeko_rate_limits').all() as { key: string }[]
	assert.equal(keys.length, 2)
	assert.ok(keys.every(({ key }) => /^[\w-]{43}$/.test(key) && !key.includes('203')))
	database.prepare('UPDATE meeko_rate_limits SET window_ends_at = ?').run(Date.now() - 1)
	assert.equal((await store.rateLimit!('login:203.0.113.9', 60_000)).count, 1)
})

test('deleteExpired removes expired and idle sessions, ended windows and expired tokens', async () => {
	const { store, drivers, database } = sessionStore()
	const t = Date.now()
	await store.set(record('expired', { createdAt: t - 100, expiresAt: t + 50 }))
	await store.set(record('idle', { createdAt: t - 400, expiresAt: t + 1_000_000, lastSeenAt: t - 300 }))
	await store.set(record('active', { createdAt: t - 400, expiresAt: t + 1_000_000, lastSeenAt: t - 1 }))
	await store.rateLimit!('k', 10)
	await drivers.oneTimeTokens.insert({ digest: 'd'.repeat(43), purpose: 'reset', subject: 'u', dataJson: null, createdAt: t - 100, expiresAt: t + 1000 }, 5)
	assert.equal(await drivers.deleteExpired(t + 100), 2, 'the expired session and the ended window')
	assert.equal(await drivers.deleteExpired(t + 100, 250), 1, 'the idle session')
	assert.equal(await drivers.deleteExpired(t + 2000), 1, 'the token')
	assert.deepEqual(
		(database.prepare('SELECT id FROM meeko_sessions').all() as { id: string }[]).map((row) => row.id),
		['active'],
	)
	await assert.rejects(drivers.deleteExpired(t, 0), RangeError)
})

const tokenStore = () => {
	const db = postgres()
	const drivers = createSqlDrivers({ query: db.query })
	let current = Date.UTC(2026, 11, 10)
	const store = new SqlOneTimeTokenStore(drivers.oneTimeTokens)
	const tokens = new OneTimeTokens({ store, production: true, now: () => current, maxPendingPerSubject: 2 })
	return { ...db, drivers, store, tokens, advance: (ms: number) => (current += ms) }
}

test('a one-time token redeems once, with its data, and the table keeps only its digest', async () => {
	const { tokens, database } = tokenStore()
	const issued = await tokens.issue({ purpose: 'password-reset', subject: 'user-1', data: { from: 'web' } })
	assert.ok(!JSON.stringify(database.prepare('SELECT * FROM meeko_one_time_tokens').all()).includes(issued.token))
	assert.equal(await tokens.consume(issued.token, { purpose: 'email-verification' }), undefined)
	assert.equal(await tokens.consume(issued.token, { purpose: 'password-reset', subject: 'user-2' }), undefined)
	assert.deepEqual(await tokens.peek(issued.token, { purpose: 'password-reset' }), { subject: 'user-1', data: { from: 'web' }, expiresAt: issued.expiresAt })
	const grant = await tokens.consume(issued.token, { purpose: 'password-reset', subject: 'user-1' })
	assert.equal(grant?.subject, 'user-1')
	assert.equal(await tokens.consume(issued.token, { purpose: 'password-reset' }), undefined)
})

test('a one-time token stops working when it expires', async () => {
	const { tokens, advance } = tokenStore()
	const issued = await tokens.issue({ purpose: 'invitation', subject: 'team-1', ttlMs: 1000 })
	advance(1000)
	assert.equal(await tokens.consume(issued.token, { purpose: 'invitation' }), undefined)
})

test('issuing past maxPendingPerSubject drops the oldest token of that subject and purpose only', async () => {
	const { tokens, advance } = tokenStore()
	const issue = async (purpose: string, subject: string) => {
		advance(10)
		return tokens.issue({ purpose, subject })
	}
	const first = await issue('password-reset', 'user-1')
	const second = await issue('password-reset', 'user-1')
	const unrelated = await issue('email-verification', 'user-1')
	const other = await issue('password-reset', 'user-2')
	const third = await issue('password-reset', 'user-1')
	assert.equal(await tokens.peek(first.token, { purpose: 'password-reset' }), undefined)
	for (const [token, purpose] of [
		[second.token, 'password-reset'],
		[third.token, 'password-reset'],
		[unrelated.token, 'email-verification'],
		[other.token, 'password-reset'],
	] as const) {
		assert.ok(await tokens.peek(token, { purpose }), purpose)
	}
})

test('revokeSubject deletes the pending tokens of a subject, of one purpose when given', async () => {
	const { tokens } = tokenStore()
	const reset = await tokens.issue({ purpose: 'password-reset', subject: 'user-1' })
	const invite = await tokens.issue({ purpose: 'invitation', subject: 'user-1' })
	const other = await tokens.issue({ purpose: 'password-reset', subject: 'user-2' })
	assert.equal(await tokens.revokeSubject('user-1', 'password-reset'), 1)
	assert.equal(await tokens.peek(reset.token, { purpose: 'password-reset' }), undefined)
	assert.equal(await tokens.revokeSubject('user-1'), 1)
	assert.equal(await tokens.peek(invite.token, { purpose: 'invitation' }), undefined)
	assert.ok(await tokens.peek(other.token, { purpose: 'password-reset' }))
})

test('closing a store closes the client only with closeDriver', async () => {
	let closed = 0
	const db = postgres()
	const drivers = createSqlDrivers({ query: db.query, close: async () => void closed++ })
	await new SqlSessionStore(drivers.sessions).close()
	await new SqlOneTimeTokenStore(drivers.oneTimeTokens).close()
	assert.equal(closed, 0)
	await new SqlSessionStore(drivers.sessions, { closeDriver: true }).close()
	assert.equal(closed, 1)
})

test('a column that is not what the schema promises is an error, not a silent value', async () => {
	const { drivers } = sessionStore()
	const broken = createSqlDrivers({ query: async () => ({ rows: [{ id: 'a', family_id: 'a', csrf_token: 'c', data_json: '{}', created_at: 'soon', expires_at: '1' }] }) })
	await assert.rejects(broken.sessions.read('a'), /created_at/)
	assert.equal(await drivers.sessions.read('a'), undefined)
})

test('API keys are found by digest, record their use and stop working once revoked', async () => {
	const { drivers, database } = sessionStore()
	const { key, record } = await createApiKey(drivers.apiKeys, { client: 'acme', permissions: ['orders:read'], expiresAt: now + 3_600_000 })
	await createApiKey(drivers.apiKeys, { client: 'globex' })
	const verify = () => verifyApiKey(new Headers({ 'x-api-key': key }), drivers.apiKeys)

	assert.deepEqual({ ...(await verify()), lastUsedAt: undefined }, { ...record, lastUsedAt: undefined, revokedAt: undefined })
	const [stored] = await drivers.apiKeys.list('acme')
	assert.ok(stored!.lastUsedAt! >= now)
	assert.equal((await drivers.apiKeys.list()).length, 2)
	assert.ok(!JSON.stringify(database.prepare('SELECT * FROM meeko_api_keys').all()).includes(key))
	await assert.rejects(drivers.apiKeys.insert({ ...record, id: 'other' }), /UNIQUE/)

	assert.equal(await drivers.apiKeys.revoke(record.id), true)
	assert.equal(await drivers.apiKeys.revoke(record.id), false)
	assert.equal(await verify(), null)
})

test('an MCP grant is exchanged once per credential and disappears when revoked or expired', async () => {
	const { drivers } = sessionStore()
	const store = drivers.mcpOAuth
	await store.insertGrant(mcpGrant())
	assert.deepEqual(await store.findGrant('grant-1'), mcpGrant())

	const renewed = mcpGrant({ digest: 'refresh', redirectUri: undefined, codeChallenge: undefined, accessDigest: 'access', accessExpiresAt: now + 1000 })
	assert.deepEqual([await store.replaceGrant(renewed, 'code'), await store.replaceGrant(mcpGrant({ digest: 'stolen' }), 'code')], [true, false])
	assert.deepEqual(await store.findGrant('grant-1'), renewed)

	await store.insertGrant(mcpGrant({ id: 'grant-3', userId: 'someone-else', createdAt: now + 1, expiresAt: now + 500_000 }))
	await store.insertGrant(mcpGrant({ id: 'grant-4', createdAt: now + 2, expiresAt: now + 500_000 }))
	assert.deepEqual(
		(await store.findGrantsByUser!(mcpGrant().userId)).map((grant) => grant.id),
		['grant-4', 'grant-1'],
	)
	assert.deepEqual(
		(await store.findGrantsByUser!('someone-else')).map((grant) => grant.id),
		['grant-3'],
	)
	assert.deepEqual(await store.findGrantsByUser!('nobody'), [])
	await store.deleteGrant('grant-3')
	await store.deleteGrant('grant-4')
	await store.insertGrant(mcpGrant({ id: 'grant-2', createdAt: now + 120_000, expiresAt: now + 180_000 }))
	assert.equal(await store.findGrant('grant-1'), undefined, 'a new grant clears the expired ones')
	await store.deleteGrant('grant-2')
	assert.equal(await store.findGrant('grant-2'), undefined)
})

test('the MCP clients in use stay and the oldest idle ones make room', async () => {
	const { drivers } = sessionStore()
	const store = drivers.mcpOAuth
	const client = (id: string, createdAt: number) => ({ id, name: undefined, redirectUris: ['https://claude.ai/cb'], createdAt })
	await store.insertClient(client('busy', 1), 2)
	await store.insertGrant(mcpGrant({ clientId: 'busy' }))
	for (const [index, id] of ['a', 'b', 'c'].entries()) await store.insertClient(client(id, index + 2), 2)
	assert.deepEqual(await Promise.all(['busy', 'a', 'b', 'c'].map((id) => store.findClient(id))), [client('busy', 1), undefined, client('b', 3), client('c', 4)])
})
