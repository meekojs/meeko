import assert from 'node:assert/strict'
import test from 'node:test'

import type { OAuthClient, OAuthClientOptions } from '../src/auth/oauth/client'
import type { IdTokenRejection, OAuthErrorCode } from '../src/auth/oauth/errors'

import { createOAuthClient, OAuthError, oidc } from '../src/auth'
import { decodeTransaction, encodeTransaction } from '../src/auth/oauth/transaction'
import { ApiError } from '../src/server/errors'
import { CookieJar, FakeProvider, finish, testContext } from './helpers/fake-oauth-provider'

const app = 'https://app.example'

/** Secrets the fake provider issues: no error may contain them. */
const secrets = ['access-1', 'refresh-1', 'secret 1:+/', 'code-1', 'code-2']

async function rejectsWith(promise: Promise<unknown>, code: OAuthErrorCode, reason?: IdTokenRejection): Promise<OAuthError> {
	let caught: unknown
	try {
		await promise
	} catch (error) {
		caught = error
	}
	assert.ok(caught instanceof OAuthError, `expected OAuthError ${code}, got ${String(caught)}`)
	assert.equal(caught.code, code, caught.message)
	if (reason !== undefined) assert.equal(caught.reason, reason, caught.message)
	const text = `${caught.message} ${caught.stack ?? ''} ${JSON.stringify(caught)}`
	for (const secret of secrets) assert.ok(!text.includes(secret), `the error leaks ${secret}: ${text}`)
	return caught
}

function client(idp: FakeProvider, options: Partial<OAuthClientOptions> = {}, provider: Partial<Parameters<typeof oidc>[0]> = {}): OAuthClient {
	return createOAuthClient({ providers: { idp: oidc({ issuer: idp.issuer, clientId: idp.clientId, clientSecret: idp.clientSecret, ...provider }) }, fetch: idp.fetch, ...options })
}

interface Started {
	readonly jar: CookieJar
	readonly response: Response
	readonly authorizationUrl: URL
}

async function startLogin(oauth: OAuthClient, url = `${app}/api/auth/idp/login?next=%2Fdashboard%3Ftab%3D1`, jar = new CookieJar(), provider = 'idp'): Promise<Started> {
	const context = testContext(url, jar)
	const response = await oauth.login(context, provider)
	finish(context, jar)
	return { jar, response, authorizationUrl: new URL(response.headers.get('location')!) }
}

async function finishLogin(oauth: OAuthClient, callbackUrl: URL | string, jar: CookieJar, provider = 'idp', signal?: AbortSignal) {
	const context = testContext(String(callbackUrl), jar, signal)
	try {
		return await oauth.callback(context, provider)
	} finally {
		finish(context, jar)
	}
}

async function signIn(oauth: OAuthClient, idp: FakeProvider) {
	const started = await startLogin(oauth)
	return finishLogin(oauth, await idp.authorize(started.authorizationUrl), started.jar)
}

test('login redirects to the authorization endpoint with PKCE S256, state, nonce and the redirect URI', async () => {
	const idp = await FakeProvider.create()
	const { response, authorizationUrl, jar } = await startLogin(client(idp))
	assert.equal(response.status, 302)
	assert.equal(response.headers.get('cache-control'), 'no-store')
	assert.equal(response.headers.get('referrer-policy'), 'no-referrer')
	assert.equal(authorizationUrl.origin + authorizationUrl.pathname, 'https://idp.example/authorize')
	const params = authorizationUrl.searchParams
	assert.equal(params.get('response_type'), 'code')
	assert.equal(params.get('client_id'), 'client-1')
	assert.equal(params.get('redirect_uri'), 'https://app.example/api/auth/idp/callback')
	assert.equal(params.get('scope'), 'openid email profile')
	assert.equal(params.get('code_challenge_method'), 'S256')
	assert.match(params.get('code_challenge')!, /^[A-Za-z0-9_-]{43}$/)
	assert.match(params.get('state')!, /^[A-Za-z0-9_-]{43}$/)
	assert.match(params.get('nonce')!, /^[A-Za-z0-9_-]{43}$/)
	assert.notEqual(params.get('state'), params.get('nonce'))
	// One cookie, host-only, HttpOnly, Secure, SameSite=Lax, ten minutes.
	assert.equal(jar.received.length, 1)
	const cookie = jar.received[0]!
	assert.match(cookie, /^__Host-meeko\.oauth\.[A-Za-z0-9_-]{16}=/)
	assert.ok(cookie.startsWith(`__Host-meeko.oauth.${params.get('state')!.slice(0, 16)}=`))
	for (const attribute of ['Path=/', 'Max-Age=600', 'HttpOnly', 'Secure', 'SameSite=Lax']) assert.ok(cookie.includes(attribute), cookie)
	assert.ok(!/Domain=/i.test(cookie))
	// The verifier never leaves the server except in that cookie.
	assert.ok(!authorizationUrl.href.includes('code_verifier'))
})

