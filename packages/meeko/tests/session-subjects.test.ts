import assert from 'node:assert/strict'
import { DatabaseSync } from 'node:sqlite'
import test, { mock } from 'node:test'

import type { SessionRecord, SessionStore, SocketPeer, SqlSessionDriver } from '../src/framework-server.ts'

import { createRequestContext, createSocketHub, defineSocketChannel, MemorySessionStore, RedisSessionStore, SessionManager, SessionRevokedError, SqlSessionStore } from '../src/framework-server.ts'
import { cjsonDecode, FakeRedis, FakeRedisServer } from './helpers/fake-redis.ts'
import { sqliteSessionDriver } from './helpers/sqlite-sessions.ts'

const origin = 'https://example.test'
const userAgent = 'Mozilla/5.0 (X11; Linux x86_64) Firefox/140.0'

function anonymous(path = '/'): Request {
	return new Request(`${origin}${path}`, { headers: { origin, 'user-agent': userAgent } })
}

function withCookie(sessions: SessionManager<unknown>, id: string, path = '/', agent = userAgent): Request {
	return new Request(`${origin}${path}`, { headers: { origin, cookie: `${sessions.cookieName}=${id}`, 'user-agent': agent } })
}

async function signIn(sessions: SessionManager<unknown>, subject: string, agent = userAgent): Promise<SessionRecord<unknown>> {
	const handle = await sessions.load(new Request(origin, { headers: { origin, 'user-agent': agent } }))
	return handle.create({ user: subject }, { subject })
}

function aborted(signal: AbortSignal): Promise<unknown> {
	return new Promise((resolve) => {
		if (signal.aborted) resolve(signal.reason)
		else signal.addEventListener('abort', () => resolve(signal.reason), { once: true })
	})
}

function fakeRedisClient(server = new FakeRedisServer()): FakeRedis {
	const client = new FakeRedis(server, {})
	client.connected = true
	return client
}

/** The stores that support sessions per subject, each with a fresh backend. */
function stores(): Array<[string, () => SessionStore<unknown>]> {
	return [
		['memory', () => new MemorySessionStore()],
		['redis', () => new RedisSessionStore(fakeRedisClient(), { prefix: 'meeko:subjects:' })],
		['sql', () => new SqlSessionStore(sqliteSessionDriver(new DatabaseSync(':memory:')))],
	]
}

