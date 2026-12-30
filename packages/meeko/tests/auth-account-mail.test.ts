// The mail flows of createAccounts: verify the address, reset the password, and the notice that it changed.
import assert from 'node:assert/strict'
import test from 'node:test'

import type { AccountMailMessage, AccountsMailContext, AccountsOptions, VerifiedAccountsOptions } from '../src/auth.ts'
import type { AppManifest, Schema } from '../src/framework-server.ts'

import { createAccounts, LoginGuard, MemoryAccountStore, MemoryOneTimeTokenStore, OneTimeTokens } from '../src/auth.ts'
import { createServerApp, defineApiRoute, MemorySessionStore, SessionManager } from '../src/framework-server.ts'
import { expectApiError, goodPassword, hasher } from './helpers/accounts.ts'

const origin = 'https://shop.example'
const nextPassword = 'a brand new long password'

type Context = AccountsMailContext<{ user: string }> & { responseHeaders: Headers }

function setup(overrides: Partial<AccountsOptions> = {}) {
	const clock = { now: Date.now() }
	const sessions = new SessionManager<{ user: string }>({ store: new MemorySessionStore(), secure: false })
	const store = new MemoryAccountStore()
	const tokens = new OneTimeTokens({ store: new MemoryOneTimeTokenStore(), now: () => clock.now })
	const passwords = hasher()
	const sent: AccountMailMessage[] = []
	const options: AccountsOptions = {
		store,
		guard: new LoginGuard({ counter: sessions, limit: 3, minimumFailureMs: 0, maxDelayMs: 0 }),
		passwords,
		tokens,
		sessions,
		publicOrigin: origin,
		mail: async (message) => void sent.push(message),
		...overrides,
	}
	const work: Promise<unknown>[] = []
	/** A request of a browser that holds `cookie`. */
	async function request({ cookie, address = '203.0.113.7', method = 'POST', url = `${origin}/api/auth`, headers = {} }: { cookie?: string; address?: string; method?: string; url?: string; headers?: Record<string, string> } = {}): Promise<Context> {
		const incoming = new Request(url, { method, headers: { origin, ...headers, ...(cookie ? { cookie: `meeko.sid=${cookie}` } : {}) } })
		return { session: await sessions.load(incoming), request: incoming, clientAddress: address, responseHeaders: new Headers(), platform: { waitUntil: (promise) => void work.push(promise) } }
	}
	/** Waits for the background work and returns the mails it sent; a failure of that work rejects. */
	async function mails(): Promise<AccountMailMessage[]> {
		await Promise.all(work.splice(0))
		return sent.splice(0)
	}
	return { clock, sessions, store, tokens, passwords, options, work, request, mails, accounts: createAccounts(options) }
}

type Service = ReturnType<typeof setup>

/** The service with `requireVerifiedEmail`, over the same pieces. */
function setupVerified(overrides: Partial<VerifiedAccountsOptions> = {}) {
	const base = setup()
	return { ...base, accounts: createAccounts({ ...base.options, signInOnRegister: undefined, ...overrides, requireVerifiedEmail: true }) }
}

function tokenOf(message: AccountMailMessage | undefined): string {
	const token = message?.url && new URL(message.url).searchParams.get('token')
	assert.ok(token, 'the mail has a link with a token')
	return token
}

/** An account with an open session, whose verification mail is already out of the way. */
async function signedUp(service: Service, email = 'ada@example.com') {
	const context = await service.request()
	const result = await service.accounts.register(context, { email, password: goodPassword })
	assert.ok('account' in result)
	const [verification] = await service.mails()
	return { account: result.account, cookie: context.session.current!.id, verification }
}

/** Asks for a reset link and returns its token. */
async function resetToken(service: Pick<Service, 'request' | 'mails'> & { accounts: Pick<Service['accounts'], 'requestPasswordReset'> }): Promise<string> {
	assert.deepEqual(await service.accounts.requestPasswordReset(await service.request(), { email: 'ada@example.com' }), { requested: true })
	return tokenOf((await service.mails())[0])
}