test('a full OIDC sign-in returns the verified profile, the tokens and the claims, and clears the transaction', async () => {
	const idp = await FakeProvider.create()
	const oauth = client(idp)
	const started = await startLogin(oauth)
	const callbackUrl = await idp.authorize(started.authorizationUrl)
	const context = testContext(callbackUrl.href, started.jar)
	const result = await oauth.callback(context, 'idp')
	finish(context, started.jar)
	assert.equal(result.provider, 'idp')
	assert.deepEqual({ ...result.profile, raw: undefined }, { issuer: 'https://idp.example', subject: 'user-1', email: 'ada@example.com', emailVerified: true, name: 'Ada Lovelace', picture: 'https://idp.example/ada.png', raw: undefined })
	assert.equal(result.claims?.sub, 'user-1')
	assert.equal(result.tokens.accessToken, 'access-1')
	assert.equal(result.tokens.refreshToken, 'refresh-1')
	assert.equal(result.tokens.tokenType, 'Bearer')
	assert.deepEqual(result.tokens.scope, ['openid', 'email', 'profile'])
	assert.ok(result.tokens.expiresAt! > Date.now() + 3500_000)
	assert.equal(result.next, '/dashboard?tab=1')
	const redirect = result.redirect()
	assert.equal(redirect.status, 303)
	assert.equal(redirect.headers.get('location'), '/dashboard?tab=1')
	assert.equal(redirect.headers.get('cache-control'), 'no-store')
	// The transaction cookie is deleted, and the callback response is neither cached nor a Referer.
	assert.equal(started.jar.cookies.size, 0)
	assert.equal(context.responseHeaders?.get('cache-control'), 'no-store')
	assert.equal(context.responseHeaders?.get('referrer-policy'), 'no-referrer')
	// The token request carried the PKCE verifier and the same redirect URI.
	const tokenRequest = idp.requests.find((request) => request.url.endsWith('/token'))!
	assert.equal(tokenRequest.body?.get('grant_type'), 'authorization_code')
	assert.equal(tokenRequest.body?.get('redirect_uri'), 'https://app.example/api/auth/idp/callback')
	assert.match(tokenRequest.body!.get('code_verifier')!, /^[A-Za-z0-9_-]{43}$/)
})

test('client_secret_basic form-urlencodes the id and the secret before base64 (RFC 6749 §2.3.1)', async () => {
	const idp = await FakeProvider.create({ clientId: 'app id+1', clientSecret: 'p@ss word:+/%' })
	await signIn(client(idp), idp)
	const tokenRequest = idp.requests.find((request) => request.url.endsWith('/token'))!
	assert.equal(tokenRequest.headers.get('authorization'), `Basic ${btoa('app+id%2B1:p%40ss+word%3A%2B%2F%25')}`)
	assert.equal(tokenRequest.body?.has('client_secret'), false)
	assert.equal(tokenRequest.body?.has('client_id'), false)
})

test('client_secret_post sends the secret in the body; a public client sends only its id', async () => {
	const idp = await FakeProvider.create()
	await signIn(client(idp, {}, { clientAuthentication: 'client_secret_post' }), idp)
	let tokenRequest = idp.requests.find((request) => request.url.endsWith('/token'))!
	assert.equal(tokenRequest.headers.get('authorization'), null)
	assert.equal(tokenRequest.body?.get('client_id'), 'client-1')
	assert.equal(tokenRequest.body?.get('client_secret'), 'secret 1:+/')

	const publicIdp = await FakeProvider.create({ clientSecret: undefined })
	publicIdp.clientSecret = undefined
	const result = await signIn(createOAuthClient({ providers: { idp: oidc({ issuer: publicIdp.issuer, clientId: 'client-1' }) }, fetch: publicIdp.fetch }), publicIdp)
	assert.equal(result.profile.subject, 'user-1')
	tokenRequest = publicIdp.requests.find((request) => request.url.endsWith('/token'))!
	assert.equal(tokenRequest.headers.get('authorization'), null)
	assert.equal(tokenRequest.body?.get('client_id'), 'client-1')
	assert.equal(tokenRequest.body?.has('client_secret'), false)
})

