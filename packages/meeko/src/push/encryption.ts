import { concatBytes, randomBytes, utf8 } from '../auth/webauthn/bytes'

/** Bytes of an uncompressed P-256 point, the format of `p256dh` and of the server keys. */
export const publicKeyBytes = 65
/** Bytes of the authentication secret of a subscription. */
export const authSecretBytes = 16
/** Every push service accepts a body of this size; none has to accept a bigger one (RFC 8030, 7.2). */
const recordSize = 4096
const saltBytes = 16
const tagBytes = 16
/** Salt, record size, length of the key id and the server's public key as the key id. */
const headerBytes = saltBytes + 4 + 1 + publicKeyBytes
/** Longest message that fits in one record: the body less its header, the delimiter and the tag. */
export const maxPayloadBytes = recordSize - headerBytes - 1 - tagBytes

const p256 = { name: 'ECDH', namedCurve: 'P-256' } as const

/** What makes each message unique. Only the test vectors of the RFCs fix it. */
export interface PushMessageSecrets {
	readonly salt: Uint8Array<ArrayBuffer>
	readonly serverKeys: CryptoKeyPair
}

async function freshSecrets(): Promise<PushMessageSecrets> {
	return { salt: randomBytes(saltBytes), serverKeys: (await crypto.subtle.generateKey(p256, false, ['deriveBits'])) as CryptoKeyPair }
}

async function hkdf(secret: Uint8Array<ArrayBuffer>, salt: Uint8Array<ArrayBuffer>, info: Uint8Array<ArrayBuffer>, length: number): Promise<Uint8Array<ArrayBuffer>> {
	const key = await crypto.subtle.importKey('raw', secret, 'HKDF', false, ['deriveBits'])
	return new Uint8Array(await crypto.subtle.deriveBits({ name: 'HKDF', hash: 'SHA-256', salt, info }, key, length * 8))
}

/** The browser's public key; rejects bytes that are not a point of the curve. */
export async function importSubscriptionKey(p256dh: Uint8Array<ArrayBuffer>): Promise<CryptoKey> {
	try {
		return await crypto.subtle.importKey('raw', p256dh, p256, true, [])
	} catch (cause) {
		throw new TypeError('Web Push: la clave pública de la suscripción no es un punto de P-256', { cause })
	}
}

/** One `aes128gcm` record (RFC 8188) that holds the whole `plaintext`, with its header. */
export async function encryptAes128Gcm(plaintext: Uint8Array, inputKey: Uint8Array<ArrayBuffer>, salt: Uint8Array<ArrayBuffer>, keyId: Uint8Array): Promise<Uint8Array<ArrayBuffer>> {
	const [contentKey, nonce] = await Promise.all([hkdf(inputKey, salt, utf8('Content-Encoding: aes128gcm\0'), 16), hkdf(inputKey, salt, utf8('Content-Encoding: nonce\0'), 12)])
	const key = await crypto.subtle.importKey('raw', contentKey, 'AES-GCM', false, ['encrypt'])
	// 0x02 delimits the padding of the last record: this one, the only record.
	const ciphertext = await crypto.subtle.encrypt({ name: 'AES-GCM', iv: nonce }, key, concatBytes(plaintext, Uint8Array.of(2)))
	const size = new Uint8Array(4)
	new DataView(size.buffer).setUint32(0, recordSize)
	return concatBytes(salt, size, Uint8Array.of(keyId.length), keyId, new Uint8Array(ciphertext))
}

/** The body of a push message for a subscription (RFC 8291): only its browser can read it. */
export async function encryptPushMessage(plaintext: Uint8Array, p256dh: Uint8Array<ArrayBuffer>, authSecret: Uint8Array<ArrayBuffer>, secrets?: PushMessageSecrets): Promise<Uint8Array<ArrayBuffer>> {
	const { salt, serverKeys } = secrets ?? (await freshSecrets())
	const userKey = await importSubscriptionKey(p256dh)
	const [shared, exported] = await Promise.all([crypto.subtle.deriveBits({ name: 'ECDH', public: userKey }, serverKeys.privateKey, 256), crypto.subtle.exportKey('raw', serverKeys.publicKey)])
	const serverKey = new Uint8Array(exported)
	const inputKey = await hkdf(new Uint8Array(shared), authSecret, concatBytes(utf8('WebPush: info\0'), p256dh, serverKey), 32)
	return encryptAes128Gcm(plaintext, inputKey, salt, serverKey)
}
