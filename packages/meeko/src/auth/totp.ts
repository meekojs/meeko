// TOTP (RFC 6238) over HOTP (RFC 4226), with Web Crypto's HMAC: the codes of authenticator apps.

import { decodeBase32, encodeBase32 } from './primitives/base32'
import { constantTimeEqual, randomBytes, utf8 } from './primitives/secure-bytes'

/**
 * Función HMAC de TOTP, con los nombres del parámetro `algorithm` de `otpauth://`. `SHA1` es la
 * de RFC 6238 y la única que todas las aplicaciones de autenticación entienden.
 *
 * @since 1.15.0
 * @example
 * ```ts
 * import type { TotpAlgorithm } from "@meekojs/meeko/auth";
 *
 * const algorithm: TotpAlgorithm = "SHA1";
 * ```
 */
export type TotpAlgorithm = 'SHA1' | 'SHA256' | 'SHA512'

/**
 * Parámetros de TOTP comunes a generar y verificar. Los valores por defecto (`SHA1`, 6 dígitos,
 * 30 segundos) son los que entienden todas las aplicaciones de autenticación.
 *
 * @since 1.15.0
 * @example
 * ```ts
 * import type { TotpOptions } from "@meekojs/meeko/auth";
 *
 * const options: TotpOptions = { algorithm: "SHA1", digits: 6, period: 30 };
 * ```
 */
export interface TotpOptions {
	/** Función HMAC; `SHA1` por defecto. */
	readonly algorithm?: TotpAlgorithm | undefined
	/** Dígitos del código: 6 (por defecto), 7 u 8. */
	readonly digits?: 6 | 7 | 8 | undefined
	/** Duración de cada paso en segundos; 30 por defecto, entre 15 y 300. */
	readonly period?: number | undefined
}

/**
 * Opciones de {@link generateTotp}.
 *
 * @since 1.15.0
 * @example
 * ```ts
 * import type { TotpGenerateOptions } from "@meekojs/meeko/auth";
 *
 * const options: TotpGenerateOptions = { now: Date.UTC(2026, 0, 1) };
 * ```
 */
export interface TotpGenerateOptions extends TotpOptions {
	/** Instante en milisegundos desde la época; `Date.now()` por defecto. */
	readonly now?: number | undefined
}

/**
 * Opciones de {@link verifyTotp}.
 *
 * @since 1.15.0
 * @example
 * ```ts
 * import type { TotpVerifyOptions } from "@meekojs/meeko/auth";
 *
 * const options: TotpVerifyOptions = { window: 1, lastUsedStep: 58_833_333 };
 * ```
 */
export interface TotpVerifyOptions extends TotpGenerateOptions {
	/**
	 * Pasos aceptados antes y después del actual, para tolerar la deriva del reloj del teléfono: 1
	 * por defecto (±30 s), entre 0 y 10.
	 */
	readonly window?: number | undefined
	/**
	 * El `step` del último código aceptado de esta cuenta. Un código de ese paso o de uno anterior se
	 * rechaza, de modo que el mismo código no sirve dos veces (protección contra la repetición).
	 */
	readonly lastUsedStep?: number | undefined
}

/**
 * Un código aceptado por {@link verifyTotp}.
 *
 * @since 1.15.0
 * @example
 * ```ts
 * import type { TotpMatch } from "@meekojs/meeko/auth";
 *
 * function describe(match: TotpMatch): string {
 *   return `paso ${match.step}, deriva ${match.drift}`;
 * }
 * ```
 */
export interface TotpMatch {
	/** Paso de tiempo del código. Guárdelo como `lastUsedStep` de la cuenta antes de dar acceso. */
	readonly step: number
	/** Diferencia con el paso actual: `-1` si el código era del paso anterior, `0` del actual, `1` del siguiente. */
	readonly drift: number
}

/**
 * Datos de {@link totpUri}.
 *
 * @since 1.15.0
 * @example
 * ```ts
 * import type { TotpUriOptions } from "@meekojs/meeko/auth";
 *
 * const options: TotpUriOptions = { secret: "JBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXP", issuer: "Example", account: "ada@example.com" };
 * ```
 */
export interface TotpUriOptions extends TotpOptions {
	/** Secreto en base32, como el de {@link generateTotpSecret}. */
	readonly secret: string
	/** Nombre del servicio que verá el usuario en la aplicación, sin `:`; de 1 a 100 caracteres. */
	readonly issuer: string
	/** Cuenta del usuario, como su correo, sin `:`; de 1 a 200 caracteres. */
	readonly account: string
}

const hashNames: Readonly<Record<TotpAlgorithm, string>> = { SHA1: 'SHA-1', SHA256: 'SHA-256', SHA512: 'SHA-512' }
const secretBytes = 20
/** RFC 4226 R6: the shared secret is at least 128 bits. */
const minSecretBytes = 16
const maxSecretBytes = 128
const maxCodeLength = 32
const controlCharacters = /[\u0000-\u001f\u007f-\u009f]/