test('the callback requires the transaction cookie and cannot be replayed', async () => {
	const idp = await FakeProvider.create()
	const oauth = client(idp)
	const started = await startLogin(oauth)
	const callbackUrl = await idp.authorize(started.authorizationUrl)
	// Another browser (login CSRF: the attacker's callback URL opened by the victim) has no cookie.
	await rejectsWith(finishLogin(oauth, callbackUrl, new CookieJar()), 'OAUTH_TRANSACTION_MISSING')
	await finishLogin(oauth, callbackUrl, started.jar)
	// The same callback URL again: the transaction is gone.
	await rejectsWith(finishLogin(oauth, callbackUrl, started.jar), 'OAUTH_TRANSACTION_MISSING')
})

test('a state that only shares the cookie prefix is rejected in constant time', async () => {
	const idp = await FakeProvider.create()
	const oauth = client(idp)
	const started = await startLogin(oauth)
	const callbackUrl = await idp.authorize(started.authorizationUrl)
	const state = callbackUrl.searchParams.get('state')!
	const forged = `${state.slice(0, 16)}${'A'.repeat(27)}`
	callbackUrl.searchParams.set('state', forged === state ? `${state.slice(0, 16)}${'B'.repeat(27)}` : forged)
	await rejectsWith(finishLogin(oauth, callbackUrl, started.jar), 'OAUTH_STATE_MISMATCH')
	// Failing still burns the transaction.
	assert.equal(started.jar.cookies.size, 0)
})

test('malformed callbacks: missing, malformed or repeated state and code', async () => {
	const idp = await FakeProvider.create()
	const oauth = client(idp)
	const started = await startLogin(oauth)
	const callbackUrl = await idp.authorize(started.authorizationUrl)
	const state = callbackUrl.searchParams.get('state')!
	await rejectsWith(finishLogin(oauth, `${app}/api/auth/idp/callback?code=x`, started.jar), 'OAUTH_INVALID_CALLBACK')
	await rejectsWith(finishLogin(oauth, `${app}/api/auth/idp/callback?code=x&state=short`, started.jar), 'OAUTH_INVALID_CALLBACK')
	await rejectsWith(finishLogin(oauth, `${app}/api/auth/idp/callback?code=x&state=${state}&state=${state}`, started.jar), 'OAUTH_INVALID_CALLBACK')
	await rejectsWith(finishLogin(oauth, `${app}/api/auth/idp/callback?code=x&state=${'%2F'.repeat(3000)}`, started.jar), 'OAUTH_INVALID_CALLBACK')
	assert.equal(started.jar.cookies.size, 1, 'malformed requests do not consume the transaction')
	const twoCodes = new URL(callbackUrl)
	twoCodes.searchParams.append('code', 'other')
	await rejectsWith(finishLogin(oauth, twoCodes, started.jar), 'OAUTH_INVALID_CALLBACK')
	assert.equal(started.jar.cookies.size, 0)
	const restarted = await startLogin(oauth)
	const noCode = await idp.authorize(restarted.authorizationUrl)
	noCode.searchParams.delete('code')
	await rejectsWith(finishLogin(oauth, noCode, restarted.jar), 'OAUTH_INVALID_CALLBACK')
})

test('an unreadable transaction cookie is rejected and deleted', async () => {
	const idp = await FakeProvider.create()
	const oauth = client(idp)
	const started = await startLogin(oauth)
	const callbackUrl = await idp.authorize(started.authorizationUrl)
	const [name] = [...started.jar.cookies.keys()]
	started.jar.cookies.set(name!, 'eyJ2IjoxfQ')
	await rejectsWith(finishLogin(oauth, callbackUrl, started.jar), 'OAUTH_TRANSACTION_INVALID')
	assert.equal(started.jar.cookies.size, 0)
	// An OIDC transaction without its nonce is not one this client wrote.
	const again = await startLogin(oauth)
	const againCallback = await idp.authorize(again.authorizationUrl)
	const [[againName, againValue]] = [...again.jar.cookies]
	again.jar.cookies.set(againName!, encodeTransaction({ ...decodeTransaction(againValue!)!, nonce: undefined }))
	await rejectsWith(finishLogin(oauth, againCallback, again.jar), 'OAUTH_TRANSACTION_INVALID')
})

