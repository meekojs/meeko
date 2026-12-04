import assert from 'node:assert/strict'
import { DatabaseSync } from 'node:sqlite'
import test from 'node:test'

import type { D1DatabaseLike, D1PreparedStatementLike } from '../src/cloudflare.ts'

import { D1SessionDriver } from '../src/cloudflare.ts'
import { SessionManager, SqlSessionStore } from '../src/framework-server.ts'

const origin = 'https://example.test'

/** D1's prepared statement surface over node:sqlite, with `all()` as the binding has it. */
function sqliteD1(database = new DatabaseSync(':memory:'), withAll = true): D1DatabaseLike & { readonly sqlite: DatabaseSync } {
	const statement = (query: string, values: unknown[] = []): D1PreparedStatementLike => ({
		bind: (...next: unknown[]) => statement(query, next),
		async first<T>() {
			return (database.prepare(query).get(...(values as never[])) ?? null) as T | null
		},
		async run() {
			const result = database.prepare(query).run(...(values as never[]))
			return { success: true, meta: { changes: Number(result.changes) } }
		},
		...(withAll
			? {
					async all<T>() {
						return { results: database.prepare(query).all(...(values as never[])) as T[] }
					},
				}
			: {}),
	})
	return { sqlite: database, prepare: (query) => statement(query) }
}

function withCookie(sessions: SessionManager<unknown>, id: string): Request {
	return new Request(`${origin}/`, { headers: { origin, cookie: `${sessions.cookieName}=${id}`, 'user-agent': 'Workers test' } })
}

async function signIn(sessions: SessionManager<unknown>, subject: string) {
	return (await sessions.load(new Request(origin, { headers: { origin, 'user-agent': 'Workers test' } }))).create({ user: subject }, { subject })
}

test('D1SessionDriver without userSessions keeps its 1.14 statements and refuses subjects', async () => {
	const db = sqliteD1()
	// A table created before 1.15: without the new columns, every statement still works.
	db.sqlite.exec('CREATE TABLE meeko_sessions (id TEXT PRIMARY KEY NOT NULL, family_id TEXT NOT NULL UNIQUE, csrf_token TEXT NOT NULL, data_json TEXT NOT NULL, created_at INTEGER NOT NULL, expires_at INTEGER NOT NULL)')
	const driver = new D1SessionDriver(db)
	assert.equal(driver.listBySubject, undefined)
	assert.equal(driver.revokeSubject, undefined)
	assert.equal(driver.touch, undefined)
	const sessions = new SessionManager({ store: new SqlSessionStore(driver), production: true, secure: false })
	const handle = await sessions.load(new Request(origin))
	const record = await handle.create({ user: 'ada' })
	const rotated = await handle.rotate()
	assert.equal(rotated.familyId, record.familyId)
	assert.equal(await driver.deleteExpired(rotated.expiresAt), 1)
	await assert.rejects((await sessions.load(new Request(origin, { headers: { origin } }))).create({}, { subject: 'user-1' }), /listSubject and revokeSubject/)
	assert.throws(() => new SessionManager({ store: new SqlSessionStore(driver), idleMs: 60_000 }), /touch/)
})