interface Parameters {
	readonly algorithm: TotpAlgorithm
	readonly digits: 6 | 7 | 8
	readonly period: number
}

function parameters(options: TotpOptions | undefined): Parameters {
	const algorithm = options?.algorithm ?? 'SHA1'
	if (!Object.hasOwn(hashNames, algorithm)) throw new TypeError('TOTP algorithm must be SHA1, SHA256 or SHA512')
	const digits = options?.digits ?? 6
	if (digits !== 6 && digits !== 7 && digits !== 8) throw new RangeError('TOTP digits must be 6, 7 or 8')
	const period = options?.period ?? 30
	if (!Number.isSafeInteger(period) || period < 15 || period > 300) throw new RangeError('TOTP period must be an integer from 15 to 300 seconds')
	return { algorithm, digits, period }
}

function secretOf(secret: string | Uint8Array): Uint8Array<ArrayBuffer> {
	const bytes = typeof secret === 'string' ? (secret.length <= maxSecretBytes * 2 ? decodeBase32(secret) : undefined) : secret instanceof Uint8Array ? new Uint8Array(secret) : undefined
	// The message never includes the secret.
	if (!bytes) throw new TypeError('TOTP secret must be RFC 4648 base32 text or a Uint8Array')
	if (bytes.length < minSecretBytes || bytes.length > maxSecretBytes) throw new RangeError(`TOTP secret must have ${minSecretBytes} to ${maxSecretBytes} bytes`)
	return bytes
}

function instant(now: number | undefined): number {
	const value = now ?? Date.now()
	if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) throw new RangeError('TOTP now must be a nonnegative number of milliseconds')
	return value
}

async function hmacKey(secret: Uint8Array<ArrayBuffer>, algorithm: TotpAlgorithm): Promise<CryptoKey> {
	return crypto.subtle.importKey('raw', secret, { name: 'HMAC', hash: hashNames[algorithm] }, false, ['sign'])
}

/** RFC 4226 §5.3: HOTP of `counter`, dynamically truncated to `digits` decimal digits. */
async function hotp(key: CryptoKey, counter: number, digits: number): Promise<string> {
	const message = new Uint8Array(8)
	const view = new DataView(message.buffer)
	// The counter is an 8-byte big-endian integer; a safe integer fits in its two halves.
	view.setUint32(0, Math.floor(counter / 2 ** 32))
	view.setUint32(4, counter % 2 ** 32)
	const mac = new Uint8Array(await crypto.subtle.sign('HMAC', key, message))
	const offset = mac[mac.length - 1]! & 0x0f
	const binary = ((mac[offset]! & 0x7f) << 24) | (mac[offset + 1]! << 16) | (mac[offset + 2]! << 8) | mac[offset + 3]!
	return String(binary % 10 ** digits).padStart(digits, '0')
}

/**
 * Genera un secreto TOTP nuevo: 20 bytes aleatorios (160 bits, lo que recomienda RFC 4226) en
 * base32 de RFC 4648 sin relleno, 32 caracteres. Guárdelo cifrado o, como mínimo, fuera del
 * alcance de quien lee la base de datos: quien lo tenga genera códigos válidos.
 *
 * @since 1.15.0
 * @example
 * ```ts
 * import { generateTotpSecret } from "@meekojs/meeko/auth";
 *
 * const secret = generateTotpSecret(); // "JBSWY3DPEHPK3PXP…", 32 caracteres
 * ```
 * @see https://github.com/meekojs/meeko/blob/main/docs/framework-auth-accounts.md#totp
 */
export function generateTotpSecret(): string {
	return encodeBase32(randomBytes(secretBytes))
}

/**
 * Construye el URI `otpauth://totp/…` que las aplicaciones de autenticación leen de un código QR.
 * La etiqueta es `emisor:cuenta` y el emisor se repite en `issuer`, ambos codificados con
 * `encodeURIComponent` (los espacios como `%20`). `algorithm`, `digits` y `period` sólo aparecen
 * si no son los valores por defecto, porque algunas aplicaciones los ignoran. El URI lleva el
 * secreto: muéstrelo sólo al usuario y no lo guarde ni lo escriba en registros.
 *
 * @throws {TypeError} Si el secreto no es base32, o el emisor o la cuenta están vacíos, son
 * demasiado largos o contienen `:` o caracteres de control.
 * @since 1.15.0
 * @example
 * ```ts
 * import { generateTotpSecret, totpUri } from "@meekojs/meeko/auth";
 *
 * const uri = totpUri({ secret: generateTotpSecret(), issuer: "Example", account: "ada@example.com" });
 * // otpauth://totp/Example:ada%40example.com?secret=…&issuer=Example
 * ```
 * @see https://github.com/meekojs/meeko/blob/main/docs/framework-auth-accounts.md#totp
 */
