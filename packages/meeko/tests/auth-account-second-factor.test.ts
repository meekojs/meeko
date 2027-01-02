// The second factor of createAccounts: TOTP with its setup, the recovery codes and the waiting session.
import assert from 'node:assert/strict'
import test from 'node:test'

import type { AccountsContext, AccountsOptions, SecondFactorOptions } from '../src/auth.ts'
import type { AppManifest, RequestContext, Schema } from '../src/framework-server.ts'

import { createAccounts, generateTotp, LoginGuard, MemoryAccountStore, MemoryOneTimeTokenStore, OneTimeTokens } from '../src/auth.ts'
import { createServerApp, defineApiRoute, MemorySessionStore, SessionManager } from '../src/framework-server.ts'
import { expectApiError, goodPassword, hasher } from './helpers/accounts.ts'

const origin = 'https://shop.example'
const email = 'ada@example.com'
const credentials = { email, password: goodPassword }
const nextPassword = 'a brand new long password'
const stepMs = 30_000
const encryptionKey = Buffer.alloc(32, 7).toString('base64')

type Context = AccountsContext<{ user: string }> & { responseHeaders: Headers }

function setup({ totp, ...overrides }: Partial<Omit<AccountsOptions, 'totp' | 'mfaGuard'>> & { totp?: Partial<SecondFactorOptions['totp']>; mfaGuard?: LoginGuard } = {}) {
	const clock = { now: Date.now() }
	const sessionStore = new MemorySessionStore<{ user: string }>()
	const sessions = new SessionManager({ store: sessionStore, secure: false })
	const store = new MemoryAccountStore()
	const passwords = hasher()
	const fast = { counter: sessions, minimumFailureMs: 0, maxDelayMs: 0 }
	const options = {
		store,
		guard: new LoginGuard({ ...fast, limit: 50 }),
		passwords,
		mfaGuard: new LoginGuard({ ...fast, namespace: 'mfa', limit: 50, maxAttempts: 50 }),
		...overrides,
		totp: { issuer: 'Shop', encryptionKey, now: () => clock.now, ...totp },
	}
	/** A request of a browser that holds `cookie`. */
	async function request(cookie?: string, { address = '203.0.113.7', from = origin } = {}): Promise<Context> {
		const headers: Record<string, string> = { origin: from, ...(cookie ? { cookie: `meeko.sid=${cookie}` } : {}) }
		return { session: await sessions.load(new Request(`${origin}/api/auth`, { method: 'POST', headers })), clientAddress: address, responseHeaders: new Headers() }
	}
	return { clock, sessionStore, sessions, store, passwords, options, request, accounts: createAccounts(options) }
}

type Service = ReturnType<typeof setup>

/** The session cookie that a response of `context` sets. */
function cookieOf(context: Context): string {
	const cookie = /^meeko\.sid=([\w-]+);/.exec((context.session as unknown as { cookieHeader?: string }).cookieHeader ?? '')?.[1]
	assert.ok(cookie, 'the response sets a session')
	return cookie
}

/** An account with the second factor on and a complete session, and the next code of its authenticator. */
async function enrolled(service: Service, address = email) {
	const { accounts, clock, request } = service
	const context = await request()
	const registered = await accounts.register(context, { email: address, password: goodPassword })
	assert.ok('account' in registered)
	const begun = await accounts.beginTotpSetup(context, { password: goodPassword })
	assert.ok('secret' in begun)
	const confirmed = await accounts.confirmTotpSetup(context, { code: await generateTotp(begun.secret, { now: clock.now }) })
	assert.ok('recoveryCodes' in confirmed)
	/** A code that nobody has used: each call is 30 seconds later. */
	const nextCode = () => generateTotp(begun.secret, { now: (clock.now += stepMs) })
	return { id: registered.account.id, context, secret: begun.secret, recoveryCodes: confirmed.recoveryCodes, nextCode }
}

