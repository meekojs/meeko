import assert from 'node:assert/strict'
import { readdirSync, readFileSync } from 'node:fs'
import { mkdir, writeFile } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import test, { mock } from 'node:test'

import type { WebAuthnErrorCode, WebAuthnRelyingParty } from '../src/auth.ts'
import type { AssertionOptions, CborInput, RegistrationOptions } from './auth-webauthn-authenticator.ts'

import { createAuthenticationOptions, createRegistrationOptions, createWebAuthnUserHandle, defineWebAuthnRelyingParty, MemoryWebAuthnChallengeStore, readWebAuthnCredentialId, RedisWebAuthnChallengeStore, verifyAuthentication, verifyRegistration, webAuthnAuthenticationOptions, webAuthnAuthenticationResponse, WebAuthnChallenges, WebAuthnError, webAuthnRegistrationOptions, webAuthnRegistrationResponse } from '../src/auth.ts'
import { checkFrameworkProject } from '../src/framework/check-project.ts'
import { ApiError } from '../src/server/errors.ts'
import { ResponseState } from '../src/server/runtime/cookies.ts'
import { b64url, concat, encodeCbor, FLAG_AT, FLAG_BE, FLAG_BS, FLAG_ED, FLAG_UP, FLAG_UV, sha256, SoftwareAuthenticator } from './auth-webauthn-authenticator.ts'
import { createTempProject, linkRepositoryPackages } from './helpers/temp-project.ts'

const rp = defineWebAuthnRelyingParty({ id: 'example.com', name: 'Example', origins: ['https://example.com', 'https://admin.example.com'], relatedOrigins: ['https://example.de'], topOrigins: ['https://partner.example.net'] })
const origin = 'https://example.com'
const userHandle = createWebAuthnUserHandle()
const authenticators = { es256: SoftwareAuthenticator.create(-7), eddsa: SoftwareAuthenticator.create(-8), rs256: SoftwareAuthenticator.create(-257) }

function newChallenge(): string {
	return createAuthenticationOptions(rp).challenge
}

async function rejectsWith(promise: Promise<unknown>, code: WebAuthnErrorCode, status?: number): Promise<WebAuthnError> {
	let caught: unknown
	try {
		await promise
	} catch (error) {
		caught = error
	}
	assert.ok(caught instanceof WebAuthnError, `expected WebAuthnError ${code}, got ${caught instanceof Error ? `${caught.name}: ${caught.message}` : String(caught)}`)
	assert.equal(caught.code, code, caught.message)
	assert.ok(caught instanceof ApiError)
	if (status !== undefined) assert.equal(caught.status, status)
	return caught
}

async function register(authenticator: SoftwareAuthenticator, options: Partial<RegistrationOptions> = {}, verify: { requireUserVerification?: boolean; algorithms?: (-7 | -8 | -257)[]; relyingParty?: WebAuthnRelyingParty } = {}) {
	const challenge = options.challenge ?? newChallenge()
	const response = await authenticator.register({ rpId: 'example.com', origin, ...options, challenge })
	return verifyRegistration(verify.relyingParty ?? rp, { response, expectedChallenge: challenge, ...(verify.requireUserVerification === undefined ? {} : { requireUserVerification: verify.requireUserVerification }), ...(verify.algorithms ? { algorithms: verify.algorithms } : {}) })
}

async function registered(authenticator: SoftwareAuthenticator) {
	const { credential } = await register(authenticator)
	return credential
}

async function authenticate(authenticator: SoftwareAuthenticator, stored: { id: string; publicKey: string; signCount: number; backupEligible?: boolean }, options: Partial<AssertionOptions> = {}, verify: { requireUserVerification?: boolean; requireUserHandle?: boolean; owner?: string; tamper?: (response: Awaited<ReturnType<SoftwareAuthenticator['assert']>>) => unknown } = {}) {
	const challenge = options.challenge ?? newChallenge()
	const response = await authenticator.assert({ rpId: 'example.com', origin, userHandle, ...options, challenge })
	return verifyAuthentication(rp, {
		response: verify.tamper ? verify.tamper(response) : response,
		expectedChallenge: challenge,
		credential: stored,
		userHandle: verify.owner ?? userHandle,
		...(verify.requireUserVerification === undefined ? {} : { requireUserVerification: verify.requireUserVerification }),
		...(verify.requireUserHandle === undefined ? {} : { requireUserHandle: verify.requireUserHandle }),
	})
}

// --- Relying party ---------------------------------------------------------------------------

test('defineWebAuthnRelyingParty accepts exact origins on the RP ID or its subdomains and freezes the result', () => {
	assert.ok(Object.isFrozen(rp))
	assert.deepEqual(rp.origins, ['https://example.com', 'https://admin.example.com'])
	const dev = defineWebAuthnRelyingParty({ id: 'localhost', name: 'Dev', origins: ['http://localhost:4173', 'https://ui.localhost'] })
	assert.equal(dev.id, 'localhost')
	const android = defineWebAuthnRelyingParty({ id: 'example.com', name: 'App', origins: ['https://example.com', `android:apk-key-hash:${'A'.repeat(43)}`] })
	assert.equal(android.origins.length, 2)
	assert.equal(defineWebAuthnRelyingParty(rp), rp, 'an already validated party is returned as is')
})

test('defineWebAuthnRelyingParty refuses RP IDs and origins that would weaken the origin binding', () => {
	const bad: Array<[string, unknown]> = [
		['uppercase RP ID', { id: 'Example.com', name: 'x', origins: ['https://example.com'] }],
		['IP RP ID', { id: '192.168.1.10', name: 'x', origins: ['https://192.168.1.10'] }],
		['bare TLD', { id: 'com', name: 'x', origins: ['https://example.com'] }],
		['trailing dot', { id: 'example.com.', name: 'x', origins: ['https://example.com'] }],
		['scheme in RP ID', { id: 'https://example.com', name: 'x', origins: ['https://example.com'] }],
		['no origins', { id: 'example.com', name: 'x', origins: [] }],
		['empty name', { id: 'example.com', name: ' ', origins: ['https://example.com'] }],
		['path in origin', { id: 'example.com', name: 'x', origins: ['https://example.com/login'] }],
		['trailing slash', { id: 'example.com', name: 'x', origins: ['https://example.com/'] }],
		['plain http', { id: 'example.com', name: 'x', origins: ['http://example.com'] }],
		['foreign host', { id: 'example.com', name: 'x', origins: ['https://evil.com'] }],
		['suffix without dot', { id: 'example.com', name: 'x', origins: ['https://badexample.com'] }],
		['parent of RP ID', { id: 'app.example.com', name: 'x', origins: ['https://example.com'] }],
		['bad android origin', { id: 'example.com', name: 'x', origins: ['android:apk-key-hash:short'] }],
		['http related origin', { id: 'example.com', name: 'x', origins: ['https://example.com'], relatedOrigins: ['http://localhost:3000'] }],
		['inexact top origin', { id: 'example.com', name: 'x', origins: ['https://example.com'], topOrigins: ['https://partner.example.net/'] }],
	]
	for (const [label, options] of bad) assert.throws(() => defineWebAuthnRelyingParty(options as never), TypeError, label)
})

// --- Options ---------------------------------------------------------------------------------

