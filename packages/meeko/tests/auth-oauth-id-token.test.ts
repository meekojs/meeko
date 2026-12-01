import assert from 'node:assert/strict'
import test from 'node:test'

import type { OAuthClient, OAuthClientOptions } from '../src/auth/oauth/client'
import type { IdTokenRejection, OAuthErrorCode } from '../src/auth/oauth/errors'
import type { TestAlgorithm } from './helpers/fake-oauth-provider'

import { createOAuthClient, OAuthError, oidc } from '../src/auth'
import { decodeBase64Url, timingSafeEqual } from '../src/auth/oauth/encoding'
import { encodeBase64Url } from '../src/server/runtime/base64url'
import { atHash, FakeProvider, generateKey, signJwt } from './helpers/fake-oauth-provider'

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
	return caught
}

function client(idp: FakeProvider, options: Partial<OAuthClientOptions> = {}, provider: Partial<Parameters<typeof oidc>[0]> = {}): OAuthClient {
	return createOAuthClient({ providers: { idp: oidc({ issuer: idp.issuer, clientId: idp.clientId, clientSecret: idp.clientSecret, ...provider }) }, fetch: idp.fetch, ...options })
}

const nonce = 'n'.repeat(43)

test('every supported algorithm verifies: RS256/384/512, PS256/384/512, ES256/384 and EdDSA', async () => {
	const algorithms: TestAlgorithm[] = ['RS256', 'RS384', 'RS512', 'PS256', 'PS384', 'PS512', 'ES256', 'ES384', 'EdDSA']
	for (const alg of algorithms) {
		const idp = await FakeProvider.create({ alg })
		const claims = await client(idp).verifyIdToken('idp', await idp.signIdToken(idp.baseClaims(nonce)), { nonce })
		assert.equal(claims.sub, 'user-1', alg)
	}
})

test('none, HS256 and unknown algorithms are rejected before any key is fetched', async () => {
	const idp = await FakeProvider.create()
	const oauth = client(idp)
	const b64 = (value: unknown) => encodeBase64Url(new TextEncoder().encode(JSON.stringify(value)))
	const payload = b64(idp.baseClaims())
	await rejectsWith(oauth.verifyIdToken('idp', `${b64({ alg: 'none' })}.${payload}.`), 'OAUTH_INVALID_ID_TOKEN', 'algorithm')
	await rejectsWith(oauth.verifyIdToken('idp', `${b64({ alg: 'none' })}.${payload}.AAAA`), 'OAUTH_INVALID_ID_TOKEN', 'algorithm')
	await rejectsWith(oauth.verifyIdToken('idp', `${b64({ alg: 'NONE' })}.${payload}.AAAA`), 'OAUTH_INVALID_ID_TOKEN', 'algorithm')
	// HS256 signed with the client secret, the classic algorithm confusion.
	const hmac = await generateKey('HS256', 'key-1')
	await rejectsWith(oauth.verifyIdToken('idp', await signJwt(hmac, idp.baseClaims())), 'OAUTH_INVALID_ID_TOKEN', 'algorithm')
	await rejectsWith(oauth.verifyIdToken('idp', `${b64({ alg: 'ES512' })}.${payload}.AAAA`), 'OAUTH_INVALID_ID_TOKEN', 'algorithm')
	await rejectsWith(oauth.verifyIdToken('idp', `${b64({})}.${payload}.AAAA`), 'OAUTH_INVALID_ID_TOKEN', 'malformed')
	assert.equal(idp.count('/jwks'), 0)
})

