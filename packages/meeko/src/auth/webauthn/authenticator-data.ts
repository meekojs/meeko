import type { CborMap } from './cbor'

import { CborError, decodeCborPrefix, isCborMap } from './cbor'
import { maxPublicKeyBytes } from './cose'
import { WebAuthnError } from './errors'

/** Longest credential ID WebAuthn allows (§5.8.3 and §6.5.1). */
export const maxCredentialIdBytes = 1023

/** Authenticator data flags (WebAuthn §6.1). */
export interface AuthenticatorFlags {
	/** UP: user present. */
	readonly userPresent: boolean
	/** UV: user verified. */
	readonly userVerified: boolean
	/** BE: backup eligible (a multi-device credential, such as a synced passkey). */
	readonly backupEligible: boolean
	/** BS: backed up right now. */
	readonly backupState: boolean
	/** AT: attested credential data included. */
	readonly attestedCredentialData: boolean
	/** ED: extension data included. */
	readonly extensionData: boolean
}

/** Attested credential data (§6.5.1). */
export interface AttestedCredentialData {
	readonly aaguid: Uint8Array<ArrayBuffer>
	readonly credentialId: Uint8Array<ArrayBuffer>
	/** The exact COSE bytes, stored as they are so the key is never re-encoded. */
	readonly publicKeyBytes: Uint8Array<ArrayBuffer>
	readonly publicKey: CborMap
}

/** Parsed authenticator data. */
export interface AuthenticatorData {
	readonly rpIdHash: Uint8Array<ArrayBuffer>
	readonly flags: AuthenticatorFlags
	readonly signCount: number
	readonly attested?: AttestedCredentialData | undefined
}

function invalid(message: string): WebAuthnError {
	return new WebAuthnError('WEBAUTHN_INVALID_AUTHENTICATOR_DATA', message)
}

/**
 * Parses authenticator data strictly: the fixed 37-byte header, then the attested credential data
 * when AT is set and the extension map when ED is set, both as CBOR whose length comes from the
 * encoding itself, and nothing after them.
 */
export function parseAuthenticatorData(bytes: Uint8Array): AuthenticatorData {
	if (bytes.length < 37) throw invalid('Authenticator data is shorter than 37 bytes')
	const rpIdHash = bytes.slice(0, 32)
	const flagsByte = bytes[32]!
	const flags: AuthenticatorFlags = {
		userPresent: (flagsByte & 0x01) !== 0,
		userVerified: (flagsByte & 0x04) !== 0,
		backupEligible: (flagsByte & 0x08) !== 0,
		backupState: (flagsByte & 0x10) !== 0,
		attestedCredentialData: (flagsByte & 0x40) !== 0,
		extensionData: (flagsByte & 0x80) !== 0,
	}
	// §6.1.3: a credential that cannot be backed up cannot be backed up right now.
	if (flags.backupState && !flags.backupEligible) throw invalid('Backup state is set without backup eligibility')
	const signCount = ((bytes[33]! << 24) | (bytes[34]! << 16) | (bytes[35]! << 8) | bytes[36]!) >>> 0
	let offset = 37
	let attested: AttestedCredentialData | undefined
	try {
		if (flags.attestedCredentialData) {
			if (bytes.length < offset + 18) throw invalid('Attested credential data is truncated')
			const aaguid = bytes.slice(offset, offset + 16)
			const idLength = (bytes[offset + 16]! << 8) | bytes[offset + 17]!
			offset += 18
			if (idLength === 0 || idLength > maxCredentialIdBytes) throw invalid('Credential ID length is out of bounds')
			if (bytes.length < offset + idLength) throw invalid('Credential ID is truncated')
			const credentialId = bytes.slice(offset, offset + idLength)
			offset += idLength
			const key = decodeCborPrefix(bytes, offset)
			if (!isCborMap(key.value)) throw new WebAuthnError('WEBAUTHN_INVALID_PUBLIC_KEY', 'Credential public key is not a COSE map')
			if (key.end - offset > maxPublicKeyBytes) throw new WebAuthnError('WEBAUTHN_INVALID_PUBLIC_KEY', 'Credential public key is too large')
			attested = { aaguid, credentialId, publicKeyBytes: bytes.slice(offset, key.end), publicKey: key.value }
			offset = key.end
		}
		if (flags.extensionData) {
			// The extension outputs are skipped, but they must be a well-formed map that ends the data.
			const extensions = decodeCborPrefix(bytes, offset)
			if (!isCborMap(extensions.value)) throw invalid('Extension data is not a CBOR map')
			offset = extensions.end
		}
	} catch (error) {
		if (error instanceof CborError) throw invalid(`Malformed CBOR in authenticator data: ${error.message}`)
		throw error
	}
	if (offset !== bytes.length) throw invalid('Unexpected bytes after authenticator data')
	return { rpIdHash, flags, signCount, attested }
}
