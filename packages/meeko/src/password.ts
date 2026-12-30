import { randomBytes, randomInt, scrypt, timingSafeEqual } from 'node:crypto'

// `@meekojs/meeko/password` needs `node:crypto`: Web Crypto has no memory-hard password hash, so
// this entry is separate from the portable `./server`. Node, Bun and Deno provide `node:crypto`.

/** Default cost: scrypt with N = 2^17, r = 8, p = 1 (128 MiB per hash), a 16-byte salt and a 32-byte key. */
const defaults = { cost: 2 ** 17, blockSize: 8, parallelization: 1, saltBytes: 16, keyBytes: 32 } as const

/** Limits of a stored hash, so a mistyped configuration cannot exhaust memory. */
const limits = { minCost: 2 ** 10, maxCost: 2 ** 20, maxBlockSize: 32, maxParallelization: 16, maxMemory: 2 ** 30, minSaltBytes: 8, minKeyBytes: 16, maxKeyBytes: 128 } as const

/** Passwords are measured in UTF-8 bytes; longer ones are refused before any work. */
const maxPasswordBytes = 4096

/** Derivations allowed at the same time: each one holds 128 MiB with the default cost. */
const maxConcurrentHashes = 2

interface ParsedHash {
	readonly cost: number
	readonly blockSize: number
	readonly parallelization: number
	readonly salt: Buffer
	readonly key: Buffer
	/** Salt or key show standard base64, which `hashPassword` does not write. */
	readonly standardBase64: boolean
}

const format = /^scrypt\$(\d{1,8})\$(\d{1,3})\$(\d{1,3})\$([A-Za-z0-9+/_-]+={0,2})\$([A-Za-z0-9+/_-]+={0,2})$/

/** Characters that only standard base64 writes: one of them in the salt or the key tells the alphabet of both. */
const standardBase64Only = /[+/=]/

/** Only canonical encodings are accepted: base64url without padding, or standard base64, with all its padding or none. */
function decode(value: string, standard: boolean): Buffer | undefined {
	// Node reads both alphabets with either name; encoding the bytes again rejects whatever was not canonical.
	const bytes = Buffer.from(value, 'base64')
	if (!standard) return bytes.toString('base64url') === value ? bytes : undefined
	const padded = bytes.toString('base64')
	return value === padded || value === padded.replace(/=+$/, '') ? bytes : undefined
}

function parse(hash: unknown): ParsedHash | undefined {
	if (typeof hash !== 'string') return undefined
	const match = format.exec(hash)
	if (!match) return undefined
	const cost = Number(match[1])
	const blockSize = Number(match[2])
	const parallelization = Number(match[3])
	const standardBase64 = standardBase64Only.test(match[4]! + match[5]!)
	const salt = decode(match[4]!, standardBase64)
	const key = decode(match[5]!, standardBase64)
	if (!salt || !key) return undefined
	if (cost < limits.minCost || cost > limits.maxCost || (cost & (cost - 1)) !== 0) return undefined
	if (blockSize < 1 || blockSize > limits.maxBlockSize || parallelization < 1 || parallelization > limits.maxParallelization) return undefined
	if (128 * cost * blockSize > limits.maxMemory) return undefined
	if (salt.length < limits.minSaltBytes || key.length < limits.minKeyBytes || key.length > limits.maxKeyBytes) return undefined
	return { cost, blockSize, parallelization, salt, key, standardBase64 }
}

function passwordBytes(password: unknown): Buffer {
	if (typeof password !== 'string') throw new TypeError('The password must be a string')
	const bytes = Buffer.from(password, 'utf8')
	if (bytes.length === 0) throw new RangeError('The password is empty')
	if (bytes.length > maxPasswordBytes) throw new RangeError(`The password exceeds ${maxPasswordBytes} bytes`)
	return bytes
}

let running = 0
const waiting: Array<() => void> = []

