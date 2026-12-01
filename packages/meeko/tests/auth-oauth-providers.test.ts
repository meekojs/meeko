import assert from 'node:assert/strict'
import test from 'node:test'

import type { OAuthClient } from '../src/auth/oauth/client'
import type { IdTokenRejection, OAuthErrorCode } from '../src/auth/oauth/errors'
import type { OAuthProvider } from '../src/auth/oauth/providers'

import { createOAuthClient, github, google, microsoftEntraId, oauth2, OAuthError, oidc } from '../src/auth'
import { CookieJar, FakeProvider, finish, testContext } from './helpers/fake-oauth-provider'

const app = 'https://app.example'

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
	for (const secret of ['access-1', 'refresh-1', 'gho_secret', 'github-secret']) assert.ok(!`${caught.message} ${JSON.stringify(caught)}`.includes(secret))
	return caught
}

function clientFor(provider: OAuthProvider, idp: FakeProvider): OAuthClient {
	return createOAuthClient({ providers: { p: provider }, fetch: idp.fetch })
}

async function signIn(oauth: OAuthClient, idp: FakeProvider, loginUrl = `${app}/api/auth/p/login`) {
	const jar = new CookieJar()
	const loginContext = testContext(loginUrl, jar)
	const response = await oauth.login(loginContext, 'p')
	finish(loginContext, jar)
	const authorizationUrl = new URL(response.headers.get('location')!)
	const callback = await idp.authorize(authorizationUrl)
	const context = testContext(callback.href, jar)
	try {
		return { result: await oauth.callback(context, 'p'), authorizationUrl, callback }
	} finally {
		finish(context, jar)
	}
}

test('Google: discovery at accounts.google.com, both iss spellings, normalized issuer', async () => {
	const idp = await FakeProvider.create({ issuer: 'https://accounts.google.com', clientId: 'id.apps.googleusercontent.com' })
	const oauth = clientFor(google({ clientId: idp.clientId, clientSecret: idp.clientSecret }), idp)
	const first = await signIn(oauth, idp)
	let result = first.result
	const authorizationUrl = first.authorizationUrl
	assert.equal(result.profile.issuer, 'https://accounts.google.com')
	assert.equal(authorizationUrl.searchParams.get('scope'), 'openid email profile')
	assert.equal(authorizationUrl.searchParams.has('access_type'), false)
	idp.claims = (claims) => ({ ...claims, iss: 'accounts.google.com' })
	;({ result } = await signIn(oauth, idp))
	assert.equal(result.profile.issuer, 'https://accounts.google.com', 'the account key does not depend on the spelling')
	assert.equal(result.claims?.iss, 'accounts.google.com')
	idp.claims = (claims) => ({ ...claims, iss: 'https://accounts.google.com.evil.example' })
	await rejectsWith(signIn(oauth, idp), 'OAUTH_INVALID_ID_TOKEN', 'issuer')
	idp.claims = (claims) => ({ ...claims, email_verified: 'true' })
	;({ result } = await signIn(oauth, idp))
	assert.equal(result.profile.emailVerified, false, 'only the boolean true counts')
})

test('Google: hostedDomain sends hd and requires the hd claim; offline asks for a refresh token', async () => {
	const idp = await FakeProvider.create({ issuer: 'https://accounts.google.com' })
	const oauth = clientFor(google({ clientId: idp.clientId, clientSecret: idp.clientSecret, hostedDomain: 'example.com', offline: true }), idp)
	idp.claims = (claims) => ({ ...claims, hd: 'example.com' })
	const { result, authorizationUrl } = await signIn(oauth, idp)
	assert.equal(authorizationUrl.searchParams.get('hd'), 'example.com')
	assert.equal(authorizationUrl.searchParams.get('access_type'), 'offline')
	assert.equal(authorizationUrl.searchParams.get('prompt'), 'consent')
	assert.equal(result.profile.subject, 'user-1')
	// A personal account (no hd) or another domain: the parameter alone proves nothing.
	idp.claims = (claims) => claims
	await rejectsWith(signIn(oauth, idp), 'OAUTH_INVALID_ID_TOKEN', 'hosted_domain')
	idp.claims = (claims) => ({ ...claims, hd: 'evil.example' })
	await rejectsWith(signIn(oauth, idp), 'OAUTH_INVALID_ID_TOKEN', 'hosted_domain')
	assert.throws(() => google({ clientId: 'a', hostedDomain: 'not a domain' }), TypeError)
})

