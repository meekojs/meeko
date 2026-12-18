// The PostgreSQL pieces of the core (`@meekojs/meeko/postgres`, `/postgres/testing` and
// `createSqlDrivers`) against a real server. They live here because this package has `pg` and a
// development database; the core depends on neither. Skipped without DATABASE_URL.
import { SqlAccountStore } from '@meekojs/meeko/auth'
import { migrate } from '@meekojs/meeko/postgres'
import { temporarySchema } from '@meekojs/meeko/postgres/testing'
import { createApiKey, createSqlDrivers, sqlAuthSchema, SqlSessionStore, verifyApiKey } from '@meekojs/meeko/server'
import assert from 'node:assert/strict'
import { describe, test } from 'node:test'
import pg from 'pg'

import { databaseUrl, skipWithoutDatabase } from './support/database'

const connect = (connectionString: string) => new pg.Pool({ connectionString })
const schemaCount = async (schema: string): Promise<number> => {
	const pool = connect(databaseUrl!)
	try {
		return (await pool.query('SELECT 1 FROM pg_namespace WHERE nspname = $1', [schema])).rows.length
	} finally {
		await pool.end()
	}
}

describe('the PostgreSQL pieces of the core', { skip: skipWithoutDatabase }, () => {
	// The database of DATABASE_URL is the development one by the rules of this package.
	const options = { connect, prefix: 'core', hosts: databaseUrl ? [new URL(databaseUrl).host] : [] }

	test('temporarySchema isolates its tables and leaves nothing behind', async (t) => {
		let schema = ''
		await t.test('inside the test', async (inner) => {
			const temporary = await temporarySchema(inner, { ...options, migrations: { '001_users.sql': 'CREATE TABLE users (email text UNIQUE);\nCREATE INDEX users_email ON users (lower(email));' } })
			schema = temporary.schema
			await temporary.db.query('INSERT INTO users VALUES ($1)', ['ada@example.com'])
			await assert.rejects(temporary.db.query('INSERT INTO users VALUES ($1)', ['ada@example.com']), /duplicate key/)
			// Another client reaches the same tables with the URL alone.
			const other = connect(temporary.url)
			assert.deepEqual((await other.query('SELECT current_schema() AS schema, email FROM users')).rows, [{ schema, email: 'ada@example.com' }])
			await other.end()
			assert.equal(await schemaCount(schema), 1)
		})
		assert.equal(await schemaCount(schema), 0)
	})

	test('processes that migrate at the same time apply each migration once', async (t) => {
		const { db } = await temporarySchema(t, options)
		const files = { '001_a.sql': 'CREATE TABLE a (id integer);', '002_b.sql': 'CREATE TABLE b (id integer);\nINSERT INTO b VALUES (1);', '003_c.sql': 'CREATE TABLE c (id integer);' }
		const results = await Promise.all(Array.from({ length: 4 }, () => migrate(db, files)))
		assert.deepEqual(results.flatMap(({ applied }) => applied).sort(), ['001_a', '002_b', '003_c'])
		for (const { applied, current } of results) assert.deepEqual([...applied, ...current].sort(), ['001_a', '002_b', '003_c'])
		assert.equal((await db.query('SELECT * FROM b')).rows.length, 1)
	})

	test('a failed migration is undone whole and frees the lock and the connection', async (t) => {
		const { db } = await temporarySchema(t, options)
		await assert.rejects(migrate(db, { '001_a.sql': 'CREATE TABLE a (id integer);', '002_b.sql': 'CREATE TABLE b (id integer);\nCREATE TABLE a (id integer);' }), /002_b failed: relation "a" already exists/)
		assert.deepEqual((await db.query("SELECT to_regclass('a') IS NOT NULL AS a, to_regclass('b') IS NOT NULL AS b")).rows, [{ a: true, b: false }])
		assert.deepEqual(await migrate(db, { '001_a.sql': 'CREATE TABLE a (id integer);', '002_b.sql': 'CREATE TABLE b (id integer);' }), { applied: ['002_b'], current: ['001_a'] })
	})

	test('createSqlDrivers takes a pg pool as it is and keeps the contract of SqlSessionStore', async (t) => {
		const { db } = await temporarySchema(t, { ...options, migrations: { '001_auth.sql': sqlAuthSchema } })
		const sql = createSqlDrivers(db)
		const store = new SqlSessionStore<{ user: string }>(sql.sessions)
		const now = Date.now()
		const record = (id: string, familyId: string, lastSeenAt = now) => ({ id, familyId, csrfToken: `csrf-${id}`, data: { user: 'ada' }, createdAt: now, expiresAt: now + 3_600_000, subject: 'ada', lastSeenAt, idleMs: 60_000, userAgent: 'Test/1.0', signedInAt: now })

		// Rotation: of several at once, one wins; another family cannot take the id.
		await store.set(record('a1', 'fa'))
		const rotations = await Promise.all(['a2', 'a3', 'a4'].map((id) => store.replace('a1', record(id, 'fa'))))
		assert.equal(rotations.filter(Boolean).length, 1)
		assert.equal(await store.get('a1'), undefined)
		const active = ['a2', 'a3', 'a4'][rotations.indexOf(true)]!
		assert.deepEqual(await store.get(active), { ...record(active, 'fa'), ttlMs: 3_600_000 })
		assert.equal(await store.replace(active, record('stolen', 'fb')), false)
		await assert.rejects(store.set(record(active, 'fb')), /cannot change family/)
		await assert.rejects(store.set(record('second', 'fa')), /duplicate key/)

		// The activity never goes back.
		await store.touch!(active, now + 5_000)
		await store.touch!(active, now + 1_000)
		assert.equal((await store.get(active))?.lastSeenAt, now + 5_000)

		// The sessions of a user: the limit keeps the newest and the current one; revoking spares one family.
		await store.set(record('b1', 'fb', now - 2_000))
		await store.set(record('c1', 'fc', now - 1_000))
		assert.equal((await store.listSubject!('ada')).length, 3)
		assert.deepEqual(await store.trimSubject!('ada', 2, 'fb'), ['fc'])
		assert.deepEqual(await store.revokeSubject!('ada', 'fb'), ['fa'])
		assert.deepEqual(
			(await store.listSubject!('ada')).map(({ id }) => id),
			['b1'],
		)

		// The window counts every attempt of a burst, and expires.
		const hits = await Promise.all(Array.from({ length: 10 }, () => store.rateLimit!('login:ada', 60_000)))
		assert.deepEqual(
			hits.map(({ count }) => count).sort((left, right) => left - right),
			[1, 2, 3, 4, 5, 6, 7, 8, 9, 10],
		)

		const tokens = sql.oneTimeTokens
		const token = (digest: string, createdAt: number) => ({ digest, purpose: 'reset', subject: 'ada', dataJson: null, createdAt, expiresAt: now + 60_000 })
		for (const [index, digest] of ['t1', 't2', 't3'].entries()) await tokens.insert(token(digest, now + index), 2)
		assert.equal(await tokens.find('t1', 'reset', 'ada', now), undefined, 'only the newest two stay')
		const consumed = await Promise.all([tokens.consume('t3', 'reset', 'ada', now), tokens.consume('t3', 'reset', 'ada', now)])
		assert.equal(consumed.filter(Boolean).length, 1, 'a token is used once')

		// deleteExpired: the idle session, the ended window and the pending token.
		assert.equal(await sql.deleteExpired(now + 120_000), 3)
	})

	test('createSqlDrivers keeps the API keys: found by digest, and revoked once', async (t) => {
		const { db } = await temporarySchema(t, { ...options, migrations: { '001_auth.sql': sqlAuthSchema } })
		const { apiKeys } = createSqlDrivers(db)
		const { key, record } = await createApiKey(apiKeys, { client: 'acme', permissions: ['orders:read'], expiresAt: Date.now() + 60_000 })
		const request = new Request('https://shop.example', { headers: { authorization: `Bearer ${key}` } })
		assert.equal((await verifyApiKey(request, apiKeys))?.client, 'acme')
		assert.deepEqual(
			(await apiKeys.list('acme')).map(({ lastUsedAt: _, ...stored }) => stored.digest),
			[record.digest],
		)
		await assert.rejects(apiKeys.insert({ ...record, id: 'another' }), /duplicate key/)
		assert.deepEqual((await Promise.all([apiKeys.revoke(record.id), apiKeys.revoke(record.id)])).sort(), [false, true])
		assert.ok(!(await verifyApiKey(request, apiKeys)))
	})

	test('createSqlDrivers keeps the MCP grants: of several exchanges of one credential, one wins, and a revocation is final', async (t) => {
		const { db } = await temporarySchema(t, { ...options, migrations: { '001_auth.sql': sqlAuthSchema } })
		const store = createSqlDrivers(db).mcpOAuth
		const now = Date.now()
		const client = (id: string, createdAt: number) => ({ id, name: 'Claude', redirectUris: ['https://claude.ai/cb'], createdAt })
		const grant = { id: 'g1', clientId: 'busy', userId: 'ada', scopes: ['mcp'], resource: 'https://shop.example/api/mcp', digest: 'code', expiresAt: now + 60_000, redirectUri: 'https://claude.ai/cb', codeChallenge: 'challenge', accessDigest: undefined, accessExpiresAt: undefined, createdAt: now }
		await store.insertClient(client('busy', 1), 1)
		await store.insertGrant(grant)
		assert.deepEqual(await store.findGrant('g1'), grant)
		const next = (digest: string) => ({ ...grant, digest, redirectUri: undefined, codeChallenge: undefined, accessDigest: `access-${digest}`, accessExpiresAt: now + 1_000 })
		const digests = ['r1', 'r2', 'r3', 'r4']
		const exchanges = await Promise.all(digests.map((digest) => store.replaceGrant(next(digest), 'code')))
		assert.equal(exchanges.filter(Boolean).length, 1)
		const current = digests[exchanges.indexOf(true)]!
		assert.deepEqual(await store.findGrant('g1'), next(current))

		// The client with a grant stays; of the idle ones, the newest.
		for (const id of ['a', 'b']) await store.insertClient(client(id, id === 'a' ? 2 : 3), 1)
		assert.deepEqual(await Promise.all(['busy', 'a', 'b'].map((id) => store.findClient(id))), [client('busy', 1), undefined, client('b', 3)])

		// A renewal that races with the revocation does not bring the grant back.
		await Promise.all([store.deleteGrant('g1'), store.replaceGrant(next('late'), current)])
		assert.equal(await store.findGrant('g1'), undefined)
	})

	test('createSqlDrivers keeps the accounts: one email per account, one of several sign-ups and conditional updates wins', async (t) => {
		const { db } = await temporarySchema(t, { ...options, migrations: { '001_auth.sql': sqlAuthSchema } })
		const accounts = new SqlAccountStore(createSqlDrivers(db).accounts)

		const signUps = await Promise.all(['ada@example.com', 'ADA@example.com', ' ａｄａ@example.com', 'Ada@Example.com'].map((email) => accounts.create({ email, passwordHash: 'scrypt$hash', extra: { name: 'Ada' } })))
		const ada = signUps.find((result) => result !== 'email-taken')
		assert.equal(signUps.filter((result) => result === 'email-taken').length, 3)
		assert.ok(ada)
		assert.deepEqual(await accounts.findByEmail('ADA@EXAMPLE.COM'), ada)
		assert.ok(!JSON.stringify(ada).includes('scrypt$hash'))

		const steps = await Promise.all([1, 2, 3, 4].map((step) => accounts.update(ada.id, { totpLastUsedStep: step, recoveryCodeDigests: [`d${step}`] }, { expectedUpdatedAt: ada.updatedAt })))
		const winner = steps.find((result) => result !== undefined)
		assert.equal(steps.filter((result) => result !== undefined).length, 1)
		assert.ok(winner && winner.updatedAt > ada.updatedAt)
		assert.deepEqual(await accounts.findById(ada.id), winner)

		await db.query("UPDATE meeko_accounts SET extra_json = 'not json'")
		await assert.rejects(accounts.findById(ada.id), /Corrupt account record/)
		assert.deepEqual([await accounts.delete(ada.id), await accounts.delete(ada.id)], [true, false])
	})
})