/** Runs one derivation once fewer than `maxConcurrentHashes` are in flight. */
async function derive(password: Buffer, parameters: Pick<ParsedHash, 'cost' | 'blockSize' | 'parallelization' | 'salt'>, keyBytes: number): Promise<Buffer> {
	if (running >= maxConcurrentHashes) await new Promise<void>((resume) => waiting.push(resume))
	running++
	try {
		return await new Promise<Buffer>((resolveKey, reject) => {
			scrypt(
				password,
				parameters.salt,
				keyBytes,
				{
					N: parameters.cost,
					r: parameters.blockSize,
					p: parameters.parallelization,
					// Node requires 128 * N * r bytes for the working set, plus the block buffers.
					maxmem: 128 * parameters.cost * parameters.blockSize + 128 * parameters.blockSize * parameters.parallelization + 1024 * 1024,
				},
				(error, key) => (error ? reject(error) : resolveKey(key)),
			)
		})
	} finally {
		running--
		waiting.shift()?.()
	}
}

/**
 * Calcula el hash de una contraseña con scrypt (N = 2^17, r = 8, p = 1, sal aleatoria de 16 bytes y
 * clave de 32 bytes) en el formato autodescriptivo `scrypt$<N>$<r>$<p>$<sal>$<hash>`, con la sal y el
 * hash en base64url. El resultado se guarda tal cual, por ejemplo en `.env` o en una columna.
 * Requiere `node:crypto` (Node, Bun y Deno); no está disponible en Cloudflare Workers.
 *
 * Como mucho se calculan dos hashes a la vez en el proceso: cada uno reserva 128 MiB.
 *
 * @param password Contraseña en texto, de 1 a 4096 bytes en UTF-8.
 * @returns El hash.
 * @throws {TypeError} Si `password` no es una cadena.
 * @throws {RangeError} Si la contraseña está vacía o supera 4096 bytes.
 * @since 1.2.0
 * @example
 * ```ts
 * import { hashPassword } from "@meekojs/meeko/password";
 *
 * const passwordHash = await hashPassword(input.password);
 * await db.insert(users).values({ email: input.email, passwordHash });
 * ```
 * @see https://meekojs.com/docs/framework#autenticación
 */
export async function hashPassword(password: string): Promise<string> {
	const bytes = passwordBytes(password)
	const salt = randomBytes(defaults.saltBytes)
	const parameters = { cost: defaults.cost, blockSize: defaults.blockSize, parallelization: defaults.parallelization, salt }
	const key = await derive(bytes, parameters, defaults.keyBytes)
	return `scrypt$${defaults.cost}$${defaults.blockSize}$${defaults.parallelization}$${salt.toString('base64url')}$${key.toString('base64url')}`
}

/**
 * Comprueba una contraseña contra un hash `scrypt$<N>$<r>$<p>$<sal>$<hash>`, el de
 * {@link hashPassword} o uno escrito antes con esos mismos parámetros (como
 * `scrypt$131072$8$1$…` con una sal de 32 bytes y un hash de 64). La sal y el hash van en base64url
 * sin relleno o en base64 normal, con o sin él, como el de `toString("base64")` de `node:crypto`.
 * Recalcula el hash con los parámetros guardados y compara en tiempo constante. Una contraseña vacía
 * o de más de 4096 bytes devuelve `false` sin calcular nada.
 *
 * Para no revelar qué cuentas existen, cuando el usuario no existe compare igualmente contra un
 * hash fijo antes de responder. El tiempo depende del coste guardado: ese hash fijo debe tener el de
 * los demás, y si conviven varios (al migrar de otra aplicación), usa `LoginGuard`, de
 * `@meekojs/meeko/auth`, que hace durar cada fallo un mínimo.
 *
 * @param password Contraseña recibida.
 * @param hash Hash guardado.
 * @returns `true` si coincide.
 * @throws {TypeError} Si `hash` no tiene el formato o sus parámetros están fuera de los límites
 * (N potencia de dos entre 2^10 y 2^20, `r` hasta 32, `p` hasta 16): es un fallo de configuración,
 * no una contraseña incorrecta.
 * @since 1.2.0
 * @example
 * ```ts
 * import { verifyPassword } from "@meekojs/meeko/password";
 *
 * export default defineApiRoute({
 *   body: loginInput,
 *   response: okResult,
 *   handler: async ({ body, context }) => {
 *     const valid = await verifyPassword(body.password, process.env.ADMIN_PASSWORD_HASH ?? "");
 *     if (!valid || body.username !== process.env.ADMIN_USERNAME) throw new ApiError("INVALID_CREDENTIALS", 401);
 *     await context.session.create({ user: body.username, role: "owner" });
 *     return { ok: true as const };
 *   },
 * });
 * ```
 * @see https://meekojs.com/docs/framework#autenticación
 */