test('the allowlist: the provider option, then the discovery list, and RS256 when the provider lists none', async () => {
	const idp = await FakeProvider.create({ alg: 'ES256' })
	const token = await idp.signIdToken(idp.baseClaims())
	await rejectsWith(client(idp, {}, { algorithms: ['RS256'] }).verifyIdToken('idp', token), 'OAUTH_INVALID_ID_TOKEN', 'algorithm')
	assert.equal((await client(idp, {}, { algorithms: ['ES256'] }).verifyIdToken('idp', token)).sub, 'user-1')
	idp.metadata.id_token_signing_alg_values_supported = ['RS256', 'HS256']
	await rejectsWith(client(idp).verifyIdToken('idp', token), 'OAUTH_INVALID_ID_TOKEN', 'algorithm')
	idp.metadata.id_token_signing_alg_values_supported = undefined
	await rejectsWith(client(idp).verifyIdToken('idp', token), 'OAUTH_INVALID_ID_TOKEN', 'algorithm')
	idp.metadata.id_token_signing_alg_values_supported = ['HS256', 'none']
	await rejectsWith(client(idp).verifyIdToken('idp', token), 'OAUTH_INVALID_ID_TOKEN', 'algorithm')
})

test('a key is used only for its own kty, curve, alg and use', async () => {
	const idp = await FakeProvider.create()
	const rsa = idp.signingKey
	// The same RSA key, but the token claims PS256 while the JWK says RS256.
	const ps = { ...rsa, alg: 'PS256' as const }
	await rejectsWith(client(idp).verifyIdToken('idp', await signJwt({ ...ps, privateKey: (await generateKey('PS256', 'key-1')).privateKey }, idp.baseClaims())), 'OAUTH_INVALID_ID_TOKEN', 'key')
	// An EC token pointing at the RSA kid.
	const ec = await generateKey('ES256', 'key-1')
	await rejectsWith(client(idp).verifyIdToken('idp', await signJwt(ec, idp.baseClaims())), 'OAUTH_INVALID_ID_TOKEN', 'key')
	// An encryption key, or one whose key_ops exclude verify.
	for (const change of [{ use: 'enc' }, { key_ops: ['encrypt'] }, { d: 'private' }]) {
		const other = await FakeProvider.create()
		other.signingKey.jwk = { ...other.signingKey.jwk, ...change }
		await rejectsWith(client(other).verifyIdToken('idp', await other.signIdToken(other.baseClaims())), 'OAUTH_INVALID_ID_TOKEN', 'key')
	}
	// A JWK without alg is fine if its kty matches.
	const noAlg = await FakeProvider.create()
	delete noAlg.signingKey.jwk.alg
	delete noAlg.signingKey.jwk.use
	assert.equal((await client(noAlg).verifyIdToken('idp', await noAlg.signIdToken(noAlg.baseClaims()))).sub, 'user-1')
	// An ES384 token with a P-256 key under the same kid.
	const curves = await FakeProvider.create({ alg: 'ES256' })
	const p384 = await generateKey('ES384', 'key-1')
	await rejectsWith(client(curves).verifyIdToken('idp', await signJwt(p384, curves.baseClaims())), 'OAUTH_INVALID_ID_TOKEN', 'key')
})

test('RSA keys under 2048 bits are not accepted', async () => {
	const idp = await FakeProvider.create()
	idp.signingKey = await generateKey('RS256', 'weak', { modulusLength: 1024 })
	idp.keys = [idp.signingKey]
	await rejectsWith(client(idp).verifyIdToken('idp', await idp.signIdToken(idp.baseClaims())), 'OAUTH_INVALID_ID_TOKEN', 'key')
})