test('a transaction started with one provider cannot complete on another (mix-up)', async () => {
	const idp = await FakeProvider.create()
	const oauth = createOAuthClient({
		providers: { idp: oidc({ issuer: idp.issuer, clientId: idp.clientId, clientSecret: idp.clientSecret }), other: oidc({ issuer: idp.issuer, clientId: idp.clientId, clientSecret: idp.clientSecret }) },
		fetch: idp.fetch,
	})
	const started = await startLogin(oauth)
	const callbackUrl = await idp.authorize(started.authorizationUrl)
	await rejectsWith(finishLogin(oauth, callbackUrl.href.replace('/idp/', '/other/'), started.jar, 'other'), 'OAUTH_PROVIDER_MISMATCH')
})

test('a transaction older than ten minutes is expired', async () => {
	const idp = await FakeProvider.create()
	let now = Date.now()
	const oauth = client(idp, { now: () => now })
	const started = await startLogin(oauth)
	const callbackUrl = await idp.authorize(started.authorizationUrl)
	now += 601_000
	await rejectsWith(finishLogin(oauth, callbackUrl, started.jar), 'OAUTH_TRANSACTION_EXPIRED')
})

test('error=access_denied and other provider errors are typed and still clear the transaction', async () => {
	const idp = await FakeProvider.create()
	const oauth = client(idp)
	let started = await startLogin(oauth)
	const denied = await rejectsWith(finishLogin(oauth, await idp.authorize(started.authorizationUrl, { deny: true }), started.jar), 'OAUTH_ACCESS_DENIED')
	assert.equal(denied.status, 403)
	assert.equal(denied.providerError, 'access_denied')
	assert.equal(denied.providerErrorDescription, 'The user said no')
	assert.ok(denied instanceof ApiError)
	assert.equal(started.jar.cookies.size, 0)
	assert.equal(idp.count('/token'), 0)

	started = await startLogin(oauth)
	const failed = await rejectsWith(finishLogin(oauth, await idp.authorize(started.authorizationUrl, { error: 'temporarily_unavailable' }), started.jar), 'OAUTH_AUTHORIZATION_ERROR')
	assert.equal(failed.providerError, 'temporarily_unavailable')
	assert.equal(failed.status, 400)

	started = await startLogin(oauth)
	const weird = await rejectsWith(finishLogin(oauth, await idp.authorize(started.authorizationUrl, { error: 'bad"error<script>' }), started.jar), 'OAUTH_AUTHORIZATION_ERROR')
	assert.equal(weird.providerError, undefined)
})

test('RFC 9207: iss is checked when present and required when the provider advertises it', async () => {
	const idp = await FakeProvider.create()
	idp.sendIss = true
	const oauth = client(idp)
	assert.equal((await signIn(oauth, idp)).profile.subject, 'user-1')

	let started = await startLogin(oauth)
	const wrongIss = await idp.authorize(started.authorizationUrl)
	wrongIss.searchParams.set('iss', 'https://attacker.example')
	await rejectsWith(finishLogin(oauth, wrongIss, started.jar), 'OAUTH_ISSUER_MISMATCH')
	assert.equal(idp.count('/token'), 1, 'the code is never sent to a token endpoint after a mix-up')

	const strict = await FakeProvider.create({ issuer: 'https://strict.example' })
	strict.metadata.authorization_response_iss_parameter_supported = true
	const strictClient = client(strict)
	started = await startLogin(strictClient)
	await rejectsWith(finishLogin(strictClient, await strict.authorize(started.authorizationUrl), started.jar), 'OAUTH_ISSUER_MISMATCH')
	strict.sendIss = true
	assert.equal((await signIn(strictClient, strict)).profile.issuer, 'https://strict.example')
})