for (const [name, makeStore] of stores()) {
	test(`${name}: a subject is stored with the device and survives rotation`, async () => {
		const sessions = new SessionManager({ store: makeStore(), secure: false })
		const handle = await sessions.load(new Request(origin, { headers: { origin, 'user-agent': `  ${'Agent\u007f\t\u0001'.repeat(60)}  ` } }))
		const created = await handle.create({ user: 'ada' }, { subject: 'user-1', ttlMs: 60_000, idleMs: 30_000 })
		assert.equal(created.subject, 'user-1')
		assert.equal(created.lastSeenAt, created.createdAt)
		assert.ok(created.userAgent && created.userAgent.length === 256, 'the label is truncated to 256 characters')
		assert.doesNotMatch(created.userAgent, /[\u0000-\u001f\u007f]/)
		const loaded = await sessions.load(withCookie(sessions, created.id))
		assert.equal(loaded.current?.subject, 'user-1')
		assert.equal(loaded.current?.idleMs, 30_000)
		const rotated = await loaded.rotate()
		assert.equal(rotated.familyId, created.familyId)
		assert.equal(rotated.subject, 'user-1')
		assert.equal(rotated.idleMs, 30_000)
		assert.equal(rotated.ttlMs, 60_000)
		assert.equal(rotated.userAgent, created.userAgent)
		const [info] = await sessions.listSessions('user-1')
		assert.equal((await sessions.listSessions('user-1')).length, 1)
		assert.equal(info?.userAgent, created.userAgent)
		await sessions.close()
	})

	test(`${name}: signedInAt is the sign-in, kept by rotation and revokeOthers and reset by a new login`, async (t) => {
		t.mock.timers.enable({ apis: ['Date'], now: 1_800_000_000_000 })
		const sessions = new SessionManager({ store: makeStore(), secure: false })
		const created = await signIn(sessions, 'user-1')
		assert.equal(created.signedInAt, created.createdAt)
		t.mock.timers.tick(60_000)
		const rotated = await (await sessions.load(withCookie(sessions, created.id))).rotate()
		assert.equal(rotated.createdAt, created.createdAt + 60_000, 'rotation issues a new id')
		assert.equal(rotated.signedInAt, created.signedInAt, 'but keeps the sign-in')
		t.mock.timers.tick(60_000)
		const other = await signIn(sessions, 'user-1', 'Phone')
		assert.equal(await (await sessions.load(withCookie(sessions, rotated.id))).revokeOthers(), 1)
		const [kept] = await sessions.listSessions('user-1')
		assert.equal(kept?.signedInAt, created.signedInAt, 'revokeOthers rotates and keeps it too')
		assert.equal(kept?.createdAt, created.createdAt + 120_000)
		assert.ok(other.signedInAt! > created.signedInAt!)
		// A new login is a new sign-in.
		t.mock.timers.tick(60_000)
		const relogin = await signIn(sessions, 'user-1')
		assert.equal(relogin.signedInAt, created.signedInAt! + 180_000)
		const reread = await sessions.load(withCookie(sessions, relogin.id))
		assert.equal(reread.current?.signedInAt, relogin.signedInAt, 'the store persists it')
		// create() over a session of the same user keeps the family, but signs in again.
		t.mock.timers.tick(1_000)
		const again = await reread.create({ user: 'ada' }, { subject: 'user-1' })
		assert.equal(again.familyId, relogin.familyId)
		assert.equal(again.signedInAt, relogin.signedInAt! + 1_000)
		await sessions.close()
	})

	test(`${name}: a record stored without signedInAt falls back to createdAt, and its first rotation keeps that`, async (t) => {
		t.mock.timers.enable({ apis: ['Date'], now: 1_800_000_000_000 })
		const store = makeStore()
		const sessions = new SessionManager({ store, secure: false })
		const now = Date.now()
		const id = 'L'.repeat(43)
		// As a store wrote it before signedInAt existed.
		await store.set({ id, familyId: 'legacy-family', csrfToken: 'csrf', data: { user: 'ada' }, createdAt: now - 1_000, expiresAt: now + 60_000, subject: 'user-1', lastSeenAt: now - 1_000 })
		const handle = await sessions.load(withCookie(sessions, id))
		assert.equal(handle.current?.signedInAt, undefined)
		const [info] = await sessions.listSessions('user-1')
		assert.equal(info?.signedInAt, now - 1_000)
		t.mock.timers.tick(5_000)
		const rotated = await handle.rotate()
		assert.equal(rotated.signedInAt, now - 1_000)
		assert.equal((await sessions.load(withCookie(sessions, rotated.id))).current?.signedInAt, now - 1_000)
		await sessions.close()
	})

	test(`${name}: listSessions exposes a public id, never the family or the session id`, async () => {
		const sessions = new SessionManager({ store: makeStore(), secure: false })
		const phone = await signIn(sessions, 'user-1', 'Phone')
		const laptop = await signIn(sessions, 'user-1', 'Laptop')
		await signIn(sessions, 'user-2', 'Other')
		const listed = await sessions.listSessions('user-1')
		assert.equal(listed.length, 2)
		for (const info of listed) {
			assert.match(info.id, /^[A-Za-z0-9_-]{22}$/)
			assert.equal(info.current, false)
			assert.equal(Object.keys(info).sort().join(), 'createdAt,current,expiresAt,id,lastSeenAt,signedInAt,userAgent')
		}
		const serialized = JSON.stringify(listed)
		for (const secret of [phone.id, phone.familyId!, phone.csrfToken, laptop.id, laptop.familyId!]) assert.ok(!serialized.includes(secret))
		assert.deepEqual(listed.map((info) => info.userAgent).sort(), ['Laptop', 'Phone'])

		// The public id is stable across rotations, and the handle marks the current session.
		const handle = await sessions.load(withCookie(sessions, phone.id))
		await handle.rotate()
		const fromHandle = await handle.listSessions()
		assert.deepEqual(fromHandle.map((info) => info.id).sort(), listed.map((info) => info.id).sort())
		assert.deepEqual(
			fromHandle.filter((info) => info.current).map((info) => info.userAgent),
			['Phone'],
		)
		await sessions.close()
	})

	test(`${name}: revokeOthers keeps and rotates the current session, revokeAll ends every one`, async () => {
		const sessions = new SessionManager({ store: makeStore(), secure: false })
		const current = await signIn(sessions, 'user-1', 'Laptop')
		const phone = await signIn(sessions, 'user-1', 'Phone')
		const tablet = await signIn(sessions, 'user-1', 'Tablet')
		const stranger = await signIn(sessions, 'user-2')
		const phoneRequest = createRequestContext(withCookie(sessions, phone.id), {}, await sessions.load(withCookie(sessions, phone.id)))

		const handle = await sessions.load(withCookie(sessions, current.id))
		const context = createRequestContext(withCookie(sessions, current.id), {}, handle)
		assert.equal(await handle.revokeOthers(), 2)
		assert.ok((await aborted(phoneRequest.signal)) instanceof SessionRevokedError, 'requests in flight on other devices are aborted')
		assert.equal(context.signal.aborted, false, 'the calling request keeps running')
		assert.equal((await sessions.load(withCookie(sessions, phone.id))).current, undefined)
		assert.equal((await sessions.load(withCookie(sessions, tablet.id))).current, undefined)
		// The current session survives with a new ID: a stolen copy of its old cookie is useless.
		assert.notEqual(handle.current?.id, current.id)
		assert.equal(handle.current?.familyId, current.familyId)
		assert.notEqual(handle.current?.csrfToken, current.csrfToken)
		assert.match(handle.cookieHeader ?? '', new RegExp(`=${handle.current!.id};`))
		assert.equal((await sessions.load(withCookie(sessions, current.id))).current, undefined)
		assert.equal((await sessions.load(withCookie(sessions, handle.current!.id))).current?.subject, 'user-1')
		assert.equal((await sessions.listSessions('user-1')).length, 1)
		assert.equal((await sessions.listSessions('user-2')).length, 1)

		const again = await signIn(sessions, 'user-1', 'Phone')
		const all = await sessions.load(withCookie(sessions, handle.current!.id))
		const allContext = createRequestContext(withCookie(sessions, handle.current!.id), {}, all)
		assert.equal(await all.revokeAll(), 2)
		assert.equal(all.current, undefined)
		assert.match(all.cookieHeader ?? '', /Max-Age=0/)
		assert.equal(allContext.signal.aborted, false, 'revokeAll does not abort its own request')
		assert.equal((await sessions.load(withCookie(sessions, again.id))).current, undefined)
		assert.deepEqual(await sessions.listSessions('user-1'), [])
		assert.equal((await sessions.load(withCookie(sessions, stranger.id))).current?.subject, 'user-2')
		await sessions.close()
	})

	test(`${name}: revokeSession only revokes a session of the same user`, async () => {
		const sessions = new SessionManager({ store: makeStore(), secure: false })
		const mine = await signIn(sessions, 'user-1', 'Laptop')
		const myPhone = await signIn(sessions, 'user-1', 'Phone')
		const theirs = await signIn(sessions, 'user-2', 'Theirs')
		const [theirInfo] = await sessions.listSessions('user-2')
		const handle = await sessions.load(withCookie(sessions, mine.id))
		assert.equal(await handle.revokeSession(theirInfo!.id), false, "another user's session is not found")
		assert.equal(await sessions.revokeSession('user-1', theirInfo!.id), false)
		assert.equal((await sessions.load(withCookie(sessions, theirs.id))).current?.subject, 'user-2')
		for (const malformed of ['', 'x', 'a'.repeat(23), '../../etc', 'a'.repeat(21) + '!']) assert.equal(await handle.revokeSession(malformed), false)

		const phoneInfo = (await handle.listSessions()).find((info) => !info.current)!
		const phoneContext = createRequestContext(withCookie(sessions, myPhone.id), {}, await sessions.load(withCookie(sessions, myPhone.id)))
		assert.equal(await handle.revokeSession(phoneInfo.id), true)
		assert.ok((await aborted(phoneContext.signal)) instanceof SessionRevokedError)
		assert.equal(await handle.revokeSession(phoneInfo.id), false, 'already revoked')
		assert.equal(handle.cookieHeader, undefined, "revoking another device leaves this request's cookie alone")

		const currentInfo = (await handle.listSessions()).find((info) => info.current)!
		assert.equal(await handle.revokeSession(currentInfo.id), true)
		assert.equal(handle.current, undefined)
		assert.match(handle.cookieHeader ?? '', /Max-Age=0/)
		await sessions.close()
	})

	test(`${name}: a login as another user starts a new family and logs the previous user out`, async () => {
		const sessions = new SessionManager({ store: makeStore(), secure: false })
		// An anonymous session (a cart) keeps its family when its visitor signs in.
		const visitor = await sessions.load(anonymous())
		const cart = await visitor.create({ user: 'guest' })
		const signedIn = await visitor.create({ user: 'ada' }, { subject: 'user-1' })
		assert.equal(signedIn.familyId, cart.familyId)
		assert.equal((await sessions.listSessions('user-1')).length, 1)

		const otherTab = createRequestContext(withCookie(sessions, signedIn.id), {}, await sessions.load(withCookie(sessions, signedIn.id)))
		const switched = await visitor.create({ user: 'grace' }, { subject: 'user-2' })
		assert.notEqual(switched.familyId, signedIn.familyId)
		assert.ok((await aborted(otherTab.signal)) instanceof SessionRevokedError)
		assert.equal(visitor.signal.aborted, false)
		assert.deepEqual(await sessions.listSessions('user-1'), [])
		assert.equal((await sessions.listSessions('user-2')).length, 1)
		// Dropping the subject also starts a new family.
		const plain = await visitor.create({ user: 'anonymous again' })
		assert.notEqual(plain.familyId, switched.familyId)
		assert.equal(plain.subject, undefined)
		assert.deepEqual(await sessions.listSessions('user-2'), [])
		await sessions.close()
	})

	test(`${name}: revokeSubject racing logins and rotations never leaves an unrevoked, unlisted session`, async () => {
		const sessions = new SessionManager({ store: makeStore(), secure: false })
		const existing = await Promise.all(Array.from({ length: 4 }, () => signIn(sessions, 'user-1')))
		const rotators = await Promise.all(existing.map((record) => sessions.load(withCookie(sessions, record.id))))
		const logins = Array.from({ length: 4 }, () => signIn(sessions, 'user-1'))
		const rotations = rotators.map((handle) => handle.rotate())
		const revoked = sessions.revokeSubject('user-1')
		const results = await Promise.allSettled([...logins, ...rotations])
		const count = await revoked
		for (const result of results) {
			if (result.status === 'rejected') assert.match(String(result.reason), /expired or been revoked/)
		}
		// Every session that is still active is listed, and every family is either revoked or listed.
		const listed = await sessions.listSessions('user-1')
		const created = results.filter((result) => result.status === 'fulfilled').map((result) => (result as PromiseFulfilledResult<SessionRecord<unknown>>).value)
		let active = 0
		for (const record of created) if ((await sessions.load(withCookie(sessions, record.id))).current) active++
		assert.equal(listed.length, active)
		assert.equal(count + listed.length, 8, 'eight families: each one revoked or still listed, none lost')
		await sessions.close()
	})
}