test('signatures: a changed payload, another key with the same kid and a truncated signature fail', async () => {
	const idp = await FakeProvider.create()
	const oauth = client(idp)
	const token = await idp.signIdToken(idp.baseClaims())
	const [header, , signature] = token.split('.')
	const forgedPayload = encodeBase64Url(new TextEncoder().encode(JSON.stringify({ ...idp.baseClaims(), sub: 'admin' })))
	await rejectsWith(oauth.verifyIdToken('idp', `${header}.${forgedPayload}.${signature}`), 'OAUTH_INVALID_ID_TOKEN', 'signature')
	const impostor = await generateKey('RS256', 'key-1')
	await rejectsWith(oauth.verifyIdToken('idp', await signJwt(impostor, idp.baseClaims())), 'OAUTH_INVALID_ID_TOKEN', 'signature')
	await rejectsWith(oauth.verifyIdToken('idp', token.slice(0, -10)), 'OAUTH_INVALID_ID_TOKEN', 'signature')
	const ec = await FakeProvider.create({ alg: 'ES256' })
	const ecToken = await ec.signIdToken(ec.baseClaims())
	// A DER-looking signature of the wrong size is rejected without calling Web Crypto.
	await rejectsWith(client(ec).verifyIdToken('idp', `${ecToken.split('.').slice(0, 2).join('.')}.${encodeBase64Url(new Uint8Array(70))}`), 'OAUTH_INVALID_ID_TOKEN', 'signature')
})

test('structure: JWE, crit, b64, typ, embedded keys and non-canonical base64url', async () => {
	const idp = await FakeProvider.create()
	const oauth = client(idp)
	const claims = idp.baseClaims()
	await rejectsWith(oauth.verifyIdToken('idp', 'a.b.c.d.e'), 'OAUTH_INVALID_ID_TOKEN', 'malformed')
	await rejectsWith(oauth.verifyIdToken('idp', 'abc'), 'OAUTH_INVALID_ID_TOKEN', 'malformed')
	await rejectsWith(oauth.verifyIdToken('idp', 'x'.repeat(70_000)), 'OAUTH_INVALID_ID_TOKEN', 'malformed')
	await rejectsWith(oauth.verifyIdToken('idp', await idp.signIdToken(claims, idp.signingKey, { crit: ['exp'] })), 'OAUTH_INVALID_ID_TOKEN', 'malformed')
	await rejectsWith(oauth.verifyIdToken('idp', await idp.signIdToken(claims, idp.signingKey, { b64: false })), 'OAUTH_INVALID_ID_TOKEN', 'malformed')
	await rejectsWith(oauth.verifyIdToken('idp', await idp.signIdToken(claims, idp.signingKey, { typ: 'at+jwt' })), 'OAUTH_INVALID_ID_TOKEN', 'type')
	assert.equal((await oauth.verifyIdToken('idp', await idp.signIdToken(claims, idp.signingKey, { typ: 'jwt' }))).sub, 'user-1')
	// A key in the header is never trusted: the attacker signs with their own key and embeds it.
	const attacker = await generateKey('RS256', 'attacker')
	await rejectsWith(oauth.verifyIdToken('idp', await signJwt(attacker, claims, { jwk: attacker.jwk, jku: 'https://evil.example/jwks' })), 'OAUTH_INVALID_ID_TOKEN', 'key')
	const token = await idp.signIdToken(claims)
	await rejectsWith(oauth.verifyIdToken('idp', `${token}=`), 'OAUTH_INVALID_ID_TOKEN', 'malformed')
	await rejectsWith(oauth.verifyIdToken('idp', token.replace('.', '+.')), 'OAUTH_INVALID_ID_TOKEN', 'malformed')
	// The payload must be a JSON object.
	const [header] = token.split('.')
	await rejectsWith(oauth.verifyIdToken('idp', `${header}.${encodeBase64Url(new TextEncoder().encode('[1]'))}.AAAA`), 'OAUTH_INVALID_ID_TOKEN', 'malformed')
})