test('createRegistrationOptions produces passkey defaults as WebAuthn JSON', () => {
	const options = createRegistrationOptions(rp, {
		user: { id: userHandle, name: 'ada@example.com', displayName: 'Ada Lovelace' },
		excludeCredentials: [{ id: 'AQIDBA', transports: ['internal', 'bogus', 'internal', 'hybrid'] }, { id: 'AQIDBA' }, { id: 'BQYHCA' }],
		hints: ['client-device', 'client-device'],
	})
	assert.deepEqual(options.rp, { id: 'example.com', name: 'Example' })
	assert.deepEqual(options.user, { id: userHandle, name: 'ada@example.com', displayName: 'Ada Lovelace' })
	assert.match(options.challenge, /^[A-Za-z0-9_-]{43}$/, '32 random bytes')
	assert.notEqual(options.challenge, createRegistrationOptions(rp, { user: options.user }).challenge)
	assert.deepEqual(
		options.pubKeyCredParams.map((param) => param.alg),
		[-8, -7, -257],
	)
	assert.deepEqual(options.authenticatorSelection, { residentKey: 'required', requireResidentKey: true, userVerification: 'preferred' })
	assert.equal(options.attestation, 'none')
	assert.equal(options.timeout, 300_000)
	assert.deepEqual(options.excludeCredentials, [
		{ type: 'public-key', id: 'AQIDBA', transports: ['internal', 'hybrid'] },
		{ type: 'public-key', id: 'BQYHCA' },
	])
	assert.deepEqual(options.hints, ['client-device'])
	assert.deepEqual(options.extensions, { credProps: true })
	assert.equal(JSON.stringify(JSON.parse(JSON.stringify(options))), JSON.stringify(options), 'plain JSON')
})

test('createRegistrationOptions refuses personal data as user handle and out-of-range settings', () => {
	const user = { id: userHandle, name: 'ada', displayName: '' }
	assert.throws(() => createRegistrationOptions(rp, { user: { ...user, id: 'ada@example.com' } }), TypeError)
	assert.throws(() => createRegistrationOptions(rp, { user: { ...user, id: b64url(new Uint8Array(65)) } }), TypeError)
	assert.throws(() => createRegistrationOptions(rp, { user: { ...user, id: '' } }), TypeError)
	assert.throws(() => createRegistrationOptions(rp, { user: { ...user, name: '' } }), TypeError)
	assert.throws(() => createRegistrationOptions(rp, { user: { ...user, name: 'x'.repeat(257) } }), TypeError)
	assert.throws(() => createRegistrationOptions(rp, { user, timeout: 1000 }), RangeError)
	assert.throws(() => createRegistrationOptions(rp, { user, algorithms: [-35 as never] }), TypeError)
	assert.throws(() => createRegistrationOptions(rp, { user, algorithms: [] }), TypeError)
	assert.throws(() => createRegistrationOptions(rp, { user, excludeCredentials: [{ id: b64url(new Uint8Array(1024)) }] }), TypeError)
	assert.throws(() => createRegistrationOptions(rp, { user, hints: ['phone' as never] }), TypeError)
	assert.throws(() => createRegistrationOptions(rp, { user, residentKey: 'always' as never }), TypeError)
	const platform = createRegistrationOptions(rp, { user, authenticatorAttachment: 'platform', residentKey: 'preferred', userVerification: 'required', algorithms: [-7] })
	assert.deepEqual(platform.authenticatorSelection, { authenticatorAttachment: 'platform', residentKey: 'preferred', requireResidentKey: false, userVerification: 'required' })
	assert.deepEqual(platform.pubKeyCredParams, [{ type: 'public-key', alg: -7 }])
})

test('createAuthenticationOptions defaults to discoverable credentials with an empty allowCredentials', () => {
	const options = createAuthenticationOptions(rp)
	assert.deepEqual({ ...options, challenge: '' }, { challenge: '', timeout: 300_000, rpId: 'example.com', allowCredentials: [], userVerification: 'preferred' })
	const scoped = createAuthenticationOptions(rp, { allowCredentials: [{ id: 'AQIDBA', transports: ['usb'] }], userVerification: 'required', timeout: 60_000, hints: ['security-key'] })
	assert.deepEqual(scoped.allowCredentials, [{ type: 'public-key', id: 'AQIDBA', transports: ['usb'] }])
	assert.equal(scoped.userVerification, 'required')
	assert.deepEqual(scoped.hints, ['security-key'])
	assert.throws(() => createAuthenticationOptions(rp, { userVerification: 'always' as never }), TypeError)
	assert.throws(() => createAuthenticationOptions(rp, { allowCredentials: [{ id: 'not base64url!' }] }), TypeError)
})

// --- Registration ----------------------------------------------------------------------------

for (const [name, algorithm] of [
	['ES256', -7],
	['EdDSA', -8],
	['RS256', -257],
] as const) {
	test(`a ${name} passkey registers and then signs in`, async () => {
		const authenticator = await SoftwareAuthenticator.create(algorithm)
		const challenge = newChallenge()
		const response = await authenticator.register({ rpId: 'example.com', origin, challenge, aaguid: Uint8Array.from({ length: 16 }, (_, index) => index) })
		const result = await verifyRegistration(rp, { response, expectedChallenge: challenge })
		assert.deepEqual(result.credential, {
			id: authenticator.id,
			publicKey: b64url(authenticator.cosePublicKey),
			algorithm,
			signCount: 0,
			transports: ['internal', 'hybrid'],
			aaguid: '00010203-0405-0607-0809-0a0b0c0d0e0f',
			backupEligible: true,
			backupState: true,
			uvInitialized: true,
		})
		assert.equal(result.userVerified, true)
		assert.equal(result.origin, origin)
		assert.equal(result.attestationFormat, 'none')
		assert.equal(result.authenticatorAttachment, 'platform')
		assert.equal(result.discoverable, true)
		const login = await authenticate(authenticator, result.credential, { signCount: 0 })
		assert.deepEqual(login, { credentialId: authenticator.id, signCount: 0, backupEligible: true, backupState: true, userVerified: true, origin, authenticatorAttachment: 'platform' })
		const counted = await authenticate(authenticator, { ...result.credential, signCount: 41 }, { signCount: 42 })
		assert.equal(counted.signCount, 42)
	})
}

test('registration checks clientDataJSON: type, challenge, origin and cross-origin rules', async () => {
	const authenticator = await authenticators.es256
	await rejectsWith(register(authenticator, { clientData: { type: 'webauthn.get' } }), 'WEBAUTHN_TYPE_MISMATCH', 400)
	await rejectsWith(register(authenticator, { clientData: { type: 'payment.get' } }), 'WEBAUTHN_TYPE_MISMATCH')
	await rejectsWith(register(authenticator, { clientData: { challenge: newChallenge() } }), 'WEBAUTHN_CHALLENGE_MISMATCH')
	await rejectsWith(register(authenticator, { clientData: { challenge: 'not+base64url' } }), 'WEBAUTHN_CHALLENGE_MISMATCH')
	for (const foreign of ['https://evil.com', 'https://example.com.evil.com', 'https://example.com/', 'http://example.com', 'https://example.com:8443', 'https://other.example.com', 'https://EXAMPLE.com']) await rejectsWith(register(authenticator, { clientData: { origin: foreign } }), 'WEBAUTHN_ORIGIN_MISMATCH')
	// The admin subdomain and a declared related origin are allowed.
	assert.equal((await register(authenticator, { origin: 'https://admin.example.com' })).origin, 'https://admin.example.com')
	assert.equal((await register(authenticator, { origin: 'https://example.de' })).origin, 'https://example.de')
	// An iframe: only from a declared top origin.
	await rejectsWith(register(authenticator, { clientData: { crossOrigin: true } }), 'WEBAUTHN_CROSS_ORIGIN')
	await rejectsWith(register(authenticator, { clientData: { crossOrigin: true, topOrigin: 'https://evil.com' } }), 'WEBAUTHN_CROSS_ORIGIN')
	await register(authenticator, { clientData: { crossOrigin: true, topOrigin: 'https://partner.example.net' } })
	await rejectsWith(register(authenticator, { clientData: { crossOrigin: false, topOrigin: 'https://evil.com' } }), 'WEBAUTHN_CROSS_ORIGIN')
	await rejectsWith(register(authenticator, { clientData: { crossOrigin: 'true' } }), 'WEBAUTHN_INVALID_CLIENT_DATA')
	// Unknown members are ignored, as the specification requires.
	await register(authenticator, { clientData: { extra: { other_keys_can_be_added_here: 'do not compare clientDataJSON against a template' } } })
})

