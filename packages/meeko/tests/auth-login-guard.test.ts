import assert from 'node:assert/strict'
import test, { mock } from 'node:test'

import type { LoginGuardCounter } from '../src/auth.ts'
import type { AppManifest, RateLimitHit, Schema } from '../src/framework-server.ts'

import { LoginGuard, normalizeLoginIdentifier } from '../src/auth.ts'
import { ApiError, createServerApp, defineApiRoute, MemorySessionStore, RedisSessionStore, SessionManager } from '../src/framework-server.ts'
import { setSocketAddress } from '../src/server/runtime/env.ts'
import { FakeRedis, FakeRedisServer } from './helpers/fake-redis.ts'

/** A fixed-window counter in memory that records every key it counts. */
class RecordingCounter implements LoginGuardCounter {
	readonly keys: string[] = []
	private readonly windows = new Map<string, number>()
	fail = false
	async rateLimit(key: string): Promise<RateLimitHit> {
		if (this.fail) throw new Error('counter down')
		this.keys.push(key)
		const count = (this.windows.get(key) ?? 0) + 1
		this.windows.set(key, count)
		return { count, resetInMs: 61_500 }
	}
}

/** Response headers that remember what the guard set. */
function headers(): { set(name: string, value: string): void; values: Map<string, string> } {
	const values = new Map<string, string>()
	return { values, set: (name, value) => void values.set(name, value) }
}

const account = { id: 'user_1' }
/** A verifier that knows one account, `ada@example.com`, whose password is `right`. */
function verifier(password: string, calls: string[] = []) {
	return async (identifier: string) => {
		calls.push(identifier)
		return identifier === 'ada@example.com' && password === 'right' ? account : undefined
	}
}

async function failure(promise: Promise<unknown>): Promise<ApiError> {
	try {
		await promise
	} catch (error) {
		assert.ok(error instanceof ApiError, String(error))
		return error
	}
	assert.fail('the attempt succeeded')
}

test('normalizeLoginIdentifier applies NFKC, lowercase and trimming', () => {
	assert.equal(normalizeLoginIdentifier('  Ada@Example.COM '), 'ada@example.com')
	assert.equal(normalizeLoginIdentifier('ａｄａ@ｅｘａｍｐｌｅ.ｃｏｍ'), 'ada@example.com')
	assert.equal(normalizeLoginIdentifier('Ａｄａ'), 'ada')
	assert.equal(normalizeLoginIdentifier('ÉLODIE'), 'élodie')
	assert.equal(normalizeLoginIdentifier('élodie'), 'élodie')
	assert.equal(normalizeLoginIdentifier('ﬁona'), 'fiona')
	assert.equal(normalizeLoginIdentifier('İSTANBUL'), 'i̇stanbul')
	assert.equal(normalizeLoginIdentifier(42 as unknown as string), '')
})

test('a right attempt returns what verify returned, with the normalized identifier', async () => {
	const calls: string[] = []
	const guard = new LoginGuard({ counter: new RecordingCounter(), minimumFailureMs: 0 })
	assert.equal(await guard.attempt({ clientAddress: '203.0.113.7' }, ' ADA@example.com', verifier('right', calls)), account)
	assert.deepEqual(calls, ['ada@example.com'])
})

test('a wrong password and an unknown account get the same 401 and count the same way', async () => {
	const counter = new RecordingCounter()
	const guard = new LoginGuard({ counter, minimumFailureMs: 0 })
	const wrong = await failure(guard.attempt({ clientAddress: '203.0.113.7' }, 'ada@example.com', verifier('wrong')))
	const unknown = await failure(guard.attempt({ clientAddress: '203.0.113.7' }, 'nobody@example.com', verifier('right')))
	for (const error of [wrong, unknown]) {
		assert.equal(error.code, 'INVALID_CREDENTIALS')
		assert.equal(error.status, 401)
		assert.equal(error.details, undefined)
		assert.equal(error.message, 'INVALID_CREDENTIALS')
	}
	// Each failure counts its pair and its identifier: two keys, never in clear.
	assert.equal(counter.keys.length, 4)
	assert.equal(new Set(counter.keys).size, 4)
	for (const key of counter.keys) {
		assert.match(key, /^[A-Za-z0-9_-]{43}$/)
	}
})