test('claims: iss, aud, azp, sub and the types of the dates', async () => {
	const idp = await FakeProvider.create()
	const oauth = client(idp)
	const check = (change: Record<string, unknown>) => idp.signIdToken({ ...idp.baseClaims(), ...change }).then((token) => oauth.verifyIdToken('idp', token))
	await rejectsWith(check({ iss: 'https://evil.example' }), 'OAUTH_INVALID_ID_TOKEN', 'issuer')
	await rejectsWith(check({ iss: 'https://idp.example/' }), 'OAUTH_INVALID_ID_TOKEN', 'issuer')
	await rejectsWith(check({ iss: undefined }), 'OAUTH_INVALID_ID_TOKEN', 'issuer')
	await rejectsWith(check({ aud: 'other-client' }), 'OAUTH_INVALID_ID_TOKEN', 'audience')
	await rejectsWith(check({ aud: [] }), 'OAUTH_INVALID_ID_TOKEN', 'audience')
	await rejectsWith(check({ aud: ['client-1', 'other-client'] }), 'OAUTH_INVALID_ID_TOKEN', 'audience')
	await rejectsWith(check({ aud: 'client-1', azp: 'other-client' }), 'OAUTH_INVALID_ID_TOKEN', 'azp')
	await rejectsWith(check({ sub: '' }), 'OAUTH_INVALID_ID_TOKEN', 'subject')
	await rejectsWith(check({ sub: 'x'.repeat(256) }), 'OAUTH_INVALID_ID_TOKEN', 'subject')
	await rejectsWith(check({ sub: 42 }), 'OAUTH_INVALID_ID_TOKEN', 'subject')
	await rejectsWith(check({ exp: String(Math.floor(Date.now() / 1000) + 300) }), 'OAUTH_INVALID_ID_TOKEN', 'malformed')
	await rejectsWith(check({ exp: undefined }), 'OAUTH_INVALID_ID_TOKEN', 'expired')
	await rejectsWith(check({ iat: undefined }), 'OAUTH_INVALID_ID_TOKEN', 'issued_in_future')
	assert.equal((await check({ aud: ['client-1'] })).sub, 'user-1')
	// Several audiences need azp = client id and every audience trusted.
	const trusting = client(idp, {}, { additionalAudiences: ['api://backend'] })
	const multi = await idp.signIdToken({ ...idp.baseClaims(), aud: ['client-1', 'api://backend'] })
	await rejectsWith(trusting.verifyIdToken('idp', multi), 'OAUTH_INVALID_ID_TOKEN', 'azp')
	const withAzp = await idp.signIdToken({ ...idp.baseClaims(), aud: ['client-1', 'api://backend'], azp: 'client-1' })
	assert.deepEqual((await trusting.verifyIdToken('idp', withAzp)).aud, ['client-1', 'api://backend'])
	await rejectsWith(oauth.verifyIdToken('idp', withAzp), 'OAUTH_INVALID_ID_TOKEN', 'audience')
})

test('time claims honour the clock skew (60 s by default, configurable)', async () => {
	const idp = await FakeProvider.create()
	const now = Math.floor(Date.now() / 1000)
	const verify = (oauth: OAuthClient, change: Record<string, unknown>) => idp.signIdToken({ ...idp.baseClaims(), ...change }).then((token) => oauth.verifyIdToken('idp', token))
	const lenient = client(idp)
	const strict = client(idp, { clockSkewMs: 0 })
	assert.equal((await verify(lenient, { exp: now - 30 })).sub, 'user-1')
	await rejectsWith(verify(strict, { exp: now - 30 }), 'OAUTH_INVALID_ID_TOKEN', 'expired')
	await rejectsWith(verify(lenient, { exp: now - 120 }), 'OAUTH_INVALID_ID_TOKEN', 'expired')
	assert.equal((await verify(lenient, { iat: now + 30 })).sub, 'user-1')
	await rejectsWith(verify(strict, { iat: now + 30 }), 'OAUTH_INVALID_ID_TOKEN', 'issued_in_future')
	await rejectsWith(verify(lenient, { iat: now + 120 }), 'OAUTH_INVALID_ID_TOKEN', 'issued_in_future')
	assert.equal((await verify(lenient, { nbf: now + 30 })).sub, 'user-1')
	await rejectsWith(verify(lenient, { nbf: now + 120 }), 'OAUTH_INVALID_ID_TOKEN', 'not_yet_valid')
	// A fixed clock moves every check.
	const future = client(idp, { now: () => (now + 3600) * 1000 })
	await rejectsWith(verify(future, {}), 'OAUTH_INVALID_ID_TOKEN', 'expired')
})