test('malformed clientDataJSON is refused before anything else', async () => {
	const authenticator = await authenticators.es256
	const encoder = new TextEncoder()
	for (const raw of [encoder.encode('not json'), encoder.encode('[]'), encoder.encode('null'), Uint8Array.from([0xef, 0xbb, 0xbf, ...encoder.encode('{"type":"webauthn.create"}')]), Uint8Array.from([0x7b, 0xff, 0x7d]), encoder.encode(JSON.stringify({ type: 'webauthn.create', origin }))]) {
		await rejectsWith(register(authenticator, { clientData: { raw } }), 'WEBAUTHN_INVALID_CLIENT_DATA')
	}
	await rejectsWith(register(authenticator, { clientData: { raw: new Uint8Array(5000) } }), 'WEBAUTHN_INVALID_RESPONSE')
})

test('registration checks the RP ID hash and every authenticator flag', async () => {
	const authenticator = await authenticators.eddsa
	await rejectsWith(register(authenticator, { rpIdHash: await sha256(new TextEncoder().encode('evil.com')) }), 'WEBAUTHN_RP_ID_MISMATCH')
	await rejectsWith(register(authenticator, { rpIdHash: await sha256(new TextEncoder().encode('admin.example.com')) }), 'WEBAUTHN_RP_ID_MISMATCH')
	await rejectsWith(register(authenticator, { flags: FLAG_UV | FLAG_AT }), 'WEBAUTHN_USER_PRESENCE_REQUIRED')
	await rejectsWith(register(authenticator, { flags: FLAG_UP | FLAG_AT }), 'WEBAUTHN_USER_VERIFICATION_REQUIRED')
	const withoutUv = await register(authenticator, { flags: FLAG_UP | FLAG_AT }, { requireUserVerification: false })
	assert.equal(withoutUv.credential.uvInitialized, false)
	assert.equal(withoutUv.credential.backupEligible, false)
	await rejectsWith(register(authenticator, { flags: FLAG_UP | FLAG_UV | FLAG_AT | FLAG_BS }), 'WEBAUTHN_INVALID_AUTHENTICATOR_DATA')
	const singleDevice = await register(authenticator, { flags: FLAG_UP | FLAG_UV | FLAG_AT | FLAG_BE })
	assert.deepEqual([singleDevice.credential.backupEligible, singleDevice.credential.backupState], [true, false])
	// RFU bits are ignored.
	await register(authenticator, { flags: FLAG_UP | FLAG_UV | FLAG_AT | 0x02 | 0x20 })
})

test('registration parses attested credential data and extensions strictly', async () => {
	const authenticator = await authenticators.es256
	await rejectsWith(register(authenticator, { flags: FLAG_UP | FLAG_UV, mutateAuthData: (data) => data.slice(0, 37) }), 'WEBAUTHN_INVALID_AUTHENTICATOR_DATA')
	await rejectsWith(register(authenticator, { mutateAuthData: (data) => concat(data, Uint8Array.from([0])) }), 'WEBAUTHN_INVALID_AUTHENTICATOR_DATA')
	await rejectsWith(register(authenticator, { mutateAuthData: (data) => data.slice(0, 36) }), 'WEBAUTHN_INVALID_AUTHENTICATOR_DATA')
	await rejectsWith(register(authenticator, { mutateAuthData: (data) => data.slice(0, 60) }), 'WEBAUTHN_INVALID_AUTHENTICATOR_DATA')
	// Extension outputs (credProtect) are skipped when they are a well-formed map.
	await register(authenticator, { extensions: new Map<number | string, CborInput>([['credProtect', 2]]) })
	await rejectsWith(register(authenticator, { flags: FLAG_UP | FLAG_UV | FLAG_AT | FLAG_ED }), 'WEBAUTHN_INVALID_AUTHENTICATOR_DATA')
	await rejectsWith(register(authenticator, { mutateAuthData: (data) => concat(Uint8Array.from([...data.slice(0, 32), data[32]! | FLAG_ED]), data.slice(33), encodeCbor([1])) }), 'WEBAUTHN_INVALID_AUTHENTICATOR_DATA')
	// Extension data without the ED flag is trailing data.
	await rejectsWith(register(authenticator, { mutateAuthData: (data) => concat(data, encodeCbor(new Map([['credProtect', 2]]))) }), 'WEBAUTHN_INVALID_AUTHENTICATOR_DATA')
	// Attested credential data with AT unset is trailing data; AT unset at registration is refused.
	await rejectsWith(register(authenticator, { flags: FLAG_UP | FLAG_UV }), 'WEBAUTHN_INVALID_AUTHENTICATOR_DATA')
})

test('registration bounds and matches the credential ID', async () => {
	const authenticator = await authenticators.es256
	await rejectsWith(register(authenticator, { credentialIdInAuthData: crypto.getRandomValues(new Uint8Array(32)) }), 'WEBAUTHN_CREDENTIAL_MISMATCH', 401)
	await rejectsWith(register(authenticator, { credentialIdInAuthData: new Uint8Array(1024) }), 'WEBAUTHN_INVALID_AUTHENTICATOR_DATA')
	await rejectsWith(register(authenticator, { credentialIdInAuthData: new Uint8Array(0) }), 'WEBAUTHN_INVALID_AUTHENTICATOR_DATA')
	const longest = await SoftwareAuthenticator.create(-7, { credentialId: crypto.getRandomValues(new Uint8Array(1023)) })
	assert.equal((await register(longest)).credential.id.length, 1364)
	const tooLong = await SoftwareAuthenticator.create(-7, { credentialId: new Uint8Array(1024) })
	await rejectsWith(register(tooLong), 'WEBAUTHN_INVALID_RESPONSE')
	const challenge = newChallenge()
	const response = await authenticator.register({ rpId: 'example.com', origin, challenge })
	await rejectsWith(verifyRegistration(rp, { response: { ...response, rawId: b64url(new Uint8Array(32)) }, expectedChallenge: challenge }), 'WEBAUTHN_INVALID_RESPONSE')
	await rejectsWith(verifyRegistration(rp, { response: { ...response, id: `${response.id}=`, rawId: `${response.id}=` }, expectedChallenge: challenge }), 'WEBAUTHN_INVALID_RESPONSE')
	await rejectsWith(verifyRegistration(rp, { response: { ...response, type: 'password' }, expectedChallenge: challenge }), 'WEBAUTHN_INVALID_RESPONSE')
	await rejectsWith(verifyRegistration(rp, { response: { ...response, response: { ...response.response, publicKeyAlgorithm: -8 } }, expectedChallenge: challenge }), 'WEBAUTHN_INVALID_RESPONSE')
	for (const broken of [null, 'string', [], { ...response, response: undefined }, { ...response, clientExtensionResults: [] }]) await rejectsWith(verifyRegistration(rp, { response: broken, expectedChallenge: challenge }), 'WEBAUTHN_INVALID_RESPONSE')
	await assert.rejects(verifyRegistration(rp, { response, expectedChallenge: 'short' }), TypeError)
})