const tenantA = '0d7c8a4e-1b2f-4c3d-9e8f-7a6b5c4d3e2f'
const tenantB = '6f1e2d3c-4b5a-4968-8776-655443322110'
const consumers = '9188040d-6c67-4c5b-b112-36a304b66dad'
const template = 'https://login.microsoftonline.com/{tenantid}/v2.0'

async function entra(tenant: string, issuer: string): Promise<FakeProvider> {
	return FakeProvider.create({ issuer, discoveryUrl: `https://login.microsoftonline.com/${tenant}/v2.0/.well-known/openid-configuration` })
}

const asTenant =
	(tid: string, iss = `https://login.microsoftonline.com/${tid}/v2.0`) =>
	(claims: Record<string, unknown>) => ({ ...claims, iss, tid })

test('Entra ID common: iss must be the template with the token tid, and the profile issuer is the tenant', async () => {
	const idp = await entra('common', template)
	const oauth = clientFor(microsoftEntraId({ tenant: 'common', clientId: idp.clientId, clientSecret: idp.clientSecret }), idp)
	idp.claims = asTenant(tenantA)
	let { result } = await signIn(oauth, idp)
	assert.equal(result.profile.issuer, `https://login.microsoftonline.com/${tenantA}/v2.0`)
	idp.claims = asTenant(consumers)
	;({ result } = await signIn(oauth, idp))
	assert.equal(result.profile.issuer, `https://login.microsoftonline.com/${consumers}/v2.0`)
	// The iss of one tenant with the tid of another.
	idp.claims = asTenant(tenantA, `https://login.microsoftonline.com/${tenantB}/v2.0`)
	await rejectsWith(signIn(oauth, idp), 'OAUTH_INVALID_ID_TOKEN', 'issuer')
	// The literal template, a tid that is not a GUID, or none.
	idp.claims = asTenant(tenantA, template)
	await rejectsWith(signIn(oauth, idp), 'OAUTH_INVALID_ID_TOKEN', 'issuer')
	idp.claims = asTenant('evil.example/v2.0#')
	await rejectsWith(signIn(oauth, idp), 'OAUTH_INVALID_ID_TOKEN', 'tenant')
	idp.claims = (claims) => ({ ...claims, iss: `https://login.microsoftonline.com/${tenantA}/v2.0` })
	await rejectsWith(signIn(oauth, idp), 'OAUTH_INVALID_ID_TOKEN', 'tenant')
})

test('Entra ID organizations: allowedTenants and no personal accounts', async () => {
	const idp = await entra('organizations', template)
	const oauth = clientFor(microsoftEntraId({ tenant: 'organizations', clientId: idp.clientId, clientSecret: idp.clientSecret, allowedTenants: [tenantA.toUpperCase(), consumers] }), idp)
	idp.claims = asTenant(tenantA)
	assert.equal((await signIn(oauth, idp)).result.profile.subject, 'user-1')
	idp.claims = asTenant(tenantB)
	await rejectsWith(signIn(oauth, idp), 'OAUTH_INVALID_ID_TOKEN', 'tenant')
	idp.claims = asTenant(consumers)
	await rejectsWith(signIn(oauth, idp), 'OAUTH_INVALID_ID_TOKEN', 'tenant')
	// The iss parameter of the authorization response must name the tenant of the token.
	const anyOrg = clientFor(microsoftEntraId({ tenant: 'organizations', clientId: idp.clientId, clientSecret: idp.clientSecret }), idp)
	idp.sendIss = true
	idp.metadata.issuer = template
	idp.issuer = `https://login.microsoftonline.com/${tenantB}/v2.0`
	idp.claims = asTenant(tenantA)
	await rejectsWith(signIn(anyOrg, idp), 'OAUTH_ISSUER_MISMATCH')
	// An iss parameter of a tenant outside allowedTenants is rejected before the code is redeemed.
	const tokenRequests = idp.count('/token')
	await rejectsWith(signIn(oauth, idp), 'OAUTH_ISSUER_MISMATCH')
	assert.equal(idp.count('/token'), tokenRequests)
	idp.issuer = `https://login.microsoftonline.com/${tenantA}/v2.0`
	assert.equal((await signIn(oauth, idp)).result.profile.issuer, idp.issuer)
})