test('revokeSubject keeps one family with except and validates its input', async () => {
	const sessions = new SessionManager({ store: new MemorySessionStore(), secure: false })
	const keep = await signIn(sessions, 'user-1')
	await signIn(sessions, 'user-1')
	assert.equal(await sessions.revokeSubject('user-1', { except: keep.familyId! }), 1)
	assert.equal((await sessions.load(withCookie(sessions, keep.id))).current?.id, keep.id, 'except keeps the session without rotating it')
	assert.equal(await sessions.revokeSubject('nobody'), 0)
	await assert.rejects(sessions.revokeSubject('user-1', { except: '' }), TypeError)
	for (const subject of ['', 'a'.repeat(257), 'line\nbreak', 'nul\u0000', 42]) {
		await assert.rejects(sessions.revokeSubject(subject as string), TypeError)
		await assert.rejects(sessions.listSessions(subject as string), TypeError)
	}
})

test('an invalid subject is refused without touching the store, and the message does not echo it', async () => {
	let writes = 0
	class CountingStore extends MemorySessionStore {
		override async set(record: SessionRecord<unknown>): Promise<void> {
			writes++
			return super.set(record)
		}
	}
	const sessions = new SessionManager({ store: new CountingStore(), secure: false })
	const handle = await sessions.load(anonymous())
	for (const subject of ['', 'x'.repeat(257), 'secret@example.com\r\n', 7, null]) {
		await assert.rejects(handle.create({}, { subject: subject as string }), (error: unknown) => error instanceof TypeError && !(error as Error).message.includes('secret@example.com'))
	}
	assert.equal(writes, 0)
	assert.equal(handle.cookieHeader, undefined)
	await handle.create({}, { subject: 'x'.repeat(256) })
	assert.equal(writes, 1)
})

