import assert from 'node:assert/strict'
import { DatabaseSync } from 'node:sqlite'
import test, { mock } from 'node:test'

import type { AppManifest, Schema, ServerPlatform, SessionStore, SocketPeer } from '../src/framework-server.ts'

import { createRequestContext, createServerApp, createSocketHub, defineApiRoute, defineSocketChannel, MemorySessionStore, RedisSessionStore, SessionManager, SessionRevokedError, SqlSessionStore } from '../src/framework-server.ts'
import { createSessionDefaults, sessionPolicy } from '../src/server/runtime/zero-config.ts'
import { FakeRedis, FakeRedisServer } from './helpers/fake-redis.ts'
import { sqliteSessionDriver } from './helpers/sqlite-sessions.ts'

const origin = 'https://example.test'
const minute = 60_000

function withCookie(sessions: SessionManager<unknown>, id: string): Request {
	return new Request(`${origin}/`, { headers: { origin, cookie: `${sessions.cookieName}=${id}` } })
}

function fakeRedisClient(server = new FakeRedisServer()): FakeRedis {
	const client = new FakeRedis(server, {})
	client.connected = true
	return client
}

/** Counts the store's touch calls. */
function counted<T extends SessionStore<unknown>>(store: T): T & { touches: number } {
	const touch = store.touch!.bind(store)
	return Object.assign(store, {
		touches: 0,
		touch(this: { touches: number }, id: string, lastSeenAt: number, idleMs?: number) {
			this.touches++
			return touch(id, lastSeenAt, idleMs)
		},
	})
}

function withClock(run: () => Promise<void>): () => Promise<void> {
	return async () => {
		mock.timers.enable({ apis: ['Date'], now: Date.UTC(2026, 0, 1) })
		try {
			await run()
		} finally {
			mock.timers.reset()
		}
	}
}

const backends: Array<[string, () => SessionStore<unknown>]> = [
	['memory', () => new MemorySessionStore()],
	['redis', () => new RedisSessionStore(fakeRedisClient(), { prefix: 'meeko:idle:' })],
	['sql', () => new SqlSessionStore(sqliteSessionDriver(new DatabaseSync(':memory:')))],
]

for (const [name, makeStore] of backends) {
	test(
		`${name}: an idle session expires, its family is revoked and activity keeps it alive`,
		withClock(async () => {
			const store = counted(makeStore())
			const sessions = new SessionManager({ store, secure: false, idleMs: 30 * minute, ttlMs: 24 * 60 * minute })
			const record = await (await sessions.load(new Request(origin))).create({ user: 'ada' })
			assert.equal(record.lastSeenAt, record.createdAt)
			assert.equal(record.idleMs, undefined, "the manager's idle timeout is not copied into the record")

			// Reads inside the throttling interval (min(idle / 10, 1 min) = 1 min) write nothing.
			mock.timers.tick(30_000)
			assert.ok((await sessions.load(withCookie(sessions, record.id))).current)
			assert.equal(store.touches, 0)
			// Activity every 20 minutes keeps it alive well past 30 minutes.
			for (let step = 0; step < 4; step++) {
				mock.timers.tick(20 * minute)
				const handle = await sessions.load(withCookie(sessions, record.id))
				assert.equal(handle.current?.lastSeenAt, Date.now(), `step ${step}`)
			}
			assert.equal(store.touches, 4)

			// A request in flight on another tab is aborted when the idle expiry revokes the family.
			const inFlight = createRequestContext(withCookie(sessions, record.id), {}, await sessions.load(withCookie(sessions, record.id)))
			mock.timers.tick(30 * minute)
			const expired = await sessions.load(withCookie(sessions, record.id))
			assert.equal(expired.current, undefined)
			assert.equal(expired.cookieHeader, undefined, 'no cookie is written')
			// Redis expires the keys by itself (PEXPIRE on touch), so no instance sees the idle record to
			// revoke it; the other stores revoke the family on the load that finds it idle.
			if (name !== 'redis') assert.ok(inFlight.signal.reason instanceof SessionRevokedError)
			assert.equal(await store.get(record.id), undefined, 'the record is gone from the store')
			await sessions.close()
		}),
	)

	test(
		`${name}: the absolute TTL still caps an active session, and a per-session idle survives rotation`,
		withClock(async () => {
			const sessions = new SessionManager({ store: makeStore(), secure: false, ttlMs: 60 * minute })
			const record = await (await sessions.load(new Request(origin))).create({ user: 'ada' }, { idleMs: 10 * minute })
			assert.equal(record.idleMs, 10 * minute)
			// Active every 9 minutes: the idle timeout never fires, but the hour does.
			for (let elapsed = 9; elapsed < 60; elapsed += 9) {
				mock.timers.tick(9 * minute)
				assert.ok((await sessions.load(withCookie(sessions, record.id))).current, `${elapsed} min`)
			}
			mock.timers.tick(9 * minute)
			assert.equal((await sessions.load(withCookie(sessions, record.id))).current, undefined)

			const kept = await (await sessions.load(new Request(origin))).create({ user: 'ada' }, { idleMs: 10 * minute })
			mock.timers.tick(9 * minute)
			const rotated = await (await sessions.load(withCookie(sessions, kept.id))).rotate()
			assert.equal(rotated.idleMs, 10 * minute)
			assert.equal((await sessions.load(withCookie(sessions, rotated.id))).current?.idleMs, 10 * minute)

			const other = await (await sessions.load(new Request(origin))).create({ user: 'grace' }, { idleMs: 10 * minute })
			mock.timers.tick(10 * minute)
			assert.equal((await sessions.load(withCookie(sessions, other.id))).current, undefined, 'idle for exactly idleMs')
			await sessions.close()
		}),
	)
}