export function totpUri(options: TotpUriOptions): string {
	const { algorithm, digits, period } = parameters(options)
	const secret = encodeBase32(secretOf(options.secret))
	const text = (value: unknown, label: string, max: number): string => {
		if (typeof value !== 'string' || value.trim().length === 0 || value.length > max || value.includes(':') || controlCharacters.test(value)) throw new TypeError(`TOTP ${label} must be 1 to ${max} characters without ":" or control characters`)
		return value.trim()
	}
	const issuer = text(options.issuer, 'issuer', 100)
	const account = text(options.account, 'account', 200)
	let uri = `otpauth://totp/${encodeURIComponent(issuer)}:${encodeURIComponent(account)}?secret=${secret}&issuer=${encodeURIComponent(issuer)}`
	if (algorithm !== 'SHA1') uri += `&algorithm=${algorithm}`
	if (digits !== 6) uri += `&digits=${digits}`
	if (period !== 30) uri += `&period=${period}`
	return uri
}

/**
 * Calcula el código TOTP de `secret` en un instante, como lo haría la aplicación del usuario. Sirve
 * para pruebas y herramientas; para comprobar un código use {@link verifyTotp}.
 *
 * @param secret Secreto en base32 o sus bytes.
 * @throws {TypeError} Si el secreto no es válido.
 * @throws {RangeError} Si el secreto tiene menos de 16 bytes o más de 128, o los parámetros no son válidos.
 * @since 1.15.0
 * @example
 * ```ts
 * import { generateTotp } from "@meekojs/meeko/auth";
 *
 * const code = await generateTotp("JBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXP");
 * ```
 */
export async function generateTotp(secret: string | Uint8Array, options: TotpGenerateOptions = {}): Promise<string> {
	const { algorithm, digits, period } = parameters(options)
	const step = Math.floor(instant(options.now) / 1000 / period)
	return hotp(await hmacKey(secretOf(secret), algorithm), step, digits)
}

/**
 * Comprueba un código TOTP. Acepta los pasos de `±window` alrededor del actual, compara en tiempo
 * constante con todos ellos y devuelve el paso del código, o `undefined` si no vale. Con
 * `lastUsedStep`, un código de ese paso o de uno anterior no vale: guarde el `step` devuelto como
 * `lastUsedStep` de la cuenta, con una escritura condicional (véase la guía), antes de dar acceso,
 * para que el mismo código no pueda usarse dos veces.
 *
 * El código admite espacios (`123 456`); con otra longitud o caracteres que no sean dígitos
 * devuelve `undefined`. Limite los intentos con `LoginGuard`: un código de 6 dígitos se adivina en
 * un millón de intentos.
 *
 * @param code Código que escribió el usuario.
 * @param secret Secreto de la cuenta, en base32 o sus bytes.
 * @throws {TypeError} Si el secreto no es válido: un fallo de configuración, no un código incorrecto.
 * @throws {RangeError} Si el secreto tiene menos de 16 bytes o más de 128, o las opciones no son válidas.
 * @since 1.15.0
 * @example
 * ```ts
 * import { verifyTotp } from "@meekojs/meeko/auth";
 *
 * declare const account: { totpSecret: string; totpLastStep: number | null };
 * const match = await verifyTotp("123456", account.totpSecret, { lastUsedStep: account.totpLastStep ?? undefined });
 * if (!match) throw new Error("código no válido");
 * // UPDATE users SET totp_last_step = match.step WHERE id = … AND (totp_last_step IS NULL OR totp_last_step < match.step)
 * ```
 * @see https://github.com/meekojs/meeko/blob/main/docs/framework-auth-accounts.md#totp
 */
export async function verifyTotp(code: string, secret: string | Uint8Array, options: TotpVerifyOptions = {}): Promise<TotpMatch | undefined> {
	const { algorithm, digits, period } = parameters(options)
	const window = options.window ?? 1
	if (!Number.isSafeInteger(window) || window < 0 || window > 10) throw new RangeError('TOTP window must be an integer from 0 to 10')
	const lastUsedStep = options.lastUsedStep
	if (lastUsedStep !== undefined && (!Number.isSafeInteger(lastUsedStep) || lastUsedStep < 0)) throw new RangeError('TOTP lastUsedStep must be a nonnegative integer')
	const key = await hmacKey(secretOf(secret), algorithm)
	const current = Math.floor(instant(options.now) / 1000 / period)
	if (typeof code !== 'string' || code.length > maxCodeLength) return undefined
	const given = code.replace(/\s/g, '')
	if (given.length !== digits || !/^\d+$/.test(given)) return undefined
	const givenBytes = utf8(given)
	let match: TotpMatch | undefined
	// Every step of the window is computed and compared, whichever matches, so the time does not
	// tell which step (or whether a replayed one) matched.
	// `0 - window`, not `-window`: with a window of 0 the drift is 0, never -0.
	for (let drift = 0 - window; drift <= window; drift++) {
		const step = current + drift
		if (step < 0) continue
		const equal = constantTimeEqual(utf8(await hotp(key, step, digits)), givenBytes)
		const fresh = lastUsedStep === undefined || step > lastUsedStep
		if (equal && fresh && match === undefined) match = { step, drift }
	}
	return match
}