test('the subject methods of the handle need a session created with a subject', async () => {
	const sessions = new SessionManager({ store: new MemorySessionStore(), secure: false })
	const none = await sessions.load(anonymous())
	for (const call of [() => none.listSessions(), () => none.revokeOthers(), () => none.revokeAll(), () => none.revokeSession('a'.repeat(22))]) await assert.rejects(call(), /needs a current session/)
	const plain = await sessions.load(anonymous())
	await plain.create({ user: 'ada' })
	for (const call of [() => plain.listSessions(), () => plain.revokeOthers(), () => plain.revokeAll(), () => plain.revokeSession('a'.repeat(22))]) await assert.rejects(call(), /needs a session created with a subject/)
	assert.ok(plain.current, 'the failed calls leave the session alone')
})

test('Redis keeps signedInAt in the raw record through touch and rotation', async (t) => {
	t.mock.timers.enable({ apis: ['Date'], now: 1_800_000_000_000 })
	const server = new FakeRedisServer()
	const sessions = new SessionManager({ store: new RedisSessionStore(fakeRedisClient(server), { prefix: 'meeko:signed:' }), secure: false })
	const created = await signIn(sessions, 'user-1')
	const signedIn = (id: string) => (JSON.parse(server.read(`meeko:signed:${id}`) ?? '{}') as { signedInAt?: number; lastSeenAt?: number }).signedInAt
	assert.equal(signedIn(created.id), created.signedInAt)
	t.mock.timers.tick(61_000)
	// The read records activity: the record is re-encoded on the server, never by Lua.
	const handle = await sessions.load(withCookie(sessions, created.id))
	assert.equal(handle.current?.lastSeenAt, created.createdAt + 61_000)
	assert.equal(signedIn(created.id), created.signedInAt)
	const rotated = await handle.rotate()
	assert.equal(signedIn(rotated.id), created.signedInAt)
	await sessions.close()
})

test('requires checks the capabilities of the store at startup and names what is missing', async () => {
	const { listSubject: _list, revokeSubject: _revoke, trimSubject: _trim, touch: _touch, ...bare } = new MemorySessionStore()
	const inner = new MemorySessionStore()
	// A store from before 1.15: everything but the subject methods and touch.
	const legacy: SessionStore<unknown> = { ...bare, persistent: true, get: (id) => inner.get(id), set: (record) => inner.set(record), delete: (id) => inner.delete(id), replace: (previousId, record) => inner.replace(previousId, record), revokeFamily: (familyId) => inner.revokeFamily(familyId) }
	for (const production of [true, false]) {
		assert.throws(
			() => new SessionManager({ store: legacy, production, requires: ['subjects'] }),
			(error: Error) => /lacks listSubject and revokeSubject/.test(error.message) && /RedisSessionStore/.test(error.message) && /declares requires: \['subjects'\]/.test(error.message),
		)
		assert.throws(() => new SessionManager({ store: legacy, production, requires: ['idle'] }), /idle timeout needs a SessionStore with touch, and this one lacks touch: use MemorySessionStore/)
		// Without requires the manager starts, and the first use fails as loudly, with a hint at requires.
		const sessions = new SessionManager({ store: legacy, production, secure: false, requires: [] })
		await assert.rejects((await sessions.load(anonymous())).create({}, { subject: 'user-1' }), /Declare requires: \['subjects'\] in SessionManager/)
		await assert.rejects((await sessions.load(anonymous())).create({}, { idleMs: 60_000 }), /Declare requires: \['idle'\] in SessionManager/)
	}
	// Only the missing method is named.
	assert.throws(() => new SessionManager({ store: { ...legacy, listSubject: async () => [] }, requires: ['subjects'] }), /this one lacks revokeSubject: use/)
	// A typo or a value that is not a list fails at startup too.
	assert.throws(() => new SessionManager({ store: new MemorySessionStore(), requires: ['subject' as never] }), /Unknown session capability in requires: "subject"/)
	assert.throws(() => new SessionManager({ store: new MemorySessionStore(), requires: 'subjects' as never }), TypeError)
	// SqlSessionStore exposes the methods only when its driver implements them.
	const db = new DatabaseSync(':memory:')
	const { listBySubject: _l, revokeSubject: _r, trimSubject: _t, touch: _x, ...plain } = sqliteSessionDriver(db)
	assert.throws(() => new SessionManager({ store: new SqlSessionStore(plain as SqlSessionDriver), production: true, requires: ['subjects', 'idle'] }), /listBySubject and revokeSubject/)
	assert.throws(() => new SessionManager({ store: new SqlSessionStore({ ...plain, listBySubject: async () => [], revokeSubject: async () => [] } as SqlSessionDriver), production: true, requires: ['subjects', 'idle'] }), /lacks touch/)
	for (const [, makeStore] of stores()) {
		const store = makeStore()
		const sessions = new SessionManager({ store, secure: false, requires: ['subjects', 'idle'] })
		assert.equal((await signIn(sessions, 'user-1')).subject, 'user-1')
		await sessions.close()
	}
})

