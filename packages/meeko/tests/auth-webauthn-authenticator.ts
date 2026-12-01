// A software WebAuthn authenticator for the passkey tests: real Web Crypto keys, a canonical CBOR
// encoder and hand-built authenticatorData, attestationObject and clientDataJSON, with hooks to
// break each piece. ES256 signatures come from node:crypto in DER, as OpenSSL-based authenticators
// produce them.
import { createPrivateKey, sign as nodeSign } from 'node:crypto'

export type CborInput = number | string | boolean | null | Uint8Array | CborInput[] | Map<number | string, CborInput>

function head(major: number, value: number): number[] {
	if (value < 24) return [(major << 5) | value]
	if (value < 0x100) return [(major << 5) | 24, value]
	if (value < 0x10000) return [(major << 5) | 25, value >> 8, value & 0xff]
	if (value < 0x100000000) return [(major << 5) | 26, (value >>> 24) & 0xff, (value >> 16) & 0xff, (value >> 8) & 0xff, value & 0xff]
	const high = Math.floor(value / 0x100000000)
	const low = value >>> 0
	return [(major << 5) | 27, (high >>> 24) & 0xff, (high >> 16) & 0xff, (high >> 8) & 0xff, high & 0xff, (low >>> 24) & 0xff, (low >> 16) & 0xff, (low >> 8) & 0xff, low & 0xff]
}

/** Canonical CBOR (shortest heads, definite lengths). */
export function encodeCbor(value: CborInput): Uint8Array {
	const out: number[] = []
	const write = (item: CborInput): void => {
		if (typeof item === 'number') out.push(...(item >= 0 ? head(0, item) : head(1, -1 - item)))
		else if (typeof item === 'string') {
			const bytes = new TextEncoder().encode(item)
			out.push(...head(3, bytes.length), ...bytes)
		} else if (typeof item === 'boolean') out.push(item ? 0xf5 : 0xf4)
		else if (item === null) out.push(0xf6)
		else if (item instanceof Uint8Array) out.push(...head(2, item.length), ...item)
		else if (Array.isArray(item)) {
			out.push(...head(4, item.length))
			item.forEach(write)
		} else {
			out.push(...head(5, item.size))
			for (const [key, entry] of item) {
				write(key)
				write(entry)
			}
		}
	}
	write(value)
	return Uint8Array.from(out)
}

export function b64url(bytes: Uint8Array): string {
	return Buffer.from(bytes).toString('base64url')
}

export function concat(...parts: Uint8Array[]): Uint8Array {
	return Uint8Array.from(Buffer.concat(parts))
}

export async function sha256(bytes: Uint8Array): Promise<Uint8Array> {
	return new Uint8Array(await crypto.subtle.digest('SHA-256', new Uint8Array(bytes)))
}

export const FLAG_UP = 0x01
export const FLAG_UV = 0x04
export const FLAG_BE = 0x08
export const FLAG_BS = 0x10
export const FLAG_AT = 0x40
export const FLAG_ED = 0x80

export type Algorithm = -7 | -8 | -257

export interface ClientDataOverrides {
	type?: string
	challenge?: string
	origin?: string
	crossOrigin?: unknown
	topOrigin?: unknown
	extra?: Record<string, unknown>
	/** Replaces the whole clientDataJSON bytes. */
	raw?: Uint8Array
}

export interface CeremonyOptions {
	rpId: string
	origin: string
	challenge: string
	flags?: number
	signCount?: number
	clientData?: ClientDataOverrides
	/** Replaces the SHA-256 of the RP ID. */
	rpIdHash?: Uint8Array
	/** Extension outputs, appended as a CBOR map with ED. */
	extensions?: Map<number | string, CborInput>
	/** Rewrites the authenticator data before it is used (and signed). */
	mutateAuthData?: (authData: Uint8Array) => Uint8Array
}

export interface RegistrationOptions extends CeremonyOptions {
	fmt?: string
	attStmt?: Map<number | string, CborInput>
	/** Replaces the attestation object bytes. */
	attestationObject?: Uint8Array
	transports?: string[]
	/** Replaces the COSE key bytes inside the attested credential data. */
	coseKey?: Uint8Array
	aaguid?: Uint8Array
	credentialIdInAuthData?: Uint8Array
}

export interface AssertionOptions extends CeremonyOptions {
	userHandle?: string | null
	/** Rewrites the signature after signing. */
	mutateSignature?: (signature: Uint8Array) => Uint8Array
}

/** A credential held by the software authenticator. */
export class SoftwareAuthenticator {
	private constructor(
		readonly algorithm: Algorithm,
		readonly credentialId: Uint8Array,
		readonly cosePublicKey: Uint8Array,
		private readonly privateKey: CryptoKey,
		private readonly privateKeyPkcs8: Uint8Array,
	) {}

	get id(): string {
		return b64url(this.credentialId)
	}