test('nonce, max_age and at_hash', async () => {
	const idp = await FakeProvider.create()
	const oauth = client(idp)
	const token = await idp.signIdToken({ ...idp.baseClaims(nonce), at_hash: await atHash('access-1'), auth_time: Math.floor(Date.now() / 1000) - 100 })
	assert.equal((await oauth.verifyIdToken('idp', token, { nonce, accessToken: 'access-1', maxAgeSeconds: 120 })).sub, 'user-1')
	await rejectsWith(oauth.verifyIdToken('idp', token, { nonce: 'm'.repeat(43) }), 'OAUTH_INVALID_ID_TOKEN', 'nonce')
	await rejectsWith(oauth.verifyIdToken('idp', token, { accessToken: 'access-2' }), 'OAUTH_INVALID_ID_TOKEN', 'at_hash')
	await rejectsWith(oauth.verifyIdToken('idp', token, { maxAgeSeconds: 30, nonce }), 'OAUTH_INVALID_ID_TOKEN', 'auth_time')
	const noNonce = await idp.signIdToken(idp.baseClaims())
	await rejectsWith(oauth.verifyIdToken('idp', noNonce, { nonce }), 'OAUTH_INVALID_ID_TOKEN', 'nonce')
})

test('key rotation: an unknown kid refetches the JWKS once the cooldown has passed', async () => {
	const idp = await FakeProvider.create()
	let now = Date.now()
	const oauth = client(idp, { now: () => now, jwksCooldownMs: 30_000 })
	assert.equal((await oauth.verifyIdToken('idp', await idp.signIdToken(idp.baseClaims()))).sub, 'user-1')
	assert.equal(idp.count('/jwks'), 1)
	const rotated = await generateKey('ES256', 'key-2')
	idp.keys = [idp.signingKey, rotated]
	const fresh = () => signJwt(rotated, { ...idp.baseClaims(), iat: Math.floor(now / 1000), exp: Math.floor(now / 1000) + 300 })
	// Within the cooldown the new kid is unknown and the provider is not asked again.
	await rejectsWith(oauth.verifyIdToken('idp', await fresh()), 'OAUTH_INVALID_ID_TOKEN', 'key')
	await rejectsWith(oauth.verifyIdToken('idp', await fresh()), 'OAUTH_INVALID_ID_TOKEN', 'key')
	assert.equal(idp.count('/jwks'), 1)
	now += 31_000
	assert.equal((await oauth.verifyIdToken('idp', await fresh())).sub, 'user-1')
	assert.equal(idp.count('/jwks'), 2)
	// The old key is removed: tokens it signed stop verifying after the next fetch (TTL: ten minutes).
	idp.keys = [rotated]
	now += 601_000
	await rejectsWith(oauth.verifyIdToken('idp', await signJwt(idp.signingKey, { ...idp.baseClaims(), iat: Math.floor(now / 1000), exp: Math.floor(now / 1000) + 300 })), 'OAUTH_INVALID_ID_TOKEN', 'key')
	assert.equal(idp.count('/jwks'), 3)
})

