// Encryption at rest of a short secret, with AES-256-GCM and a key that lives outside the database.

import { encodeBase64Url } from '../../server/runtime/base64url'
import { concatBytes, decodeBase64Url, decodeUtf8 } from '../webauthn/bytes'
import { randomBytes, utf8 } from './secure-bytes'

const keyBytes = 32
/** The nonce size that AES-GCM is defined for; random, which is safe for far more writes than accounts make. */
const nonceBytes = 12
const maxSealedBytes = 1024
/** Says how a text was sealed, so that another key or algorithm can be told apart later. */
const version = 'v1.'

/** Seals and opens texts bound to a `context`, such as the id of their owner. */
export interface SecretBox {
	/** Encrypts `text`: only the same key and the same `context` open it. */
	seal(text: string, context: string): Promise<string>
	/** The sealed text, or `undefined` if it was altered or belongs to another key or context. */
	open(sealed: string, context: string): Promise<string | undefined>
}

/**
 * The box of a key of 32 bytes in base64 or base64url, or `undefined` if `key` is not one: a
 * passphrase is refused instead of stretched, because whoever has the table could guess it.
 */
export function secretBox(key: unknown): SecretBox | undefined {
	const bytes = typeof key === 'string' ? decodeBase64Url(key.trim().replaceAll('+', '-').replaceAll('/', '_').replace(/=$/, ''), keyBytes) : undefined
	if (bytes?.length !== keyBytes) return undefined
	let imported: Promise<CryptoKey> | undefined
	const cryptoKey = () => (imported ??= crypto.subtle.importKey('raw', bytes, 'AES-GCM', false, ['encrypt', 'decrypt']))
	return {
		async seal(text, context) {
			const iv = randomBytes(nonceBytes)
			const sealed = await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: utf8(context) }, await cryptoKey(), utf8(text))
			return version + encodeBase64Url(concatBytes(iv, new Uint8Array(sealed)))
		},
		async open(sealed, context) {
			const content = sealed.startsWith(version) ? decodeBase64Url(sealed.slice(version.length), maxSealedBytes) : undefined
			if (!content || content.length <= nonceBytes) return undefined
			try {
				const opened = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: content.slice(0, nonceBytes), additionalData: utf8(context) }, await cryptoKey(), content.slice(nonceBytes))
				return decodeUtf8(new Uint8Array(opened))
			} catch {
				return undefined
			}
		},
	}
}