test('a store without subject support fails loudly on every subject feature and keeps working otherwise', async () => {
	const inner = new MemorySessionStore()
	let writes = 0
	// A third-party store from before 1.15: everything but the subject methods.
	const legacy: SessionStore<unknown> = {
		persistent: true,
		get: (id) => inner.get(id),
		set: async (record) => {
			writes++
			await inner.set(record)
		},
		delete: (id) => inner.delete(id),
		replace: (previousId, record) => inner.replace(previousId, record),
		revokeFamily: (familyId) => inner.revokeFamily(familyId),
	}
	for (const production of [true, false]) {
		const sessions = new SessionManager({ store: legacy, production, secure: false })
		const handle = await sessions.load(anonymous())
		await assert.rejects(handle.create({ user: 'ada' }, { subject: 'user-1' }), /listSubject and revokeSubject/)
		assert.equal(writes, 0, 'nothing is written without the index')
		assert.equal(handle.cookieHeader, undefined)
		await assert.rejects(sessions.revokeSubject('user-1'), /listSubject and revokeSubject/)
		await assert.rejects(sessions.listSessions('user-1'), /listSubject and revokeSubject/)
		await assert.rejects(sessions.revokeSession('user-1', 'a'.repeat(22)), /listSubject and revokeSubject/)
		const record = await handle.create({ user: 'ada' })
		assert.equal((await sessions.load(withCookie(sessions, record.id))).current?.id, record.id)
		writes = 0
	}
	// A legacy SQL driver: SqlSessionStore exposes no subject methods, so the manager refuses them.
	const db = new DatabaseSync(':memory:')
	const { listBySubject: _list, revokeSubject: _revoke, trimSubject: _trim, touch: _touch, ...driver } = sqliteSessionDriver(db)
	const sql = new SqlSessionStore(driver as SqlSessionDriver)
	assert.equal(sql.listSubject, undefined)
	assert.equal(sql.touch, undefined)
	const manager = new SessionManager({ store: sql, production: true, secure: false })
	await assert.rejects((await manager.load(anonymous())).create({}, { subject: 'user-1' }), /listSubject and revokeSubject/)
	assert.throws(() => new SqlSessionStore({ ...driver, listBySubject: async () => [] } as SqlSessionDriver), /both listBySubject and revokeSubject/)
})

test('revocations of a subject reach another manager sharing the store, and close its sockets with 1008', async () => {
	const store = new MemorySessionStore()
	const instanceA = new SessionManager({ store, secure: false })
	const instanceB = new SessionManager({ store, secure: false })
	const laptop = await signIn(instanceA, 'user-1')
	const phone = await signIn(instanceA, 'user-1')
	const onB = createRequestContext(withCookie(instanceB, phone.id), {}, await instanceB.load(withCookie(instanceB, phone.id)))
	const channel = defineSocketChannel({ clientToServer: {}, serverToClient: {}, auth: 'required' })
	const hub = createSocketHub({ channels: { chat: channel }, sessions: instanceB, services: {} })
	const closed: Array<[number | undefined, string | undefined]> = []
	const peer: SocketPeer = {
		send() {},
		close(code, reason) {
			closed.push([code, reason])
		},
	}
	await hub.accept('chat', withCookie(instanceB, phone.id, '/_meeko/socket/chat'), peer)
	const laptopSocket: Array<number | undefined> = []
	await hub.accept('chat', withCookie(instanceB, laptop.id, '/_meeko/socket/chat'), {
		send() {},
		close(code) {
			laptopSocket.push(code)
		},
	})

	const handle = await instanceA.load(withCookie(instanceA, laptop.id))
	assert.equal(await handle.revokeOthers(), 1)
	assert.ok((await aborted(onB.signal)) instanceof SessionRevokedError)
	assert.deepEqual(closed, [[1008, 'Session revoked']])
	assert.deepEqual(laptopSocket, [], 'the kept family stays connected')
	await instanceA.close()
	await instanceB.close()
})