test('requestPasswordReset answers the same, before looking for the account, whether or not it exists', async () => {
	const service = setup()
	const { accounts, store, request, mails, work } = service
	await signedUp(service)
	const off = await store.create({ email: 'off@example.com', passwordHash: `v2:${goodPassword}` })
	assert.ok(off !== 'email-taken')
	await store.update(off.id, { disabledAt: Date.now() })
	const lookups: string[] = []
	const find = store.findByEmail.bind(store)
	store.findByEmail = async (email) => (lookups.push(email), find(email))
	const received: Record<string, number> = {}
	for (const email of ['ada@example.com', 'nobody@example.com', 'off@example.com']) {
		const context = await request()
		assert.deepEqual(await accounts.requestPasswordReset(context, { email }), { requested: true })
		assert.deepEqual(lookups, [], `${email}: nothing that depends on the account ran before the answer`)
		assert.equal(work.length, 1, `${email}: the same work is left for later`)
		assert.deepEqual([...context.responseHeaders], [])
		received[email] = (await mails()).length
		assert.deepEqual(lookups.splice(0), [email])
	}
	assert.deepEqual(received, { 'ada@example.com': 1, 'nobody@example.com': 0, 'off@example.com': 0 })
	assert.deepEqual(await accounts.requestPasswordReset(await request(), { email: 'nope' }), { error: 'invalid-email' })
})

test('the link uses publicOrigin whatever Host arrives, and goes to the stored address', async () => {
	const service = setup({ paths: { passwordReset: '/cuenta/nueva?via=mail' } })
	const { accounts, request, mails } = service
	await signedUp(service)
	const context = await request({ url: 'https://evil.example/api/auth', headers: { host: 'evil.example', 'x-forwarded-host': 'evil.example' } })
	await accounts.requestPasswordReset(context, { email: 'ＡＤＡ@Example.com' })
	const [message] = await mails()
	assert.equal(message?.to, 'ada@example.com')
	assert.equal(message.kind, 'password-reset')
	assert.ok(message.url)
	assert.ok(message.url.startsWith(`${origin}/cuenta/nueva?via=mail&token=`), message.url)
	assert.ok(message.text.includes(message.url))
	assert.doesNotMatch(JSON.stringify(message), /evil/)
})

test('asking for another reset leaves the links already sent valid until they expire or one is used', async () => {
	const service = setup()
	const { accounts, clock, request } = service
	await signedUp(service)
	const page = await request({ method: 'GET' })
	const expired = await resetToken(service)
	clock.now += 30 * 60 * 1000 + 1
	assert.deepEqual(await accounts.resetPassword(await request(), { token: expired, password: nextPassword }), { error: 'invalid-token' })
	const first = await resetToken(service)
	const second = await resetToken(service)
	assert.ok(await accounts.peekPasswordReset(page, second))
	assert.ok('account' in (await accounts.resetPassword(await request(), { token: first, password: nextPassword })))
	assert.equal(await accounts.peekPasswordReset(page, second), undefined)
})

test('nobody can keep the owner of an address from resetting its password by asking for mail in their name', async () => {
	const service = setup()
	const { accounts, request, mails } = service
	await signedUp(service)
	const attacker = () => request({ address: '198.51.100.66' })
	const email = 'ada@example.com'
	for (let index = 0; index < 4; index++) assert.deepEqual(await accounts.register(await attacker(), { email, password: goodPassword }), { error: 'email-taken' })
	await expectApiError(accounts.register(await attacker(), { email, password: goodPassword }), 429, 'RATE_LIMITED')
	// The sign-ups spent only their own count.
	const token = await resetToken(service)
	for (let index = 0; index < 4; index++) await accounts.requestPasswordReset(await attacker(), { email })
	await expectApiError(accounts.requestPasswordReset(await attacker(), { email }), 429, 'RATE_LIMITED')
	await mails()
	assert.ok('account' in (await accounts.resetPassword(await request(), { token, password: nextPassword })), 'the link of the owner still works')
})

for (const [name, overrides] of [
	['a higher limit of mail', () => ({ mailRateLimit: { perEmail: 11 } })],
	['tokens that keep few links', () => ({ tokens: new OneTimeTokens({ store: new MemoryOneTimeTokenStore(), maxPendingPerSubject: 3 }) })],
] as const) {
	test(`the link of the owner still works after others spend the limit of mail with ${name}`, async () => {
		const service = setup(overrides())
		const { accounts, request, mails } = service
		await signedUp(service)
		const token = await resetToken(service)
		const attacker = await request({ address: '198.51.100.66' })
		const limit = service.options.mailRateLimit?.perEmail ?? 5
		for (let index = 1; index < limit; index++) await accounts.requestPasswordReset(attacker, { email: 'ada@example.com' })
		await expectApiError(accounts.requestPasswordReset(attacker, { email: 'ada@example.com' }), 429, 'RATE_LIMITED')
		await mails()
		assert.ok('account' in (await accounts.resetPassword(await request(), { token, password: nextPassword })))
	})
}

