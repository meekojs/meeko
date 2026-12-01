// The session driver of the dashboard with Meeko's SqlSessionStore and SessionManager (the sessions
// of a user and the inactivity limit of Meeko 1.15), against PostgreSQL. Every table lives in a
// temporary schema that the test drops at the end, so it never touches the tables of the database
// it connects to. Skipped without DATABASE_URL.
import { SessionManager, SqlSessionStore } from '@meekojs/meeko/server'
import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'
import { after, before, describe, test } from 'node:test'

import type { Database } from '../src/db/pool'

import { migrate } from '../src/db/migrations'
import { createDatabase } from '../src/db/pool'
import { dashboardSessionDriver, dashboardSessionSchemaProblem, pruneDashboardSessions } from '../src/db/sessions'

const url = process.env.DATABASE_URL
const schema = `docs_sessions_${process.pid}_${randomBytes(4).toString('hex')}`
const minute = 60_000

describe('dashboard sessions', { skip: url ? false : 'DATABASE_URL is not set' }, () => {
	let admin: Database
	let db: Database

	before(async () => {
		admin = createDatabase({ connectionString: url! })
		await admin.query(`CREATE SCHEMA ${schema}`)
		db = createDatabase({ connectionString: url!, searchPath: schema })
		await migrate(db)
	})

	after(async () => {
		await db?.end()
		await admin?.query(`DROP SCHEMA IF EXISTS ${schema} CASCADE`)
		await admin?.end()
	})

	const request = (id?: string, userAgent = 'Test/1.0') => new Request('http://127.0.0.1/', { headers: { 'user-agent': userAgent, ...(id ? { cookie: `__Host-meeko.sid=${id}` } : {}) } })
	const newManager = (options: { idleMs?: number; ttlMs?: number } = {}) => new SessionManager<{ user: string }>({ store: new SqlSessionStore<{ user: string }>(dashboardSessionDriver(db)), production: true, ...options })
	const age = (id: string, minutes: number) => db.query('UPDATE dashboard_sessions SET last_seen_at = last_seen_at - $2::bigint WHERE id = $1', [id, minutes * minute])
	const lastSeen = async (id: string) => Number((await db.query<{ last_seen_at: string }>('SELECT last_seen_at FROM dashboard_sessions WHERE id = $1', [id])).rows[0]?.last_seen_at)
	const exists = async (id: string) => (await db.query('SELECT 1 FROM dashboard_sessions WHERE id = $1', [id])).rowCount === 1

	test('the store keeps, rotates and revokes a session by family', async () => {
		const store = new SqlSessionStore<{ user: string }>(dashboardSessionDriver(db))
		const created = { id: 'a1', familyId: 'f1', csrfToken: 't1', data: { user: 'ada' }, createdAt: Date.now(), expiresAt: Date.now() + 60 * minute }
		await store.set(created)
		assert.deepEqual((await store.get('a1'))?.data, { user: 'ada' })

		// Rotation: the new ID replaces the old one in the same family; the old one is gone.
		const rotated = { ...created, id: 'a2', csrfToken: 't2' }
		assert.equal(await store.replace('a1', rotated), true)
		assert.equal(await store.get('a1'), undefined)
		assert.equal((await store.get('a2'))?.csrfToken, 't2')
		assert.equal(await store.replace('a1', { ...created, id: 'a3' }), false, 'an old ID cannot rotate again')

		// A second family cannot take an ID of another family.
		await store.set({ ...created, id: 'a2', familyId: 'f2', csrfToken: 'stolen' })
		assert.equal((await store.get('a2'))?.csrfToken, 't2')
		await assert.rejects(store.set({ ...created, id: 'b1', familyId: 'f1' }), /duplicate key/, 'one active ID per family')

		await store.revokeFamily('f1')
		assert.equal(await store.get('a2'), undefined)
	})

	test('a session of a user keeps its owner and device through a rotation, and a family never changes user', async () => {
		const manager = newManager()
		const record = await (await manager.load(request())).create({ user: 'ada' }, { subject: 'ada' })
		const stored = await db.query<{ subject_id: string; user_agent: string; idle_ms: string | null }>('SELECT subject_id, user_agent, idle_ms FROM dashboard_sessions WHERE id = $1', [record.id])
		assert.deepEqual(stored.rows[0], { subject_id: 'ada', user_agent: 'Test/1.0', idle_ms: null })
		assert.ok(Date.now() - (await lastSeen(record.id)) < 5_000)

		const next = await (await manager.load(request(record.id))).rotate()
		const after = await db.query<{ subject_id: string; user_agent: string }>('SELECT subject_id, user_agent FROM dashboard_sessions WHERE id = $1', [next.id])
		assert.deepEqual(after.rows[0], { subject_id: 'ada', user_agent: 'Test/1.0' })
		assert.equal(await exists(record.id), false, 'the old ID is gone')

		// The same browser logs in as someone else: the previous family ends, a new one starts.
		const other = await (await manager.load(request(next.id))).create({ user: 'grace' }, { subject: 'grace' })
		assert.equal(await exists(next.id), false)
		const owner = await db.query<{ subject_id: string }>('SELECT subject_id FROM dashboard_sessions WHERE id = $1', [other.id])
		assert.equal(owner.rows[0]!.subject_id, 'grace')
		await manager.revokeSubject('grace')
	})

	test('signed_in_at (008) keeps the sign-in through rotations and a new login resets it', async () => {
		const manager = newManager()
		const signedIn = async (id: string) => (await db.query<{ signed_in_at: string | null }>('SELECT signed_in_at FROM dashboard_sessions WHERE id = $1', [id])).rows[0]?.signed_in_at
		const record = await (await manager.load(request())).create({ user: 'ada' }, { subject: 'ada' })
		assert.equal(Number(await signedIn(record.id)), record.signedInAt)
		await new Promise((done) => setTimeout(done, 5))
		const rotated = await (await manager.load(request(record.id))).rotate()
		assert.ok(rotated.createdAt > record.createdAt)
		assert.equal(Number(await signedIn(rotated.id)), record.signedInAt)
		const [info] = await manager.listSessions('ada')
		assert.deepEqual([info?.signedInAt, info?.createdAt], [record.signedInAt, rotated.createdAt])
		await new Promise((done) => setTimeout(done, 5))
		const again = await (await manager.load(request(rotated.id))).create({ user: 'ada' }, { subject: 'ada' })
		assert.ok(Number(await signedIn(again.id)) > record.signedInAt!, 'a new login resets it')
		// A row from before 008 (NULL): created_at stands in, and its rotation stores it.
		await db.query('UPDATE dashboard_sessions SET signed_in_at = NULL WHERE id = $1', [again.id])
		assert.equal((await manager.listSessions('ada'))[0]?.signedInAt, again.createdAt)
		const legacy = await (await manager.load(request(again.id))).rotate()
		assert.equal(Number(await signedIn(legacy.id)), again.createdAt)
		await manager.revokeSubject('ada')
	})

	test('without migration 008 the driver works and signedInAt falls back to created_at', async () => {
		const bare = `${schema}_no008`
		await admin.query(`CREATE SCHEMA ${bare}`)
		const other = createDatabase({ connectionString: url!, searchPath: bare })
		try {
			await migrate(other)
			await other.query('ALTER TABLE dashboard_sessions DROP COLUMN signed_in_at')
			const manager = new SessionManager<{ user: string }>({ store: new SqlSessionStore<{ user: string }>(dashboardSessionDriver(other)), production: true, requires: ['subjects', 'idle'] })
			const record = await (await manager.load(request())).create({ user: 'ada' }, { subject: 'ada' })
			await new Promise((done) => setTimeout(done, 5))
			const rotated = await (await manager.load(request(record.id))).rotate()
			const [info] = await manager.listSessions('ada')
			assert.equal(info?.signedInAt, rotated.createdAt, 'without the column, the last issue')
			assert.equal(await dashboardSessionSchemaProblem(other), undefined, '008 is not required to start')
			// Once applied, a new driver (a restart) stores it.
			await other.query('ALTER TABLE dashboard_sessions ADD COLUMN signed_in_at bigint')
			const restarted = new SessionManager<{ user: string }>({ store: new SqlSessionStore<{ user: string }>(dashboardSessionDriver(other)), production: true })
			const next = await (await restarted.load(request(rotated.id))).rotate()
			assert.equal(Number((await other.query<{ signed_in_at: string }>('SELECT signed_in_at FROM dashboard_sessions WHERE id = $1', [next.id])).rows[0]?.signed_in_at), rotated.createdAt)
		} finally {
			await other.end()
			await admin.query(`DROP SCHEMA IF EXISTS ${bare} CASCADE`)
		}
	})

	test('the sessions of a user are listed and revoked together, without touching another user', async () => {
		const manager = newManager()
		const open = async (user: string, agent: string) => (await (await manager.load(request(undefined, agent))).create({ user }, { subject: user })).id
		const [laptop, phone, other] = [await open('ada', 'Laptop'), await open('ada', 'Phone'), await open('grace', 'Other')]
		const listed = await manager.listSessions('ada')
		assert.deepEqual(listed.map((session) => session.userAgent).sort(), ['Laptop', 'Phone'])
		assert.ok(listed.every((session) => session.id.length === 22 && session.current === false))

		// "Close the other devices": the current one rotates and stays; the other one ends.
		assert.equal(await (await manager.load(request(laptop))).revokeOthers(), 1)
		assert.equal((await manager.load(request(phone))).current, undefined)
		assert.equal((await manager.load(request(laptop))).current, undefined, 'the current ID was rotated')
		assert.equal((await manager.load(request(other))).current?.subject, 'grace')

		// "Close every device": all of them, the current one too.
		await open('ada', 'Tablet')
		const current = await (await manager.load(request(undefined, 'Phone'))).create({ user: 'ada' }, { subject: 'ada' })
		// The laptop (rotated), the tablet and this one.
		assert.equal(await (await manager.load(request(current.id))).revokeAll(), 3)
		assert.equal((await db.query("SELECT 1 FROM dashboard_sessions WHERE subject_id = 'ada'")).rowCount, 0)
		assert.equal((await manager.load(request(other))).current?.subject, 'grace', 'another user keeps their session')
		await manager.revokeSubject('grace')
	})

	test('a session idle for the limit ends and is deleted; a request keeps it alive and records the activity', async () => {
		const manager = newManager({ idleMs: 10 * minute })
		const create = async () => (await (await manager.load(request())).create({ user: 'ada' }, { subject: 'ada' })).id
		const [idle, busy] = [await create(), await create()]
		await age(busy, 6)
		assert.ok(Date.now() - (await lastSeen(busy)) > 5 * minute)
		assert.ok((await manager.load(request(busy))).current, 'idle for 6 of 10 minutes: alive')
		assert.ok(Date.now() - (await lastSeen(busy)) < 5_000, 'the read recorded the activity')
		await age(busy, 6)
		assert.ok((await manager.load(request(busy))).current, '6 minutes after that activity: still alive')

		await age(idle, 11)
		assert.equal((await manager.load(request(idle))).current, undefined, 'not read for 11 minutes: gone')
		assert.equal(await exists(idle), false)
		// The activity of a session that no longer exists is not recorded.
		assert.equal(await dashboardSessionDriver(db).touch!(idle, Date.now(), Date.now()), false)
		await manager.revokeSubject('ada')
	})

	test('a row of migration 005, without user or device, is a valid session that ends by inactivity', async () => {
		const manager = newManager({ idleMs: 10 * minute })
		const now = Date.now()
		const legacy = randomBytes(32).toString('base64url')
		await db.query('INSERT INTO dashboard_sessions (id, family_id, csrf_token, data_json, created_at, expires_at, last_seen_at) VALUES ($1, $1, $2, $3, $4, $5, $4)', [legacy, 'csrf', '{"user":"ada"}', now - minute, now + 60 * minute])
		const handle = await manager.load(request(legacy))
		assert.deepEqual(handle.current?.data, { user: 'ada' })
		assert.equal(handle.current?.subject, undefined)
		// It rotates and stays without a user: there is nothing to revoke by user for it.
		const rotated = await handle.rotate()
		const row = await db.query<{ subject_id: string | null }>('SELECT subject_id FROM dashboard_sessions WHERE id = $1', [rotated.id])
		assert.equal(row.rows[0]!.subject_id, null)
		await assert.rejects(async () => (await manager.load(request(rotated.id))).revokeAll())
		await age(rotated.id, 11)
		assert.equal((await manager.load(request(rotated.id))).current, undefined)
	})

	test('the schema check says which migration is missing', async () => {
		assert.equal(await dashboardSessionSchemaProblem(db), undefined)
		const bare = `${schema}_bare`
		await admin.query(`CREATE SCHEMA ${bare}`)
		const other = createDatabase({ connectionString: url!, searchPath: bare })
		try {
			assert.match((await dashboardSessionSchemaProblem(other)) ?? '', /Falta la tabla dashboard_sessions/)
			await other.query('CREATE TABLE dashboard_sessions (id text PRIMARY KEY, family_id text NOT NULL UNIQUE, csrf_token text NOT NULL, data_json text NOT NULL, created_at bigint NOT NULL, expires_at bigint NOT NULL, last_seen_at bigint NOT NULL)')
			assert.match((await dashboardSessionSchemaProblem(other)) ?? '', /columnas subject_id, idle_ms, user_agent.*007_dashboard_session_users/)
		} finally {
			await other.end()
			await admin.query(`DROP SCHEMA IF EXISTS ${bare} CASCADE`)
		}
	})

	test('the absolute expiry ends a session that is still in use', async () => {
		const manager = newManager({ ttlMs: 2_000, idleMs: 30 * minute })
		const record = await (await manager.load(request())).create({ user: 'ada' }, { subject: 'ada' })
		assert.equal((await manager.load(request(record.id))).current?.id, record.id)
		await new Promise((done) => setTimeout(done, 2_100))
		assert.equal((await manager.load(request(record.id))).current, undefined)
	})

	test('rate limit windows are counted atomically and pruned when they end', async () => {
		const store = new SqlSessionStore(dashboardSessionDriver(db))
		const hits = await Promise.all(Array.from({ length: 8 }, () => store.rateLimit!('login:ip:203.0.113.7', 60_000)))
		assert.deepEqual(
			hits.map((hit) => hit.count).sort((a, b) => a - b),
			[1, 2, 3, 4, 5, 6, 7, 8],
		)
		assert.ok(hits.every((hit) => hit.resetInMs > 0 && hit.resetInMs <= 60_000))
		const stored = await db.query<{ key: Buffer }>('SELECT key FROM dashboard_rate_limits')
		assert.ok(
			stored.rows.every((row) => row.key.length === 32 && !row.key.toString('latin1').includes('203.0.113.7')),
			'only a digest of the key is stored',
		)
		const pruned = await pruneDashboardSessions(db, 30 * minute, Date.now() + 61_000)
		assert.ok(pruned.rateLimits >= 1)
		assert.equal((await db.query('SELECT 1 FROM dashboard_rate_limits')).rowCount, 0)
		await assert.rejects(pruneDashboardSessions(db, 0), RangeError)
	})

	test('pruning deletes the expired and the idle sessions and keeps the others', async () => {
		const now = Date.now()
		const row = (id: string, expires: number, seen: number) => db.query('INSERT INTO dashboard_sessions (id, family_id, csrf_token, data_json, created_at, expires_at, last_seen_at) VALUES ($1, $1, $1, $2, $3, $4, $5)', [id, '{}', now - 120 * minute, expires, seen])
		await row('prune-live', now + 60 * minute, now - minute)
		await row('prune-expired', now - 1, now - minute)
		await row('prune-idle', now + 60 * minute, now - 31 * minute)
		const pruned = await pruneDashboardSessions(db, 30 * minute, now)
		assert.ok(pruned.sessions >= 2)
		assert.equal(await exists('prune-live'), true)
		assert.equal(await exists('prune-expired'), false)
		assert.equal(await exists('prune-idle'), false)
		await db.query("DELETE FROM dashboard_sessions WHERE id = 'prune-live'")
	})
})