	static async create(algorithm: Algorithm, options: { credentialId?: Uint8Array; rsaBits?: number } = {}): Promise<SoftwareAuthenticator> {
		const credentialId = options.credentialId ?? crypto.getRandomValues(new Uint8Array(32))
		let pair: CryptoKeyPair
		let cose: Map<number | string, CborInput>
		if (algorithm === -7) {
			pair = (await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify'])) as CryptoKeyPair
			const raw = new Uint8Array(await crypto.subtle.exportKey('raw', pair.publicKey))
			cose = new Map<number | string, CborInput>([
				[1, 2],
				[3, -7],
				[-1, 1],
				[-2, raw.slice(1, 33)],
				[-3, raw.slice(33)],
			])
		} else if (algorithm === -8) {
			pair = (await crypto.subtle.generateKey({ name: 'Ed25519' }, true, ['sign', 'verify'])) as CryptoKeyPair
			const raw = new Uint8Array(await crypto.subtle.exportKey('raw', pair.publicKey))
			cose = new Map<number | string, CborInput>([
				[1, 1],
				[3, -8],
				[-1, 6],
				[-2, raw],
			])
		} else {
			pair = (await crypto.subtle.generateKey({ name: 'RSASSA-PKCS1-v1_5', modulusLength: options.rsaBits ?? 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: 'SHA-256' }, true, ['sign', 'verify'])) as CryptoKeyPair
			const jwk = await crypto.subtle.exportKey('jwk', pair.publicKey)
			cose = new Map<number | string, CborInput>([
				[1, 3],
				[3, -257],
				[-1, Buffer.from(jwk.n!, 'base64url')],
				[-2, Buffer.from(jwk.e!, 'base64url')],
			])
		}
		const pkcs8 = new Uint8Array(await crypto.subtle.exportKey('pkcs8', pair.privateKey))
		return new SoftwareAuthenticator(algorithm, credentialId, encodeCbor(cose), pair.privateKey, pkcs8)
	}

	async clientData(type: string, options: CeremonyOptions): Promise<Uint8Array> {
		const overrides = options.clientData ?? {}
		if (overrides.raw) return overrides.raw
		const data: Record<string, unknown> = {
			type: overrides.type ?? type,
			challenge: overrides.challenge ?? options.challenge,
			origin: overrides.origin ?? options.origin,
			crossOrigin: 'crossOrigin' in overrides ? overrides.crossOrigin : false,
			...('topOrigin' in overrides ? { topOrigin: overrides.topOrigin } : {}),
			...overrides.extra,
		}
		return new TextEncoder().encode(JSON.stringify(data))
	}

	private async authData(options: CeremonyOptions, attested: Uint8Array | undefined, defaultFlags: number): Promise<Uint8Array> {
		let flags = options.flags ?? defaultFlags
		if (options.extensions) flags |= FLAG_ED
		const count = options.signCount ?? 0
		const counter = Uint8Array.from([(count >>> 24) & 0xff, (count >> 16) & 0xff, (count >> 8) & 0xff, count & 0xff])
		const parts = [options.rpIdHash ?? (await sha256(new TextEncoder().encode(options.rpId))), Uint8Array.from([flags]), counter]
		if (attested) parts.push(attested)
		if (options.extensions) parts.push(encodeCbor(options.extensions))
		const authData = concat(...parts)
		return options.mutateAuthData ? options.mutateAuthData(authData) : authData
	}

	async register(options: RegistrationOptions): Promise<{ id: string; rawId: string; type: 'public-key'; authenticatorAttachment: string; clientExtensionResults: Record<string, unknown>; response: { clientDataJSON: string; attestationObject: string; transports: string[]; publicKeyAlgorithm: number } }> {
		const credentialId = options.credentialIdInAuthData ?? this.credentialId
		const attested = concat(options.aaguid ?? new Uint8Array(16), Uint8Array.from([credentialId.length >> 8, credentialId.length & 0xff]), credentialId, options.coseKey ?? this.cosePublicKey)
		const authData = await this.authData(options, attested, FLAG_UP | FLAG_UV | FLAG_BE | FLAG_BS | FLAG_AT)
		const attestationObject =
			options.attestationObject ??
			encodeCbor(
				new Map<number | string, CborInput>([
					['fmt', options.fmt ?? 'none'],
					['attStmt', options.attStmt ?? new Map()],
					['authData', authData],
				]),
			)
		const clientData = await this.clientData('webauthn.create', options)
		return {
			id: this.id,
			rawId: this.id,
			type: 'public-key',
			authenticatorAttachment: 'platform',
			clientExtensionResults: { credProps: { rk: true } },
			response: { clientDataJSON: b64url(clientData), attestationObject: b64url(attestationObject), transports: options.transports ?? ['internal', 'hybrid'], publicKeyAlgorithm: this.algorithm },
		}
	}

	/** Signs `data` as this credential's authenticator would. */
	async sign(data: Uint8Array): Promise<Uint8Array> {
		if (this.algorithm === -7) {
			const key = createPrivateKey({ key: Buffer.from(this.privateKeyPkcs8), format: 'der', type: 'pkcs8' })
			return new Uint8Array(nodeSign('sha256', data, { key, dsaEncoding: 'der' }))
		}
		if (this.algorithm === -8) return new Uint8Array(await crypto.subtle.sign({ name: 'Ed25519' }, this.privateKey, new Uint8Array(data)))
		return new Uint8Array(await crypto.subtle.sign({ name: 'RSASSA-PKCS1-v1_5' }, this.privateKey, new Uint8Array(data)))
	}

	async assert(options: AssertionOptions): Promise<{ id: string; rawId: string; type: 'public-key'; authenticatorAttachment: string; clientExtensionResults: Record<string, unknown>; response: { clientDataJSON: string; authenticatorData: string; signature: string; userHandle?: string | null } }> {
		const authData = await this.authData(options, undefined, FLAG_UP | FLAG_UV | FLAG_BE | FLAG_BS)
		const clientData = await this.clientData('webauthn.get', options)
		let signature = await this.sign(concat(authData, await sha256(clientData)))
		if (options.mutateSignature) signature = options.mutateSignature(signature)
		return {
			id: this.id,
			rawId: this.id,
			type: 'public-key',
			authenticatorAttachment: 'platform',
			clientExtensionResults: {},
			response: {
				clientDataJSON: b64url(clientData),
				authenticatorData: b64url(authData),
				signature: b64url(signature),
				...(options.userHandle === undefined ? {} : { userHandle: options.userHandle }),
			},
		}
	}
}