test('a flood of tokens with unknown kids makes a single JWKS request (single flight and cooldown)', async () => {
	const idp = await FakeProvider.create()
	const oauth = client(idp)
	let release!: () => void
	const gate = new Promise<void>((resolve) => (release = resolve))
	idp.overrides.set('/jwks', async () => {
		await gate
		return new Response(JSON.stringify({ keys: idp.keys.map((key) => key.jwk) }), { headers: { 'content-type': 'application/json' } })
	})
	const stranger = await generateKey('RS256', 'unknown')
	const tokens = await Promise.all(Array.from({ length: 20 }, () => signJwt(stranger, idp.baseClaims())))
	const attempts = tokens.map((token) =>
		oauth.verifyIdToken('idp', token).then(
			() => 'ok',
			(error: OAuthError) => error.reason,
		),
	)
	release()
	const outcomes = await Promise.all(attempts)
	assert.deepEqual(new Set(outcomes), new Set(['key']))
	// One fetch shared by the twenty, and no refetch for the unknown kid within the cooldown.
	assert.equal(idp.count('/jwks'), 1)
	for (const token of tokens) await rejectsWith(oauth.verifyIdToken('idp', token), 'OAUTH_INVALID_ID_TOKEN', 'key')
	assert.equal(idp.count('/jwks'), 1)
})

test('a JWKS that cannot be fetched fails closed, and is not hammered while it is down', async () => {
	const idp = await FakeProvider.create()
	let now = Date.now()
	const oauth = client(idp, { now: () => now })
	idp.overrides.set('/jwks', () => new Response('down', { status: 503 }))
	const token = () => idp.signIdToken({ ...idp.baseClaims(), iat: Math.floor(now / 1000), exp: Math.floor(now / 1000) + 300 })
	await rejectsWith(oauth.verifyIdToken('idp', await token()), 'OAUTH_PROVIDER_UNAVAILABLE')
	await rejectsWith(oauth.verifyIdToken('idp', await token()), 'OAUTH_PROVIDER_UNAVAILABLE')
	assert.equal(idp.count('/jwks'), 1)
	now += 31_000
	idp.overrides.set('/jwks', () => new Response(JSON.stringify({ keys: 'nope' }), { headers: { 'content-type': 'application/json' } }))
	await rejectsWith(oauth.verifyIdToken('idp', await token()), 'OAUTH_INVALID_PROVIDER_RESPONSE')
	now += 31_000
	idp.overrides.set('/jwks', () => new Response(JSON.stringify({ keys: Array.from({ length: 101 }, () => idp.signingKey.jwk) }), { headers: { 'content-type': 'application/json' } }))
	await rejectsWith(oauth.verifyIdToken('idp', await token()), 'OAUTH_INVALID_PROVIDER_RESPONSE')
	now += 31_000
	idp.overrides.delete('/jwks')
	assert.equal((await oauth.verifyIdToken('idp', await token())).sub, 'user-1')
})

test('stale-if-error: an expired JWKS keeps verifying its known keys while the provider is down, for a bounded time', async () => {
	const idp = await FakeProvider.create()
	let now = Date.now()
	const oauth = client(idp, { now: () => now })
	const token = (key = idp.signingKey) => signJwt(key, { ...idp.baseClaims(), iat: Math.floor(now / 1000), exp: Math.floor(now / 1000) + 300 })
	assert.equal((await oauth.verifyIdToken('idp', await token())).sub, 'user-1')
	assert.equal(idp.count('/jwks'), 1)
	idp.overrides.set('/jwks', () => new Response('down', { status: 503 }))
	idp.overrides.set('/.well-known/openid-configuration', () => new Response('down', { status: 503 }))
	// Past the JWKS TTL (ten minutes) and the discovery TTL (an hour), the cached copies still serve.
	now += 2 * 3_600_000
	assert.equal((await oauth.verifyIdToken('idp', await token())).sub, 'user-1')
	assert.equal(idp.count('/jwks'), 2, 'the refetch was attempted')
	// Within the cooldown it is not asked again, and the stale keys keep verifying.
	assert.equal((await oauth.verifyIdToken('idp', await token())).sub, 'user-1')
	assert.equal(idp.count('/jwks'), 2)
	// A token whose kid the stale set lacks is refused: stale keys never stand in for an unknown key.
	const stranger = await generateKey('ES256', 'key-unknown')
	await rejectsWith(oauth.verifyIdToken('idp', await token(stranger)), 'OAUTH_INVALID_ID_TOKEN', 'key')
	// After the 24-hour grace the stale keys stop verifying: the verification fails closed.
	now += 24 * 3_600_000
	await rejectsWith(oauth.verifyIdToken('idp', await token()), 'OAUTH_PROVIDER_UNAVAILABLE')
	// The provider comes back.
	idp.overrides.delete('/jwks')
	idp.overrides.delete('/.well-known/openid-configuration')
	now += 31_000
	assert.equal((await oauth.verifyIdToken('idp', await token())).sub, 'user-1')
})