test('D1 userSessionsMigration upgrades an existing table and its rows stay valid', async () => {
	const db = sqliteD1()
	db.sqlite.exec('CREATE TABLE meeko_sessions (id TEXT PRIMARY KEY NOT NULL, family_id TEXT NOT NULL UNIQUE, csrf_token TEXT NOT NULL, data_json TEXT NOT NULL, created_at INTEGER NOT NULL, expires_at INTEGER NOT NULL)')
	const now = Date.now()
	db.sqlite.prepare('INSERT INTO meeko_sessions VALUES (?, ?, ?, ?, ?, ?)').run('a'.repeat(43), 'old-family', 'csrf', '{"user":"old"}', now, now + 60_000)
	db.sqlite.exec(D1SessionDriver.userSessionsMigration())
	assert.match(D1SessionDriver.schema(), /subject_id TEXT,/)
	assert.match(D1SessionDriver.schema('app_sessions'), /CREATE INDEX IF NOT EXISTS "app_sessions_subject_id" ON "app_sessions" \(subject_id\)/)
	assert.throws(() => D1SessionDriver.userSessionsMigration('x; DROP TABLE y'), /table/)
	const sessions = new SessionManager({ store: new SqlSessionStore(new D1SessionDriver(db, { userSessions: true })), production: true, secure: false })
	const legacy = await sessions.load(withCookie(sessions, 'a'.repeat(43)))
	assert.equal(legacy.current?.data && (legacy.current.data as { user: string }).user, 'old')
	assert.equal(legacy.current?.subject, undefined)
	// The legacy session signs in: it keeps its family and joins the user's index.
	const upgraded = await legacy.create({ user: 'ada' }, { subject: 'user-1' })
	assert.equal(upgraded.familyId, 'old-family')
	assert.equal((await sessions.listSessions('user-1')).length, 1)
	assert.equal((db.sqlite.prepare('SELECT signed_in_at FROM meeko_sessions WHERE id = ?').get(upgraded.id) as { signed_in_at: number }).signed_in_at, upgraded.signedInAt)
})

test('D1 userSessions keeps signed_in_at through rotation, resets it on a new login and falls back to created_at', async (t) => {
	t.mock.timers.enable({ apis: ['Date'], now: 1_800_000_000_000 })
	const db = sqliteD1()
	db.sqlite.exec(D1SessionDriver.schema())
	assert.match(D1SessionDriver.schema(), /signed_in_at INTEGER\n\);/)
	assert.match(D1SessionDriver.userSessionsMigration(), /ALTER TABLE "meeko_sessions" ADD COLUMN signed_in_at INTEGER;/)
	const sessions = new SessionManager({ store: new SqlSessionStore(new D1SessionDriver(db, { userSessions: true })), production: true, secure: false, requires: ['subjects', 'idle'] })
	const signedIn = (id: string) => (db.sqlite.prepare('SELECT signed_in_at FROM meeko_sessions WHERE id = ?').get(id) as { signed_in_at: number | null } | undefined)?.signed_in_at
	const created = await signIn(sessions, 'user-1')
	assert.equal(signedIn(created.id), created.createdAt)
	t.mock.timers.tick(90_000)
	const rotated = await (await sessions.load(withCookie(sessions, created.id))).rotate()
	assert.equal(signedIn(rotated.id), created.createdAt)
	const [info] = await sessions.listSessions('user-1')
	assert.deepEqual([info?.signedInAt, info?.createdAt], [created.createdAt, created.createdAt + 90_000])
	t.mock.timers.tick(1_000)
	const again = await (await sessions.load(withCookie(sessions, rotated.id))).create({ user: 'ada' }, { subject: 'user-1' })
	assert.equal(signedIn(again.id), created.createdAt + 91_000, 'a new login resets it')
	// A row written without it (by a version before 1.15): created_at stands in, and rotation stores it.
	const now = Date.now()
	db.sqlite.prepare('INSERT INTO meeko_sessions (id, family_id, csrf_token, data_json, created_at, expires_at, subject_id, last_seen_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)').run('b'.repeat(43), 'legacy', 'c', '{}', now - 5_000, now + 60_000, 'user-2', now - 5_000)
	assert.equal((await sessions.listSessions('user-2'))[0]?.signedInAt, now - 5_000)
	const legacy = await (await sessions.load(withCookie(sessions, 'b'.repeat(43)))).rotate()
	assert.equal(signedIn(legacy.id), now - 5_000)
})