test('a GET never spends a link: peek leaves it valid and hides its address, and the redemptions refuse it', async () => {
	const service = setup()
	const { accounts, request } = service
	const { verification } = await signedUp(service)
	const token = await resetToken(service)
	const page = await request({ method: 'GET' })
	assert.ok(await accounts.peekPasswordReset(page, token))
	assert.equal(page.responseHeaders.get('referrer-policy'), 'same-origin')
	assert.equal(page.responseHeaders.get('cache-control'), 'no-store')
	for (const method of ['GET', 'HEAD']) {
		await expectApiError(accounts.resetPassword(await request({ method }), { token, password: nextPassword }), 405, 'METHOD_NOT_ALLOWED')
		await expectApiError(accounts.verifyEmail(await request({ method }), { token: tokenOf(verification), password: goodPassword }), 405, 'METHOD_NOT_ALLOWED')
	}
	assert.ok('account' in (await accounts.resetPassword(await request(), { token, password: nextPassword })))
})

test('resetPassword closes every session, revokes the other tokens, verifies the address and says so by mail', async () => {
	const service = setup()
	const { accounts, store, sessions, tokens, request, mails } = service
	const { account, cookie } = await signedUp(service)
	const other = await tokens.issue({ purpose: 'magic-link', subject: account.id })
	const token = await resetToken(service)
	assert.deepEqual(await accounts.resetPassword(await request(), { token, password: 'short' }), { error: 'weak-password' })
	const context = await request()
	const result = await accounts.resetPassword(context, { token, password: nextPassword })
	assert.ok('account' in result)
	assert.equal('passwordHash' in result.account, false)
	assert.equal(context.session.current, undefined, 'it does not sign in')
	assert.equal((await sessions.listSessions(account.id)).length, 0)
	assert.equal((await request({ cookie })).session.current, undefined)
	assert.equal(await tokens.peek(other.token, { purpose: 'magic-link' }), undefined)
	const stored = await store.findById(account.id)
	assert.equal(stored?.passwordHash, `v2:${nextPassword}`)
	assert.ok(stored.emailVerifiedAt)
	assert.deepEqual(
		(await mails()).map(({ kind, to, url }) => ({ kind, to, url })),
		[{ kind: 'password-changed', to: 'ada@example.com', url: undefined }],
	)
	assert.deepEqual(await accounts.resetPassword(await request(), { token, password: nextPassword }), { error: 'invalid-token' })
	await expectApiError(accounts.login(await request(), { email: 'ada@example.com', password: goodPassword }), 401, 'INVALID_CREDENTIALS')
})

test('resetPassword in a browser with a session of the account closes that one too', async () => {
	const service = setup()
	const { accounts, sessions, request } = service
	const { account, cookie } = await signedUp(service)
	const context = await request({ cookie })
	assert.ok('account' in (await accounts.resetPassword(context, { token: await resetToken(service), password: nextPassword })))
	assert.equal(context.session.current, undefined)
	assert.equal((await sessions.listSessions(account.id)).length, 0)
})

test('resetPassword revokes the tokens, tells the account and tries again when closing the sessions fails', async () => {
	const service = setup()
	const { accounts, sessions, tokens, request, mails } = service
	const { account } = await signedUp(service)
	const other = await tokens.issue({ purpose: 'magic-link', subject: account.id })
	const token = await resetToken(service)
	const revoke = sessions.revokeSubject.bind(sessions)
	sessions.revokeSubject = async () => {
		sessions.revokeSubject = revoke
		throw new Error('session store down')
	}
	await assert.rejects(accounts.resetPassword(await request(), { token, password: nextPassword }), /session store down/)
	assert.equal(await tokens.peek(other.token, { purpose: 'magic-link' }), undefined)
	assert.equal((await mails())[0]?.kind, 'password-changed')
	assert.equal((await sessions.listSessions(account.id)).length, 0, 'the sessions are closed after the answer')
})

test('of two simultaneous resets with the same link, one wins', async () => {
	const service = setup()
	const { accounts, store, request } = service
	const { account } = await signedUp(service)
	const token = await resetToken(service)
	const passwords = ['first brand new password', 'second brand new password']
	const results = await Promise.all(passwords.map(async (password) => accounts.resetPassword(await request(), { token, password })))
	const won = results.findIndex((result) => 'account' in result)
	assert.deepEqual(results[1 - won], { error: 'invalid-token' })
	assert.equal((await store.findById(account.id))?.passwordHash, `v2:${passwords[won]}`)
})