test('a code exchanged with the wrong verifier (code injection) fails at the token endpoint', async () => {
	const idp = await FakeProvider.create()
	const oauth = client(idp)
	// The attacker's own flow gives them a code; they inject it into the victim's callback.
	const attacker = await startLogin(oauth)
	const stolen = await idp.authorize(attacker.authorizationUrl)
	const victim = await startLogin(oauth)
	const victimCallback = await idp.authorize(victim.authorizationUrl)
	victimCallback.searchParams.set('code', stolen.searchParams.get('code')!)
	const error = await rejectsWith(finishLogin(oauth, victimCallback, victim.jar), 'OAUTH_TOKEN_ERROR')
	assert.equal(error.providerError, 'invalid_grant')
	assert.equal(error.providerErrorDescription, 'PKCE verification failed')
})

test('next is limited to paths of this origin (open redirect)', async () => {
	const idp = await FakeProvider.create()
	const oauth = client(idp, { defaultNext: '/home' })
	const cases: Record<string, string> = {
		'/dashboard?tab=1#top': '/dashboard?tab=1#top',
		'https://evil.example/': '/home',
		'//evil.example/': '/home',
		'/\\evil.example': '/home',
		'/.//evil.example': '/home',
		'javascript:alert(1)': '/home',
		'/ok\ttab': '/home',
		'': '/home',
		[`/${'a'.repeat(600)}`]: '/home',
		'https://app.example/dashboard': '/home',
	}
	for (const [next, expected] of Object.entries(cases)) {
		const started = await startLogin(oauth, `${app}/api/auth/idp/login?next=${encodeURIComponent(next)}`)
		const result = await finishLogin(oauth, await idp.authorize(started.authorizationUrl), started.jar)
		assert.equal(result.next, expected, `next=${next}`)
		assert.equal(result.redirect().headers.get('location'), expected)
	}
	// The option wins over the query.
	const context = testContext(`${app}/api/auth/idp/login?next=/a`, new CookieJar())
	await oauth.login(context, 'idp', { next: '//evil.example' })
	const jar = new CookieJar()
	finish(context, jar)
	assert.equal(jar.cookies.size, 1)
})

test('several tabs can sign in at once; abandoned transactions are bounded', async () => {
	const idp = await FakeProvider.create()
	const oauth = client(idp)
	const jar = new CookieJar()
	const first = await startLogin(oauth, `${app}/api/auth/idp/login?next=/one`, jar)
	const second = await startLogin(oauth, `${app}/api/auth/idp/login?next=/two`, jar)
	assert.equal(jar.cookies.size, 2)
	const secondCallback = await idp.authorize(second.authorizationUrl)
	const firstCallback = await idp.authorize(first.authorizationUrl)
	assert.equal((await finishLogin(oauth, secondCallback, jar)).next, '/two')
	assert.equal((await finishLogin(oauth, firstCallback, jar)).next, '/one')
	assert.equal(jar.cookies.size, 0)

	let now = Date.now()
	const timed = client(idp, { now: () => now++ })
	const flows: Started[] = []
	for (let index = 0; index < 8; index++) flows.push(await startLogin(timed, `${app}/api/auth/idp/login?next=/${index}`, jar))
	assert.equal(jar.cookies.size, 5)
	// The newest five survive; the oldest were dropped.
	await rejectsWith(finishLogin(timed, await idp.authorize(flows[0]!.authorizationUrl), jar), 'OAUTH_TRANSACTION_MISSING')
	assert.equal((await finishLogin(timed, await idp.authorize(flows[7]!.authorizationUrl), jar)).next, '/7')
	assert.equal((await finishLogin(timed, await idp.authorize(flows[3]!.authorizationUrl), jar)).next, '/3')
})

test('over plain HTTP in development the cookie has no __Host- prefix nor Secure', async () => {
	const idp = await FakeProvider.create()
	const oauth = client(idp)
	const started = await startLogin(oauth, 'http://localhost:4173/api/auth/idp/login')
	const cookie = started.jar.received[0]!
	assert.match(cookie, /^meeko\.oauth\./)
	assert.ok(!cookie.includes('Secure'))
	assert.equal(started.authorizationUrl.searchParams.get('redirect_uri'), 'http://localhost:4173/api/auth/idp/callback')
	const result = await finishLogin(oauth, await idp.authorize(started.authorizationUrl), started.jar)
	assert.equal(result.next, '/')
	// A __Host- cookie from HTTPS is not read over HTTP, and the other way round.
	const secure = await startLogin(oauth)
	const callback = await idp.authorize(secure.authorizationUrl)
	await rejectsWith(finishLogin(oauth, callback.href.replace('https://app.example', 'http://localhost:4173'), secure.jar), 'OAUTH_TRANSACTION_MISSING')
})