test('Entra ID with one tenant: exact iss and tid; emailVerified only with xms_edov', async () => {
	const issuer = `https://login.microsoftonline.com/${tenantA}/v2.0`
	const idp = await entra(tenantA, issuer)
	const oauth = clientFor(microsoftEntraId({ tenant: tenantA, clientId: idp.clientId, clientSecret: idp.clientSecret }), idp)
	idp.claims = ({ email_verified: _verified, ...claims }) => ({ ...claims, tid: tenantA })
	let { result } = await signIn(oauth, idp)
	assert.equal(result.profile.issuer, issuer)
	assert.equal(result.profile.email, 'ada@example.com')
	assert.equal(result.profile.emailVerified, false, 'an Entra email is not proof of the mailbox')
	idp.claims = ({ email_verified: _verified, ...claims }) => ({ ...claims, tid: tenantA, xms_edov: true })
	;({ result } = await signIn(oauth, idp))
	assert.equal(result.profile.emailVerified, true)
	idp.claims = asTenant(tenantB, issuer)
	await rejectsWith(signIn(oauth, idp), 'OAUTH_INVALID_ID_TOKEN', 'tenant')
	idp.claims = asTenant(tenantB)
	await rejectsWith(signIn(oauth, idp), 'OAUTH_INVALID_ID_TOKEN', 'issuer')
	// consumers is the tenant of personal accounts.
	const personal = await entra('consumers', `https://login.microsoftonline.com/${consumers}/v2.0`)
	personal.claims = asTenant(consumers)
	const personalClient = clientFor(microsoftEntraId({ tenant: 'consumers', clientId: personal.clientId, clientSecret: personal.clientSecret }), personal)
	assert.equal((await signIn(personalClient, personal)).result.profile.issuer, `https://login.microsoftonline.com/${consumers}/v2.0`)
})

test('Entra ID rejects tenants it cannot validate', () => {
	assert.throws(() => microsoftEntraId({ tenant: 'contoso.onmicrosoft.com', clientId: 'a' }), TypeError)
	assert.throws(() => microsoftEntraId({ tenant: '', clientId: 'a' }), TypeError)
	assert.throws(() => microsoftEntraId({ tenant: tenantA, clientId: 'a', allowedTenants: [tenantB] }), TypeError)
	assert.throws(() => microsoftEntraId({ tenant: 'common', clientId: 'a', allowedTenants: ['contoso'] }), TypeError)
	assert.throws(() => microsoftEntraId({ tenant: 'common', clientId: 'a', allowedTenants: [] }), TypeError)
	assert.equal(microsoftEntraId({ tenant: 'Common', clientId: 'a' }).issuer, template)
})

/** GitHub's endpoints on the fake provider. */
function fakeGitHub(idp: FakeProvider, options: { emails?: unknown; emailsStatus?: number; tokenError?: boolean } = {}): void {
	idp.overrides.set('/login/oauth/access_token', (request) => {
		assert.equal(request.headers.get('accept'), 'application/json')
		return request.formData().then((form) => {
			const json = (value: unknown) => new Response(JSON.stringify(value), { headers: { 'content-type': 'application/json; charset=utf-8' } })
			// GitHub answers its errors with 200.
			if (options.tokenError || form.get('client_secret') !== 'github-secret' || !form.get('code_verifier')) return json({ error: 'bad_verification_code', error_description: 'The code passed is incorrect or expired.' })
			return json({ access_token: 'gho_secret', token_type: 'bearer', scope: 'read:user,user:email' })
		})
	})
	const api =
		(body: unknown, status = 200) =>
		(request: Request) => {
			assert.equal(request.headers.get('authorization'), 'Bearer gho_secret')
			assert.equal(request.headers.get('x-github-api-version'), '2022-11-28')
			assert.equal(request.headers.get('accept'), 'application/vnd.github+json')
			assert.ok(request.headers.get('user-agent'))
			return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json; charset=utf-8' } })
		}
	idp.overrides.set('/user', api({ id: 583231, login: 'octocat', name: null, avatar_url: 'https://avatars.githubusercontent.com/u/583231', email: 'public@example.com' }))
	idp.overrides.set(
		'/user/emails',
		api(
			options.emails ?? [
				{ email: 'other@example.com', primary: false, verified: true },
				{ email: 'octocat@example.com', primary: true, verified: true },
			],
			options.emailsStatus,
		),
	)
}