for (const { name, change } of [
	{ name: 'is disabled', change: async ({ store }: Service, id: string) => void (await store.update(id, { disabledAt: Date.now() })) },
	{ name: 'is deleted', change: async ({ store }: Service, id: string) => void (await store.delete(id)) },
	{
		name: 'has another address',
		change: async ({ store }: Service, id: string) => {
			const find = store.findById.bind(store)
			store.findById = async (wanted) => {
				const account = await find(wanted)
				return account && wanted === id ? { ...account, email: 'new@example.com' } : account
			}
		},
	},
]) {
	test(`a link stops working when its account ${name}`, async () => {
		const service = setup()
		const { accounts, request } = service
		const { account, verification } = await signedUp(service)
		const token = await resetToken(service)
		await change(service, account.id)
		assert.deepEqual(await accounts.resetPassword(await request(), { token, password: nextPassword }), { error: 'invalid-token' })
		assert.deepEqual(await accounts.verifyEmail(await request(), { token: tokenOf(verification), password: goodPassword }), { error: 'invalid-token' })
	})
}

test('a link of one flow does not work in the other, and nothing is hashed without a valid one', async () => {
	const service = setup()
	const { accounts, passwords, request } = service
	const { verification } = await signedUp(service)
	const hashed = passwords.calls.hash
	for (const token of [tokenOf(verification), 'A'.repeat(43), '', 7 as unknown as string]) assert.deepEqual(await accounts.resetPassword(await request(), { token, password: nextPassword }), { error: 'invalid-token' })
	assert.equal(passwords.calls.hash, hashed)
	assert.deepEqual(await accounts.verifyEmail(await request(), { token: await resetToken(service), password: goodPassword }), { error: 'invalid-token' })
	assert.ok('account' in (await accounts.verifyEmail(await request(), { token: tokenOf(verification), password: goodPassword })), 'and it was not spent')
})

test('the address is verified with the link of the sign-up or with one that the session asks for', async () => {
	const service = setup()
	const { accounts, store, request, mails } = service
	const { account, cookie, verification } = await signedUp(service)
	assert.equal(verification?.kind, 'verify-email')
	assert.ok(verification.url?.startsWith(`${origin}/verify-email?token=`))
	await expectApiError(accounts.requestEmailVerification(await request()), 401, 'UNAUTHENTICATED')
	assert.deepEqual(await accounts.requestEmailVerification(await request({ cookie })), { requested: true })
	const token = tokenOf((await mails())[0])
	assert.deepEqual(await accounts.verifyEmail(await request(), { token: tokenOf(verification), password: goodPassword }), { error: 'invalid-token' }, 'the new link stops the first one')
	const context = await request({ cookie })
	assert.ok('account' in (await accounts.verifyEmail(context, { token, password: goodPassword })))
	assert.ok((await store.findById(account.id))?.emailVerifiedAt)
	assert.deepEqual(await accounts.requestEmailVerification(context), { error: 'already-verified' })
	assert.deepEqual(await mails(), [])
})

test('requireVerifiedEmail: signing up and then signing in does not tell whether the address was free', async () => {
	const { accounts, store, passwords, request, mails } = setupVerified()
	await store.create({ email: 'taken@example.com', passwordHash: `v2:${goodPassword}`, emailVerifiedAt: 1 })
	const outcomes: unknown[] = []
	for (const email of ['taken@example.com', 'free@example.com']) {
		const context = await request()
		const signUp = await accounts.register(context, { email, password: nextPassword })
		await mails()
		passwords.calls.verify.length = 0
		const signIn = await expectApiError(accounts.login(context, { email, password: nextPassword }), 401, 'INVALID_CREDENTIALS')
		outcomes.push({ signUp, message: signIn.message, verifications: passwords.calls.verify.length, mails: (await mails()).length, session: context.session.current })
	}
	assert.deepEqual(outcomes[0], outcomes[1])
	assert.deepEqual(outcomes[0], { signUp: { pending: true }, message: 'INVALID_CREDENTIALS', verifications: 1, mails: 0, session: undefined })
})

test('requireVerifiedEmail: signing up again sends another link, and verifying opens the account', async () => {
	const { accounts, request, mails } = setupVerified()
	const input = { email: 'ada@example.com', password: goodPassword }
	await accounts.register(await request(), input)
	const [first] = await mails()
	assert.deepEqual(await accounts.register(await request(), input), { pending: true })
	const [again] = await mails()
	assert.equal(again?.kind, 'verify-email')
	assert.deepEqual(await accounts.verifyEmail(await request(), { token: tokenOf(first), password: goodPassword }), { error: 'invalid-token' })
	assert.ok('account' in (await accounts.verifyEmail(await request(), { token: tokenOf(again), password: goodPassword })))
	assert.ok('account' in (await accounts.login(await request(), input)))
})

