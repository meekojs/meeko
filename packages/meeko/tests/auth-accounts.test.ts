import assert from 'node:assert/strict'
import test from 'node:test'

import type { AccountExtra, AccountsContext, AccountsOptions } from '../src/auth.ts'
import type { Schema } from '../src/framework-server.ts'

import { createAccounts, LoginGuard, MemoryAccountStore } from '../src/auth.ts'
import { ApiError, MemorySessionStore, SessionManager } from '../src/framework-server.ts'

const goodPassword = 'correct horse battery staple'

/** A hasher whose hash is readable, that counts its calls and can pretend an old hash is outdated. */
function hasher() {
	const calls = { hash: 0, verify: [] as string[] }
	return {
		calls,
		hash: async (password: string) => {
			calls.hash++
			return `v2:${password}`
		},
		verify: async (password: string, hash: string) => {
			calls.verify.push(hash)
			return hash === `v2:${password}` || hash === `v1:${password}`
		},
		needsRehash: (hash: string) => hash.startsWith('v1:'),
	}
}

function setup(overrides: Partial<AccountsOptions<AccountExtra, { user: string }>> = {}) {
	const sessions = new SessionManager<{ user: string }>({ store: new MemorySessionStore(), secure: false })
	const store = new MemoryAccountStore()
	const passwords = hasher()
	const accounts = createAccounts({ store, guard: new LoginGuard({ counter: sessions, limit: 3, minimumFailureMs: 0, maxDelayMs: 0 }), passwords, ...overrides })
	/** A request of a browser that holds `cookie`, as a context of the accounts service. */
	async function request(cookie?: string, address = '203.0.113.7'): Promise<AccountsContext<{ user: string }> & { responseHeaders: Headers }> {
		const headers: Record<string, string> = { origin: 'https://shop.example' }
		if (cookie) headers.cookie = `meeko.sid=${cookie}`
		const session = await sessions.load(new Request('https://shop.example/api/auth', { method: 'POST', headers }))
		return { session, clientAddress: address, responseHeaders: new Headers() }
	}
	return { sessions, store, passwords, accounts, request }
}

async function expectApiError(promise: Promise<unknown>, status: number, code: string): Promise<ApiError> {
	try {
		await promise
	} catch (error) {
		assert.ok(error instanceof ApiError, String(error))
		assert.equal(error.status, status)
		assert.equal(error.code, code)
		return error
	}
	assert.fail('it did not throw')
}

test('register stores the normalized email, hashes the password and signs in with the account as subject', async () => {
	const { accounts, store, request, sessions } = setup()
	const context = await request()
	const result = await accounts.register(context, { email: '  Ada@Example.COM ', password: goodPassword })
	assert.ok('account' in result)
	assert.equal(result.account.email, 'ada@example.com')
	assert.equal('passwordHash' in result.account, false)
	assert.equal((await store.findByEmail('ada@example.com'))?.passwordHash, `v2:${goodPassword}`)
	assert.equal(context.session.current?.subject, result.account.id)
	assert.equal(context.session.current?.data.user, result.account.id)
	assert.equal((await sessions.listSessions(result.account.id)).length, 1)
})

test('register refuses weak passwords, bad emails and invalid extras without creating anything', async () => {
	const extra: Schema<{ name: string }> = { '~standard': { version: 1, validate: (value) => (typeof (value as { name?: unknown })?.name === 'string' ? { value: value as { name: string } } : { issues: [{}] }) } }
	const { accounts, store, request, passwords } = setup({ extra, password: { maxLength: 40, isBreached: (password) => password === 'password1234567' } })
	const context = await request()
	const base = { email: 'ada@example.com', password: goodPassword, extra: { name: 'Ada' } }
	for (const password of ['short', '', 'x'.repeat(41), 'password1234567', 42 as unknown as string]) assert.deepEqual(await accounts.register(context, { ...base, password }), { error: 'weak-password' })
	for (const email of ['', 'nope', 'a@b c', `${'a'.repeat(250)}@x.com`, 7 as unknown as string]) assert.deepEqual(await accounts.register(context, { ...base, email }), { error: 'invalid-email' })
	assert.deepEqual(await accounts.register(context, { ...base, extra: {} }), { error: 'invalid-extra' })
	assert.equal(await store.findByEmail('ada@example.com'), undefined)
	assert.equal(passwords.calls.hash, 0, 'nothing is hashed for a refused input')
	assert.equal(context.session.current, undefined)
	// The minimum counts characters, not bytes: twelve of them pass although they take 24 bytes.
	assert.ok('account' in (await accounts.register(context, { ...base, password: 'ñ'.repeat(12) })))
})