test('GitHub: numeric id as subject, verified primary email, comma-separated scopes, client_secret_post', async () => {
	const idp = await FakeProvider.create()
	fakeGitHub(idp)
	const oauth = clientFor(github({ clientId: 'Iv1.app', clientSecret: 'github-secret' }), idp)
	const { result, authorizationUrl } = await signIn(oauth, idp)
	assert.equal(authorizationUrl.origin + authorizationUrl.pathname, 'https://github.com/login/oauth/authorize')
	assert.equal(authorizationUrl.searchParams.get('scope'), 'read:user user:email')
	assert.equal(authorizationUrl.searchParams.get('code_challenge_method'), 'S256')
	assert.equal(authorizationUrl.searchParams.has('nonce'), false)
	assert.deepEqual({ ...result.profile, raw: undefined }, { issuer: 'https://github.com', subject: '583231', email: 'octocat@example.com', emailVerified: true, name: 'octocat', picture: 'https://avatars.githubusercontent.com/u/583231', raw: undefined })
	assert.equal(result.claims, undefined)
	assert.equal(result.tokens.idToken, undefined)
	assert.deepEqual(result.tokens.scope, ['read:user', 'user:email'])
	assert.ok(idp.requests.some((request) => request.url === 'https://api.github.com/user/emails'))
	// No discovery for a plain OAuth 2 provider.
	assert.equal(idp.count('/.well-known/openid-configuration'), 0)
	assert.equal(await oauth.logoutUrl('p'), undefined)
	await rejectsWith(oauth.revoke('p', 'gho_secret'), 'OAUTH_UNSUPPORTED')
	await rejectsWith(oauth.userInfo('p', 'gho_secret', { subject: '583231' }), 'OAUTH_UNSUPPORTED')
	await rejectsWith(oauth.verifyIdToken('p', 'a.b.c'), 'OAUTH_UNSUPPORTED')
})

test('GitHub: an unverified primary email, or no user:email scope, gives no email; 200 errors are token errors', async () => {
	let idp = await FakeProvider.create()
	fakeGitHub(idp, { emails: [{ email: 'octocat@example.com', primary: true, verified: false }] })
	let oauth = clientFor(github({ clientId: 'Iv1.app', clientSecret: 'github-secret' }), idp)
	let { result } = await signIn(oauth, idp)
	assert.equal(result.profile.email, undefined)
	assert.equal(result.profile.emailVerified, false)
	idp = await FakeProvider.create()
	fakeGitHub(idp, { emails: { message: 'Resource not accessible by integration' }, emailsStatus: 403 })
	oauth = clientFor(github({ clientId: 'Iv1.app', clientSecret: 'github-secret' }), idp)
	;({ result } = await signIn(oauth, idp))
	assert.equal(result.profile.email, undefined, 'the public email of /user is not used')
	idp = await FakeProvider.create()
	fakeGitHub(idp, { tokenError: true })
	oauth = clientFor(github({ clientId: 'Iv1.app', clientSecret: 'github-secret' }), idp)
	const error = await rejectsWith(signIn(oauth, idp), 'OAUTH_TOKEN_ERROR')
	assert.equal(error.providerError, 'bad_verification_code')
})

test('GitHub Enterprise Server uses its own host and /api/v3', async () => {
	const idp = await FakeProvider.create()
	fakeGitHub(idp)
	idp.overrides.set('/api/v3/user', idp.overrides.get('/user')!)
	idp.overrides.set('/api/v3/user/emails', idp.overrides.get('/user/emails')!)
	const oauth = clientFor(github({ clientId: 'Iv1.app', clientSecret: 'github-secret', enterpriseUrl: 'https://github.example.com/' }), idp)
	const { result, authorizationUrl } = await signIn(oauth, idp)
	assert.equal(authorizationUrl.origin, 'https://github.example.com')
	assert.equal(result.profile.issuer, 'https://github.example.com')
	assert.ok(idp.requests.some((request) => request.url === 'https://github.example.com/api/v3/user'))
	assert.throws(() => github({ clientId: 'a', clientSecret: 'b', enterpriseUrl: 'http://github.example.com' }), TypeError)
})