test('past limit, the pair gets 429 with Retry-After, also with the right password, without running verify', async () => {
	const counter = new RecordingCounter()
	const guard = new LoginGuard({ counter, limit: 3, minimumFailureMs: 0, maxDelayMs: 0 })
	const calls: string[] = []
	for (let index = 0; index < 3; index++) await failure(guard.attempt({ clientAddress: '203.0.113.7' }, 'ada@example.com', verifier('wrong', calls)))
	const response = headers()
	const limited = await failure(guard.attempt({ clientAddress: '203.0.113.7', responseHeaders: response }, 'Ada@Example.com', verifier('right', calls)))
	assert.equal(limited.code, 'RATE_LIMITED')
	assert.equal(limited.status, 429)
	assert.deepEqual(limited.details, { retryAfter: 62 })
	assert.equal(response.values.get('retry-after'), '62')
	assert.equal(calls.length, 3, 'a locked pair skips the expensive check: the 429 already answers')
	// Another client, or another identifier from the same client, is not locked.
	assert.equal(await guard.attempt({ clientAddress: '198.51.100.9' }, 'ada@example.com', verifier('right')), account)
	assert.equal((await failure(guard.attempt({ clientAddress: '203.0.113.7' }, 'eve@example.com', verifier('right')))).code, 'INVALID_CREDENTIALS')
})

test('failures from every IP slow the identifier down exponentially but never lock the right password out', async () => {
	const counter = new RecordingCounter()
	const waits: number[] = []
	const restore = mock.method(globalThis, 'setTimeout', (callback: () => void, ms: number) => {
		waits.push(ms)
		callback()
		return 0
	})
	try {
		let clock = 0
		const guard = new LoginGuard({ counter, limit: 2, minimumFailureMs: 1000, maxDelayMs: 8000, now: () => clock })
		for (let index = 0; index < 8; index++) await failure(guard.attempt({ clientAddress: `203.0.113.${index}` }, 'ada@example.com', verifier('wrong')))
		// failures 1-2: none; then 1 s, 2 s, 4 s, 8 s, and capped at 8 s.
		assert.deepEqual(waits, [1000, 1000, 2000, 3000, 5000, 9000, 9000, 9000])
		clock = 0
		assert.equal(await guard.attempt({ clientAddress: '192.0.2.1' }, 'ada@example.com', verifier('right')), account)
		assert.equal(waits.length, 8, 'a success does not wait')
	} finally {
		restore.mock.restore()
	}
})

test('a failure lasts the minimum minus the time the check already took', async () => {
	const waits: number[] = []
	const restore = mock.method(globalThis, 'setTimeout', (callback: () => void, ms: number) => {
		waits.push(ms)
		callback()
		return 0
	})
	try {
		let clock = 10_000
		const guard = new LoginGuard({ counter: new RecordingCounter(), minimumFailureMs: 1000, now: () => clock })
		const slow = async () => {
			clock += 300 // a password hash that took 300 ms
			return undefined
		}
		await failure(guard.attempt({}, 'ada@example.com', slow))
		const slower = async () => {
			clock += 1500
			return undefined
		}
		await failure(guard.attempt({}, 'ada@example.com', slower))
		assert.deepEqual(waits, [700], 'a check longer than the minimum adds no wait')
	} finally {
		restore.mock.restore()
	}
})

test('with fake timers, wrong user, wrong password and limited all settle at the same instant', async () => {
	const counter = new RecordingCounter()
	// Lock the pair of eve and 192.0.2.3 first, with a guard that does not wait.
	const warmUp = new LoginGuard({ counter, limit: 1, minimumFailureMs: 0, now: () => 0 })
	await failure(warmUp.attempt({ clientAddress: '192.0.2.3' }, 'eve@example.com', verifier('wrong')))
	mock.timers.enable({ apis: ['setTimeout', 'Date'] })
	try {
		// The guard reads the clock once when an attempt starts and once right before its wait.
		let reads = 0
		const guard = new LoginGuard({ counter, limit: 1, minimumFailureMs: 1000, maxDelayMs: 0, now: () => (reads++, Date.now()) })
		const outcomes: string[] = []
		const attempts = {
			wrongUser: guard.attempt({ clientAddress: '192.0.2.1' }, 'nobody@example.com', verifier('right')),
			wrongPassword: guard.attempt({ clientAddress: '192.0.2.2' }, 'ada@example.com', verifier('wrong')),
			limited: guard.attempt({ clientAddress: '192.0.2.3' }, 'eve@example.com', verifier('right')),
		}
		for (const [name, attempt] of Object.entries(attempts)) {
			attempt.then(
				() => outcomes.push(`${name}:ok`),
				(error: ApiError) => outcomes.push(`${name}:${error.status}`),
			)
		}
		// Digests and counters run on real promises; no timer fires while the fake clock stands still.
		await turnUntil(() => reads === 6)
		assert.equal(reads, 6)
		await turnUntil(() => false, 20)
		assert.deepEqual(outcomes, [])
		mock.timers.tick(999)
		await turnUntil(() => false, 20)
		assert.deepEqual(outcomes, [])
		mock.timers.tick(1)
		await turnUntil(() => outcomes.length === 3)
		assert.deepEqual(outcomes.sort(), ['limited:429', 'wrongPassword:401', 'wrongUser:401'])
	} finally {
		mock.timers.reset()
	}
})