test('register detects a duplicate by case and width, and hashes first so it costs the same', async () => {
	const { accounts, request, passwords } = setup()
	assert.ok('account' in (await accounts.register(await request(), { email: 'ada@example.com', password: goodPassword })))
	const hashed = passwords.calls.hash
	const context = await request()
	assert.deepEqual(await accounts.register(context, { email: 'ＡＤＡ@Example.com', password: goodPassword }), { error: 'email-taken' })
	assert.equal(passwords.calls.hash, hashed + 1)
	assert.equal(context.session.current, undefined)
})

test('register can leave the session alone', async () => {
	const { accounts, request } = setup({ signInOnRegister: false })
	const context = await request()
	assert.ok('account' in (await accounts.register(context, { email: 'ada@example.com', password: goodPassword })))
	assert.equal(context.session.current, undefined)
})

test('login opens a new session and the one from before does not survive for another account', async () => {
	const { accounts, request, sessions } = setup()
	const bob = await request()
	const registered = await accounts.register(bob, { email: 'bob@example.com', password: goodPassword })
	assert.ok('account' in registered)
	const bobCookie = bob.session.current!.id
	await accounts.register(await request(), { email: 'ada@example.com', password: goodPassword })
	// A browser that is signed in as Bob signs in as Ada.
	const context = await request(bobCookie)
	assert.equal(context.session.current?.subject, registered.account.id)
	const { account } = await accounts.login(context, { email: 'ADA@example.com', password: goodPassword })
	assert.equal(account.email, 'ada@example.com')
	assert.equal(context.session.current?.subject, account.id)
	assert.notEqual(context.session.current?.id, bobCookie)
	assert.equal((await sessions.load(new Request('https://shop.example/', { headers: { cookie: `meeko.sid=${bobCookie}` } }))).current, undefined, "Bob's session is revoked")
})

test('login: a wrong password, a missing account, a disabled one and one without a password answer the same and verify the same way', async () => {
	const { accounts, store, request, passwords } = setup()
	await accounts.register(await request(), { email: 'ada@example.com', password: goodPassword })
	const disabled = await store.create({ email: 'off@example.com', passwordHash: `v2:${goodPassword}` })
	assert.notEqual(disabled, 'email-taken')
	await store.update((disabled as { id: string }).id, { disabledAt: Date.now() })
	await store.create({ email: 'oauth@example.com' })
	const outcomes: string[] = []
	for (const [email, password] of [
		['ada@example.com', 'wrong password 123'],
		['nobody@example.com', goodPassword],
		['off@example.com', goodPassword],
		['oauth@example.com', goodPassword],
	] as const) {
		passwords.calls.verify.length = 0
		const error = await expectApiError(accounts.login(await request(undefined, `203.0.113.${outcomes.length + 10}`), { email, password }), 401, 'INVALID_CREDENTIALS')
		outcomes.push(`${error.code}:${error.status}`)
		assert.equal(passwords.calls.verify.length, 1, `${email} runs exactly one verification`)
	}
	assert.equal(new Set(outcomes).size, 1)
})

test('login throttles with 429 and Retry-After, also with the right password', async () => {
	const { accounts, request } = setup()
	await accounts.register(await request(), { email: 'ada@example.com', password: goodPassword })
	for (let attempt = 0; attempt < 3; attempt++) await expectApiError(accounts.login(await request(), { email: 'ada@example.com', password: 'wrong password 123' }), 401, 'INVALID_CREDENTIALS')
	const context = await request()
	await expectApiError(accounts.login(context, { email: 'ada@example.com', password: goodPassword }), 429, 'RATE_LIMITED')
	assert.ok(Number(context.responseHeaders.get('retry-after')) > 0)
	assert.equal(context.session.current, undefined)
})

test('login refuses an absurd password without hashing it, and malformed input without throwing', async () => {
	const { accounts, request, passwords } = setup()
	await accounts.register(await request(), { email: 'ada@example.com', password: goodPassword })
	passwords.calls.verify.length = 0
	await expectApiError(accounts.login(await request(), { email: 'ada@example.com', password: 'x'.repeat(5000) }), 401, 'INVALID_CREDENTIALS')
	await expectApiError(accounts.login(await request(), { email: 5 as unknown as string, password: 7 as unknown as string }), 401, 'INVALID_CREDENTIALS')
	assert.equal(passwords.calls.verify.filter((hash) => hash === `v2:${'x'.repeat(5000)}`).length, 0)
})