/** Signs in with the password and returns the cookie of the session that waits for the code. */
async function waitingCookie({ accounts, request }: Pick<Service, 'request'> & { accounts: Pick<Service['accounts'], 'login'> }, address = email): Promise<string> {
	const context = await request()
	assert.deepEqual(await accounts.login(context, { email: address, password: goodPassword }), { next: 'mfa' })
	return cookieOf(context)
}

/** How many of `attempts` got in; the others must have been refused as a wrong code. */
async function accepted(attempts: readonly Promise<unknown>[]): Promise<number> {
	const results = await Promise.allSettled(attempts)
	for (const result of results) if (result.status === 'rejected') assert.equal((result.reason as { code?: string }).code, 'INVALID_CREDENTIALS', String(result.reason))
	return results.filter(({ status }) => status === 'fulfilled').length
}

test('with the second factor on, the password leaves a short waiting session and the code opens a new one', async () => {
	const service = setup()
	const { accounts, request, sessions, sessionStore } = service
	const { id, context: first, nextCode } = await enrolled(service)
	await accounts.logout(first)
	const waiting = await waitingCookie(service)
	const record = await sessionStore.get(waiting)
	assert.equal(record!.expiresAt - record!.createdAt, 10 * 60 * 1000)
	assert.equal(JSON.stringify(record).includes(goodPassword), false, 'nothing of the password hash is stored with it')
	assert.equal((await sessions.listSessions(id)).length, 0, 'it is not one of the sessions of the user')

	const context = await request(waiting)
	const result = await accounts.verifySecondFactor(context, { code: await nextCode() })
	assert.equal(result.account.id, id)
	assert.equal(result.recoveryCodesLeft, 10)
	const current = context.session.current!
	assert.deepEqual({ subject: current.subject, data: current.data }, { subject: id, data: { user: id } })
	assert.notEqual(current.id, waiting)
	assert.notEqual(current.csrfToken, record!.csrfToken)
	assert.ok(current.expiresAt - current.createdAt > 60 * 60 * 1000, 'the complete session has its own duration')
	assert.equal(await sessionStore.get(waiting), undefined)
	await expectApiError(accounts.verifySecondFactor(await request(waiting), { code: await nextCode() }), 401, 'UNAUTHENTICATED')
})

test('a waiting session is nobody for the service: it changes nothing of the account', async () => {
	const service = setup()
	const { accounts, request, sessionStore } = service
	const { nextCode } = await enrolled(service)
	const waiting = await waitingCookie(service)
	const code = await nextCode()
	const refused = async (run: (context: Context) => Promise<unknown>) => expectApiError(run(await request(waiting)), 401, 'UNAUTHENTICATED')
	await refused((context) => accounts.changePassword(context, { current: goodPassword, next: nextPassword }))
	await refused((context) => accounts.beginTotpSetup(context, { password: goodPassword }))
	await refused((context) => accounts.confirmTotpSetup(context, { code }))
	await refused((context) => accounts.regenerateRecoveryCodes(context, { password: goodPassword, code }))
	await refused((context) => accounts.disableTotp(context, { password: goodPassword, code }))
	await refused((context) => accounts.logout(context, { scope: 'all' }))
	await accounts.logout(await request(waiting))
	assert.equal(await sessionStore.get(waiting), undefined, 'signing out ends it')
})