export async function verifyPassword(password: string, hash: string): Promise<boolean> {
	const parsed = parse(hash)
	if (!parsed) throw new TypeError("Invalid password hash: expected scrypt$<N>$<r>$<p>$<salt>$<hash> within Meeko's limits")
	let bytes: Buffer
	try {
		bytes = passwordBytes(password)
	} catch (error) {
		if (error instanceof RangeError) return false
		throw error
	}
	const key = await derive(bytes, parsed, parsed.key.length)
	return timingSafeEqual(key, parsed.key)
}

/**
 * Indica si un hash debe recalcularse con los parámetros actuales de {@link hashPassword}: su coste,
 * su sal o su clave son menores, está en base64 normal o no tiene un formato válido. Úselo tras un inicio de sesión
 * correcto para actualizar el hash guardado con la contraseña que acaba de comprobarse.
 *
 * @param hash Hash guardado.
 * @returns `true` si conviene guardar un hash nuevo.
 * @since 1.2.0
 * @example
 * ```ts
 * import { hashPassword, needsRehash, verifyPassword } from "@meekojs/meeko/password";
 *
 * if (await verifyPassword(input.password, user.passwordHash) && needsRehash(user.passwordHash)) {
 *   await db.update(users).set({ passwordHash: await hashPassword(input.password) }).where(eq(users.id, user.id));
 * }
 * ```
 * @see https://meekojs.com/docs/framework#autenticación
 */
export function needsRehash(hash: string): boolean {
	const parsed = parse(hash)
	if (!parsed || parsed.standardBase64) return true
	return parsed.cost < defaults.cost || parsed.blockSize < defaults.blockSize || parsed.parallelization < defaults.parallelization || parsed.salt.length < defaults.saltBytes || parsed.key.length < defaults.keyBytes
}

/** Letters and digits that nobody mistakes when reading or dictating them: without `0`, `O`, `o`, `1`, `l` or `I`. */
const readableAlphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789'

/** The characters that keep a temporary password out of reach of guessing (58 bits), and a length that still makes sense to copy. */
const temporaryPasswordLength = { min: 10, max: 128 } as const

/**
 * Opciones de {@link generateTemporaryPassword}.
 *
 * @since 2.2.0
 * @example
 * ```ts
 * import type { TemporaryPasswordOptions } from "@meekojs/meeko/password";
 *
 * // Como "k7QmxR-p9fWnT": más corta de dictar.
 * const options: TemporaryPasswordOptions = { groups: 2, groupLength: 6 };
 * ```
 */
export interface TemporaryPasswordOptions {
	/** Grupos separados por guiones; 4 por defecto. */
	readonly groups?: number
	/** Caracteres de cada grupo; 4 por defecto. */
	readonly groupLength?: number
}

/**
 * Genera una contraseña al azar y fácil de leer, como `k7Qm-xR2p-9fWn-Tb4H`, para entregársela a otra
 * persona al crear o recuperar su cuenta. No usa caracteres que se confundan (`0`, `O`, `1`, `l`, `I`).
 * Con los valores por defecto tiene 92 bits de azar. Guarda sólo su hash y pide cambiarla al entrar.
 *
 * @throws `RangeError` si una opción no es un entero positivo o la contraseña no tiene entre 10 y 128 caracteres sin contar los guiones.
 * @since 2.2.0
 * @example
 * ```ts
 * import { generateTemporaryPassword, hashPassword } from "@meekojs/meeko/password";
 *
 * const password = generateTemporaryPassword();
 * await db.insert(users).values({ email, passwordHash: await hashPassword(password), mustChangePassword: true });
 * ```
 * @see https://meekojs.com/docs/framework#autenticación
 */
export function generateTemporaryPassword(options: TemporaryPasswordOptions = {}): string {
	const { groups = 4, groupLength = 4 } = options
	const { min, max } = temporaryPasswordLength
	const length = groups * groupLength
	if (!Number.isInteger(groups) || !Number.isInteger(groupLength) || groups < 1 || length < min || length > max) throw new RangeError(`A temporary password needs whole groups with between ${min} and ${max} characters in total`)
	const group = () => Array.from({ length: groupLength }, () => readableAlphabet[randomInt(readableAlphabet.length)]).join('')
	return Array.from({ length: groups }, group).join('-')
}