test('D1 a table with the other userSessions columns only needs the signed_in_at line of the migration', async () => {
	const db = sqliteD1()
	db.sqlite.exec('CREATE TABLE meeko_sessions (id TEXT PRIMARY KEY NOT NULL, family_id TEXT NOT NULL UNIQUE, csrf_token TEXT NOT NULL, data_json TEXT NOT NULL, created_at INTEGER NOT NULL, expires_at INTEGER NOT NULL, subject_id TEXT, last_seen_at INTEGER, idle_ms INTEGER, user_agent TEXT)')
	const driver = new D1SessionDriver(db, { userSessions: true })
	await assert.rejects(driver.read('x'), /signed_in_at/, 'without the column every read fails')
	const line = D1SessionDriver.userSessionsMigration()
		.split('\n')
		.find((statement) => statement.includes('signed_in_at'))!
	db.sqlite.exec(line)
	const sessions = new SessionManager({ store: new SqlSessionStore(driver), production: true, secure: false })
	const record = await signIn(sessions, 'user-1')
	assert.equal((await sessions.listSessions('user-1'))[0]?.signedInAt, record.signedInAt)
})

test('D1 userSessions lists, touches and revokes the sessions of a user atomically', async () => {
	const db = sqliteD1()
	db.sqlite.exec(D1SessionDriver.schema('app_sessions'))
	const driver = new D1SessionDriver(db, { table: 'app_sessions', userSessions: true })
	const sessions = new SessionManager({ store: new SqlSessionStore(driver), production: true, secure: false, idleMs: 30 * 60_000 })
	const laptop = await signIn(sessions, 'user-1')
	const phone = await signIn(sessions, 'user-1')
	const stranger = await signIn(sessions, 'user-2')
	const row = db.sqlite.prepare('SELECT subject_id, last_seen_at, idle_ms, user_agent FROM app_sessions WHERE id = ?').get(laptop.id) as Record<string, unknown>
	assert.deepEqual({ ...row }, { subject_id: 'user-1', last_seen_at: laptop.createdAt, idle_ms: null, user_agent: 'Workers test' })

	assert.equal(await driver.touch!(laptop.id, laptop.createdAt + 5000, Date.now()), true)
	assert.equal(await driver.touch!(laptop.id, laptop.createdAt + 1, Date.now()), true, 'an older activity does not move it back')
	assert.equal((db.sqlite.prepare('SELECT last_seen_at FROM app_sessions WHERE id = ?').get(laptop.id) as { last_seen_at: number }).last_seen_at, laptop.createdAt + 5000)
	assert.equal(await driver.touch!('missing', Date.now(), Date.now()), false)
	assert.equal(await driver.touch!(laptop.id, Date.now(), laptop.expiresAt), false, 'an expired row is not touched')

	const handle = await sessions.load(withCookie(sessions, laptop.id))
	assert.equal((await handle.listSessions()).length, 2)
	assert.equal(await handle.revokeOthers(), 1)
	assert.equal((await sessions.load(withCookie(sessions, phone.id))).current, undefined)
	assert.equal((await sessions.load(withCookie(sessions, stranger.id))).current?.subject, 'user-2')
	assert.deepEqual(await driver.revokeSubject!('user-1', handle.current!.familyId), [])
	assert.deepEqual(await driver.revokeSubject!('user-1', undefined), [laptop.familyId])
	assert.equal((db.sqlite.prepare('SELECT count(*) AS total FROM app_sessions').get() as { total: number }).total, 1)

	// A family that has a subject cannot be taken by another one through replace.
	const grace = await signIn(sessions, 'user-3')
	const stolen = { id: 'c'.repeat(43), familyId: grace.familyId!, csrfToken: 'x', dataJson: '{}', createdAt: Date.now(), expiresAt: Date.now() + 60_000, subjectId: 'user-4' }
	assert.equal(await driver.replace(grace.id, stolen, Date.now()), false)
})