test('in a real app, a waiting session gets 401 from a required route and looks signed out everywhere else', async () => {
	const service = setup()
	const { accounts, sessions } = service
	const { nextCode } = await enrolled(service)
	const waiting = await waitingCookie(service)
	const anything = <T>(): Schema<T> => ({ '~standard': { version: 1, validate: (value) => ({ value: value as T }) } })
	const ok = { response: anything<{ ok: boolean }>() }
	const modules: Record<string, unknown> = {
		'/required': { default: defineApiRoute({ ...ok, auth: 'required', handler: () => ({ ok: true }) }) },
		'/own': { default: defineApiRoute({ ...ok, auth: 'public', authorize: (context: RequestContext) => context.session.current !== undefined, handler: () => ({ ok: true }) }) },
		'/code': { default: defineApiRoute({ ...ok, auth: 'public', body: anything<{ code: string }>(), handler: async ({ body, context }) => ({ ok: 'account' in (await accounts.verifySecondFactor(context as unknown as Context, body)) }) }) },
	}
	const manifest: AppManifest = {
		version: 1,
		routes: [],
		server: {
			api: [
				{ kind: 'api', file: '/required', pathname: '/api/required', method: 'GET', clientKey: 'required.get' },
				{ kind: 'api', file: '/own', pathname: '/api/own', method: 'GET', clientKey: 'own.get' },
				{ kind: 'api', file: '/code', pathname: '/api/code', method: 'POST', clientKey: 'code.post' },
			],
			rpc: [],
			socket: [],
		},
		routeMiddleware: [],
		serverMiddleware: [],
		client: { entry: '/assets/entry.js', css: [], preload: [] },
	}
	const app = await createServerApp({ manifest, production: false, load: async (key) => modules[key], runtime: () => ({ sessions, onError: () => {} }) })
	const get = (path: string, cookie: string) => app.fetch(new Request(`${origin}${path}`, { headers: { cookie: `meeko.sid=${cookie}` } }))
	const send = (code: string, from: string) => app.fetch(new Request(`${origin}/api/code`, { method: 'POST', headers: { 'content-type': 'application/json', origin: from, cookie: `meeko.sid=${waiting}` }, body: JSON.stringify({ code }) }))
	try {
		assert.equal((await get('/api/required', waiting)).status, 401)
		assert.equal((await get('/api/own', waiting)).status, 403)
		assert.equal((await get('/_meeko/session/devices', waiting)).status, 401)
		assert.equal(((await (await get('/_meeko/session', waiting)).json()) as { loggedIn: boolean }).loggedIn, false)
		const code = await nextCode()
		assert.equal((await send(code, 'https://evil.example')).status, 403)
		const response = await send(code, origin)
		assert.deepEqual(await response.json(), { ok: true })
		const complete = /meeko\.sid=([\w-]+)/.exec(response.headers.get('set-cookie') ?? '')![1]!
		assert.equal((await get('/api/required', complete)).status, 200)
		assert.equal((await get('/api/own', complete)).status, 200)
	} finally {
		await app.close?.()
	}
})

test('a TOTP code works once: not again, not one before it, not the one of the setup, and not in parallel', async () => {
	const service = setup()
	const { accounts, clock, request } = service
	const { secret, nextCode } = await enrolled(service)
	const verify = async (code: string) => accounts.verifySecondFactor(await request(await waitingCookie(service)), { code })
	await expectApiError(verify(await generateTotp(secret, { now: clock.now })), 401, 'INVALID_CREDENTIALS')
	const earlier = await nextCode()
	const code = await nextCode()
	await verify(code)
	await expectApiError(verify(code), 401, 'INVALID_CREDENTIALS')
	await expectApiError(verify(earlier), 401, 'INVALID_CREDENTIALS')
	const shared = await nextCode()
	const waiting = [await waitingCookie(service), await waitingCookie(service), await waitingCookie(service)]
	const contexts = await Promise.all(waiting.map((cookie) => request(cookie)))
	assert.equal(await accepted(contexts.map((context) => accounts.verifySecondFactor(context, { code: shared }))), 1)
	assert.equal(contexts.filter(({ session }) => session.current).length, 1)
})