test('registration validates the COSE public key for each algorithm', async () => {
	const authenticator = await authenticators.es256
	const ec = (entries: Array<[number, CborInput]>) => encodeCbor(new Map<number | string, CborInput>(entries))
	const x = crypto.getRandomValues(new Uint8Array(32))
	// ES384, PS256 and unknown algorithms are not supported.
	await rejectsWith(
		register(authenticator, {
			coseKey: ec([
				[1, 2],
				[3, -35],
				[-1, 2],
				[-2, new Uint8Array(48)],
				[-3, new Uint8Array(48)],
			]),
		}),
		'WEBAUTHN_UNSUPPORTED_ALGORITHM',
	)
	await rejectsWith(
		register(authenticator, {
			coseKey: ec([
				[1, 3],
				[3, -37],
				[-1, new Uint8Array(256)],
				[-2, Uint8Array.from([1, 0, 1])],
			]),
		}),
		'WEBAUTHN_UNSUPPORTED_ALGORITHM',
	)
	await rejectsWith(
		register(authenticator, {
			coseKey: ec([
				[1, 2],
				[-1, 1],
			]),
		}),
		'WEBAUTHN_UNSUPPORTED_ALGORITHM',
	)
	// A supported algorithm that the route does not accept.
	await rejectsWith(register(authenticator, {}, { algorithms: [-8] }), 'WEBAUTHN_UNSUPPORTED_ALGORITHM')
	// ES256 needs EC2 on P-256 with two 32-byte coordinates on the curve.
	await rejectsWith(
		register(authenticator, {
			coseKey: ec([
				[1, 2],
				[3, -7],
				[-1, 2],
				[-2, x],
				[-3, x],
			]),
		}),
		'WEBAUTHN_INVALID_PUBLIC_KEY',
	)
	await rejectsWith(
		register(authenticator, {
			coseKey: ec([
				[1, 1],
				[3, -7],
				[-1, 1],
				[-2, x],
				[-3, x],
			]),
		}),
		'WEBAUTHN_INVALID_PUBLIC_KEY',
	)
	await rejectsWith(
		register(authenticator, {
			coseKey: ec([
				[1, 2],
				[3, -7],
				[-1, 1],
				[-2, x.slice(1)],
				[-3, x],
			]),
		}),
		'WEBAUTHN_INVALID_PUBLIC_KEY',
	)
	await rejectsWith(
		register(authenticator, {
			coseKey: ec([
				[1, 2],
				[3, -7],
				[-1, 1],
				[-2, x],
				[-3, true],
			]),
		}),
		'WEBAUTHN_INVALID_PUBLIC_KEY',
	)
	await rejectsWith(
		register(authenticator, {
			coseKey: ec([
				[1, 2],
				[3, -7],
				[-1, 1],
				[-2, x],
				[-3, x],
			]),
		}),
		'WEBAUTHN_INVALID_PUBLIC_KEY',
		400,
	)
	// EdDSA needs OKP on Ed25519 (X25519 is a key agreement curve).
	await rejectsWith(
		register(authenticator, {
			coseKey: ec([
				[1, 1],
				[3, -8],
				[-1, 4],
				[-2, x],
			]),
		}),
		'WEBAUTHN_INVALID_PUBLIC_KEY',
	)
	await rejectsWith(
		register(authenticator, {
			coseKey: ec([
				[1, 1],
				[3, -8],
				[-1, 6],
				[-2, new Uint8Array(31)],
			]),
		}),
		'WEBAUTHN_INVALID_PUBLIC_KEY',
	)
	// RS256 needs at least 2048 bits and a sane exponent.
	const small = await SoftwareAuthenticator.create(-257, { rsaBits: 1024 })
	await rejectsWith(register(small), 'WEBAUTHN_INVALID_PUBLIC_KEY')
	const modulus = Uint8Array.from({ length: 256 }, () => 0xff)
	await rejectsWith(
		register(authenticator, {
			coseKey: ec([
				[1, 3],
				[3, -257],
				[-1, modulus],
				[-2, Uint8Array.from([2])],
			]),
		}),
		'WEBAUTHN_INVALID_PUBLIC_KEY',
	)
	await rejectsWith(
		register(authenticator, {
			coseKey: ec([
				[1, 3],
				[3, -257],
				[-1, concat(Uint8Array.from([0]), modulus)],
				[-2, Uint8Array.from([1, 0, 1])],
			]),
		}),
		'WEBAUTHN_INVALID_PUBLIC_KEY',
	)
	await rejectsWith(
		register(authenticator, {
			coseKey: ec([
				[1, 3],
				[3, -257],
				[-1, modulus],
			]),
		}),
		'WEBAUTHN_INVALID_PUBLIC_KEY',
	)
	// A key that is not a map, or malformed CBOR inside the authenticator data.
	await rejectsWith(register(authenticator, { coseKey: encodeCbor([1, 2]) }), 'WEBAUTHN_INVALID_PUBLIC_KEY')
	await rejectsWith(register(authenticator, { coseKey: Uint8Array.from([0xbf, 0x01, 0x02, 0xff]) }), 'WEBAUTHN_INVALID_AUTHENTICATOR_DATA')
	await rejectsWith(register(authenticator, { coseKey: Uint8Array.from([0xa2, 0x01, 0x02, 0x01, 0x02]) }), 'WEBAUTHN_INVALID_AUTHENTICATOR_DATA')
})

test('the attestation object must be strict CBOR; statements other than none are accepted unverified', async () => {
	const authenticator = await authenticators.es256
	const map = (entries: Array<[string, CborInput]>) => encodeCbor(new Map<number | string, CborInput>(entries))
	const authData = concat(await sha256(new TextEncoder().encode('example.com')), Uint8Array.from([FLAG_UP | FLAG_UV | FLAG_AT, 0, 0, 0, 0]), new Uint8Array(16), Uint8Array.from([0, authenticator.credentialId.length]), authenticator.credentialId, authenticator.cosePublicKey)
	const good = map([
		['fmt', 'none'],
		['attStmt', new Map()],
		['authData', authData],
	])
	await register(authenticator, { attestationObject: good })
	const broken: Uint8Array[] = [
		good.slice(0, -1),
		concat(good, Uint8Array.from([0])),
		encodeCbor([1, 2, 3]),
		map([
			['attStmt', new Map()],
			['authData', authData],
		]),
		map([
			['fmt', 'none'],
			['attStmt', []],
			['authData', authData],
		]),
		map([
			['fmt', 'none'],
			['attStmt', new Map()],
			['authData', 'text'],
		]),
		map([
			['fmt', 'none'],
			['attStmt', new Map([['sig', new Uint8Array(4)]])],
			['authData', authData],
		]),
		// Indefinite-length map, a tag and a float are outside the CTAP2 canonical subset.
		concat(Uint8Array.from([0xbf]), good.slice(1), Uint8Array.from([0xff])),
		Uint8Array.from([0xc0, ...good]),
		Uint8Array.from([0xf9, 0x3c, 0x00]),
		// Duplicate key.
		concat(Uint8Array.from([0xa4]), good.slice(1), encodeCbor('fmt'), encodeCbor('none')),
		// Non-shortest length head for "fmt".
		Uint8Array.from([0xa3, 0x78, 0x03, ...new TextEncoder().encode('fmt'), ...good.slice(5)]),
	]
	for (const attestationObject of broken) await rejectsWith(register(authenticator, { attestationObject }), 'WEBAUTHN_INVALID_ATTESTATION')
	await rejectsWith(register(authenticator, { attestationObject: new Uint8Array(70_000) }), 'WEBAUTHN_INVALID_RESPONSE')
	const packed = await register(authenticator, {
		fmt: 'packed',
		attStmt: new Map<number | string, CborInput>([
			['alg', -7],
			['sig', new Uint8Array(70)],
		]),
	})
	assert.equal(packed.attestationFormat, 'packed')
})