test('unknown providers answer 404 and the provider id cannot reach the prototype', async () => {
	const idp = await FakeProvider.create()
	const oauth = client(idp)
	const context = testContext(`${app}/api/auth/x/login`, new CookieJar())
	for (const id of ['google', '__proto__', 'constructor', 'toString']) {
		const error = await rejectsWith(oauth.login(context, id), 'OAUTH_UNKNOWN_PROVIDER')
		assert.equal(error.status, 404)
	}
	await rejectsWith(oauth.callback(context, 'nope'), 'OAUTH_UNKNOWN_PROVIDER')
	assert.deepEqual(oauth.providers, ['idp'])
})

test('login options: extra scopes, prompt, login_hint, max_age and parameters; reserved parameters throw', async () => {
	const idp = await FakeProvider.create()
	const oauth = client(idp, {}, { authorizationParams: { ui_locales: 'es' } })
	const context = testContext(`${app}/api/auth/idp/login`, new CookieJar())
	const url = await oauth.authorizationUrl(context, 'idp', { scopes: ['offline_access', 'email'], prompt: 'login', loginHint: 'ada@example.com', maxAgeSeconds: 300, authorizationParams: { acr_values: 'mfa' } })
	assert.equal(url.searchParams.get('scope'), 'openid email profile offline_access')
	assert.equal(url.searchParams.get('prompt'), 'login')
	assert.equal(url.searchParams.get('login_hint'), 'ada@example.com')
	assert.equal(url.searchParams.get('max_age'), '300')
	assert.equal(url.searchParams.get('ui_locales'), 'es')
	assert.equal(url.searchParams.get('acr_values'), 'mfa')
	for (const name of ['state', 'nonce', 'redirect_uri', 'code_challenge', 'client_id', 'scope']) {
		await assert.rejects(oauth.authorizationUrl(context, 'idp', { authorizationParams: { [name]: 'x' } }), TypeError)
		assert.throws(() => oidc({ issuer: idp.issuer, clientId: 'a', authorizationParams: { [name]: 'x' } }), TypeError)
	}
	await assert.rejects(oauth.authorizationUrl(context, 'idp', { maxAgeSeconds: -1 }), TypeError)
	await assert.rejects(oauth.authorizationUrl(context, 'idp', { scopes: ['bad scope'] }), TypeError)
})

test('max_age makes auth_time required and recent', async () => {
	const idp = await FakeProvider.create()
	const oauth = client(idp)
	const run = async () => {
		const jar = new CookieJar()
		const context = testContext(`${app}/api/auth/idp/login`, jar)
		const url = await oauth.authorizationUrl(context, 'idp', { maxAgeSeconds: 300 })
		finish(context, jar)
		return finishLogin(oauth, await idp.authorize(url), jar)
	}
	await rejectsWith(run(), 'OAUTH_INVALID_ID_TOKEN', 'auth_time')
	idp.authTime = Math.floor(Date.now() / 1000) - 1000
	await rejectsWith(run(), 'OAUTH_INVALID_ID_TOKEN', 'auth_time')
	idp.authTime = Math.floor(Date.now() / 1000) - 100
	assert.equal((await run()).claims?.auth_time, idp.authTime)
})

test('nonce: an ID token for another transaction is rejected (replay)', async () => {
	const idp = await FakeProvider.create()
	const oauth = client(idp)
	idp.claims = (claims) => ({ ...claims, nonce: 'n'.repeat(43) })
	await rejectsWith(signIn(oauth, idp), 'OAUTH_INVALID_ID_TOKEN', 'nonce')
	idp.claims = ({ nonce: _nonce, ...claims }) => claims
	await rejectsWith(signIn(oauth, idp), 'OAUTH_INVALID_ID_TOKEN', 'nonce')
})