test('a code is not spent for a waiting session that another login of the same browser replaced', async () => {
	const service = setup()
	const { accounts, request, sessionStore, store } = service
	const { id, recoveryCodes } = await enrolled(service)
	const waiting = await waitingCookie(service)
	const context = await request(waiting)
	const again = await request(waiting)
	assert.deepEqual(await accounts.login(again, credentials), { next: 'mfa' })
	await expectApiError(accounts.verifySecondFactor(context, { code: recoveryCodes[0]! }), 401, 'UNAUTHENTICATED')
	assert.equal((await store.findById(id))!.recoveryCodeDigests.length, 10)
	assert.ok(await sessionStore.get(cookieOf(again)), 'the newer session still waits')
	assert.equal((await accounts.verifySecondFactor(await request(cookieOf(again)), { code: recoveryCodes[0]! })).recoveryCodesLeft, 9)
})

test('a waiting session replaced while its code is being spent is a 401, and a failure of the store is not', async () => {
	const service = setup()
	const { accounts, request, sessionStore, store } = service
	const { recoveryCodes } = await enrolled(service)
	const update = store.update.bind(store)
	const waiting = await waitingCookie(service)
	store.update = async (...change) => {
		store.update = update
		await accounts.login(await request(waiting), credentials)
		return update(...change)
	}
	const context = await request(waiting)
	await expectApiError(accounts.verifySecondFactor(context, { code: recoveryCodes[0]! }), 401, 'UNAUTHENTICATED')
	assert.equal(context.session.current, undefined)

	const broken = await request(await waitingCookie(service))
	sessionStore.replace = async () => {
		throw new Error('session store down')
	}
	await assert.rejects(accounts.verifySecondFactor(broken, { code: recoveryCodes[1]! }), /session store down/)
})

test('a recovery code works once, also in parallel, and its use does not cancel the one of another person', async () => {
	const service = setup()
	const { accounts, request, store } = service
	const { id, recoveryCodes } = await enrolled(service)
	const stored = JSON.stringify((await store.findById(id))!.recoveryCodeDigests)
	for (const code of recoveryCodes) assert.equal(stored.includes(code), false)
	const verify = async (code: string) => accounts.verifySecondFactor(await request(await waitingCookie(service)), { code })
	assert.equal((await verify(recoveryCodes[0]!.toUpperCase().replaceAll('-', ' '))).recoveryCodesLeft, 9)
	await expectApiError(verify(recoveryCodes[0]!), 401, 'INVALID_CREDENTIALS')
	const contexts = await Promise.all([await waitingCookie(service), await waitingCookie(service)].map((cookie) => request(cookie)))
	assert.equal(await accepted(contexts.map((context) => accounts.verifySecondFactor(context, { code: recoveryCodes[1]! }))), 1)
	assert.equal(await accepted([verify(recoveryCodes[2]!), verify(recoveryCodes[3]!)]), 2, 'two different codes at once are both good')
	assert.equal((await store.findById(id))!.recoveryCodeDigests.length, 6)
})

test('past maxAttempts nobody gets in from any address, not even with a good code', async () => {
	const counter = new SessionManager({ store: new MemorySessionStore() })
	const service = setup({ mfaGuard: new LoginGuard({ counter, namespace: 'mfa', limit: 2, maxAttempts: 4, minimumFailureMs: 0, maxDelayMs: 0 }) })
	const { accounts, request } = service
	// The setup was the first attempt of the account.
	const { recoveryCodes, nextCode } = await enrolled(service)
	const waiting = await waitingCookie(service)
	for (let index = 0; index < 3; index++) await expectApiError(accounts.verifySecondFactor(await request(waiting, { address: `198.51.100.${index}` }), { code: '000000' }), 401, 'INVALID_CREDENTIALS')
	for (const code of [await nextCode(), recoveryCodes[0]!]) {
		const context = await request(waiting, { address: '192.0.2.1' })
		await expectApiError(accounts.verifySecondFactor(context, { code }), 429, 'RATE_LIMITED')
		assert.ok(Number(context.responseHeaders.get('retry-after')) > 0)
		assert.equal(context.session.current, undefined)
	}
})