test('whoever signed up first with the address of another person does not get an account verified by them', async () => {
	const service = setupVerified()
	const { accounts, store, request, mails } = service
	const email = 'ada@example.com'
	const attacker = { email, password: 'password of the attacker' }
	await accounts.register(await request({ address: '198.51.100.66' }), attacker)
	await mails()
	// The owner signs up later and opens the link that they asked for, with the password they chose.
	await accounts.register(await request(), { email, password: goodPassword })
	const token = tokenOf((await mails())[0])
	await expectApiError(accounts.verifyEmail(await request(), { token, password: goodPassword }), 401, 'INVALID_CREDENTIALS')
	assert.equal((await store.findByEmail(email))?.emailVerifiedAt, null)
	await expectApiError(accounts.login(await request({ address: '198.51.100.66' }), attacker), 401, 'INVALID_CREDENTIALS')
	// Resetting it is the way in, and it leaves the attacker out.
	assert.ok('account' in (await accounts.resetPassword(await request(), { token: await resetToken(service), password: nextPassword })))
	await expectApiError(accounts.login(await request({ address: '198.51.100.67' }), attacker), 401, 'INVALID_CREDENTIALS')
	assert.ok('account' in (await accounts.login(await request(), { email, password: nextPassword })))
})

test('verifyEmail asks for the password also with a session, limits the attempts and does not spend the link on a wrong one', async () => {
	const service = setup()
	const { accounts, store, passwords, request } = service
	const { account, cookie, verification } = await signedUp(service)
	const token = tokenOf(verification)
	for (const password of ['wrong password 123', undefined as unknown as string, 'x'.repeat(5000)]) await expectApiError(accounts.verifyEmail(await request({ cookie }), { token, password }), 401, 'INVALID_CREDENTIALS')
	await expectApiError(accounts.verifyEmail(await request({ cookie }), { token, password: goodPassword }), 429, 'RATE_LIMITED')
	assert.equal((await store.findById(account.id))?.emailVerifiedAt, null)
	passwords.calls.verify.length = 0
	assert.deepEqual(await accounts.verifyEmail(await request(), { token: 'A'.repeat(43), password: goodPassword }), { error: 'invalid-token' })
	assert.equal(passwords.calls.verify.length, 0, 'nothing is checked without a valid link')
	assert.ok('account' in (await accounts.verifyEmail(await request({ address: '192.0.2.1' }), { token, password: goodPassword })))
})

for (const { name, own } of [
	{ name: 'the other sessions, and keeps the one of the request', own: true },
	{ name: 'every session when the request has none', own: false },
]) {
	test(`verifyEmail closes ${name}`, async () => {
		const service = setup()
		const { accounts, sessions, request } = service
		const { account, cookie, verification } = await signedUp(service)
		await accounts.login(await request(), { email: 'ada@example.com', password: goodPassword })
		const context = await request(own ? { cookie } : {})
		assert.ok('account' in (await accounts.verifyEmail(context, { token: tokenOf(verification), password: goodPassword })))
		assert.equal((await sessions.listSessions(account.id)).length, own ? 1 : 0)
		assert.equal(context.session.current?.subject, own ? account.id : undefined)
	})
}

test('verifyEmail does not verify an account whose password changes while it is checked', async () => {
	const service = setup()
	const { accounts, store, passwords, request } = service
	const { account, verification } = await signedUp(service)
	const verify = passwords.verify
	passwords.verify = async (password, hash) => {
		const valid = await verify(password, hash)
		await store.update(account.id, { passwordHash: 'v2:another long password' })
		return valid
	}
	await expectApiError(accounts.verifyEmail(await request(), { token: tokenOf(verification), password: goodPassword }), 409, 'CONFLICT')
	assert.equal((await store.findById(account.id))?.emailVerifiedAt, null)
})

test('requireVerifiedEmail: a reset proves the address, so it also opens the account', async () => {
	const service = setupVerified()
	const { accounts, request, mails } = service
	await accounts.register(await request(), { email: 'ada@example.com', password: goodPassword })
	await mails()
	assert.ok('account' in (await accounts.resetPassword(await request(), { token: await resetToken(service), password: nextPassword })))
	assert.ok('account' in (await accounts.login(await request(), { email: 'ada@example.com', password: nextPassword })))
})