/** Turns the event loop with setImmediate (never faked here) until `condition` holds or `turns` pass. */
async function turnUntil(condition: () => boolean, turns = 2000): Promise<void> {
	for (let index = 0; index < turns && !condition(); index++) await new Promise<void>((resolve) => setImmediate(resolve))
}

test('an error of verify or of the counter is rethrown after the same minimum, without a verdict', async () => {
	const waits: number[] = []
	const restore = mock.method(globalThis, 'setTimeout', (callback: () => void, ms: number) => {
		waits.push(ms)
		callback()
		return 0
	})
	try {
		const counter = new RecordingCounter()
		const guard = new LoginGuard({ counter, minimumFailureMs: 1000, now: () => 0 })
		const broken = new Error('database down')
		await assert.rejects(
			guard.attempt({}, 'ada@example.com', async () => {
				throw broken
			}),
			(error) => error === broken,
		)
		assert.equal(counter.keys.length, 1, 'the attempt counts for its pair, but a failed check is not a failed login')
		counter.fail = true
		await assert.rejects(guard.attempt({}, 'ada@example.com', verifier('right')), /counter down/)
		assert.deepEqual(waits, [1000, 1000])
	} finally {
		restore.mock.restore()
	}
})

test('an empty or oversized identifier fails without calling verify and shares one counter subject', async () => {
	const counter = new RecordingCounter()
	const guard = new LoginGuard({ counter, minimumFailureMs: 0, maxIdentifierLength: 10 })
	const calls: string[] = []
	for (const identifier of ['', '   ', 'x'.repeat(11), 42 as unknown as string]) {
		assert.equal((await failure(guard.attempt({ clientAddress: '203.0.113.7' }, identifier, verifier('right', calls)))).code, 'INVALID_CREDENTIALS')
	}
	assert.deepEqual(calls, [])
	assert.equal(new Set(counter.keys).size, 2)
})

test('a huge raw identifier is refused before NFKC normalization', async () => {
	const counter = new RecordingCounter()
	const guard = new LoginGuard({ counter, minimumFailureMs: 0, maxIdentifierLength: 10 })
	const normalize = mock.method(String.prototype, 'normalize')
	try {
		const calls: string[] = []
		// 41 raw characters: over four times the limit, never normalized even though trimming would fit it.
		const padded = `${' '.repeat(36)}ada@x`
		assert.equal((await failure(guard.attempt({ clientAddress: '203.0.113.7' }, padded, verifier('right', calls)))).code, 'INVALID_CREDENTIALS')
		assert.equal((await failure(guard.attempt({ clientAddress: '203.0.113.7' }, 'ﷺ'.repeat(1_000_000), verifier('right', calls)))).code, 'INVALID_CREDENTIALS')
		assert.ok(
			normalize.mock.calls.every((call) => (call.this as string).length <= 40),
			'only short inputs reach normalize',
		)
		assert.deepEqual(calls, [])
		// Within four times the limit the input is normalized as before: trimming brings it under the limit.
		const fits = `${' '.repeat(30)}ada@x`
		await failure(guard.attempt({ clientAddress: '203.0.113.7' }, fits, verifier('right', calls)))
		assert.deepEqual(calls, ['ada@x'])
	} finally {
		normalize.mock.restore()
	}
})