test('D1 deleteExpired prunes idle sessions with their own idle_ms or the application idle timeout', async () => {
	const db = sqliteD1()
	db.sqlite.exec(D1SessionDriver.schema())
	const driver = new D1SessionDriver(db, { userSessions: true })
	const now = Date.now()
	const insert = db.sqlite.prepare('INSERT INTO meeko_sessions (id, family_id, csrf_token, data_json, created_at, expires_at, last_seen_at, idle_ms) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
	insert.run('own-idle', 'f1', 'c', '{}', now - 120_000, now + 600_000, now - 61_000, 60_000)
	insert.run('own-active', 'f2', 'c', '{}', now - 120_000, now + 600_000, now - 1000, 60_000)
	insert.run('default-idle', 'f3', 'c', '{}', now - 120_000, now + 600_000, now - 100_000, null)
	insert.run('never-seen', 'f4', 'c', '{}', now - 100_000, now + 600_000, null, null)
	insert.run('expired', 'f5', 'c', '{}', now - 120_000, now - 1, null, null)
	await assert.rejects(driver.deleteExpired(now, 0), RangeError)
	assert.equal(await driver.deleteExpired(now), 2, 'without an application timeout: the expired row and the one with its own idle_ms')
	assert.equal(await driver.deleteExpired(now, 90_000), 2, 'with it: rows idle for longer, from last_seen_at or created_at')
	const left = (db.sqlite.prepare('SELECT id FROM meeko_sessions').all() as Array<{ id: string }>).map((row) => row.id)
	assert.deepEqual(left, ['own-active'])
})

test('D1 userSessions caps the sessions of a user with one statement that keeps the newest and the login', async () => {
	const db = sqliteD1()
	db.sqlite.exec(D1SessionDriver.schema())
	const driver = new D1SessionDriver(db, { userSessions: true })
	assert.equal(typeof driver.trimSubject, 'function')
	const now = Date.now()
	const insert = db.sqlite.prepare('INSERT INTO meeko_sessions (id, family_id, csrf_token, data_json, created_at, expires_at, subject_id, last_seen_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
	insert.run('s1', 'f1', 'c', '{}', now - 50_000, now + 600_000, 'user-1', now - 1000)
	insert.run('s2', 'f2', 'c', '{}', now - 40_000, now + 600_000, 'user-1', null)
	insert.run('s3', 'f3', 'c', '{}', now - 30_000, now + 600_000, 'user-1', now - 20_000)
	insert.run('s4', 'f4', 'c', '{}', now - 90_000, now + 600_000, 'user-1', now - 80_000)
	insert.run('s5', 'f5', 'c', '{}', now - 90_000, now - 1, 'user-1', now - 2000)
	insert.run('s6', 'f6', 'c', '{}', now - 90_000, now + 600_000, 'user-2', now - 90_000)
	// The kept family is the oldest, yet it stays; the expired row does not count.
	assert.deepEqual((await driver.trimSubject!('user-1', 2, 'f4', now)).sort(), ['f2', 'f3'])
	const left = (db.sqlite.prepare('SELECT family_id FROM meeko_sessions ORDER BY family_id').all() as Array<{ family_id: string }>).map((row) => row.family_id)
	assert.deepEqual(left, ['f1', 'f4', 'f5', 'f6'])
	assert.deepEqual(await driver.trimSubject!('user-1', 2, 'f4', now), [])

	const sessions = new SessionManager({ store: new SqlSessionStore(driver), production: true, secure: false, maxSessionsPerSubject: 2 })
	const records = []
	for (let index = 0; index < 4; index++) records.push(await signIn(sessions, 'user-9'))
	assert.equal((await sessions.listSessions('user-9')).length, 2)
	assert.equal((await sessions.load(withCookie(sessions, records[3]!.id))).current?.subject, 'user-9', 'the login is never evicted')
})

test('D1 userSessions needs statements with all()', async () => {
	const db = sqliteD1(new DatabaseSync(':memory:'), false)
	db.sqlite.exec(D1SessionDriver.schema())
	const driver = new D1SessionDriver(db, { userSessions: true })
	await assert.rejects(driver.listBySubject!('user-1', Date.now()), /all\(\)/)
	await assert.rejects(driver.revokeSubject!('user-1', undefined), /all\(\)/)
})