test('requireVerifiedEmail: signing up answers the same, before looking for the account, and only its owner learns that it exists', async () => {
	const { accounts, store, passwords, request, mails } = setupVerified()
	await store.create({ email: 'verified@example.com', passwordHash: `v2:${goodPassword}`, emailVerifiedAt: 1 })
	await store.create({ email: 'pending@example.com', passwordHash: `v2:${goodPassword}` })
	const created: string[] = []
	const create = store.create.bind(store)
	store.create = async (input) => (created.push(input.email), create(input))
	const kinds: Record<string, string[]> = {}
	for (const email of ['new@example.com', 'verified@example.com', 'pending@example.com']) {
		const hashed = passwords.calls.hash
		assert.deepEqual(await accounts.register(await request(), { email, password: nextPassword }), { pending: true })
		assert.deepEqual(created, [], `${email}: the store was not touched before the answer`)
		assert.equal(passwords.calls.hash, hashed + 1)
		kinds[email] = (await mails()).map(({ kind }) => kind)
		created.length = 0
	}
	assert.deepEqual(kinds, { 'new@example.com': ['verify-email'], 'verified@example.com': ['account-exists'], 'pending@example.com': ['verify-email'] })
	for (const email of ['verified@example.com', 'pending@example.com']) assert.equal((await store.findByEmail(email))?.passwordHash, `v2:${goodPassword}`, 'signing up again never changes a password')
	assert.deepEqual(await accounts.register(await request(), { email: 'verified@example.com', password: 'short' }), { error: 'weak-password' })
})

test('with a shorter link, the limit of mail is over before the last link that someone else asked for expires', async () => {
	const service = setup({ linkTtl: { passwordReset: '15m' } })
	const { accounts, request } = service
	await signedUp(service)
	const email = 'ada@example.com'
	for (let index = 0; index < 5; index++) await accounts.requestPasswordReset(await request({ address: '198.51.100.66' }), { email })
	const context = await request()
	await expectApiError(accounts.requestPasswordReset(context, { email }), 429, 'RATE_LIMITED')
	assert.ok(Number(context.responseHeaders.get('retry-after')) <= 15 * 60)
	await service.mails()
})

test('mail requests are limited by address from any client and by client, whether or not the account exists', async () => {
	const service = setup({ mailRateLimit: { perEmail: 2, perClient: 4 } })
	const { accounts, request, mails } = service
	await signedUp(service)
	for (const email of ['ada@example.com', 'nobody@example.com']) {
		const from = (client: number) => request({ address: `198.51.100.${email.length + client * 50}` })
		for (let client = 0; client < 2; client++) assert.deepEqual(await accounts.requestPasswordReset(await from(client), { email: email.toUpperCase() }), { requested: true })
		const context = await from(3)
		await expectApiError(accounts.requestPasswordReset(context, { email }), 429, 'RATE_LIMITED')
		assert.ok(Number(context.responseHeaders.get('retry-after')) > 0)
	}
	const flood = async (index: number) => accounts.requestPasswordReset(await request({ address: '192.0.2.99' }), { email: `person${index}@example.com` })
	for (let index = 0; index < 4; index++) await flood(index)
	await expectApiError(flood(4), 429, 'RATE_LIMITED')
	await expectApiError(accounts.register(await request({ address: '192.0.2.99' }), { email: 'new@example.com', password: goodPassword }), 429, 'RATE_LIMITED')
	await mails()
})

test('changePassword tells the account by mail', async () => {
	const service = setup()
	const { accounts, request, mails } = service
	const { cookie } = await signedUp(service)
	assert.ok('account' in (await accounts.changePassword(await request({ cookie }), { current: goodPassword, next: nextPassword })))
	assert.deepEqual(
		(await mails()).map(({ kind }) => kind),
		['password-changed'],
	)
})