for (const { name, change } of [
	{ name: 'its password changes', change: ({ store }: Service, id: string) => store.update(id, { passwordHash: `v2:${nextPassword}` }) },
	{ name: 'the account is disabled', change: ({ store }: Service, id: string) => store.update(id, { disabledAt: Date.now() }) },
	{ name: 'the second factor is turned off', change: ({ store }: Service, id: string) => store.update(id, { totpEnabledAt: null }) },
	{ name: 'the account is deleted', change: ({ store }: Service, id: string) => store.delete(id) },
]) {
	test(`a waiting session ends when ${name}`, async () => {
		const service = setup()
		const { accounts, request, sessionStore } = service
		const { id, nextCode } = await enrolled(service)
		const waiting = await waitingCookie(service)
		await change(service, id)
		const context = await request(waiting)
		await expectApiError(accounts.verifySecondFactor(context, { code: await nextCode() }), 401, 'UNAUTHENTICATED')
		assert.equal(context.session.current, undefined)
		assert.equal(await sessionStore.get(waiting), undefined)
	})
}

test('only who has the password learns that an account has a second factor', async () => {
	const service = setup()
	const { accounts, passwords, request, store } = service
	await enrolled(service)
	await store.create({ email: 'plain@example.com', passwordHash: `v2:${goodPassword}` })
	for (const address of [email, 'plain@example.com', 'nobody@example.com']) {
		passwords.calls.verify.length = 0
		const context = await request()
		const error = await expectApiError(accounts.login(context, { email: address, password: 'wrong password 123' }), 401, 'INVALID_CREDENTIALS')
		assert.equal(error.details, undefined)
		assert.deepEqual([...context.responseHeaders], [])
		assert.equal((context.session as unknown as { cookieHeader?: string }).cookieHeader, undefined, address)
		assert.equal(passwords.calls.verify.length, 1)
	}
	assert.ok('account' in (await accounts.login(await request(), { email: 'plain@example.com', password: goodPassword })))
})

test('another site cannot leave its waiting session in the browser of someone else', async () => {
	const service = setup()
	await enrolled(service)
	const context = await service.request(undefined, { from: 'https://evil.example' })
	await assert.rejects(service.accounts.login(context, credentials), { code: 'INVALID_ORIGIN' })
	assert.equal((context.session as unknown as { cookieHeader?: string }).cookieHeader, undefined)
})

test('the setup needs the password, activates nothing until a code confirms it, and stores the secret encrypted', async () => {
	const { accounts, clock, request, store } = setup()
	const context = await request()
	const registered = await accounts.register(context, { email: 'a:da@example.com', password: goodPassword })
	assert.ok('account' in registered)
	const { id } = registered.account
	assert.deepEqual(await accounts.confirmTotpSetup(context, { code: '000000' }), { error: 'not-started' })
	await expectApiError(accounts.beginTotpSetup(context, { password: 'wrong password 123' }), 401, 'INVALID_CREDENTIALS')
	await expectApiError(accounts.beginTotpSetup(await request(), { password: goodPassword }), 401, 'UNAUTHENTICATED')
	assert.equal((await store.findById(id))!.totpSecret, null)

	const replaced = await accounts.beginTotpSetup(context, { password: goodPassword })
	const begun = await accounts.beginTotpSetup(context, { password: goodPassword })
	assert.ok('secret' in replaced && 'secret' in begun)
	assert.ok(begun.uri.startsWith('otpauth://totp/Shop:a_da%40example.com?'), begun.uri)
	assert.ok(begun.uri.includes(begun.secret))
	const pending = (await store.findById(id))!
	assert.equal(pending.totpEnabledAt, null)
	assert.ok(pending.totpSecret && !pending.totpSecret.includes(begun.secret))
	assert.ok('account' in (await accounts.login(await request(), { email: 'a:da@example.com', password: goodPassword })), 'a pending setup does not ask for a code')

	const code = (secret: string) => generateTotp(secret, { now: clock.now })
	await expectApiError(accounts.confirmTotpSetup(context, { code: await code(replaced.secret) }), 401, 'INVALID_CREDENTIALS')
	const confirmed = await accounts.confirmTotpSetup(context, { code: await code(begun.secret) })
	assert.ok('recoveryCodes' in confirmed)
	assert.equal(confirmed.recoveryCodes.length, 10)
	assert.ok((await store.findById(id))!.totpEnabledAt)
	assert.deepEqual(await accounts.beginTotpSetup(context, { password: goodPassword }), { error: 'already-enabled' })
	assert.deepEqual(await accounts.confirmTotpSetup(context, { code: await code(begun.secret) }), { error: 'already-enabled' })
})