test('Redis keeps the subject index in the session scripts, expires it with the longest session and drops stale members', async () => {
	const server = new FakeRedisServer()
	const client = fakeRedisClient(server)
	const subscriber = fakeRedisClient(server)
	const prefix = 'meeko:index:'
	const sessions = new SessionManager({ store: new RedisSessionStore(client, { prefix, subscriber }), secure: false })
	const short = await (await sessions.load(anonymous())).create({}, { subject: 'ada@example.com', ttlMs: 60_000 })
	const long = await (await sessions.load(anonymous())).create({}, { subject: 'ada@example.com', ttlMs: 3_600_000 })
	const indexes = [...server.sets.keys()]
	assert.equal(indexes.length, 1)
	assert.match(indexes[0]!, /^meeko:index:subject:[A-Za-z0-9_-]{43}$/, 'the key holds a digest, not the user id')
	assert.ok(!indexes[0]!.includes('ada'))
	assert.deepEqual([...server.sets.get(indexes[0]!)!.members].sort(), [short.familyId, long.familyId].sort())
	assert.ok(Math.abs(server.pttl(indexes[0]!) - 3_600_000) < 1000, 'the index lives as long as the longest session')
	// A shorter login does not shorten the index.
	await (await sessions.load(anonymous())).create({}, { subject: 'ada@example.com', ttlMs: 1000 })
	assert.ok(server.pttl(indexes[0]!) > 3_500_000)

	// A family that ended outside revokeSubject (a logout) is dropped from the index lazily.
	await (await sessions.load(withCookie(sessions, short.id))).revoke()
	assert.equal(server.sets.get(indexes[0]!)!.members.has(short.familyId!), true)
	assert.equal((await sessions.listSessions('ada@example.com')).length, 2)
	assert.equal(server.sets.get(indexes[0]!)!.members.has(short.familyId!), false)

	// revokeSubject publishes each family on the revocation channel, as revokeFamily does.
	const published: string[] = []
	await subscriber.subscribe(`${prefix}revoked`, (message) => published.push(message))
	assert.equal(await sessions.revokeSubject('ada@example.com', { except: long.familyId! }), 1)
	assert.equal(published.length, 1)
	assert.notEqual(published[0], long.familyId)
	assert.ok(server.scripts.includes('meeko:session:revoke-subject'))
	assert.equal((await sessions.listSessions('ada@example.com')).length, 1)
	await sessions.close()
})

test('Redis touch is a compare-and-set that never re-encodes the record in Lua', async () => {
	const server = new FakeRedisServer()
	const store = new RedisSessionStore<{ values: number[]; precise: number }>(fakeRedisClient(server), { prefix: 'meeko:touch:' })
	const sessions = new SessionManager({ store, secure: false })
	const record = await (await sessions.load(anonymous())).create({ values: [], precise: 0.1 + 0.2 }, { subject: 'user-1' })
	const key = `meeko:touch:${record.id}`
	assert.equal(await store.touch(record.id, record.createdAt + 5000), true)
	const stored = JSON.parse(server.read(key)!) as SessionRecord<{ values: number[]; precise: number }>
	assert.equal(stored.lastSeenAt, record.createdAt + 5000)
	assert.deepEqual(stored.data, { values: [], precise: 0.1 + 0.2 })
	// lastSeenAt never goes back.
	assert.equal(await store.touch(record.id, record.createdAt + 1), true)
	assert.equal((JSON.parse(server.read(key)!) as SessionRecord<unknown>).lastSeenAt, record.createdAt + 5000)
	// Another request touching between the read and the script counts as activity, not as a lost
	// session, and its write is kept.
	const client = fakeRedisClient(server)
	const touchedMeanwhile = server.read(key)!.replace('"lastSeenAt":', '"lastSeenAt" :')
	const racing = new RedisSessionStore(
		{
			get: async (name) => {
				const value = await client.get(name)
				server.write(key, touchedMeanwhile, 60_000)
				return value
			},
			set: (name, value, options) => client.set(name, value, options),
			del: (name) => client.del(name),
			eval: (script, options) => client.eval(script, options),
		},
		{ prefix: 'meeko:touch:' },
	)
	assert.equal(await racing.touch(record.id, Date.now()), true)
	assert.equal(server.read(key), touchedMeanwhile)
	await (await sessions.load(withCookie(sessions, record.id))).revoke()
	assert.equal(await store.touch(record.id, Date.now()), false, 'a revoked session cannot be touched back to life')
})

test('SQL drivers persist the subject columns and revoke a subject in one statement', async () => {
	const db = new DatabaseSync(':memory:')
	const sessions = new SessionManager({ store: new SqlSessionStore(sqliteSessionDriver(db)), production: true, secure: false })
	const record = await signIn(sessions, 'user-1', 'Laptop')
	const row = db.prepare('SELECT subject_id, last_seen_at, idle_ms, user_agent FROM sessions WHERE id = ?').get(record.id) as Record<string, unknown>
	assert.deepEqual({ ...row }, { subject_id: 'user-1', last_seen_at: record.createdAt, idle_ms: null, user_agent: 'Laptop' })
	// Rows written before 1.15 (NULL columns) stay valid sessions without a subject.
	db.prepare('INSERT INTO sessions (id, family_id, csrf_token, data_json, created_at, expires_at) VALUES (?, ?, ?, ?, ?, ?)').run('b'.repeat(43), 'legacy-family', 'csrf', '{"user":"old"}', Date.now(), Date.now() + 60_000)
	const legacy = await sessions.load(withCookie(sessions, 'b'.repeat(43)))
	assert.equal(legacy.current?.subject, undefined)
	assert.equal(legacy.current?.lastSeenAt, undefined)
	await signIn(sessions, 'user-1', 'Phone')
	assert.equal(await sessions.revokeSubject('user-1'), 2)
	assert.equal((db.prepare('SELECT count(*) AS total FROM sessions').get() as { total: number }).total, 1, 'only the legacy row is left')
})