test('what a person wrote reaches the HTML escaped and the subject in one line', async () => {
	const name = '<script>alert(1)</script>"\r\nBcc: all@example.com'
	const extra: Schema<{ name: string }> = { '~standard': { version: 1, validate: (value) => ({ value: value as { name: string } }) } }
	const { accounts, request, mails } = setup({
		appName: 'Shop <b>& co</b>',
		extra,
		templates: { passwordReset: ({ account, url }) => ({ subject: `Hi ${String(account.extra.name)}`, text: `Hi ${String(account.extra.name)}\n\n${url}` }) },
	})
	await accounts.register(await request(), { email: 'ada@example.com', password: goodPassword, extra: { name } })
	const [verification] = await mails()
	assert.ok(verification)
	assert.match(verification.html, /Shop &lt;b&gt;&amp; co&lt;\/b&gt;/)
	assert.doesNotMatch(verification.html, /<b>/)
	assert.doesNotMatch(`${verification.subject}${verification.text}${verification.html}`, /alert\(1\)/, 'the default texts leave out what the person wrote')
	await accounts.requestPasswordReset(await request(), { email: 'ada@example.com' })
	const [reset] = await mails()
	assert.ok(reset?.url)
	assert.doesNotMatch(reset.html, /<script/)
	assert.match(reset.html, /&lt;script&gt;alert\(1\)/)
	assert.ok(reset.html.includes(`<a href="${reset.url}">`))
	assert.doesNotMatch(reset.subject, /[\r\n]/)
})

test('the texts follow the language of the request', async () => {
	const service = setup({ locale: (context) => context.request?.headers.get('x-language') ?? undefined })
	const { accounts, request, mails } = service
	await signedUp(service)
	for (const { language, subject, duration } of [
		{ language: undefined, subject: /^Restablece/, duration: /caduca en 30 minutos/ },
		{ language: 'es-CL', subject: /^Restablece/, duration: /caduca en 30 minutos/ },
		{ language: 'fr', subject: /^Reset/, duration: /expires in 30 minutes/ },
	]) {
		await accounts.requestPasswordReset(await request({ headers: language ? { 'x-language': language } : {} }), { email: 'ada@example.com' })
		const [message] = await mails()
		assert.match(message!.subject, subject)
		assert.match(message!.text, duration)
		assert.equal(message!.locale, language)
	}
})

test('a failure of the provider says its kind and code, and nothing that the provider wrote', async () => {
	let url = ''
	const encodings = (text: string) => [text, encodeURIComponent(text), Buffer.from(text).toString('base64'), Buffer.from(text).toString('hex')]
	for (const { code, shown } of [
		{ code: 'ECONNREFUSED', shown: / \(ECONNREFUSED\)$/ },
		{ code: 550, shown: / \(550\)$/ },
		{ code: 'the token', shown: /RangeError$/ },
	]) {
		const { accounts, store, request, work } = setup({
			mail: async (message) => {
				url = message.url!
				const token = new URL(url).searchParams.get('token')!
				const written = [token, message.to].flatMap(encodings).join(' ')
				throw Object.assign(new RangeError(`rejected ${written}`), { request: message, code: code === 'the token' ? token : code })
			},
		})
		await store.create({ email: 'ada@example.com', passwordHash: `v2:${goodPassword}` })
		assert.deepEqual(await accounts.requestPasswordReset(await request(), { email: 'ada@example.com' }), { requested: true })
		const [result] = await Promise.allSettled(work)
		assert.ok(result?.status === 'rejected')
		const error = result.reason as Error
		assert.match(error.message, /"password-reset".*RangeError/)
		assert.match(error.message, shown)
		const written = JSON.stringify(error, Object.getOwnPropertyNames(error))
		for (const secret of [new URL(url).searchParams.get('token')!, 'ada@example.com'].flatMap(encodings)) assert.ok(!written.includes(secret))
		assert.equal(error.cause, undefined)
	}
})

test('the mail options are checked when the service is built', () => {
	const { options } = setup()
	for (const publicOrigin of [undefined, '', 'shop.example', 'javascript:alert(1)']) assert.throws(() => createAccounts({ ...options, publicOrigin }), TypeError)
	assert.throws(() => createAccounts({ ...options, tokens: { revokeSubject: async () => 0 } }), /needs tokens/)
	assert.throws(() => createAccounts({ ...options, sessions: undefined }), /needs sessions/)
	for (const path of ['reset', '//evil.example/reset', '/\\evil.example', 'https://evil.example/']) assert.throws(() => createAccounts({ ...options, paths: { passwordReset: path } }), /paths\.passwordReset/)
	assert.throws(() => createAccounts({ ...options, linkTtl: { passwordReset: '31d' } }), RangeError)
	assert.throws(() => createAccounts({ ...options, mailRateLimit: { perEmail: 0 } }), RangeError)
	assert.throws(() => createAccounts({ ...options, mailRateLimit: { window: '31m' } }), /mailRateLimit\.window/)
	assert.throws(() => createAccounts({ ...options, linkTtl: { passwordReset: '15m' }, mailRateLimit: { window: '16m' } }), /mailRateLimit\.window/)
	assert.doesNotThrow(() => createAccounts({ ...options, linkTtl: { passwordReset: '1h' }, mailRateLimit: { window: '1h' } }))
	assert.throws(() => createAccounts({ ...options, signInOnRegister: undefined, mail: undefined, requireVerifiedEmail: true }), /requireVerifiedEmail needs mail/)
	assert.throws(() => createAccounts({ ...options, requireVerifiedEmail: true, signInOnRegister: true } as never), /signInOnRegister/)
})