test('turning the second factor on closes the sessions that were opened with the password alone', async () => {
	const service = setup()
	const { accounts, clock, request, sessions } = service
	const context = await request()
	const registered = await accounts.register(context, credentials)
	assert.ok('account' in registered)
	const other = await request()
	await accounts.login(other, credentials)
	const before = cookieOf(context)
	const begun = await accounts.beginTotpSetup(context, { password: goodPassword })
	assert.ok('secret' in begun)
	await accounts.confirmTotpSetup(context, { code: await generateTotp(begun.secret, { now: clock.now }) })
	assert.equal((await sessions.listSessions(registered.account.id)).length, 1)
	assert.equal((await request(cookieOf(other))).session.current, undefined)
	assert.notEqual(context.session.current!.id, before)
})

test('a login that started before the second factor was on does not skip it', async () => {
	const service = setup()
	const { accounts, passwords, request, sessions, store } = service
	const registered = await accounts.register(await request(), credentials)
	assert.ok('account' in registered)
	const { id } = registered.account
	await sessions.revokeSubject(id)
	const verify = passwords.verify
	passwords.verify = async (password, hash) => {
		const valid = await verify(password, hash)
		await store.update(id, { totpSecret: 'sealed', totpEnabledAt: 1 })
		return valid
	}
	const context = await request()
	await expectApiError(accounts.login(context, credentials), 401, 'INVALID_CREDENTIALS')
	assert.equal(context.session.current, undefined)
	assert.equal((await sessions.listSessions(id)).length, 0)
})

for (const flow of ['regenerateRecoveryCodes', 'disableTotp'] as const) {
	test(`${flow} needs both the password and an unused code`, async () => {
		const service = setup()
		const { accounts, store } = service
		const { id, context, nextCode } = await enrolled(service)
		const before = await store.findById(id)
		const code = await nextCode()
		await expectApiError(accounts[flow](context, { password: 'wrong password 123', code }), 401, 'INVALID_CREDENTIALS')
		await expectApiError(accounts[flow](context, { password: goodPassword, code: '000000' }), 401, 'INVALID_CREDENTIALS')
		await expectApiError(accounts[flow](context, { password: goodPassword } as never), 401, 'INVALID_CREDENTIALS')
		assert.deepEqual(await store.findById(id), before)
		assert.equal('error' in (await accounts[flow](context, { password: goodPassword, code })), false)
	})
}

test('regenerating the recovery codes cancels the previous ones', async () => {
	const service = setup()
	const { accounts, request } = service
	const { context, recoveryCodes, nextCode } = await enrolled(service)
	const renewed = await accounts.regenerateRecoveryCodes(context, { password: goodPassword, code: await nextCode() })
	assert.ok('recoveryCodes' in renewed)
	const verify = async (code: string) => accounts.verifySecondFactor(await request(await waitingCookie(service)), { code })
	await expectApiError(verify(recoveryCodes[0]!), 401, 'INVALID_CREDENTIALS')
	assert.equal((await verify(renewed.recoveryCodes[0]!)).recoveryCodesLeft, 9)
})