test('errors never carry credential material', async () => {
	const authenticator = await authenticators.es256
	const challenge = newChallenge()
	const error = await rejectsWith(register(authenticator, { challenge, clientData: { origin: 'https://evil.com' } }), 'WEBAUTHN_ORIGIN_MISMATCH')
	for (const secret of [challenge, authenticator.id, b64url(authenticator.cosePublicKey), 'evil.com']) assert.ok(!error.message.includes(secret))
})

// --- Authentication --------------------------------------------------------------------------

test('authentication checks client data, RP ID hash and flags like registration', async () => {
	const authenticator = await authenticators.es256
	const stored = await registered(authenticator)
	await rejectsWith(authenticate(authenticator, stored, { clientData: { type: 'webauthn.create' } }), 'WEBAUTHN_TYPE_MISMATCH')
	await rejectsWith(authenticate(authenticator, stored, { clientData: { challenge: newChallenge() } }), 'WEBAUTHN_CHALLENGE_MISMATCH')
	await rejectsWith(authenticate(authenticator, stored, { origin: 'https://evil.com' }), 'WEBAUTHN_ORIGIN_MISMATCH')
	await rejectsWith(authenticate(authenticator, stored, { clientData: { crossOrigin: true } }), 'WEBAUTHN_CROSS_ORIGIN')
	await rejectsWith(authenticate(authenticator, stored, { rpIdHash: await sha256(new TextEncoder().encode('evil.com')) }), 'WEBAUTHN_RP_ID_MISMATCH')
	await rejectsWith(authenticate(authenticator, stored, { flags: FLAG_UV }), 'WEBAUTHN_USER_PRESENCE_REQUIRED')
	await rejectsWith(authenticate(authenticator, stored, { flags: FLAG_UP }), 'WEBAUTHN_USER_VERIFICATION_REQUIRED')
	assert.equal((await authenticate(authenticator, stored, { flags: FLAG_UP | FLAG_BE }, { requireUserVerification: false })).userVerified, false)
	await rejectsWith(authenticate(authenticator, stored, { flags: FLAG_UP | FLAG_UV | FLAG_BS }), 'WEBAUTHN_INVALID_AUTHENTICATOR_DATA')
	await rejectsWith(authenticate(authenticator, stored, { flags: FLAG_UP | FLAG_UV | FLAG_AT }), 'WEBAUTHN_INVALID_AUTHENTICATOR_DATA')
	await rejectsWith(authenticate(authenticator, stored, { mutateAuthData: (data) => concat(data, Uint8Array.from([0])) }), 'WEBAUTHN_INVALID_AUTHENTICATOR_DATA')
	const withExtensions = await authenticate(authenticator, stored, { extensions: new Map<number | string, CborInput>([['appid', true]]) })
	assert.equal(withExtensions.userVerified, true)
	assert.equal((await authenticate(authenticator, stored, { origin: 'https://admin.example.com' })).origin, 'https://admin.example.com')
})

test('authentication verifies the signature over authenticatorData and the client data hash', async () => {
	for (const pending of Object.values(authenticators)) {
		const authenticator = await pending
		const stored = await registered(authenticator)
		const flip = (signature: Uint8Array) => Uint8Array.from(signature, (byte, index) => (index === signature.length - 1 ? byte ^ 1 : byte))
		await rejectsWith(authenticate(authenticator, stored, { mutateSignature: flip }), 'WEBAUTHN_INVALID_SIGNATURE', 401)
		// Changing what was signed: the flags after signing, or the client data.
		await rejectsWith(
			authenticate(
				authenticator,
				stored,
				{},
				{
					tamper: (response) => {
						const data = Buffer.from(response.response.authenticatorData, 'base64url')
						data[36] = 7
						return { ...response, response: { ...response.response, authenticatorData: data.toString('base64url') } }
					},
				},
			),
			'WEBAUTHN_INVALID_SIGNATURE',
		)
		// A signature by another key of the same algorithm.
		const other = await SoftwareAuthenticator.create(authenticator.algorithm, { credentialId: authenticator.credentialId })
		await rejectsWith(authenticate(other, stored), 'WEBAUTHN_INVALID_SIGNATURE')
		await rejectsWith(authenticate(authenticator, stored, { mutateSignature: () => new Uint8Array(0) }), 'WEBAUTHN_INVALID_RESPONSE')
		await rejectsWith(authenticate(authenticator, stored, { mutateSignature: () => new Uint8Array(1025) }), 'WEBAUTHN_INVALID_RESPONSE')
	}
})

test('ES256 signatures must be strict DER', async () => {
	const authenticator = await authenticators.es256
	const stored = await registered(authenticator)
	const der = (r: number[], s: number[], wrap = (body: number[]) => [0x30, body.length, ...body]) => Uint8Array.from(wrap([0x02, r.length, ...r, 0x02, s.length, ...s]))
	const parts = (signature: Uint8Array) => {
		const rLength = signature[3]!
		const r = [...signature.slice(4, 4 + rLength)]
		const s = [...signature.slice(6 + rLength)]
		return { r, s }
	}
	const variants: Array<(signature: Uint8Array) => Uint8Array> = [
		// Raw r ‖ s instead of DER.
		(signature) => {
			const { r, s } = parts(signature)
			const pad = (value: number[]) => [...new Array<number>(32).fill(0), ...(value.length === 33 ? value.slice(1) : value)].slice(-32)
			return Uint8Array.from([...pad(r), ...pad(s)])
		},
		// Long-form sequence length.
		(signature) => {
			const { r, s } = parts(signature)
			return der(r, s, (body) => [0x30, 0x81, body.length, ...body])
		},
		// Trailing byte.
		(signature) => concat(signature, Uint8Array.from([0])),
		// Unnecessary leading zero on r.
		(signature) => {
			const { r, s } = parts(signature)
			return der([0, ...r], s)
		},
		// Negative r (top bit set without the zero byte).
		(signature) => {
			const { r, s } = parts(signature)
			return der([0x80 | (r[r[0] === 0 ? 1 : 0]! & 0x7f), ...r.slice(r[0] === 0 ? 2 : 1)], s)
		},
		// Zero r.
		(signature) => der([0], parts(signature).s),
		// Wrong tag for s.
		(signature) => {
			const copy = Uint8Array.from(signature)
			copy[4 + copy[3]!] = 0x03
			return copy
		},
		// Integer longer than 33 bytes.
		(signature) => der([1, ...new Array<number>(33).fill(1)], parts(signature).s),
	]
	for (const variant of variants) await rejectsWith(authenticate(authenticator, stored, { mutateSignature: variant }), 'WEBAUTHN_INVALID_SIGNATURE')
})