test('login rehashes an outdated hash and still signs in when the update fails', async () => {
	const { accounts, store, request } = setup()
	await store.create({ email: 'old@example.com', passwordHash: `v1:${goodPassword}` })
	await accounts.login(await request(), { email: 'old@example.com', password: goodPassword })
	assert.equal((await store.findByEmail('old@example.com'))?.passwordHash, `v2:${goodPassword}`)
	const failing = setup()
	await failing.store.create({ email: 'old@example.com', passwordHash: `v1:${goodPassword}` })
	failing.store.update = async () => {
		throw new Error('db down')
	}
	const context = await failing.request()
	assert.ok('account' in (await failing.accounts.login(context, { email: 'old@example.com', password: goodPassword })))
	assert.ok(context.session.current)
})

test('login fails closed when the store breaks', async () => {
	const { accounts, store, request } = setup()
	store.findByEmail = async () => {
		throw new Error('db down')
	}
	const context = await request()
	await assert.rejects(accounts.login(context, { email: 'ada@example.com', password: goodPassword }), /db down/)
	assert.equal(context.session.current, undefined)
})

test('logout closes the current session, the others or all of them', async () => {
	const { accounts, request, sessions } = setup()
	const first = await request()
	const registered = await accounts.register(first, { email: 'ada@example.com', password: goodPassword })
	assert.ok('account' in registered)
	const id = registered.account.id
	const second = await request()
	await accounts.login(second, { email: 'ada@example.com', password: goodPassword })
	const third = await request()
	await accounts.login(third, { email: 'ada@example.com', password: goodPassword })
	assert.equal((await sessions.listSessions(id)).length, 3)
	assert.deepEqual(await accounts.logout(third, { scope: 'others' }), { revoked: 2 })
	assert.equal((await sessions.listSessions(id)).length, 1)
	assert.deepEqual(await accounts.logout(third, { scope: 'all' }), { revoked: 1 })
	assert.equal((await sessions.listSessions(id)).length, 0)
	await expectApiError(accounts.logout(await request(), { scope: 'all' }), 401, 'UNAUTHENTICATED')
	const again = await request()
	await accounts.login(again, { email: 'ada@example.com', password: goodPassword })
	assert.deepEqual(await accounts.logout(again), {})
	assert.equal(again.session.current, undefined)
	await assert.rejects(accounts.logout(again, { scope: 'nope' as 'all' }), TypeError)
})

test('logout others without a subject is a 409 and changes nothing', async () => {
	const { accounts, request, sessions } = setup()
	const context = await request()
	await context.session.create({ user: 'legacy' })
	await expectApiError(accounts.logout(context, { scope: 'others' }), 409, 'SESSION_SUBJECT_REQUIRED')
	assert.ok(context.session.current)
	void sessions
})

test('changePassword needs the current one, revokes the other sessions and the pending tokens', async () => {
	const revoked: string[] = []
	const { accounts, store, request, sessions } = setup({ tokens: { revokeSubject: async (subject) => (revoked.push(subject), 1) } })
	const first = await request()
	const registered = await accounts.register(first, { email: 'ada@example.com', password: goodPassword })
	assert.ok('account' in registered)
	const second = await request()
	await accounts.login(second, { email: 'ada@example.com', password: goodPassword })
	const before = second.session.current!.id
	await expectApiError(accounts.changePassword(second, { current: 'wrong password 123', next: 'a brand new long password' }), 401, 'INVALID_CREDENTIALS')
	assert.equal((await store.findByEmail('ada@example.com'))?.passwordHash, `v2:${goodPassword}`)
	assert.deepEqual(await accounts.changePassword(second, { current: goodPassword, next: 'short' }), { error: 'weak-password' })
	const changed = await accounts.changePassword(second, { current: goodPassword, next: 'a brand new long password' })
	assert.ok('account' in changed)
	assert.equal((await store.findByEmail('ada@example.com'))?.passwordHash, 'v2:a brand new long password')
	assert.deepEqual(revoked, [registered.account.id])
	assert.equal((await sessions.listSessions(registered.account.id)).length, 1)
	assert.notEqual(second.session.current?.id, before, 'the session of the request is rotated')
	assert.equal((await sessions.load(new Request('https://shop.example/', { headers: { cookie: `meeko.sid=${first.session.current!.id}` } }))).current, undefined)
	await expectApiError(accounts.login(await request(), { email: 'ada@example.com', password: goodPassword }), 401, 'INVALID_CREDENTIALS')
	await accounts.login(await request(), { email: 'ada@example.com', password: 'a brand new long password' })
})