/** Runs `run` with a fake `Date`, so the activity of each session can be ordered. */
async function withClock(run: () => Promise<void>): Promise<void> {
	mock.timers.enable({ apis: ['Date'], now: Date.UTC(2026, 0, 1) })
	try {
		await run()
	} finally {
		mock.timers.reset()
	}
}

/** The same stores, plus Memory without trimSubject: the manager then caps with listSubject and revokeFamily. */
function cappedStores(): Array<[string, () => SessionStore<unknown>]> {
	return [...stores(), ['memory without trimSubject', () => Object.assign(new MemorySessionStore(), { trimSubject: undefined })]]
}

for (const [name, makeStore] of cappedStores()) {
	test(`${name}: a login over maxSessionsPerSubject revokes the least recently active sessions and aborts them`, () =>
		withClock(async () => {
			const sessions = new SessionManager({ store: makeStore(), secure: false, maxSessionsPerSubject: 3 })
			assert.equal(sessions.maxSessionsPerSubject, 3)
			const first = await signIn(sessions, 'user-1', 'First')
			mock.timers.tick(1000)
			const second = await signIn(sessions, 'user-1', 'Second')
			// Loaded within the throttling interval: no activity is recorded for the second session.
			const inFlight = createRequestContext(withCookie(sessions, second.id), {}, await sessions.load(withCookie(sessions, second.id)))
			mock.timers.tick(1000)
			const third = await signIn(sessions, 'user-1', 'Third')
			const other = await signIn(sessions, 'user-2', 'Other')
			// Activity on the first one makes the second the least recently active.
			mock.timers.tick(2 * 60_000)
			assert.ok((await sessions.load(withCookie(sessions, first.id))).current)
			const fourth = await signIn(sessions, 'user-1', 'Fourth')
			assert.ok((await aborted(inFlight.signal)) instanceof SessionRevokedError, 'the evicted session follows the path of revoke()')
			assert.equal((await sessions.load(withCookie(sessions, second.id))).current, undefined)
			for (const kept of [first, third, fourth]) assert.equal((await sessions.load(withCookie(sessions, kept.id))).current?.id, kept.id)
			assert.deepEqual((await sessions.listSessions('user-1')).map((info) => info.userAgent).sort(), ['First', 'Fourth', 'Third'])
			assert.equal((await sessions.listSessions('user-2')).length, 1, 'another user is not affected')
			assert.ok((await sessions.load(withCookie(sessions, other.id))).current)
			// A rotation keeps the family and never trims.
			await (await sessions.load(withCookie(sessions, third.id))).rotate()
			assert.equal((await sessions.listSessions('user-1')).length, 3)
			await sessions.close()
		}))
}

test('maxSessionsPerSubject is 50 by default, is validated, and bounds listSessions', async () => {
	const store = new MemorySessionStore()
	assert.equal(new SessionManager({ store, secure: false }).maxSessionsPerSubject, 50)
	for (const maxSessionsPerSubject of [0, -1, 1.5, Number.NaN, Number.POSITIVE_INFINITY]) assert.throws(() => new SessionManager({ store, secure: false, maxSessionsPerSubject }), RangeError)
	// Sessions created under a higher cap: a manager with a lower one lists only the most recent ones.
	const generous = new SessionManager({ store, secure: false, maxSessionsPerSubject: 10 })
	await withClock(async () => {
		for (let index = 0; index < 5; index++) {
			await signIn(generous, 'user-1', `Device ${index}`)
			mock.timers.tick(1000)
		}
		const strict = new SessionManager({ store, secure: false, maxSessionsPerSubject: 2 })
		assert.deepEqual(
			(await strict.listSessions('user-1')).map((info) => info.userAgent),
			['Device 4', 'Device 3'],
		)
	})
	// trimSubject without the subject methods is a configuration error.
	const { listBySubject: _list, revokeSubject: _revoke, ...withoutSubjects } = sqliteSessionDriver(new DatabaseSync(':memory:'))
	assert.throws(() => new SqlSessionStore(withoutSubjects as SqlSessionDriver), /trimSubject/)
})