const textSchema: Schema<{ text: string }> = {
	'~standard': {
		version: 1,
		validate(value) {
			return value && typeof value === 'object' && typeof (value as { text?: unknown }).text === 'string' ? { value: value as { text: string } } : { issues: [{}] }
		},
	},
}

/** Lets the hub's delivery queue run; only `Date` is faked, so `setImmediate` is real. */
async function settle(): Promise<void> {
	for (let turn = 0; turn < 20; turn++) await new Promise<void>((resolve) => setImmediate(resolve))
}

/** A Socket hub over `sessions` that re-reads the session on every delivery, and a peer on its room. */
async function connected(sessions: SessionManager<unknown>, id: string) {
	const channel = defineSocketChannel({ clientToServer: { message: textSchema }, serverToClient: { message: textSchema }, auth: 'required', handlers: { message: () => {} } })
	const failures: unknown[] = []
	const hub = createSocketHub({ channels: { chat: channel }, sessions, services: {}, sessionRefreshMs: 0, onDeliveryError: (error) => void failures.push(error) })
	const sent: string[] = []
	const closed: Array<number | undefined> = []
	const peer: SocketPeer = {
		send(message) {
			sent.push(message)
		},
		close(code) {
			closed.push(code)
		},
	}
	const connection = await hub.accept('chat', new Request(`${origin}/_meeko/socket/chat`, { headers: { origin, cookie: `${sessions.cookieName}=${id}` } }), peer, 'room')
	return { hub, connection, sent, closed, failures }
}

for (const [name, makeStore] of backends) {
	test(
		`${name}: Socket deliveries never keep an idle session alive, and the idle expiry closes the peer`,
		withClock(async () => {
			const store = counted(makeStore())
			const sessions = new SessionManager({ store, secure: false, idleMs: 10 * minute })
			const record = await (await sessions.load(new Request(origin))).create({ user: 'ada' })
			const { hub, sent, closed } = await connected(sessions, record.id)
			// A broadcast every two minutes reaches the tab, re-reading the session each time, but is not activity.
			for (let step = 0; step < 4; step++) {
				mock.timers.tick(2 * minute)
				await hub.broadcast('chat', 'room', 'message', { text: `m${step}` })
				await settle()
			}
			assert.equal(sent.length, 4)
			assert.equal(store.touches, 0, 'a delivery records no activity')
			assert.deepEqual(closed, [])
			// Ten minutes after the last real activity (the login), the next delivery finds the session idle.
			mock.timers.tick(2 * minute)
			await hub.broadcast('chat', 'room', 'message', { text: 'late' })
			await settle()
			assert.equal(sent.length, 4, 'nothing reaches the tab after the idle timeout')
			assert.deepEqual(closed, [1008])
			assert.equal(store.touches, 0)
			assert.equal((await sessions.load(withCookie(sessions, record.id))).current, undefined)
			await sessions.close()
		}),
	)

	test(
		`${name}: an event the browser sends over the Socket counts as activity`,
		withClock(async () => {
			const store = counted(makeStore())
			const sessions = new SessionManager({ store, secure: false, idleMs: 10 * minute })
			const record = await (await sessions.load(new Request(origin))).create({ user: 'ada' })
			const { hub, connection, sent, closed } = await connected(sessions, record.id)
			for (let step = 0; step < 4; step++) {
				mock.timers.tick(6 * minute)
				await connection.receive(JSON.stringify({ event: 'message', payload: { text: `typed ${step}` } }))
			}
			assert.equal(store.touches, 4)
			// 24 minutes after the login, alive thanks to the events, and deliveries still go through.
			await hub.broadcast('chat', 'room', 'message', { text: 'reply' })
			await settle()
			assert.equal(sent.length, 1)
			assert.deepEqual(closed, [])
			assert.ok((await sessions.load(withCookie(sessions, record.id))).current)
			await sessions.close()
		}),
	)
}