test('a generic OAuth 2 provider reads the profile with its own function, and its output is checked', async () => {
	const idp = await FakeProvider.create()
	let profile: () => unknown = () => ({ subject: '42', email: 'ada@example.com', emailVerified: true, name: 'Ada', raw: { id: 42 } })
	const provider = oauth2({
		issuer: 'https://api.example',
		clientId: idp.clientId,
		clientSecret: idp.clientSecret,
		authorizationEndpoint: 'https://idp.example/authorize',
		tokenEndpoint: 'https://idp.example/token',
		revocationEndpoint: 'https://idp.example/revoke',
		scopes: ['identify'],
		profile: async ({ fetchJson, tokens }) => {
			assert.equal(tokens.accessToken, 'access-1')
			const me = (await fetchJson('https://idp.example/userinfo')) as { sub: string }
			assert.equal(me.sub, 'user-1')
			return profile() as never
		},
	})
	const oauth = clientFor(provider, idp)
	const { result } = await signIn(oauth, idp)
	assert.deepEqual({ ...result.profile }, { issuer: 'https://api.example', subject: '42', email: 'ada@example.com', emailVerified: true, name: 'Ada', picture: undefined, raw: { id: 42 } })
	profile = () => ({ subject: '' })
	await rejectsWith(signIn(oauth, idp), 'OAUTH_INVALID_PROVIDER_RESPONSE')
	profile = () => ({ subject: '1', email: 42 })
	await rejectsWith(signIn(oauth, idp), 'OAUTH_INVALID_PROVIDER_RESPONSE')
	profile = () => ({ subject: '1', emailVerified: true })
	assert.equal((await signIn(oauth, idp)).result.profile.emailVerified, false, 'no email, nothing verified')
	const bug = new Error('database down')
	profile = () => {
		throw bug
	}
	const error = await rejectsWith(signIn(oauth, idp), 'OAUTH_INVALID_PROVIDER_RESPONSE')
	assert.equal(error.cause, bug)
	await oauth.revoke('p', 'access-1')
	assert.deepEqual(idp.revoked, ['access-1'])
	assert.throws(() => oauth2({ issuer: 'x', clientId: 'a', authorizationEndpoint: 'https://a.example', tokenEndpoint: 'http://a.example', profile: () => ({ subject: '1' }) }), TypeError)
	assert.throws(() => oauth2({ issuer: '', clientId: 'a', authorizationEndpoint: 'https://a.example', tokenEndpoint: 'https://a.example', profile: () => ({ subject: '1' }) }), TypeError)
	assert.throws(() => oauth2({ issuer: 'x', clientId: 'a', authorizationEndpoint: 'https://a.example', tokenEndpoint: 'https://a.example' } as never), TypeError)
})

test('refresh: new tokens, the old refresh token kept when not rotated, ID token verified, invalid_grant typed', async () => {
	const idp = await FakeProvider.create()
	const oauth = clientFor(oidc({ issuer: idp.issuer, clientId: idp.clientId, clientSecret: idp.clientSecret }), idp)
	const tokens = await oauth.refresh('p', 'refresh-1', { subject: 'user-1' })
	assert.equal(tokens.accessToken, 'access-2')
	assert.equal(tokens.refreshToken, 'refresh-1')
	const request = idp.requests.find((entry) => entry.url.endsWith('/token'))!
	assert.equal(request.body?.get('grant_type'), 'refresh_token')
	assert.ok(request.headers.get('authorization')?.startsWith('Basic '))
	idp.tokenResponse = (body) => ({ ...body, refresh_token: 'refresh-rotated' })
	assert.equal((await oauth.refresh('p', 'refresh-1')).refreshToken, 'refresh-rotated')
	await rejectsWith(oauth.refresh('p', 'refresh-1', { subject: 'someone-else' }), 'OAUTH_INVALID_ID_TOKEN', 'subject')
	idp.claims = (claims) => ({ ...claims, aud: 'another-client' })
	await rejectsWith(oauth.refresh('p', 'refresh-1'), 'OAUTH_INVALID_ID_TOKEN', 'audience')
	const error = await rejectsWith(oauth.refresh('p', 'stale'), 'OAUTH_TOKEN_ERROR')
	assert.equal(error.providerError, 'invalid_grant')
	assert.equal(error.providerErrorDescription, 'Refresh token revoked')
	await assert.rejects(oauth.refresh('p', ''), TypeError)
})