test('a locked pair skips verify, keeps the failure duration, and an unlocked attempt always verifies', async () => {
	const waits: number[] = []
	const restore = mock.method(globalThis, 'setTimeout', (callback: () => void, ms: number) => {
		waits.push(ms)
		callback()
		return 0
	})
	try {
		const counter = new RecordingCounter()
		let clock = 0
		const guard = new LoginGuard({ counter, limit: 2, minimumFailureMs: 1000, maxDelayMs: 0, now: () => clock })
		let verified = 0
		// An expensive password hash that never matches.
		const slowHash = async (): Promise<undefined> => {
			verified++
			clock += 400
			return undefined
		}
		for (let index = 0; index < 2; index++) assert.equal((await failure(guard.attempt({ clientAddress: '203.0.113.7' }, 'ada@example.com', slowHash))).code, 'INVALID_CREDENTIALS')
		assert.equal(verified, 2, 'every unlocked attempt runs verify')
		const limited = await failure(guard.attempt({ clientAddress: '203.0.113.7' }, 'ada@example.com', slowHash))
		assert.equal(limited.code, 'RATE_LIMITED')
		assert.equal(verified, 2, 'the locked attempt spends no hash')
		// The locked attempt still lasts the whole minimum: the wait makes up for the skipped hash.
		assert.deepEqual(waits, [600, 600, 1000])
		// Another client is not locked, so it verifies.
		await failure(guard.attempt({ clientAddress: '198.51.100.9' }, 'ada@example.com', slowHash))
		assert.equal(verified, 3)
	} finally {
		restore.mock.restore()
	}
})

test('IPv6 clients of one /64 share the pair counter; without an address every client shares it', async () => {
	const guard = new LoginGuard({ counter: new RecordingCounter(), limit: 1, minimumFailureMs: 0, maxDelayMs: 0 })
	await failure(guard.attempt({ clientAddress: '2001:db8:1:2::1' }, 'ada@example.com', verifier('wrong')))
	assert.equal((await failure(guard.attempt({ clientAddress: '2001:db8:1:2:ffff::9' }, 'ada@example.com', verifier('right')))).status, 429)
	assert.equal(await guard.attempt({ clientAddress: '2001:db8:1:3::1' }, 'ada@example.com', verifier('right')), account)
	await failure(guard.attempt({}, 'eve@example.com', verifier('wrong')))
	assert.equal((await failure(guard.attempt({}, 'eve@example.com', verifier('wrong')))).status, 429)
})

test('maxAttempts caps every attempt of an identifier from every IP, for the second factor', async () => {
	const counter = new RecordingCounter()
	const mfa = new LoginGuard({ counter, namespace: 'mfa', limit: 5, maxAttempts: 3, minimumFailureMs: 0, maxDelayMs: 0 })
	const code = (right: boolean) => async () => (right ? account : undefined)
	assert.equal(await mfa.attempt({ clientAddress: '192.0.2.1' }, 'user_1', code(true)), account)
	await failure(mfa.attempt({ clientAddress: '192.0.2.2' }, 'user_1', code(false)))
	await failure(mfa.attempt({ clientAddress: '192.0.2.3' }, 'user_1', code(false)))
	const response = headers()
	const locked = await failure(mfa.attempt({ clientAddress: '192.0.2.4', responseHeaders: response }, 'user_1', code(true)))
	assert.equal(locked.status, 429)
	assert.equal(response.values.get('retry-after'), '62')
	// Another identifier is not affected, and without maxAttempts nothing locks globally.
	assert.equal(await mfa.attempt({ clientAddress: '192.0.2.4' }, 'user_2', code(true)), account)
	const login = new LoginGuard({ counter, limit: 5, minimumFailureMs: 0, maxDelayMs: 0 })
	for (let index = 0; index < 6; index++) await failure(login.attempt({ clientAddress: `192.0.2.${10 + index}` }, 'user_1', code(false)))
	assert.equal(await login.attempt({ clientAddress: '192.0.2.99' }, 'user_1', code(true)), account)
	assert.throws(() => new LoginGuard({ counter, maxAttempts: 0 }), RangeError)
})

test('the namespace separates the counters of two guards', async () => {
	const counter = new RecordingCounter()
	const login = new LoginGuard({ counter, limit: 1, minimumFailureMs: 0 })
	const mfa = new LoginGuard({ counter, limit: 1, minimumFailureMs: 0, namespace: 'mfa' })
	await failure(login.attempt({ clientAddress: '203.0.113.7' }, 'user_1', async () => undefined))
	assert.equal(await mfa.attempt({ clientAddress: '203.0.113.7' }, 'user_1', async () => account), account)
})