test(
	'sessions with a subject record their activity even without an idle timeout',
	withClock(async () => {
		const store = counted(new MemorySessionStore())
		const sessions = new SessionManager({ store, secure: false })
		const plain = await (await sessions.load(new Request(origin))).create({ user: 'anonymous' })
		const user = await (await sessions.load(new Request(origin))).create({ user: 'ada' }, { subject: 'user-1' })
		assert.equal(plain.lastSeenAt, undefined, 'a session without subject or idle timeout keeps its old shape')
		mock.timers.tick(2 * minute)
		await sessions.load(withCookie(sessions, plain.id))
		assert.equal(store.touches, 0)
		await sessions.load(withCookie(sessions, user.id))
		assert.equal(store.touches, 1)
		const [info] = await sessions.listSessions('user-1')
		assert.equal(info?.lastSeenAt, Date.now())
		// Once a minute at most.
		mock.timers.tick(30_000)
		await sessions.load(withCookie(sessions, user.id))
		assert.equal(store.touches, 1)
	}),
)

test(
	'listSessions leaves out idle sessions',
	withClock(async () => {
		const sessions = new SessionManager({ store: new MemorySessionStore(), secure: false, idleMs: 10 * minute })
		await (await sessions.load(new Request(origin))).create({}, { subject: 'user-1' })
		mock.timers.tick(5 * minute)
		const recent = await (await sessions.load(new Request(origin))).create({}, { subject: 'user-1' })
		mock.timers.tick(6 * minute)
		const listed = await sessions.listSessions('user-1')
		assert.equal(listed.length, 1)
		assert.equal(listed[0]!.createdAt, recent.createdAt)
	}),
)

test('the idle timeout is validated and needs a store with touch', async () => {
	const store = new MemorySessionStore()
	for (const idleMs of [0, -1, 1.5, Number.NaN, Number.MAX_SAFE_INTEGER + 1]) {
		assert.throws(() => new SessionManager({ store, idleMs }), RangeError)
		const sessions = new SessionManager({ store, secure: false })
		const handle = await sessions.load(new Request(origin))
		await assert.rejects(handle.create({}, { idleMs }), RangeError)
		assert.equal(handle.cookieHeader, undefined)
	}
	const { touch: _touch, ...withoutTouch } = new MemorySessionStore()
	const legacy: SessionStore<unknown> = Object.assign(Object.create(MemorySessionStore.prototype) as MemorySessionStore, { ...withoutTouch, touch: undefined })
	assert.throws(() => new SessionManager({ store: legacy, idleMs: minute }), /idle timeout needs a SessionStore with touch/)
	const sql = new SqlSessionStore({ read: async () => undefined, write: async () => {}, remove: async () => {}, replace: async () => true, revokeFamily: async () => {} })
	assert.equal(sql.touch, undefined)
	assert.throws(() => new SessionManager({ store: sql, idleMs: minute }), /touch/)
	const sessions = new SessionManager({ store: sql, secure: false })
	await assert.rejects((await sessions.load(new Request(origin))).create({}, { idleMs: minute }), /touch/)
	await (await sessions.load(new Request(origin))).create({})
})