test('revoke (RFC 7009) authenticates the client and sends the hint; errors are typed', async () => {
	const idp = await FakeProvider.create()
	const oauth = clientFor(oidc({ issuer: idp.issuer, clientId: idp.clientId, clientSecret: idp.clientSecret }), idp)
	await oauth.revoke('p', 'refresh-1', { tokenTypeHint: 'refresh_token' })
	assert.deepEqual(idp.revoked, ['refresh-1'])
	const request = idp.requests.find((entry) => entry.url.endsWith('/revoke'))!
	assert.equal(request.body?.get('token_type_hint'), 'refresh_token')
	assert.ok(request.headers.get('authorization')?.startsWith('Basic '))
	const wrong = clientFor(oidc({ issuer: idp.issuer, clientId: idp.clientId, clientSecret: 'wrong' }), idp)
	const error = await rejectsWith(wrong.revoke('p', 'refresh-1'), 'OAUTH_TOKEN_ERROR')
	assert.equal(error.providerError, 'invalid_client')
	idp.overrides.set('/revoke', () => new Response('OK', { status: 200, headers: { 'content-type': 'text/plain' } }))
	await oauth.revoke('p', 'refresh-1')
	idp.overrides.set('/revoke', () => new Response(null, { status: 503 }))
	await rejectsWith(oauth.revoke('p', 'refresh-1'), 'OAUTH_PROVIDER_UNAVAILABLE')
	idp.metadata.revocation_endpoint = undefined
	await rejectsWith(clientFor(oidc({ issuer: idp.issuer, clientId: idp.clientId, clientSecret: idp.clientSecret }), idp).revoke('p', 'x'), 'OAUTH_UNSUPPORTED')
})

test('userInfo checks that the sub is the one of the ID token', async () => {
	const idp = await FakeProvider.create()
	const oauth = clientFor(oidc({ issuer: idp.issuer, clientId: idp.clientId, clientSecret: idp.clientSecret }), idp)
	idp.userinfo = { sub: 'user-1', email: 'ada@example.com' }
	assert.equal((await oauth.userInfo('p', 'access-1', { subject: 'user-1' })).email, 'ada@example.com')
	await rejectsWith(oauth.userInfo('p', 'access-1', { subject: 'user-2' }), 'OAUTH_USERINFO_MISMATCH')
	idp.userinfo = { email: 'no-sub@example.com' }
	await rejectsWith(oauth.userInfo('p', 'access-1', { subject: 'user-1' }), 'OAUTH_USERINFO_MISMATCH')
	await rejectsWith(oauth.userInfo('p', 'expired', { subject: 'user-1' }), 'OAUTH_PROVIDER_UNAVAILABLE')
	// A signed UserInfo (application/jwt) is not supported.
	idp.overrides.set('/userinfo', () => new Response('a.b.c', { headers: { 'content-type': 'application/jwt' } }))
	await rejectsWith(oauth.userInfo('p', 'access-1', { subject: 'user-1' }), 'OAUTH_PROVIDER_UNAVAILABLE')
	await assert.rejects(oauth.userInfo('p', 'access-1', {} as never), TypeError)
})

test('logoutUrl builds an RP-initiated logout URL from end_session_endpoint', async () => {
	const idp = await FakeProvider.create()
	const oauth = clientFor(oidc({ issuer: idp.issuer, clientId: idp.clientId, clientSecret: idp.clientSecret }), idp)
	const url = (await oauth.logoutUrl('p', { idTokenHint: 'id.token.hint', postLogoutRedirectUri: 'https://app.example/goodbye', state: 'xyz' }))!
	assert.equal(url.origin + url.pathname, 'https://idp.example/logout')
	assert.equal(url.searchParams.get('tenant'), 'main', 'the query of the endpoint is kept')
	assert.equal(url.searchParams.get('client_id'), 'client-1')
	assert.equal(url.searchParams.get('id_token_hint'), 'id.token.hint')
	assert.equal(url.searchParams.get('post_logout_redirect_uri'), 'https://app.example/goodbye')
	assert.equal(url.searchParams.get('state'), 'xyz')
	await assert.rejects(oauth.logoutUrl('p', { postLogoutRedirectUri: '/goodbye' }), TypeError)
	await assert.rejects(oauth.logoutUrl('p', { postLogoutRedirectUri: 'javascript:alert(1)' }), TypeError)
	const bare = await FakeProvider.create({ issuer: 'https://bare.example' })
	bare.metadata.end_session_endpoint = undefined
	assert.equal(await clientFor(oidc({ issuer: bare.issuer, clientId: 'a' }), bare).logoutUrl('p'), undefined)
})