test('stale-if-error never revives a key the provider removed, and staleIfErrorMs: 0 disables it', async () => {
	const idp = await FakeProvider.create()
	let now = Date.now()
	const token = () => idp.signIdToken({ ...idp.baseClaims(), iat: Math.floor(now / 1000), exp: Math.floor(now / 1000) + 300 })
	// A successful refetch replaces the set: the removed key is gone even if a later fetch fails.
	const oauth = client(idp, { now: () => now })
	await oauth.verifyIdToken('idp', await token())
	const rotated = await generateKey('ES256', 'key-2')
	idp.keys = [rotated]
	now += 601_000
	await rejectsWith(oauth.verifyIdToken('idp', await token()), 'OAUTH_INVALID_ID_TOKEN', 'key')
	idp.overrides.set('/jwks', () => new Response('down', { status: 503 }))
	now += 601_000
	await rejectsWith(oauth.verifyIdToken('idp', await token()), 'OAUTH_INVALID_ID_TOKEN', 'key')

	const strictIdp = await FakeProvider.create()
	const strict = client(strictIdp, { now: () => now, staleIfErrorMs: 0 })
	await strict.verifyIdToken('idp', await strictIdp.signIdToken({ ...strictIdp.baseClaims(), iat: Math.floor(now / 1000), exp: Math.floor(now / 1000) + 300 }))
	strictIdp.overrides.set('/jwks', () => new Response('down', { status: 503 }))
	now += 601_000
	await rejectsWith(strict.verifyIdToken('idp', await strictIdp.signIdToken({ ...strictIdp.baseClaims(), iat: Math.floor(now / 1000), exp: Math.floor(now / 1000) + 300 })), 'OAUTH_PROVIDER_UNAVAILABLE')
	for (const staleIfErrorMs of [-1, Number.NaN, Number.POSITIVE_INFINITY]) assert.throws(() => client(strictIdp, { staleIfErrorMs }), /staleIfErrorMs/)
})