test('the signature counter must grow unless both counters are zero', async () => {
	const authenticator = await authenticators.eddsa
	const stored = await registered(authenticator)
	assert.equal((await authenticate(authenticator, { ...stored, signCount: 0 }, { signCount: 0 })).signCount, 0)
	assert.equal((await authenticate(authenticator, { ...stored, signCount: 0 }, { signCount: 7 })).signCount, 7)
	assert.equal((await authenticate(authenticator, { ...stored, signCount: 7 }, { signCount: 0xffffffff })).signCount, 0xffffffff)
	const clone = await rejectsWith(authenticate(authenticator, { ...stored, signCount: 5 }, { signCount: 5 }), 'WEBAUTHN_COUNTER_REGRESSION', 401)
	assert.match(clone.message, /counter/)
	await rejectsWith(authenticate(authenticator, { ...stored, signCount: 5 }, { signCount: 3 }), 'WEBAUTHN_COUNTER_REGRESSION')
	await rejectsWith(authenticate(authenticator, { ...stored, signCount: 5 }, { signCount: 0 }), 'WEBAUTHN_COUNTER_REGRESSION')
	// The regression is only reported for an authentic signature.
	await rejectsWith(authenticate(authenticator, { ...stored, signCount: 5 }, { signCount: 3, mutateSignature: (signature) => signature.reverse() }), 'WEBAUTHN_INVALID_SIGNATURE')
	await assert.rejects(authenticate(authenticator, { ...stored, signCount: -1 }), TypeError)
	await assert.rejects(authenticate(authenticator, { ...stored, signCount: 2 ** 32 }), TypeError)
})

test('the user handle must belong to the credential owner', async () => {
	const authenticator = await authenticators.es256
	const stored = await registered(authenticator)
	await rejectsWith(authenticate(authenticator, stored, { userHandle: createWebAuthnUserHandle() }), 'WEBAUTHN_USER_HANDLE_MISMATCH', 401)
	await rejectsWith(authenticate(authenticator, stored, {}, { owner: createWebAuthnUserHandle() }), 'WEBAUTHN_USER_HANDLE_MISMATCH')
	await rejectsWith(authenticate(authenticator, stored, { userHandle: 'not base64url!' }), 'WEBAUTHN_INVALID_RESPONSE')
	await authenticate(authenticator, stored, { userHandle: null })
	await authenticate(authenticator, stored, { userHandle: null }, { requireUserHandle: false })
	await rejectsWith(authenticate(authenticator, stored, { userHandle: null }, { requireUserHandle: true }), 'WEBAUTHN_USER_HANDLE_MISMATCH')
	await authenticate(authenticator, stored, {}, { requireUserHandle: true })
	await assert.rejects(authenticate(authenticator, stored, {}, { owner: 'ada@example.com' }), TypeError)
})

test('the response must be for the stored credential and keep its backup eligibility', async () => {
	const authenticator = await authenticators.es256
	const stored = await registered(authenticator)
	const other = await registered(await authenticators.eddsa)
	await rejectsWith(authenticate(authenticator, other), 'WEBAUTHN_CREDENTIAL_MISMATCH', 401)
	await rejectsWith(authenticate(authenticator, { ...stored, backupEligible: true }, { flags: FLAG_UP | FLAG_UV }), 'WEBAUTHN_BACKUP_ELIGIBILITY_CHANGED', 401)
	await rejectsWith(authenticate(authenticator, { ...stored, backupEligible: false }), 'WEBAUTHN_BACKUP_ELIGIBILITY_CHANGED')
	const unsynced = await authenticate(authenticator, { ...stored, backupEligible: true }, { flags: FLAG_UP | FLAG_UV | FLAG_BE })
	assert.deepEqual([unsynced.backupEligible, unsynced.backupState], [true, false])
	await assert.rejects(authenticate(authenticator, { ...stored, publicKey: 'AQID' }), (error: unknown) => error instanceof WebAuthnError && error.code === 'WEBAUTHN_INVALID_PUBLIC_KEY')
	await assert.rejects(authenticate(authenticator, { ...stored, publicKey: '***' }), TypeError)
	assert.equal(readWebAuthnCredentialId(await authenticator.assert({ rpId: 'example.com', origin, challenge: newChallenge() })), authenticator.id)
	assert.throws(() => readWebAuthnCredentialId({ id: 'a b', rawId: 'a b', type: 'public-key', response: {} }), WebAuthnError)
})

// --- Challenges ------------------------------------------------------------------------------

/** A browser that keeps the cookies the server sets, across requests. */
class Browser {
	private readonly jar = new Map<string, string>()
	setCookies: string[] = []
	context(): { cookies: ResponseState['cookies']; finish: () => void } {
		const cookie = [...this.jar].map(([name, value]) => `${name}=${value}`).join('; ')
		const state = new ResponseState(new Request('https://example.com/api/passkeys', { headers: cookie ? { cookie } : {} }), { secure: true })
		return {
			cookies: state.cookies,
			finish: () => {
				this.setCookies = [...state.setCookies]
				for (const line of state.setCookies) {
					const [pair] = line.split(';')
					const [name, value] = pair!.split('=') as [string, string]
					this.jar.set(name, value)
				}
			},
		}
	}
}

async function issue(challenges: WebAuthnChallenges, browser: Browser, ceremony: 'authentication' | 'registration', extra?: { userHandle?: string }): Promise<string> {
	const context = browser.context()
	const challenge = newChallenge()
	await challenges.save(context, ceremony, challenge, extra)
	context.finish()
	return challenge
}

async function responseFor(challenge: string) {
	return (await authenticators.es256).assert({ rpId: 'example.com', origin, challenge })
}

test('WebAuthnChallenges binds a challenge to the browser with a __Host- cookie and consumes it once', async () => {
	const challenges = new WebAuthnChallenges({ store: new MemoryWebAuthnChallengeStore() })
	const browser = new Browser()
	const challenge = await issue(challenges, browser, 'registration', { userHandle })
	assert.equal(browser.setCookies.length, 1)
	assert.match(browser.setCookies[0]!, /^__Host-meeko\.webauthn=[A-Za-z0-9_-]{43}; Path=\/; Max-Age=300; HttpOnly; Secure; SameSite=Strict$/)
	assert.ok(!browser.setCookies[0]!.includes(challenge), 'the cookie never carries the challenge')
	const response = await responseFor(challenge)
	assert.deepEqual(await challenges.consume(browser.context(), 'registration', response), { challenge, userHandle })
	// Replaying the same response: the challenge is gone.
	await rejectsWith(challenges.consume(browser.context(), 'registration', response), 'WEBAUTHN_CHALLENGE_NOT_FOUND', 400)
})

test('a challenge is spent even when it is presented by the wrong browser or for the wrong ceremony', async () => {
	const challenges = new WebAuthnChallenges({ store: new MemoryWebAuthnChallengeStore() })
	const browser = new Browser()
	const attacker = new Browser()
	await issue(challenges, attacker, 'authentication')
	const stolen = await issue(challenges, browser, 'authentication')
	await rejectsWith(challenges.consume(attacker.context(), 'authentication', await responseFor(stolen)), 'WEBAUTHN_CHALLENGE_NOT_FOUND')
	await rejectsWith(challenges.consume(browser.context(), 'authentication', await responseFor(stolen)), 'WEBAUTHN_CHALLENGE_NOT_FOUND')
	const registration = await issue(challenges, browser, 'registration')
	await rejectsWith(challenges.consume(browser.context(), 'authentication', await responseFor(registration)), 'WEBAUTHN_CHALLENGE_NOT_FOUND')
	await rejectsWith(challenges.consume(browser.context(), 'registration', await responseFor(registration)), 'WEBAUTHN_CHALLENGE_NOT_FOUND')
	const noCookie = await issue(challenges, browser, 'authentication')
	await rejectsWith(challenges.consume(new Browser().context(), 'authentication', await responseFor(noCookie)), 'WEBAUTHN_CHALLENGE_NOT_FOUND')
	await rejectsWith(challenges.consume(browser.context(), 'authentication', await responseFor(newChallenge())), 'WEBAUTHN_CHALLENGE_NOT_FOUND')
	await rejectsWith(challenges.consume(browser.context(), 'authentication', { response: { clientDataJSON: '***' } }), 'WEBAUTHN_INVALID_RESPONSE')
	await rejectsWith(challenges.consume(browser.context(), 'authentication', null), 'WEBAUTHN_INVALID_RESPONSE')
})