test('without mail, its flows say what is missing and nothing else changes', async () => {
	const { accounts, request, work } = setup({ mail: undefined, sessions: undefined, publicOrigin: undefined })
	const context = await request()
	assert.ok('account' in (await accounts.register(context, { email: 'ada@example.com', password: goodPassword })))
	assert.ok('account' in (await accounts.changePassword(context, { current: goodPassword, next: nextPassword })))
	assert.equal(work.length, 0)
	await assert.rejects(accounts.requestPasswordReset(context, { email: 'ada@example.com' }), /needs mail/)
})

test('in a real app, another site cannot redeem a link, and the page of the link is not cached nor leaks its address', async () => {
	const { accounts, store, sessions, tokens } = setup()
	const account = await store.create({ email: 'ada@example.com', passwordHash: `v2:${goodPassword}` })
	assert.ok(account !== 'email-taken')
	const { token } = await tokens.issue({ purpose: 'password-reset', subject: account.id, data: { email: account.email } })
	const tokenInput: Schema<{ token: string }> = { '~standard': { version: 1, validate: (value) => ({ value: value as { token: string } }) } }
	const resetInput: Schema<{ token: string; password: string }> = { '~standard': { version: 1, validate: (value) => ({ value: value as { token: string; password: string } }) } }
	const okResult: Schema<{ ok: boolean }> = { '~standard': { version: 1, validate: (value) => ({ value: value as { ok: boolean } }) } }
	const modules: Record<string, unknown> = {
		'/confirm': { default: defineApiRoute({ auth: 'public', body: resetInput, response: okResult, handler: async ({ body, context }) => ({ ok: 'account' in (await accounts.resetPassword(context as unknown as Context, body)) }) }) },
		'/page': { default: defineApiRoute({ auth: 'public', query: tokenInput, response: okResult, handler: async ({ query, context }) => ({ ok: Boolean(await accounts.peekPasswordReset(context, query.token)) }) }) },
	}
	const manifest: AppManifest = {
		version: 1,
		routes: [],
		server: {
			api: [
				{ kind: 'api', file: '/confirm', pathname: '/api/confirm', method: 'POST', clientKey: 'confirm.post' },
				{ kind: 'api', file: '/page', pathname: '/api/page', method: 'GET', clientKey: 'page.get' },
			],
			rpc: [],
			socket: [],
		},
		routeMiddleware: [],
		serverMiddleware: [],
		client: { entry: '/assets/entry.js', css: [], preload: [] },
	}
	const app = await createServerApp({ manifest, production: false, load: async (key) => modules[key], runtime: () => ({ sessions, onError: () => {} }) })
	const confirm = (headers: Record<string, string>) => app.fetch(new Request(`${origin}/api/confirm`, { method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify({ token, password: nextPassword }) }))
	try {
		// A browser with a session of someone else, whose CSRF token the other site does not know.
		const bob = await sessions.load(new Request(origin, { method: 'POST', headers: { origin } }))
		const { id } = await bob.create({ user: 'bob' }, { subject: 'bob' })
		for (const { headers, code } of [
			{ headers: {}, code: 'INVALID_ORIGIN' },
			{ headers: { origin: 'https://evil.example' }, code: 'INVALID_ORIGIN' },
			{ headers: { origin, cookie: `meeko.sid=${id}` }, code: 'INVALID_CSRF' },
		] as { headers: Record<string, string>; code: string }[]) {
			const refused = await confirm(headers)
			assert.equal(refused.status, 403)
			assert.equal(((await refused.json()) as { code: string }).code, code)
		}
		const page = await app.fetch(new Request(`${origin}/api/page?token=${token}`))
		assert.deepEqual(await page.json(), { ok: true })
		assert.equal(page.headers.get('referrer-policy'), 'same-origin')
		assert.equal(page.headers.get('cache-control'), 'no-store')
		assert.deepEqual(await (await confirm({ origin })).json(), { ok: true })
	} finally {
		await app.close?.()
	}
})
