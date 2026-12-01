import assert from 'node:assert/strict'
import test, { beforeEach } from 'node:test'

import type { PasskeyErrorCode } from '../src/auth-client.ts'

import { authenticateWithPasskey, isConditionalMediationAvailable, isPasskeySupported, isPlatformAuthenticatorAvailable, PasskeyError, registerPasskey, signalAllAcceptedCredentials, signalCurrentUserDetails, signalUnknownCredential } from '../src/auth-client.ts'
import { createAuthenticationOptions, createRegistrationOptions, createWebAuthnUserHandle, defineWebAuthnRelyingParty, verifyAuthentication, verifyRegistration } from '../src/auth.ts'
import { SoftwareAuthenticator } from './auth-webauthn-authenticator.ts'

const rp = defineWebAuthnRelyingParty({ id: 'example.com', name: 'Example', origins: ['https://example.com'] })
const origin = 'https://example.com'
const userHandle = createWebAuthnUserHandle()

type Statics = Record<string, unknown>
type Credentials = { create?: (options: CredentialCreationOptions) => Promise<unknown>; get?: (options: CredentialRequestOptions) => Promise<unknown> }

const original = { window: Object.getOwnPropertyDescriptor(globalThis, 'window'), navigator: Object.getOwnPropertyDescriptor(globalThis, 'navigator'), credential: Object.getOwnPropertyDescriptor(globalThis, 'PublicKeyCredential') }

/** Installs a fake browser: `window`, `navigator.credentials` and `PublicKeyCredential` with the given statics. */
function browser(credentials: Credentials, statics: Statics = {}, secure = true): void {
	Object.defineProperty(globalThis, 'window', { value: { isSecureContext: secure }, configurable: true, writable: true })
	Object.defineProperty(globalThis, 'navigator', { value: { credentials }, configurable: true, writable: true })
	const PublicKeyCredential = function PublicKeyCredential() {}
	Object.assign(PublicKeyCredential, statics)
	Object.defineProperty(globalThis, 'PublicKeyCredential', { value: PublicKeyCredential, configurable: true, writable: true })
}

function restore(): void {
	for (const [name, descriptor] of [
		['window', original.window],
		['navigator', original.navigator],
		['PublicKeyCredential', original.credential],
	] as const) {
		if (descriptor) Object.defineProperty(globalThis, name, descriptor)
		else Reflect.deleteProperty(globalThis, name)
	}
}

beforeEach(restore)

const buffer = (encoded: string): ArrayBuffer => Uint8Array.from(Buffer.from(encoded, 'base64url')).buffer
const encode = (value: ArrayBuffer | ArrayBufferView): string => Buffer.from(value instanceof ArrayBuffer ? new Uint8Array(value) : new Uint8Array(value.buffer, value.byteOffset, value.byteLength)).toString('base64url')

/** A PublicKeyCredential as the browser returns it, built from the software authenticator's JSON response. */
function credentialFrom(json: { id: string; authenticatorAttachment: string; response: Record<string, unknown> }, extras: { toJSON?: () => unknown; extensions?: Record<string, unknown> } = {}): unknown {
	const response = json.response
	const binary = (key: string) => (typeof response[key] === 'string' ? buffer(response[key] as string) : undefined)
	return {
		id: json.id,
		rawId: buffer(json.id),
		type: 'public-key',
		authenticatorAttachment: json.authenticatorAttachment,
		getClientExtensionResults: () => extras.extensions ?? {},
		...(extras.toJSON ? { toJSON: extras.toJSON } : {}),
		response: {
			clientDataJSON: binary('clientDataJSON'),
			attestationObject: binary('attestationObject'),
			authenticatorData: binary('authenticatorData'),
			signature: binary('signature'),
			userHandle: response.userHandle === undefined ? null : binary('userHandle'),
			getTransports: () => ['internal'],
			getPublicKeyAlgorithm: () => -7,
			getPublicKey: () => null,
			getAuthenticatorData: () => new Uint8Array([1, 2, 3]).buffer,
		},
	}
}

async function rejectsWith(promise: Promise<unknown>, code: PasskeyErrorCode): Promise<PasskeyError> {
	let caught: unknown
	try {
		await promise
	} catch (error) {
		caught = error
	}
	assert.ok(caught instanceof PasskeyError, `expected PasskeyError ${code}, got ${String(caught)}`)
	assert.equal(caught.code, code)
	return caught
}