test('concurrent consumption of one challenge succeeds exactly once', async () => {
	const challenges = new WebAuthnChallenges({ store: new MemoryWebAuthnChallengeStore() })
	const browser = new Browser()
	const challenge = await issue(challenges, browser, 'authentication')
	const response = await responseFor(challenge)
	const results = await Promise.allSettled(Array.from({ length: 5 }, () => challenges.consume(browser.context(), 'authentication', response)))
	assert.equal(results.filter((result) => result.status === 'fulfilled').length, 1)
})

test('several tabs and a conditional request keep their own challenges in one browser', async () => {
	const challenges = new WebAuthnChallenges({ store: new MemoryWebAuthnChallengeStore() })
	const browser = new Browser()
	const conditional = await issue(challenges, browser, 'authentication')
	const firstCookie = browser.setCookies[0]!.split(';')[0]
	const modal = await issue(challenges, browser, 'authentication')
	assert.equal(browser.setCookies[0]!.split(';')[0], firstCookie, 'the binding cookie is reused')
	assert.equal((await challenges.consume(browser.context(), 'authentication', await responseFor(modal))).challenge, modal)
	assert.equal((await challenges.consume(browser.context(), 'authentication', await responseFor(conditional))).challenge, conditional)
})

test('expired challenges are refused', async (t) => {
	const challenges = new WebAuthnChallenges({ store: new MemoryWebAuthnChallengeStore(), ttlMs: 10_000 })
	const browser = new Browser()
	const challenge = await issue(challenges, browser, 'authentication')
	const now = Date.now()
	const clock = mock.method(Date, 'now', () => now + 10_001)
	t.after(() => clock.mock.restore())
	await rejectsWith(challenges.consume(browser.context(), 'authentication', await responseFor(challenge)), 'WEBAUTHN_CHALLENGE_NOT_FOUND')
})

test('WebAuthnChallenges validates its configuration and inputs', async () => {
	const store = new MemoryWebAuthnChallengeStore()
	assert.throws(() => new WebAuthnChallenges({} as never), TypeError)
	assert.throws(() => new WebAuthnChallenges({ store, ttlMs: 1000 }), RangeError)
	assert.throws(() => new WebAuthnChallenges({ store, ttlMs: 2 * 60 * 60_000 }), RangeError)
	assert.throws(() => new WebAuthnChallenges({ store, cookieName: 'webauthn' }), TypeError)
	assert.throws(() => new MemoryWebAuthnChallengeStore({ maxEntries: 0 }), RangeError)
	const challenges = new WebAuthnChallenges({ store, cookieName: '__Host-app.passkey' })
	const context = new Browser().context()
	await assert.rejects(challenges.save(context, 'login' as never, newChallenge()), TypeError)
	await assert.rejects(challenges.save(context, 'authentication', 'AQID'), TypeError)
	await assert.rejects(challenges.save(context, 'authentication', newChallenge(), { userHandle: 'ada@example.com' }), TypeError)
	await challenges.save(context, 'authentication', newChallenge())
	context.finish()
})

test('a full memory store forgets the oldest challenges first', async () => {
	const store = new MemoryWebAuthnChallengeStore({ maxEntries: 2 })
	await store.set('a', '1', 60_000)
	await store.set('b', '2', 60_000)
	await store.set('c', '3', 60_000)
	assert.equal(await store.take('a'), undefined)
	assert.equal(await store.take('b'), '2')
	assert.equal(await store.take('c'), '3')
	assert.equal(await store.take('c'), undefined)
})

test('RedisWebAuthnChallengeStore writes with PX and takes with one atomic script', async () => {
	const data = new Map<string, string>()
	const calls: string[] = []
	const client = {
		async set(key: string, value: string, options: { PX: number }) {
			calls.push(`set ${key} ${options.PX}`)
			data.set(key, value)
			return 'OK'
		},
		async eval(script: string, options: { keys: string[]; arguments: string[] }) {
			calls.push(`eval ${script.split('\n')[0]} ${options.keys.join(',')}`)
			const value = data.get(options.keys[0]!)
			data.delete(options.keys[0]!)
			return value ?? null
		},
	}
	assert.throws(() => new RedisWebAuthnChallengeStore(client, { prefix: 'app' }), TypeError)
	const challenges = new WebAuthnChallenges({ store: new RedisWebAuthnChallengeStore(client, { prefix: 'app:prod:' }) })
	const browser = new Browser()
	const challenge = await issue(challenges, browser, 'authentication')
	const key = b64url(await sha256(new TextEncoder().encode(challenge)))
	assert.deepEqual(calls, [`set app:prod:webauthn:${key} 300000`])
	assert.equal((await challenges.consume(browser.context(), 'authentication', await responseFor(challenge))).challenge, challenge)
	assert.equal(calls[1], `eval -- meeko:webauthn:take app:prod:webauthn:${key}`)
	await rejectsWith(challenges.consume(browser.context(), 'authentication', await responseFor(challenge)), 'WEBAUTHN_CHALLENGE_NOT_FOUND')
})

test('end to end: options, challenge, browser response and verification for registration and login', async () => {
	const challenges = new WebAuthnChallenges({ store: new MemoryWebAuthnChallengeStore() })
	const browser = new Browser()
	const authenticator = await SoftwareAuthenticator.create(-7)
	// Registration, with the session's user.
	let context = browser.context()
	const creation = createRegistrationOptions(rp, { user: { id: userHandle, name: 'ada@example.com', displayName: 'Ada' } })
	await challenges.save(context, 'registration', creation.challenge, { userHandle: creation.user.id })
	context.finish()
	const attestation = await authenticator.register({ rpId: creation.rp.id, origin, challenge: creation.challenge })
	const consumedRegistration = await challenges.consume(browser.context(), 'registration', attestation)
	assert.equal(consumedRegistration.userHandle, userHandle)
	const { credential } = await verifyRegistration(rp, { response: attestation, expectedChallenge: consumedRegistration.challenge })
	// Login with a discoverable credential.
	context = browser.context()
	const request = createAuthenticationOptions(rp)
	await challenges.save(context, 'authentication', request.challenge)
	context.finish()
	const assertion = await authenticator.assert({ rpId: request.rpId!, origin, challenge: request.challenge, userHandle, signCount: 1 })
	const consumed = await challenges.consume(browser.context(), 'authentication', assertion)
	const result = await verifyAuthentication(rp, { response: assertion, expectedChallenge: consumed.challenge, credential, userHandle, requireUserHandle: true })
	assert.equal(result.signCount, 1)
	// Replaying the login fails at the challenge, before any signature work.
	await rejectsWith(challenges.consume(browser.context(), 'authentication', assertion), 'WEBAUTHN_CHALLENGE_NOT_FOUND')
})

// --- Schemas ---------------------------------------------------------------------------------