test('discovery: exact issuer, https endpoints, cache with TTL, single flight and failure cooldown', async () => {
	const idp = await FakeProvider.create()
	let now = Date.now()
	const oauth = client(idp, { now: () => now, discoveryTtlMs: 60_000 })
	const token = () => idp.signIdToken({ ...idp.baseClaims(), iat: Math.floor(now / 1000), exp: Math.floor(now / 1000) + 300 })
	await Promise.all(Array.from({ length: 10 }, async () => oauth.verifyIdToken('idp', await token())))
	assert.equal(idp.count('/.well-known/openid-configuration'), 1)
	now += 61_000
	await oauth.verifyIdToken('idp', await token())
	assert.equal(idp.count('/.well-known/openid-configuration'), 2)

	const cases: Array<[Record<string, unknown>, OAuthErrorCode]> = [
		[{ issuer: 'https://evil.example' }, 'OAUTH_INVALID_PROVIDER_RESPONSE'],
		[{ issuer: 'https://idp.example/' }, 'OAUTH_INVALID_PROVIDER_RESPONSE'],
		[{ token_endpoint: 'http://idp.example/token' }, 'OAUTH_INVALID_PROVIDER_RESPONSE'],
		[{ jwks_uri: undefined }, 'OAUTH_INVALID_PROVIDER_RESPONSE'],
		[{ authorization_endpoint: 'https://user:pass@idp.example/authorize' }, 'OAUTH_INVALID_PROVIDER_RESPONSE'],
	]
	for (const [metadata, code] of cases) {
		const other = await FakeProvider.create()
		other.metadata = metadata
		await rejectsWith(client(other).verifyIdToken('idp', await other.signIdToken(other.baseClaims())), code)
	}
	const wrongType = await FakeProvider.create()
	wrongType.overrides.set('/.well-known/openid-configuration', () => new Response(JSON.stringify(wrongType.discoveryDocument()), { headers: { 'content-type': 'text/html' } }))
	await rejectsWith(client(wrongType).verifyIdToken('idp', await wrongType.signIdToken(wrongType.baseClaims())), 'OAUTH_PROVIDER_UNAVAILABLE')
	const huge = await FakeProvider.create()
	huge.metadata = { padding: 'x'.repeat(70_000) }
	await rejectsWith(client(huge).verifyIdToken('idp', await huge.signIdToken(huge.baseClaims())), 'OAUTH_PROVIDER_UNAVAILABLE')
	const redirected = await FakeProvider.create()
	redirected.overrides.set('/.well-known/openid-configuration', () => new Response(null, { status: 301, headers: { location: 'https://evil.example/.well-known/openid-configuration' } }))
	const redirectedClient = client(redirected)
	await rejectsWith(redirectedClient.verifyIdToken('idp', await redirected.signIdToken(redirected.baseClaims())), 'OAUTH_PROVIDER_UNAVAILABLE')
	// Within the failure cooldown the error is remembered, not refetched.
	await rejectsWith(redirectedClient.verifyIdToken('idp', await redirected.signIdToken(redirected.baseClaims())), 'OAUTH_PROVIDER_UNAVAILABLE')
	assert.equal(redirected.count('/.well-known/openid-configuration'), 1)
	assert.ok(!redirected.requests.some((request) => request.url.startsWith('https://evil.example')))
})

test('an issuer with a path and a final slash is compared exactly as written', async () => {
	const idp = await FakeProvider.create({ issuer: 'https://tenant.idp.example/' })
	assert.equal((await client(idp).verifyIdToken('idp', await idp.signIdToken(idp.baseClaims()))).iss, 'https://tenant.idp.example/')
	assert.equal(idp.requests[0]!.url, 'https://tenant.idp.example/.well-known/openid-configuration')
	const realm = await FakeProvider.create({ issuer: 'https://sso.example/realms/main' })
	assert.equal((await client(realm).verifyIdToken('idp', await realm.signIdToken(realm.baseClaims()))).iss, 'https://sso.example/realms/main')
	assert.equal(realm.requests[0]!.url, 'https://sso.example/realms/main/.well-known/openid-configuration')
})

test('encoding helpers: strict base64url and constant-time comparison', () => {
	assert.deepEqual(decodeBase64Url('AQID'), new Uint8Array([1, 2, 3]))
	assert.deepEqual(decodeBase64Url('AQ'), new Uint8Array([1]))
	assert.equal(decodeBase64Url('AR'), undefined, 'non-zero padding bits')
	assert.equal(decodeBase64Url('A'), undefined)
	assert.equal(decodeBase64Url('AQ=='), undefined)
	assert.equal(decodeBase64Url('A+/B'), undefined)
	assert.equal(decodeBase64Url('AQ ID'), undefined)
	for (let length = 0; length < 40; length++) {
		const bytes = crypto.getRandomValues(new Uint8Array(length))
		assert.deepEqual(decodeBase64Url(encodeBase64Url(bytes)), bytes)
	}
	assert.equal(timingSafeEqual('abc', 'abc'), true)
	assert.equal(timingSafeEqual('abc', 'abd'), false)
	assert.equal(timingSafeEqual('abc', 'abcd'), false)
	assert.equal(timingSafeEqual('', ''), true)
	assert.equal(timingSafeEqual('ñ', 'n'), false)
})
