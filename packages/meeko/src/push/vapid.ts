import { decodeBase64Url, encodeBase64Url, utf8 } from '../auth/webauthn/bytes'
import { publicKeyBytes } from './encryption'

const privateKeyBytes = 32
const ecdsa = { name: 'ECDSA', namedCurve: 'P-256' } as const
/** RFC 8292 allows 24 hours; half of it leaves room for a server whose clock is wrong. */
const tokenSeconds = 12 * 60 * 60
/** A cached token is replaced when this is all it has left. */
const renewSeconds = 60 * 60

/** Server keys in base64url: the public key as an uncompressed point and the private scalar. */
export interface VapidKeys {
	readonly publicKey: string
	readonly privateKey: string
}

/** A value of `sub`: how the push service reaches whoever sends the messages. */
export function isVapidSubject(value: string): boolean {
	return /^mailto:[^\s@]+@[^\s@]+$/.test(value) || (/^https:\/\//.test(value) && URL.canParse(value))
}

/** The raw public key, or `undefined` when it is not an uncompressed P-256 point. */
export function decodePublicKey(value: unknown): Uint8Array<ArrayBuffer> | undefined {
	const bytes = decodeBase64Url(value, publicKeyBytes)
	return bytes?.length === publicKeyBytes && bytes[0] === 4 ? bytes : undefined
}

/** Whether a private key has the size of a P-256 scalar. */
export function isPrivateKey(value: unknown): boolean {
	return decodeBase64Url(value, privateKeyBytes)?.length === privateKeyBytes
}

export async function generateVapidKeys(): Promise<VapidKeys> {
	const keys = (await crypto.subtle.generateKey(ecdsa, true, ['sign', 'verify'])) as CryptoKeyPair
	const [point, jwk] = await Promise.all([crypto.subtle.exportKey('raw', keys.publicKey), crypto.subtle.exportKey('jwk', keys.privateKey)])
	return { publicKey: encodeBase64Url(new Uint8Array(point)), privateKey: jwk.d! }
}

async function signToken(keys: VapidKeys, audience: string, subject: string, expires: number): Promise<string> {
	const point = decodePublicKey(keys.publicKey)!
	const jwk: JsonWebKey = { kty: 'EC', crv: 'P-256', d: keys.privateKey, x: encodeBase64Url(point.slice(1, 33)), y: encodeBase64Url(point.slice(33)) }
	const key = await crypto.subtle.importKey('jwk', jwk, ecdsa, false, ['sign'])
	const part = (value: object): string => encodeBase64Url(utf8(JSON.stringify(value)))
	const unsigned = `${part({ typ: 'JWT', alg: 'ES256' })}.${part({ aud: audience, exp: expires, sub: subject })}`
	const signature = await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, key, utf8(unsigned))
	return `${unsigned}.${encodeBase64Url(new Uint8Array(signature))}`
}

/** Headers already signed, by configuration and push service: one signature serves thousands of messages. */
const signed = new WeakMap<object, Map<string, { readonly expires: number; readonly header: string }>>()

/** `Authorization` of a message for the push service at `audience` (RFC 8292). */
export async function vapidAuthorization(config: VapidKeys & { readonly subject: string }, audience: string): Promise<string> {
	let headers = signed.get(config)
	if (!headers) signed.set(config, (headers = new Map()))
	const now = Math.floor(Date.now() / 1000)
	const cached = headers.get(audience)
	if (cached && cached.expires - now > renewSeconds) return cached.header
	const expires = now + tokenSeconds
	const header = `vapid t=${await signToken(config, audience, config.subject, expires)}, k=${config.publicKey}`
	headers.set(audience, { expires, header })
	return header
}
