// Recovery codes: the second factor of a user who lost their authenticator. Each code is random
// Crockford base32 (no I, L, O or U), shown once; only a SHA-256 digest of each one is stored.

import { encodeBase64Url } from '../server/runtime/base64url'
import { constantTimeEqual, randomBytes, sha256, utf8 } from './primitives/secure-bytes'

/** Crockford's base32 in lowercase: 32 symbols, 5 bits each, without the ambiguous i, l, o and u. */
const alphabet = '0123456789abcdefghjkmnpqrstvwxyz'
const groupLength = 4
const domain = 'meeko:recovery-code:v1:'
const maxInputLength = 64
const maxDigests = 100
const normalizedPattern = /^[0-9a-hjkmnp-tv-z]{12,32}$/

/**
 * Opciones de {@link generateRecoveryCodes}.
 *
 * @since 1.15.0
 * @example
 * ```ts
 * import type { RecoveryCodeOptions } from "@meekojs/meeko/auth";
 *
 * const options: RecoveryCodeOptions = { count: 8, groups: 4 };
 * ```
 */
export interface RecoveryCodeOptions {
	/** Cuántos códigos generar: 10 por defecto, entre 1 y 50. */
	readonly count?: number | undefined
	/**
	 * Grupos de 4 caracteres de cada código, 20 bits por grupo: 4 por defecto (80 bits,
	 * `xxxx-xxxx-xxxx-xxxx`), entre 3 (60 bits) y 8.
	 */
	readonly groups?: number | undefined
}

/**
 * Códigos de recuperación recién generados: `codes` se muestra una sola vez al usuario y `digests`
 * se guarda, en el mismo orden.
 *
 * @since 1.15.0
 * @example
 * ```ts
 * import type { RecoveryCodeSet } from "@meekojs/meeko/auth";
 *
 * function store(set: RecoveryCodeSet): string[] {
 *   return [...set.digests];
 * }
 * ```
 */
export interface RecoveryCodeSet {
	/** Los códigos en claro, como `7k2m-q9xd-4hpt-z1ca`. No los guarde. */
	readonly codes: readonly string[]
	/** El SHA-256 de cada código normalizado, en base64url: lo que se guarda. */
	readonly digests: readonly string[]
}

/** The canonical form of a typed code, or `undefined`: lowercase, without spaces or dashes, and o→0, i/l→1. */
function normalize(code: unknown): string | undefined {
	if (typeof code !== 'string' || code.length > maxInputLength) return undefined
	const text = code.toLowerCase().replace(/[\s-]/g, '').replace(/o/g, '0').replace(/[il]/g, '1')
	return normalizedPattern.test(text) ? text : undefined
}

async function digestOf(normalized: string): Promise<string> {
	return encodeBase64Url(await sha256(`${domain}${normalized}`))
}

/**
 * Genera códigos de recuperación aleatorios en grupos legibles (`7k2m-q9xd-4hpt-z1ca`), con el
 * alfabeto base32 de Crockford, que no tiene `i`, `l`, `o` ni `u`. Devuelve los códigos, que se
 * muestran una vez, y sus resúmenes SHA-256, que se guardan. Un resumen rápido basta aquí, a
 * diferencia de las contraseñas: cada código tiene 80 bits aleatorios por defecto, así que probar
 * resúmenes por fuerza bruta es inviable aunque se filtre la tabla.
 *
 * @throws {RangeError} Si `count` o `groups` no son válidos.
 * @since 1.15.0
 * @example
 * ```ts
 * import { generateRecoveryCodes } from "@meekojs/meeko/auth";
 *
 * const { codes, digests } = await generateRecoveryCodes();
 * // codes: se muestran una vez; digests: se guardan con la cuenta.
 * ```
 * @see https://github.com/meekojs/meeko/blob/main/docs/framework-auth-accounts.md#códigos-de-recuperación
 */
export async function generateRecoveryCodes(options: RecoveryCodeOptions = {}): Promise<RecoveryCodeSet> {
	const count = options.count ?? 10
	if (!Number.isSafeInteger(count) || count < 1 || count > 50) throw new RangeError('Recovery code count must be an integer from 1 to 50')
	const groups = options.groups ?? 4
	if (!Number.isSafeInteger(groups) || groups < 3 || groups > 8) throw new RangeError('Recovery code groups must be an integer from 3 to 8')
	const codes: string[] = []
	const seen = new Set<string>()
	while (codes.length < count) {
		// 256 is a multiple of 32, so the low five bits of a random byte are uniform.
		const symbols = [...randomBytes(groups * groupLength)].map((byte) => alphabet[byte & 31]!).join('')
		if (seen.has(symbols)) continue
		seen.add(symbols)
		codes.push(symbols.match(/.{4}/g)!.join('-'))
	}
	const digests = await Promise.all(codes.map((code) => digestOf(normalize(code)!)))
	return { codes, digests }
}

/**
 * Comprueba un código de recuperación contra los resúmenes guardados de la cuenta y devuelve el
 * índice del que coincide, para borrarlo, o `undefined`. Normaliza lo que escribió el usuario
 * (mayúsculas, espacios y guiones; `o` como `0` e `i` o `l` como `1`) y compara en tiempo
 * constante con todos los resúmenes, sin detenerse en el primero. Borre el resumen con una
 * escritura condicional antes de dar acceso, para que dos peticiones simultáneas no gasten el
 * mismo código dos veces (véase la guía).
 *
 * @param code Código que escribió el usuario.
 * @param digests Resúmenes guardados, como los de {@link generateRecoveryCodes}; como mucho 100.
 * @throws {RangeError} Si hay más de 100 resúmenes.
 * @since 1.15.0
 * @example
 * ```ts
 * import { verifyRecoveryCode } from "@meekojs/meeko/auth";
 *
 * declare const account: { recoveryCodes: string[] };
 * const index = await verifyRecoveryCode("7K2M Q9XD 4HPT Z1CA", account.recoveryCodes);
 * if (index === undefined) throw new Error("código no válido");
 * const remaining = account.recoveryCodes.filter((_, position) => position !== index);
 * ```
 * @see https://github.com/meekojs/meeko/blob/main/docs/framework-auth-accounts.md#códigos-de-recuperación
 */
export async function verifyRecoveryCode(code: string, digests: readonly string[]): Promise<number | undefined> {
	if (!Array.isArray(digests) || digests.length > maxDigests) throw new RangeError(`Recovery code digests must be an array of at most ${maxDigests} strings`)
	const normalized = normalize(code)
	if (normalized === undefined) return undefined
	const given = utf8(await digestOf(normalized))
	let match: number | undefined
	for (let index = 0; index < digests.length; index++) {
		const stored = digests[index]
		const equal = typeof stored === 'string' && constantTimeEqual(utf8(stored), given)
		if (equal && match === undefined) match = index
	}
	return match
}