test('the response schemas check the shape for the route body', async () => {
	const authenticator = await authenticators.es256
	const attestation = await authenticator.register({ rpId: 'example.com', origin, challenge: newChallenge() })
	const assertion = await authenticator.assert({ rpId: 'example.com', origin, challenge: newChallenge(), userHandle: null })
	assert.deepEqual(await webAuthnRegistrationResponse['~standard'].validate(attestation), { value: attestation })
	assert.deepEqual(await webAuthnAuthenticationResponse['~standard'].validate(assertion), { value: assertion })
	const invalid = (await webAuthnAuthenticationResponse['~standard'].validate({ ...assertion, type: 'x', response: { ...assertion.response, signature: 'a+b' } })) as { issues: Array<{ path: string[] }> }
	assert.deepEqual(
		invalid.issues.map((issue) => issue.path.join('.')),
		['type', 'response.signature'],
	)
	assert.ok('issues' in (await webAuthnRegistrationResponse['~standard'].validate(assertion)))
	assert.ok('issues' in (await webAuthnRegistrationResponse['~standard'].validate('x')))
	assert.ok('issues' in (await webAuthnRegistrationResponse['~standard'].validate({ ...attestation, response: { ...attestation.response, transports: 'usb' } })))
})

const fullOptions = {
	registration: {
		user: { id: userHandle, name: 'ada@example.com', displayName: '' },
		excludeCredentials: [{ id: 'AQIDBA', transports: ['internal', 'hybrid'] }, { id: 'BQYHCA' }],
		residentKey: 'discouraged',
		userVerification: 'required',
		authenticatorAttachment: 'cross-platform',
		algorithms: [-7],
		timeout: 60_000,
		hints: ['security-key'],
	},
	authentication: { allowCredentials: [{ id: 'AQIDBA', transports: ['usb'] }], userVerification: 'discouraged', timeout: 60_000, hints: ['hybrid', 'client-device'] },
} as const

for (const [name, schema, options] of [
	['registration options by default', webAuthnRegistrationOptions, createRegistrationOptions(rp, { user: fullOptions.registration.user })],
	['registration options with every choice', webAuthnRegistrationOptions, createRegistrationOptions(rp, fullOptions.registration)],
	['authentication options by default', webAuthnAuthenticationOptions, createAuthenticationOptions(rp)],
	['authentication options with every choice', webAuthnAuthenticationOptions, createAuthenticationOptions(rp, fullOptions.authentication)],
] as const) {
	test(`the response schema accepts the ${name} without losing a field`, async () => {
		assert.deepEqual(await schema['~standard'].validate(options), { value: structuredClone(options) })
	})
}

test('the options schemas name each field that is not in the WebAuthn JSON', async () => {
	const issuesOf = async (schema: typeof webAuthnRegistrationOptions | typeof webAuthnAuthenticationOptions, value: unknown): Promise<string[]> => {
		const result = (await schema['~standard'].validate(value)) as { issues?: Array<{ path: string[] }> }
		return (result.issues ?? []).map((issue) => issue.path.join('.'))
	}
	const creation = createRegistrationOptions(rp, fullOptions.registration)
	const request = createAuthenticationOptions(rp, fullOptions.authentication)
	assert.deepEqual(await issuesOf(webAuthnRegistrationOptions, null), [''])
	assert.deepEqual(await issuesOf(webAuthnRegistrationOptions, request), ['rp', 'user', 'pubKeyCredParams'])
	assert.deepEqual(
		await issuesOf(webAuthnRegistrationOptions, {
			...creation,
			rp: { id: 1, name: 'Example' },
			user: { ...creation.user, id: 'a+b' },
			challenge: 'a+b',
			pubKeyCredParams: [{ type: 'public-key', alg: 'ES256' }],
			timeout: '1',
			excludeCredentials: [{ type: 'public-key', id: 'AQIDBA', transports: ['post'] }],
			authenticatorSelection: { residentKey: 'always', requireResidentKey: 'yes' },
			hints: ['phone'],
			attestation: 'all',
			extensions: [],
		}),
		['challenge', 'timeout', 'hints', 'extensions', 'rp.id', 'user.id', 'pubKeyCredParams', 'excludeCredentials', 'authenticatorSelection.residentKey', 'authenticatorSelection.requireResidentKey', 'attestation'],
	)
	assert.deepEqual(await issuesOf(webAuthnAuthenticationOptions, { ...request, challenge: undefined, rpId: 1, allowCredentials: [{ id: 'AQIDBA' }], userVerification: 'maybe' }), ['challenge', 'rpId', 'allowCredentials', 'userVerification'])
})

test('meeko check accepts the option routes of a passkey login and gives their clients what the browser functions take', { timeout: 180_000 }, async () => {
	const project = await createTempProject('passkey-routes-')
	const files: Record<string, string> = {
		'package.json': '{"private":true,"type":"module"}\n',
		'server/lib/passkeys.ts': `import { defineWebAuthnRelyingParty, MemoryWebAuthnChallengeStore, WebAuthnChallenges } from "@meekojs/meeko/auth";
export const relyingParty = defineWebAuthnRelyingParty({ id: "localhost", name: "Example", origins: ["http://localhost:4173"] });
export const challenges = new WebAuthnChallenges({ store: new MemoryWebAuthnChallengeStore() });
`,
		'server/api/passkeys/register-options.post.ts': `import { createRegistrationOptions, createWebAuthnUserHandle, webAuthnRegistrationOptions } from "@meekojs/meeko/auth";
import { challenges, relyingParty } from "../../lib/passkeys";
export default defineApiRoute({
  response: webAuthnRegistrationOptions,
  handler: async ({ context }) => {
    const options = createRegistrationOptions(relyingParty, { user: { id: createWebAuthnUserHandle(), name: "ada", displayName: "Ada" } });
    await challenges.save(context, "registration", options.challenge);
    return options;
  },
});
`,
		'server/api/passkeys/login-options.post.ts': `import { createAuthenticationOptions, webAuthnAuthenticationOptions } from "@meekojs/meeko/auth";
import { challenges, relyingParty } from "../../lib/passkeys";
export default defineApiRoute({
  response: webAuthnAuthenticationOptions,
  handler: async ({ context }) => {
    const options = createAuthenticationOptions(relyingParty);
    await challenges.save(context, "authentication", options.challenge);
    return options;
  },
});
`,
		'app/pages/index.meeko': `<script lang="ts">
import { authenticateWithPasskey, registerPasskey } from "@meekojs/meeko/auth/client";
const add = async () => registerPasskey(await api.passkeys.registerOptions.post());
const enter = async () => authenticateWithPasskey(await api.passkeys.loginOptions.post());
</script>
<template><button on:click="add">Añadir</button><button on:click="enter">Entrar</button></template>
`,
	}
	try {
		await linkRepositoryPackages(project.root)
		for (const [name, source] of Object.entries(files)) {
			await mkdir(join(project.root, ...name.split('/').slice(0, -1)), { recursive: true })
			await writeFile(join(project.root, ...name.split('/')), source)
		}
		await checkFrameworkProject(project.root)
	} finally {
		await project.remove()
	}
})

// --- Boundaries ------------------------------------------------------------------------------

function sources(directory: string): string[] {
	return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => (entry.isDirectory() ? sources(join(directory, entry.name)) : [join(directory, entry.name)]))
}

test('the server modules are portable and the browser modules never import server code', () => {
	const server = [resolve('src/auth/webauthn.ts'), ...sources(resolve('src/auth/webauthn'))]
	for (const file of server) assert.doesNotMatch(readFileSync(file, 'utf8'), /from ['"]node:|require\(/, file)
	for (const file of sources(resolve('src/auth/client'))) {
		const imports = [...readFileSync(file, 'utf8').matchAll(/from '([^']+)'/g)].map((match) => match[1]!)
		for (const specifier of imports) assert.match(specifier, /^\.\/[\w-]+$/, `${file} imports ${specifier}`)
	}
})