test('changePassword throttles wrong current passwords and refuses sessions without an account', async () => {
	const { accounts, store, request } = setup()
	const context = await request()
	const registered = await accounts.register(context, { email: 'ada@example.com', password: goodPassword })
	assert.ok('account' in registered)
	for (let attempt = 0; attempt < 3; attempt++) await expectApiError(accounts.changePassword(context, { current: 'wrong password 123', next: 'a brand new long password' }), 401, 'INVALID_CREDENTIALS')
	await expectApiError(accounts.changePassword(context, { current: goodPassword, next: 'a brand new long password' }), 429, 'RATE_LIMITED')
	await expectApiError(accounts.changePassword(await request(), { current: goodPassword, next: 'a brand new long password' }), 401, 'UNAUTHENTICATED')
	await store.delete(registered.account.id)
	await expectApiError(accounts.changePassword(await request(context.session.current!.id, '203.0.113.99'), { current: goodPassword, next: 'a brand new long password' }), 401, 'UNAUTHENTICATED')
})

test('failed logins with the identifier of a password change do not throttle that change', async () => {
	const { accounts, request } = setup()
	const context = await request()
	const registered = await accounts.register(context, { email: 'ada@example.com', password: goodPassword })
	assert.ok('account' in registered)
	const { id } = registered.account
	for (const email of [id, `password:${id}`]) for (let attempt = 0; attempt < 4; attempt++) await expectApiError(accounts.login(await request(), { email, password: 'wrong password 123' }), attempt < 3 ? 401 : 429, attempt < 3 ? 'INVALID_CREDENTIALS' : 'RATE_LIMITED')
	assert.ok('account' in (await accounts.changePassword(context, { current: goodPassword, next: 'a brand new long password' })))
})

for (const { name, change } of [
	{ name: 'its password changes', change: (store: MemoryAccountStore, id: string) => store.update(id, { passwordHash: 'v2:another long password' }) },
	{ name: 'the account is disabled', change: (store: MemoryAccountStore, id: string) => store.update(id, { disabledAt: Date.now() }) },
]) {
	test(`a login does not keep its session when ${name} while the password is checked`, async () => {
		// The next verify pauses: `checking` resolves once it started, and `release` lets it finish.
		let hold = false
		let release: () => void = () => {}
		let started: () => void = () => {}
		const checking = new Promise<void>((resolve) => (started = resolve))
		const passwords = hasher()
		const verify = passwords.verify
		passwords.verify = async (password, hash) => {
			if (hold) {
				hold = false
				started()
				await new Promise<void>((resolve) => (release = resolve))
			}
			return verify(password, hash)
		}
		const { accounts, store, request, sessions } = setup({ passwords })
		const registered = await accounts.register(await request(), { email: 'ada@example.com', password: goodPassword })
		assert.ok('account' in registered)
		const { id } = registered.account
		await accounts.logout(await request(), { scope: 'current' })
		await sessions.revokeSubject(id)
		hold = true
		const context = await request()
		const login = accounts.login(context, { email: 'ada@example.com', password: goodPassword })
		await checking
		await change(store, id)
		release()
		await expectApiError(login, 401, 'INVALID_CREDENTIALS')
		assert.equal(context.session.current, undefined)
		assert.equal((await sessions.listSessions(id)).length, 0)
	})
}

test('changePassword revokes the pending tokens even when revoking the other sessions fails', async () => {
	const revoked: string[] = []
	const { accounts, request } = setup({ tokens: { revokeSubject: async (subject) => (revoked.push(subject), 1) } })
	const context = await request()
	const registered = await accounts.register(context, { email: 'ada@example.com', password: goodPassword })
	assert.ok('account' in registered)
	context.session.revokeOthers = async () => {
		throw new Error('session store down')
	}
	await assert.rejects(accounts.changePassword(context, { current: goodPassword, next: 'a brand new long password' }), /session store down/)
	assert.deepEqual(revoked, [registered.account.id])
})

test('the options are checked when the service is built', () => {
	const { store, passwords } = setup()
	const guard = new LoginGuard({ counter: new SessionManager({ store: new MemorySessionStore() }) })
	assert.throws(() => createAccounts({ guard, passwords } as never), TypeError)
	assert.throws(() => createAccounts({ store, passwords } as never), TypeError)
	assert.throws(() => createAccounts({ store, guard } as never), TypeError)
	assert.throws(() => createAccounts({ store, guard, passwords, password: { minLength: 0 } }), RangeError)
	assert.throws(() => createAccounts({ store, guard, passwords, password: { minLength: 20, maxLength: 10 } }), RangeError)
})

test('production refuses an account store that is not persistent', () => {
	const { store, passwords } = setup()
	const guard = new LoginGuard({ counter: new SessionManager({ store: new MemorySessionStore() }) })
	const persistent = Object.assign(Object.create(store) as MemoryAccountStore, { persistent: true })
	assert.throws(() => createAccounts({ store, guard, passwords, production: true }), /Persistent account storage is required in production/)
	assert.doesNotThrow(() => createAccounts({ store: persistent, guard, passwords, production: true }))
	assert.doesNotThrow(() => createAccounts({ store, guard, passwords }))
})