test('feature detection is false on the server, outside a secure context and without WebAuthn', async () => {
	restore()
	Reflect.deleteProperty(globalThis, 'window')
	assert.equal(isPasskeySupported(), false)
	assert.equal(await isConditionalMediationAvailable(), false)
	assert.equal(await isPlatformAuthenticatorAvailable(), false)
	browser({ create: async () => null, get: async () => null }, {}, false)
	assert.equal(isPasskeySupported(), false)
	browser({ create: async () => null })
	assert.equal(isPasskeySupported(), false)
	browser({ create: async () => null, get: async () => null })
	assert.equal(isPasskeySupported(), true)
	await rejectsWith(registerPasskey(createRegistrationOptions(rp, { user: { id: userHandle, name: 'ada', displayName: '' } })), 'PASSKEY_UNKNOWN')
	Reflect.deleteProperty(globalThis, 'PublicKeyCredential')
	assert.equal(isPasskeySupported(), false)
	await rejectsWith(registerPasskey(createRegistrationOptions(rp, { user: { id: userHandle, name: 'ada', displayName: '' } })), 'PASSKEY_UNSUPPORTED')
	await rejectsWith(authenticateWithPasskey(createAuthenticationOptions(rp)), 'PASSKEY_UNSUPPORTED')
})

test('conditional mediation prefers getClientCapabilities and falls back to isConditionalMediationAvailable', async () => {
	const credentials = { create: async () => null, get: async () => null }
	browser(credentials, { getClientCapabilities: async () => ({ conditionalGet: true }), isConditionalMediationAvailable: async () => false })
	assert.equal(await isConditionalMediationAvailable(), true)
	browser(credentials, { getClientCapabilities: async () => ({ conditionalGet: false }), isConditionalMediationAvailable: async () => true })
	assert.equal(await isConditionalMediationAvailable(), false)
	browser(credentials, { getClientCapabilities: async () => ({}), isConditionalMediationAvailable: async () => true })
	assert.equal(await isConditionalMediationAvailable(), true)
	browser(credentials, { isConditionalMediationAvailable: async () => Promise.reject(new Error('boom')) })
	assert.equal(await isConditionalMediationAvailable(), false)
	browser(credentials, {})
	assert.equal(await isConditionalMediationAvailable(), false)
	await rejectsWith(authenticateWithPasskey(createAuthenticationOptions(rp), { conditional: true }), 'PASSKEY_UNSUPPORTED')
	browser(credentials, { isUserVerifyingPlatformAuthenticatorAvailable: async () => true })
	assert.equal(await isPlatformAuthenticatorAvailable(), true)
})

test('registerPasskey and authenticateWithPasskey round-trip through the server with the manual JSON fallbacks', async () => {
	const authenticator = await SoftwareAuthenticator.create(-7)
	let seenCreation: CredentialCreationOptions | undefined
	let seenRequest: CredentialRequestOptions | undefined
	browser({
		create: async (options) => {
			seenCreation = options
			const publicKey = options.publicKey!
			return credentialFrom(await authenticator.register({ rpId: publicKey.rp.id!, origin, challenge: encode(publicKey.challenge as ArrayBuffer) }), { extensions: { credProps: { rk: true } } })
		},
		get: async (options) => {
			seenRequest = options
			const publicKey = options.publicKey!
			return credentialFrom(await authenticator.assert({ rpId: publicKey.rpId!, origin, challenge: encode(publicKey.challenge as ArrayBuffer), userHandle, signCount: 3 }), { extensions: { prf: { results: { first: new Uint8Array([9, 9]).buffer } } } })
		},
	})
	const creation = createRegistrationOptions(rp, { user: { id: userHandle, name: 'ada@example.com', displayName: 'Ada' }, excludeCredentials: [{ id: 'AQIDBA', transports: ['usb'] }] })
	const registration = await registerPasskey(creation)
	// No parseCreationOptionsFromJSON: the binary fields became ArrayBuffers.
	const publicKey = seenCreation!.publicKey!
	assert.equal(encode(publicKey.challenge as ArrayBuffer), creation.challenge)
	assert.equal(encode(publicKey.user.id as ArrayBuffer), userHandle)
	assert.equal(encode(publicKey.excludeCredentials![0]!.id as ArrayBuffer), 'AQIDBA')
	assert.deepEqual(publicKey.excludeCredentials![0]!.transports, ['usb'])
	assert.deepEqual(publicKey.authenticatorSelection, creation.authenticatorSelection)
	assert.ok(seenCreation!.signal instanceof AbortSignal)
	assert.deepEqual(registration.response.transports, ['internal'])
	assert.equal(registration.response.authenticatorData, 'AQID')
	assert.equal(registration.response.publicKeyAlgorithm, -7)
	assert.equal('publicKey' in registration.response, false)
	assert.deepEqual(registration.clientExtensionResults, { credProps: { rk: true } })
	const { credential } = await verifyRegistration(rp, { response: registration, expectedChallenge: creation.challenge })

	const request = createAuthenticationOptions(rp)
	const assertion = await authenticateWithPasskey(request)
	assert.equal(encode(seenRequest!.publicKey!.challenge as ArrayBuffer), request.challenge)
	assert.deepEqual(seenRequest!.publicKey!.allowCredentials, [])
	assert.equal(seenRequest!.mediation, undefined)
	assert.equal(assertion.response.userHandle, userHandle)
	assert.deepEqual(assertion.clientExtensionResults, { prf: { results: { first: 'CQk' } } })
	const result = await verifyAuthentication(rp, { response: assertion, expectedChallenge: request.challenge, credential, userHandle, requireUserHandle: true })
	assert.equal(result.signCount, 3)
})