test('works with a SessionManager and with the Redis store of the sessions as the counter', async () => {
	const manager = new SessionManager({ store: new MemorySessionStore() })
	const server = new FakeRedisServer()
	const redis = new FakeRedis(server, {})
	await redis.connect()
	const store = new RedisSessionStore(redis, { prefix: 'app:test:session:' })
	for (const counter of [manager, store]) {
		const guard = new LoginGuard({ counter, limit: 2, minimumFailureMs: 0, maxDelayMs: 0 })
		await failure(guard.attempt({ clientAddress: '203.0.113.7' }, 'ada@example.com', verifier('wrong')))
		assert.equal(await guard.attempt({ clientAddress: '203.0.113.7' }, 'ada@example.com', verifier('right')), account)
		const limited = await failure(guard.attempt({ clientAddress: '203.0.113.7' }, 'ada@example.com', verifier('right')))
		assert.equal(limited.status, 429)
		assert.ok(Number(limited.details?.retryAfter) >= 899 && Number(limited.details?.retryAfter) <= 900)
	}
	assert.ok([...server.records.keys()].every((key) => /^app:test:session:ratelimit:[A-Za-z0-9_-]{43}$/.test(key)))
	await manager.close()
})

test('the options are checked when the guard is built', () => {
	const counter = new RecordingCounter()
	assert.throws(() => new LoginGuard({} as never), /counter with rateLimit/)
	assert.throws(() => new LoginGuard({ counter, limit: 0 }), RangeError)
	assert.throws(() => new LoginGuard({ counter, failureLimit: 1.5 }), RangeError)
	assert.throws(() => new LoginGuard({ counter, window: 'soon' }), RangeError)
	assert.throws(() => new LoginGuard({ counter, minimumFailureMs: -1 }), RangeError)
	assert.throws(() => new LoginGuard({ counter, namespace: '' }), TypeError)
	assert.throws(() => new LoginGuard({ counter, namespace: 'has space' }), TypeError)
	assert.doesNotThrow(() => new LoginGuard({ counter, window: 60_000, minimumFailureMs: 0, maxDelayMs: 0 }))
})

test('in a real API route, the 429 carries Retry-After and the codes reach the client', async () => {
	const credentials: Schema<{ email: string; password: string }> = {
		'~standard': {
			version: 1,
			validate: (value) => ({ value: value as { email: string; password: string } }),
		},
	}
	const manifest: AppManifest = {
		version: 1,
		routes: [],
		server: { api: [{ kind: 'api', file: '/login', pathname: '/api/login', method: 'POST', clientKey: 'login.post' }], rpc: [] },
		routeMiddleware: [],
		serverMiddleware: [],
		client: { entry: '/assets/entry.js', css: [], preload: [] },
	}
	const sessions = new SessionManager<{ user: string }>({ store: new MemorySessionStore(), secure: false })
	const guard = new LoginGuard({ counter: sessions, limit: 2, minimumFailureMs: 0, maxDelayMs: 0 })
	const ok: Schema<{ ok: true }> = { '~standard': { version: 1, validate: (value) => ({ value: value as { ok: true } }) } }
	const route = defineApiRoute({
		body: credentials,
		response: ok,
		handler: async ({ body, context }) => {
			const user = await guard.attempt(context, body.email, verifier(body.password))
			await context.session.create({ user: user.id })
			return { ok: true as const }
		},
	})
	const server = await createServerApp({
		manifest,
		production: false,
		load: async () => ({ default: route }),
		platform: { name: 'node', env: {}, waitUntil() {} },
		runtime: () => ({ sessions }),
	})
	const login = (password: string) =>
		server.fetch(
			setSocketAddress(
				new Request('https://shop.example/api/login', {
					method: 'POST',
					headers: { origin: 'https://shop.example', 'content-type': 'application/json' },
					body: JSON.stringify({ email: 'Ada@Example.com', password }),
				}),
				'203.0.113.7',
			),
		)
	try {
		const wrong = await login('wrong')
		assert.equal(wrong.status, 401)
		assert.equal(((await wrong.json()) as { code: string }).code, 'INVALID_CREDENTIALS')
		assert.equal(wrong.headers.get('retry-after'), null)
		const right = await login('right')
		assert.equal(right.status, 200)
		assert.match(right.headers.get('set-cookie') ?? '', /meeko\.sid=/)
		const limited = await login('right')
		assert.equal(limited.status, 429)
		const retryAfter = Number(limited.headers.get('retry-after'))
		assert.ok(retryAfter >= 899 && retryAfter <= 900, String(retryAfter))
		const body = (await limited.json()) as { code: string; details?: { retryAfter?: number } }
		assert.equal(body.code, 'RATE_LIMITED')
		assert.equal(body.details?.retryAfter, retryAfter)
		assert.equal(limited.headers.get('set-cookie'), null, 'a refused attempt creates no session')
	} finally {
		await server.close()
	}
})