test(
	'a store failure while recording activity fails the request closed',
	withClock(async () => {
		class FailingTouch extends MemorySessionStore {
			fail = false
			override async touch(id: string, lastSeenAt: number): Promise<boolean> {
				if (this.fail) throw new Error('store unavailable')
				return super.touch(id, lastSeenAt)
			}
		}
		const store = new FailingTouch()
		const sessions = new SessionManager({ store, secure: false, idleMs: 1000 })
		const record = await (await sessions.load(new Request(origin))).create({})
		mock.timers.tick(150)
		store.fail = true
		await assert.rejects(sessions.load(withCookie(sessions, record.id)), /store unavailable/)
		store.fail = false
		assert.ok((await sessions.load(withCookie(sessions, record.id))).current)
		// A touch that finds the session gone (revoked meanwhile) leaves the request without one.
		class GoneOnTouch extends MemorySessionStore {
			override async touch(): Promise<boolean> {
				return false
			}
		}
		const gone = new SessionManager({ store: new GoneOnTouch(), secure: false, idleMs: 1000 })
		const lost = await (await gone.load(new Request(origin))).create({})
		mock.timers.tick(150)
		assert.equal((await gone.load(withCookie(gone, lost.id))).current, undefined)
	}),
)

test(
	'Redis shortens the keys of an idle-limited session to min(absolute remaining, idle) on touch',
	withClock(async () => {
		const server = new FakeRedisServer()
		const prefix = 'meeko:idle-px:'
		const sessions = new SessionManager({ store: new RedisSessionStore(fakeRedisClient(server), { prefix }), secure: false, idleMs: 10 * minute, ttlMs: 60 * minute })
		const record = await (await sessions.load(new Request(origin))).create({}, { subject: 'user-1' })
		assert.ok(Math.abs(server.pttl(`${prefix}${record.id}`) - 60 * minute) < 1000, 'until the first touch the key keeps its absolute expiry')
		mock.timers.tick(2 * minute)
		await sessions.load(withCookie(sessions, record.id))
		assert.equal(server.pttl(`${prefix}${record.id}`), 10 * minute)
		assert.equal(server.pttl(`${prefix}family:${record.familyId}`), 10 * minute)
		// Near the end of the hour, the absolute expiry is shorter than the idle timeout.
		for (let elapsed = 2; elapsed < 56; elapsed += 6) {
			mock.timers.tick(6 * minute)
			assert.ok((await sessions.load(withCookie(sessions, record.id))).current)
		}
		assert.equal(server.pttl(`${prefix}${record.id}`), record.expiresAt - Date.now())
		// A per-session idle timeout limits the keys from the start.
		const own = await (await sessions.load(new Request(origin))).create({}, { idleMs: 5 * minute })
		assert.equal(server.pttl(`${prefix}${own.id}`), 5 * minute)
		// Redis drops an idle session by itself.
		mock.timers.tick(5 * minute)
		assert.equal(server.read(`${prefix}${own.id}`), null)
	}),
)

test('MEEKO_SESSION_IDLE sets the idle timeout of the sessions Meeko creates, and an invalid value stops startup', async () => {
	assert.deepEqual(sessionPolicy({ MEEKO_SESSION_IDLE: '30m' }), { idleMs: 30 * minute })
	assert.deepEqual(sessionPolicy({}), {})
	for (const value of ['0m', 'soon', '-5m', '1.5h']) assert.throws(() => sessionPolicy({ MEEKO_SESSION_IDLE: value }), /MEEKO_SESSION_IDLE/)

	const manifest: AppManifest = {
		version: 1,
		routes: [],
		server: { api: [{ kind: 'api', file: '/server/api/me.get.ts', pathname: '/api/me', method: 'GET', clientKey: 'me.get' }], rpc: [] },
		routeMiddleware: [],
		serverMiddleware: [],
		client: { entry: '/assets/entry.js', css: [], preload: [] },
	}
	const modules: Record<string, unknown> = { '/server/api/me.get.ts': { default: defineApiRoute({ contentType: 'response', handler: () => new Response(null, { status: 204 }) }) } }
	const platform = (env: Record<string, string>): ServerPlatform<Record<string, string>> => ({ name: 'node', env, waitUntil() {} })
	const defaults = await createSessionDefaults({ env: { MEEKO_SESSION_IDLE: '15m' }, production: false, prerendering: false, platform: 'node' })
	assert.equal(defaults.sessions.idleMs, 15 * minute)
	const app = await createServerApp({ manifest, production: false, load: async (key) => modules[key], platform: platform({ MEEKO_SESSION_IDLE: '15m' }) })
	await app.close()
	await assert.rejects(createServerApp({ manifest, production: false, load: async (key) => modules[key], platform: platform({ MEEKO_SESSION_IDLE: 'never' }) }), /MEEKO_SESSION_IDLE/)
})