test('an OIDC token response without id_token, or with a non-Bearer token, is rejected', async () => {
	const idp = await FakeProvider.create()
	const oauth = client(idp)
	idp.tokenResponse = ({ id_token: _idToken, ...body }) => body
	await rejectsWith(signIn(oauth, idp), 'OAUTH_INVALID_ID_TOKEN', 'malformed')
	idp.tokenResponse = (body) => ({ ...body, token_type: 'DPoP' })
	await rejectsWith(signIn(oauth, idp), 'OAUTH_INVALID_PROVIDER_RESPONSE')
	idp.tokenResponse = (body) => ({ ...body, access_token: '' })
	await rejectsWith(signIn(oauth, idp), 'OAUTH_INVALID_PROVIDER_RESPONSE')
	idp.tokenResponse = (body) => ({ ...body, expires_in: 'soon' })
	await rejectsWith(signIn(oauth, idp), 'OAUTH_INVALID_PROVIDER_RESPONSE')
	idp.tokenResponse = (body) => ({ ...body, expires_in: '60', token_type: 'bearer' })
	const result = await signIn(oauth, idp)
	assert.ok(result.tokens.expiresAt! <= Date.now() + 60_000)
})

test('userInfo: true fills the profile from UserInfo after checking its sub', async () => {
	const idp = await FakeProvider.create()
	const oauth = client(idp, {}, { userInfo: true })
	idp.claims = ({ email: _email, email_verified: _verified, name: _name, ...claims }) => claims
	idp.userinfo = { sub: 'user-1', email: 'ada@userinfo.example', email_verified: false, name: 'Ada' }
	const result = await signIn(oauth, idp)
	assert.equal(result.profile.email, 'ada@userinfo.example')
	assert.equal(result.profile.emailVerified, false)
	assert.equal(result.profile.name, 'Ada')
	idp.userinfo = { sub: 'someone-else', email: 'victim@example.com', email_verified: true }
	await rejectsWith(signIn(oauth, idp), 'OAUTH_USERINFO_MISMATCH')
})

test('the token request is aborted with context.signal, and its reason is rethrown', async () => {
	const idp = await FakeProvider.create()
	const oauth = client(idp)
	await signIn(oauth, idp) // warm the discovery cache
	const started = await startLogin(oauth)
	const callbackUrl = await idp.authorize(started.authorizationUrl)
	const controller = new AbortController()
	const reason = new Error('client went away')
	idp.overrides.set('/token', () => {
		controller.abort(reason)
		throw new DOMException('aborted', 'AbortError')
	})
	await assert.rejects(finishLogin(oauth, callbackUrl, started.jar, 'idp', controller.signal), (error) => error === reason)
})

test('a slow or broken token endpoint fails closed without leaking anything', async () => {
	const idp = await FakeProvider.create()
	const oauth = client(idp, { timeoutMs: 50 })
	await signIn(oauth, idp)
	idp.overrides.set('/token', (request) => new Promise((_resolve, reject) => request.signal.addEventListener('abort', () => reject(request.signal.reason))))
	await rejectsWith(signIn(oauth, idp), 'OAUTH_PROVIDER_UNAVAILABLE')
	idp.overrides.set('/token', () => new Response('<html>oops access-1</html>', { status: 500, headers: { 'content-type': 'text/html' } }))
	await rejectsWith(signIn(oauth, idp), 'OAUTH_PROVIDER_UNAVAILABLE')
	idp.overrides.set('/token', () => new Response(null, { status: 302, headers: { location: 'https://evil.example/token' } }))
	await rejectsWith(signIn(oauth, idp), 'OAUTH_PROVIDER_UNAVAILABLE')
	idp.overrides.set('/token', () => new Response('{"access_token":"access-1"', { headers: { 'content-type': 'application/json' } }))
	await rejectsWith(signIn(oauth, idp), 'OAUTH_INVALID_PROVIDER_RESPONSE')
	idp.overrides.set('/token', () => new Response(JSON.stringify({ access_token: 'x'.repeat(300_000), token_type: 'Bearer' }), { headers: { 'content-type': 'application/json' } }))
	await rejectsWith(signIn(oauth, idp), 'OAUTH_PROVIDER_UNAVAILABLE')
	// Streaming without Content-Length is cut at the limit too.
	idp.overrides.set('/token', () => {
		const chunk = new TextEncoder().encode('x'.repeat(64 * 1024))
		let sent = 0
		const body = new ReadableStream<Uint8Array>({
			pull(controller) {
				if (sent++ > 100) controller.close()
				else controller.enqueue(chunk)
			},
		})
		return new Response(body, { headers: { 'content-type': 'application/json' } })
	})
	await rejectsWith(signIn(oauth, idp), 'OAUTH_PROVIDER_UNAVAILABLE')
	// A token endpoint that answers 400 with HTML is not an OAuth error.
	idp.overrides.set('/token', () => new Response('bad', { status: 400, headers: { 'content-type': 'text/plain' } }))
	await rejectsWith(signIn(oauth, idp), 'OAUTH_PROVIDER_UNAVAILABLE')
})