test('a subject or session data that a store could not read back is refused before the store is touched', async () => {
	let writes = 0
	class CountingStore extends MemorySessionStore {
		override async set(record: SessionRecord<unknown>): Promise<void> {
			writes++
			return super.set(record)
		}
	}
	const sessions = new SessionManager({ store: new CountingStore(), secure: false })
	const handle = await sessions.load(anonymous())
	for (const subject of ['\ud800', 'a\udc00b', 'user-\ud83d']) {
		await assert.rejects(handle.create({}, { subject }), (error: unknown) => error instanceof TypeError && /unpaired surrogates/.test((error as Error).message))
		await assert.rejects(sessions.revokeSubject(subject), TypeError)
		await assert.rejects(sessions.listSessions(subject), TypeError)
	}
	let deep: unknown = 'leaf'
	for (let level = 0; level < 513; level++) deep = [deep]
	for (const data of [{ name: '\ud800' }, { ['\udfff']: 1 }, [['ok', '\ud83d']], { deep }]) {
		await assert.rejects(handle.create(data), (error: unknown) => error instanceof TypeError && /unpaired surrogate|nested more than 512/.test((error as Error).message))
	}
	assert.equal(writes, 0)
	assert.equal(handle.cookieHeader, undefined)
	// Surrogate pairs are well-formed Unicode and are accepted.
	const record = await handle.create({ name: 'Ada 😀', ['😀']: true }, { subject: 'user-😀' })
	assert.equal(record.subject, 'user-😀')
	assert.equal(writes, 1)
	// A rotation checks the data too, before the store is touched.
	;(record.data as { name: string }).name = '\udead'
	await assert.rejects(handle.rotate(), TypeError)
	assert.equal(handle.current?.id, record.id, 'the failed rotation leaves the session alone')
})

test('the Redis double decodes like lua-cjson: unpaired surrogate escapes and more than 1000 levels fail', () => {
	assert.deepEqual(cjsonDecode('{"a":"\\ud83d\\ude00","b":"\\\\ud800"}'), { a: '😀', b: '\\ud800' })
	assert.throws(() => cjsonDecode(JSON.stringify({ a: '\ud800' })), /unicode escape/)
	assert.throws(() => cjsonDecode(JSON.stringify({ a: '\udc00x' })), /unicode escape/)
	assert.throws(() => cjsonDecode(JSON.stringify({ a: '\ud800\ud800' })), /unicode escape/)
	assert.deepEqual(cjsonDecode(`${'['.repeat(1000)}${']'.repeat(1000)}`), JSON.parse(`${'['.repeat(1000)}${']'.repeat(1000)}`))
	assert.throws(() => cjsonDecode(`${'['.repeat(1001)}${']'.repeat(1001)}`), /too many nested/)
})

/** Rewrites the stored record of `id` so that Lua's cjson cannot decode it, as a record from before the check could be. */
function corrupt(server: FakeRedisServer, prefix: string, id: string, kind: 'surrogate' | 'depth'): void {
	const key = `${prefix}${id}`
	const raw = server.read(key)!
	const injected = kind === 'surrogate' ? '"name":"\\ud800",' : `"deep":${'['.repeat(1001)}${']'.repeat(1001)},`
	server.write(key, raw.replace('"data":{', `"data":{${injected}`), 3_600_000)
	assert.throws(() => cjsonDecode(server.read(key)!))
	assert.doesNotThrow(() => JSON.parse(server.read(key)!))
}

for (const kind of ['surrogate', 'depth'] as const) {
	test(`Redis revokeSubject fails closed on a record Lua cannot decode (${kind}): it is listed, revoked and published`, async () => {
		const server = new FakeRedisServer()
		const subscriber = fakeRedisClient(server)
		const prefix = 'meeko:closed:'
		const sessions = new SessionManager({ store: new RedisSessionStore(fakeRedisClient(server), { prefix, subscriber }), secure: false })
		const good = await signIn(sessions, 'user-1')
		const bad = await signIn(sessions, 'user-1')
		corrupt(server, prefix, bad.id, kind)
		// The listing returns it for the server to decode instead of dropping it from the index.
		assert.equal((await sessions.listSessions('user-1')).length, 2)
		const index = [...server.sets.keys()][0]!
		assert.ok(server.sets.get(index)!.members.has(bad.familyId!))
		const published: string[] = []
		await subscriber.subscribe(`${prefix}revoked`, (message) => published.push(message))
		assert.equal(await sessions.revokeSubject('user-1'), 2)
		assert.deepEqual(published.sort(), [good.familyId!, bad.familyId!].sort())
		assert.equal(server.read(`${prefix}${bad.id}`), null)
		assert.equal(server.read(`${prefix}family:${bad.familyId}`), null)
		assert.equal((await sessions.load(withCookie(sessions, bad.id))).current, undefined)
		await sessions.close()
	})
}

test('Redis trimSubject evicts a record Lua cannot decode first, failing closed', async () => {
	const server = new FakeRedisServer()
	const prefix = 'meeko:trim:'
	const sessions = new SessionManager({ store: new RedisSessionStore(fakeRedisClient(server), { prefix }), secure: false, maxSessionsPerSubject: 2 })
	await withClock(async () => {
		const oldest = await signIn(sessions, 'user-1')
		mock.timers.tick(1000)
		const bad = await signIn(sessions, 'user-1')
		corrupt(server, prefix, bad.id, 'surrogate')
		mock.timers.tick(1000)
		const newest = await signIn(sessions, 'user-1')
		assert.ok(server.scripts.includes('meeko:session:trim-subject'))
		assert.equal(server.read(`${prefix}${bad.id}`), null, 'the unreadable record goes first')
		assert.ok((await sessions.load(withCookie(sessions, oldest.id))).current)
		assert.ok((await sessions.load(withCookie(sessions, newest.id))).current)
	})
	await sessions.close()
})
