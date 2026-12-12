import type { WebAuthnRelyingParty } from './relying-party'

import { timingSafeEqual } from '../../shared/timing-safe-equal'
import { decodeBase64Url, decodeUtf8 } from './bytes'
import { WebAuthnError } from './errors'

/** Largest `clientDataJSON` accepted; browsers send a few hundred bytes. */
export const maxClientDataBytes = 4096
/** Largest challenge accepted inside `clientDataJSON`. */
const maxChallengeBytes = 64

/** The fields of `CollectedClientData` (WebAuthn §5.8.1) that the ceremonies check. */
export interface ClientData {
	readonly bytes: Uint8Array<ArrayBuffer>
	readonly type: string
	readonly challenge: string
	readonly origin: string
	readonly crossOrigin: boolean
	readonly topOrigin?: string | undefined
}

/** Decodes `clientDataJSON` from base64url, strict UTF-8 and JSON, with its mandatory fields. */
export function parseClientData(encoded: unknown): ClientData {
	const bytes = decodeBase64Url(encoded, maxClientDataBytes)
	if (!bytes) throw new WebAuthnError('WEBAUTHN_INVALID_RESPONSE', 'clientDataJSON is not base64url or is too large')
	const text = decodeUtf8(bytes)
	let parsed: unknown
	try {
		parsed = text === undefined ? undefined : JSON.parse(text)
	} catch {
		parsed = undefined
	}
	if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) throw new WebAuthnError('WEBAUTHN_INVALID_CLIENT_DATA', 'clientDataJSON is not a UTF-8 JSON object')
	const data = parsed as Record<string, unknown>
	if (typeof data.type !== 'string' || typeof data.challenge !== 'string' || typeof data.origin !== 'string') throw new WebAuthnError('WEBAUTHN_INVALID_CLIENT_DATA', 'clientDataJSON lacks type, challenge or origin')
	if (data.crossOrigin !== undefined && typeof data.crossOrigin !== 'boolean') throw new WebAuthnError('WEBAUTHN_INVALID_CLIENT_DATA', 'clientDataJSON crossOrigin is not a boolean')
	if (data.topOrigin !== undefined && typeof data.topOrigin !== 'string') throw new WebAuthnError('WEBAUTHN_INVALID_CLIENT_DATA', 'clientDataJSON topOrigin is not a string')
	return { bytes, type: data.type, challenge: data.challenge, origin: data.origin, crossOrigin: data.crossOrigin === true, topOrigin: data.topOrigin as string | undefined }
}

/**
 * Checks a parsed `clientDataJSON` against the ceremony (WebAuthn §7.1 steps 7-10 and §7.2 steps
 * 11-14): its type, the challenge in constant time, the origin in the exact allowlist and the
 * cross-origin rules.
 */
export function checkClientData(clientData: ClientData, expected: { readonly type: 'webauthn.create' | 'webauthn.get'; readonly challenge: string; readonly relyingParty: WebAuthnRelyingParty }): void {
	if (clientData.type !== expected.type) throw new WebAuthnError('WEBAUTHN_TYPE_MISMATCH', `clientDataJSON type is not ${expected.type}`)
	const expectedChallenge = decodeBase64Url(expected.challenge, maxChallengeBytes)
	if (!expectedChallenge || expectedChallenge.length < 16) throw new TypeError('The expected WebAuthn challenge must be the base64url challenge of the options')
	const received = decodeBase64Url(clientData.challenge, maxChallengeBytes)
	if (!received || !timingSafeEqual(received, expectedChallenge)) throw new WebAuthnError('WEBAUTHN_CHALLENGE_MISMATCH', 'clientDataJSON challenge does not match')
	const { relyingParty } = expected
	if (!relyingParty.origins.includes(clientData.origin) && !relyingParty.relatedOrigins.includes(clientData.origin)) throw new WebAuthnError('WEBAUTHN_ORIGIN_MISMATCH', 'clientDataJSON origin is not allowed')
	if (clientData.crossOrigin) {
		// An iframe of another origin: only for an embedding page the relying party declares.
		if (clientData.topOrigin === undefined || !relyingParty.topOrigins.includes(clientData.topOrigin)) throw new WebAuthnError('WEBAUTHN_CROSS_ORIGIN', 'Cross-origin ceremony from a top origin that is not allowed')
	} else if (clientData.topOrigin !== undefined && clientData.topOrigin !== clientData.origin) {
		// topOrigin only accompanies crossOrigin: true; a different one here is inconsistent.
		throw new WebAuthnError('WEBAUTHN_CROSS_ORIGIN', 'clientDataJSON has a top origin without crossOrigin')
	}
}

/** The challenge a `clientDataJSON` carries, for looking up its stored record. */
export function challengeOf(encodedClientData: unknown): string {
	const clientData = parseClientData(encodedClientData)
	if (!decodeBase64Url(clientData.challenge, maxChallengeBytes)) throw new WebAuthnError('WEBAUTHN_INVALID_CLIENT_DATA', 'clientDataJSON challenge is not base64url')
	return clientData.challenge
}