test('next is validated again at the callback, even from a well-formed cookie', async () => {
	const idp = await FakeProvider.create()
	const oauth = client(idp)
	const started = await startLogin(oauth)
	const callbackUrl = await idp.authorize(started.authorizationUrl)
	const [[name, value]] = [...started.jar.cookies]
	const transaction = decodeTransaction(value!)!
	started.jar.cookies.set(name!, encodeTransaction({ ...transaction, next: 'https://evil.example' }))
	const result = await finishLogin(oauth, callbackUrl, started.jar)
	assert.equal(result.next, '/')
})

test('a cookie with another code_verifier cannot redeem the code', async () => {
	const idp = await FakeProvider.create()
	const oauth = client(idp)
	const started = await startLogin(oauth)
	const callbackUrl = await idp.authorize(started.authorizationUrl)
	const [[name, value]] = [...started.jar.cookies]
	started.jar.cookies.set(name!, encodeTransaction({ ...decodeTransaction(value!)!, codeVerifier: 'v'.repeat(43) }))
	const error = await rejectsWith(finishLogin(oauth, callbackUrl, started.jar), 'OAUTH_TOKEN_ERROR')
	assert.equal(error.providerError, 'invalid_grant')
})

test('createOAuthClient validates its configuration', () => {
	const provider = oidc({ issuer: 'https://idp.example', clientId: 'a' })
	assert.throws(() => createOAuthClient({ providers: {} }), TypeError)
	assert.throws(() => createOAuthClient({ providers: { 'bad id': provider } }), TypeError)
	assert.throws(() => createOAuthClient({ providers: { fake: { type: 'oidc', issuer: 'https://idp.example', clientId: 'a' } } }), TypeError)
	assert.throws(() => createOAuthClient({ providers: { idp: provider }, redirectUri: '//evil.example/cb' }), TypeError)
	assert.throws(() => createOAuthClient({ providers: { idp: provider }, redirectUri: 'http://app.example/cb' }), TypeError)
	assert.throws(() => createOAuthClient({ providers: { idp: provider }, defaultNext: 'https://evil.example' }), TypeError)
	assert.throws(() => createOAuthClient({ providers: { idp: provider }, clockSkewMs: -1 }), TypeError)
	assert.throws(() => createOAuthClient({ providers: { idp: provider }, jwksTtlMs: 1000, jwksCooldownMs: 5000 }), TypeError)
	assert.throws(() => createOAuthClient({ providers: { idp: provider }, timeoutMs: 0 }), TypeError)
	assert.throws(() => oidc({ issuer: 'http://idp.example', clientId: 'a' }), TypeError)
	assert.throws(() => oidc({ issuer: 'https://idp.example', clientId: '' }), TypeError)
	assert.throws(() => oidc({ issuer: 'https://idp.example', clientId: 'a', clientAuthentication: 'client_secret_basic' }), TypeError)
	assert.throws(() => oidc({ issuer: 'https://idp.example', clientId: 'a', clientSecret: 's', clientAuthentication: 'none' }), TypeError)
	assert.throws(() => oidc({ issuer: 'https://idp.example', clientId: 'a', algorithms: ['HS256' as 'RS256'] }), TypeError)
	assert.throws(() => oidc({ issuer: 'https://idp.example', clientId: 'a', algorithms: [] }), TypeError)
	// A local IdP over HTTP is fine.
	assert.equal(oidc({ issuer: 'http://localhost:8080/realms/dev', clientId: 'a' }).issuer, 'http://localhost:8080/realms/dev')
	const custom = createOAuthClient({ providers: { idp: provider }, redirectUri: 'https://app.example/oauth/{provider}' })
	assert.deepEqual(custom.providers, ['idp'])
})

test('a custom redirect URI with {provider} is used in both steps', async () => {
	const idp = await FakeProvider.create()
	const oauth = client(idp, { redirectUri: '/auth/{provider}/done' })
	const started = await startLogin(oauth)
	assert.equal(started.authorizationUrl.searchParams.get('redirect_uri'), 'https://app.example/auth/idp/done')
	const result = await finishLogin(oauth, await idp.authorize(started.authorizationUrl), started.jar)
	assert.equal(result.profile.subject, 'user-1')
})