test('the native parse functions and toJSON are used when the browser has them, and a broken toJSON is replaced', async () => {
	const authenticator = await SoftwareAuthenticator.create(-8)
	const parsed: unknown[] = []
	const native = { id: authenticator.id, rawId: authenticator.id, type: 'public-key', clientExtensionResults: {}, response: { clientDataJSON: 'e30', attestationObject: 'oA', transports: [] } }
	let toJSON: () => unknown = () => native
	browser(
		{
			create: async (options) => {
				const publicKey = options.publicKey!
				return credentialFrom(await authenticator.register({ rpId: 'example.com', origin, challenge: encode(publicKey.challenge as ArrayBuffer) }), { toJSON })
			},
			get: async () => null,
		},
		{
			parseCreationOptionsFromJSON: (json: { challenge: string; user: { id: string } }) => {
				parsed.push(json)
				return { ...json, challenge: buffer(json.challenge), user: { ...json.user, id: buffer(json.user.id) } }
			},
		},
	)
	const creation = createRegistrationOptions(rp, { user: { id: userHandle, name: 'ada', displayName: '' } })
	assert.equal(await registerPasskey(creation), native)
	assert.deepEqual(parsed, [creation])
	// A toJSON that returns standard base64 (as some extensions did) or throws is ignored.
	for (const broken of [
		() => ({ ...native, response: { ...native.response, clientDataJSON: 'a+b/' } }),
		() => ({ ...native, rawId: 'other' }),
		() => 'nope',
		() => {
			throw new Error('toJSON failed')
		},
	]) {
		toJSON = broken
		const registration = await registerPasskey(createRegistrationOptions(rp, { user: { id: userHandle, name: 'ada', displayName: '' } }))
		assert.match(registration.response.attestationObject, /^[A-Za-z0-9_-]+$/)
		assert.notEqual(registration.response.clientDataJSON, 'e30')
	}
	browser(
		{ create: async () => null, get: async () => null },
		{
			parseCreationOptionsFromJSON: () => {
				throw new TypeError('bad options')
			},
		},
	)
	const error = await rejectsWith(registerPasskey(creation), 'PASSKEY_INVALID_OPTIONS')
	assert.ok(error.cause instanceof TypeError)
	await rejectsWith(registerPasskey({ ...creation, challenge: 1 } as never), 'PASSKEY_INVALID_OPTIONS')
	browser({ create: async () => null, get: async () => null })
	await rejectsWith(registerPasskey({ ...creation, challenge: 'a+b' }), 'PASSKEY_INVALID_OPTIONS')
	await rejectsWith(authenticateWithPasskey(null as never), 'PASSKEY_INVALID_OPTIONS')
})

test('DOMExceptions become stable, user-presentable codes', async () => {
	const creation = createRegistrationOptions(rp, { user: { id: userHandle, name: 'ada', displayName: '' } })
	const request = createAuthenticationOptions(rp)
	const cases: Array<[string, PasskeyErrorCode, PasskeyErrorCode]> = [
		['NotAllowedError', 'PASSKEY_CANCELLED', 'PASSKEY_CANCELLED'],
		['InvalidStateError', 'PASSKEY_ALREADY_REGISTERED', 'PASSKEY_UNKNOWN'],
		['AbortError', 'PASSKEY_ABORTED', 'PASSKEY_ABORTED'],
		['SecurityError', 'PASSKEY_SECURITY', 'PASSKEY_SECURITY'],
		['NotSupportedError', 'PASSKEY_NOT_SUPPORTED', 'PASSKEY_NOT_SUPPORTED'],
		['ConstraintError', 'PASSKEY_CONSTRAINT', 'PASSKEY_CONSTRAINT'],
		['UnknownError', 'PASSKEY_UNKNOWN', 'PASSKEY_UNKNOWN'],
	]
	for (const [name, createCode, getCode] of cases) {
		const exception = new DOMException('browser message', name)
		browser({ create: () => Promise.reject(exception), get: () => Promise.reject(exception) })
		const created = await rejectsWith(registerPasskey(creation), createCode)
		assert.equal(created.cause, exception)
		await rejectsWith(authenticateWithPasskey(request), getCode)
	}
	browser({ create: () => Promise.reject(new TypeError('x')), get: async () => ({ type: 'password' }) })
	await rejectsWith(registerPasskey(creation), 'PASSKEY_UNKNOWN')
	await rejectsWith(authenticateWithPasskey(request), 'PASSKEY_UNKNOWN')
})