test('disableTotp accepts a recovery code and leaves nothing of the second factor', async () => {
	const service = setup()
	const { accounts, request, store } = service
	const { id, context, recoveryCodes } = await enrolled(service)
	const result = await accounts.disableTotp(context, { password: goodPassword, code: recoveryCodes[0]! })
	assert.ok('account' in result)
	assert.equal(result.account.totpEnabledAt, null)
	const { totpSecret, totpLastUsedStep, recoveryCodeDigests } = (await store.findById(id))!
	assert.deepEqual({ totpSecret, totpLastUsedStep, recoveryCodeDigests }, { totpSecret: null, totpLastUsedStep: null, recoveryCodeDigests: [] })
	assert.ok('account' in (await accounts.login(await request(), credentials)))
	for (const flow of ['disableTotp', 'regenerateRecoveryCodes'] as const) assert.deepEqual(await accounts[flow](context, { password: goodPassword, code: recoveryCodes[1]! }), { error: 'not-enabled' })
})

test('the secret of a row opens only for its account and with its key; a recovery code still works without them', async () => {
	const service = setup()
	const { store, request, options } = service
	const ada = await enrolled(service)
	const mallory = await enrolled(service, 'mallory@example.com')
	// Someone who can write the table gives Ada the secret of their own authenticator.
	await store.update(ada.id, { totpSecret: (await store.findById(mallory.id))!.totpSecret, totpLastUsedStep: null })
	const otherKey = createAccounts({ ...options, totp: { ...options.totp, encryptionKey: Buffer.alloc(32, 8).toString('base64url') } })
	for (const { accounts, address, code } of [
		{ accounts: service.accounts, address: email, code: await mallory.nextCode() },
		{ accounts: otherKey, address: 'mallory@example.com', code: await mallory.nextCode() },
	]) {
		const context = await request(await waitingCookie({ accounts, request }, address))
		await assert.rejects(accounts.verifySecondFactor(context, { code }), /cannot be decrypted/)
		assert.equal(context.session.current, undefined)
	}
	assert.equal((await service.accounts.verifySecondFactor(await request(await waitingCookie(service)), { code: ada.recoveryCodes[0]! })).account.id, ada.id)
})

test('with requireVerifiedEmail, both steps are still asked', async () => {
	const service = setup()
	const { nextCode } = await enrolled(service)
	const accounts = createAccounts({ ...service.options, signInOnRegister: undefined, requireVerifiedEmail: true, tokens: new OneTimeTokens({ store: new MemoryOneTimeTokenStore() }), sessions: service.sessions, publicOrigin: origin, mail: async () => {} })
	await expectApiError(accounts.login(await service.request(), credentials), 401, 'INVALID_CREDENTIALS')
	await service.store.update((await service.store.findByEmail(email))!.id, { emailVerifiedAt: 1 })
	const context = await service.request(await waitingCookie({ accounts, request: service.request }))
	assert.equal((await accounts.verifySecondFactor(context, { code: await nextCode() })).account.email, email)
})

test('the options are checked when the service is built, and the key is not repeated in the error', () => {
	const { options, sessions } = setup()
	for (const key of [undefined, '', 'a passphrase that is not a key', Buffer.alloc(16, 7).toString('base64'), Buffer.alloc(32, 7).toString('hex')]) {
		assert.throws(
			() => createAccounts({ ...options, totp: { issuer: 'Shop', encryptionKey: key } }),
			(error: Error) => error instanceof TypeError && /encryptionKey/.test(error.message) && !(key && error.message.includes(key)),
		)
	}
	assert.throws(() => createAccounts({ ...options, totp: { ...options.totp, issuer: 'Shop: main' } }), /issuer/)
	assert.throws(() => createAccounts({ ...options, mfaGuard: new LoginGuard({ counter: sessions, namespace: 'mfa' }) }), /maxAttempts/)
	assert.throws(() => createAccounts({ ...options, mfaGuard: undefined } as never), /mfaGuard/)
	assert.throws(() => createAccounts({ ...options, totp: undefined } as never), /needs totp/)
})