/** A `navigator.credentials.get` that stays pending until its signal aborts, as the browser does. */
function pendingGet(calls: CredentialRequestOptions[]): (options: CredentialRequestOptions) => Promise<unknown> {
	return (options) => {
		calls.push(options)
		return new Promise((_, reject) => {
			const signal = options.signal!
			if (signal.aborted) reject(signal.reason)
			signal.addEventListener('abort', () => reject(signal.reason), { once: true })
		})
	}
}

test('a modal request aborts the pending conditional one, which rejects with PASSKEY_ABORTED', async () => {
	const authenticator = await SoftwareAuthenticator.create(-7)
	const calls: CredentialRequestOptions[] = []
	const hanging = pendingGet(calls)
	browser(
		{
			create: async () => null,
			get: async (options) => {
				if (options.mediation === 'conditional') return hanging(options)
				calls.push(options)
				return credentialFrom(await authenticator.assert({ rpId: 'example.com', origin, challenge: encode(options.publicKey!.challenge as ArrayBuffer) }))
			},
		},
		{ isConditionalMediationAvailable: async () => true },
	)
	const conditional = authenticateWithPasskey(createAuthenticationOptions(rp), { conditional: true })
	await new Promise((resolve) => setImmediate(resolve))
	assert.equal(calls[0]?.mediation, 'conditional')
	const modal = authenticateWithPasskey(createAuthenticationOptions(rp))
	await rejectsWith(conditional, 'PASSKEY_ABORTED')
	assert.equal(calls[0]!.signal!.aborted, true)
	assert.equal((await modal).id, authenticator.id)
	assert.equal(calls[1]!.signal!.aborted, false)
})

test('the caller signal aborts the ceremony, also when it is already aborted', async () => {
	const calls: CredentialRequestOptions[] = []
	browser({ create: async () => null, get: pendingGet(calls) })
	const controller = new AbortController()
	const pending = authenticateWithPasskey(createAuthenticationOptions(rp), { signal: controller.signal })
	await new Promise((resolve) => setImmediate(resolve))
	controller.abort(new Error('page left'))
	await rejectsWith(pending, 'PASSKEY_ABORTED')
	await rejectsWith(authenticateWithPasskey(createAuthenticationOptions(rp), { signal: AbortSignal.abort() }), 'PASSKEY_ABORTED')
	const timeout = AbortSignal.timeout(1)
	await rejectsWith(authenticateWithPasskey(createAuthenticationOptions(rp), { signal: timeout }), 'PASSKEY_ABORTED')
})

test('the Signal API helpers are guarded by feature detection and never throw', async () => {
	assert.equal(await signalUnknownCredential({ rpId: 'example.com', credentialId: 'AQID' }), false)
	const calls: Array<[string, unknown]> = []
	browser(
		{ create: async () => null, get: async () => null },
		{
			signalUnknownCredential: async (options: unknown) => void calls.push(['unknown', options]),
			signalAllAcceptedCredentials: async (options: unknown) => void calls.push(['all', options]),
			signalCurrentUserDetails: () => Promise.reject(new DOMException('bad', 'SecurityError')),
		},
	)
	assert.equal(await signalUnknownCredential({ rpId: 'example.com', credentialId: 'AQID' }), true)
	assert.equal(await signalAllAcceptedCredentials({ rpId: 'example.com', userId: userHandle, allAcceptedCredentialIds: ['AQID', 'BAUG'] }), true)
	assert.equal(await signalCurrentUserDetails({ rpId: 'example.com', userId: userHandle, name: 'ada@example.com', displayName: 'Ada' }), false)
	assert.deepEqual(calls, [
		['unknown', { rpId: 'example.com', credentialId: 'AQID' }],
		['all', { rpId: 'example.com', userId: userHandle, allAcceptedCredentialIds: ['AQID', 'BAUG'] }],
	])
})

test.after(restore)
