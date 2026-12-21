// Account store: one record per account, with the email normalized and unique, the password hash
// and the columns of the second factor. `create` is atomic in every store (of two sign-ups with the
// same email, one wins) and `update` can be conditional on `updatedAt`, which only ever grows. Both
// stores share the validation and the row checks below; only the row operations differ.

import type { JsonObject } from './primitives/json-data'

import { encodeBase64Url } from '../server/runtime/base64url'
import { isWellFormedText } from '../server/runtime/well-formed'
import { normalizeLoginIdentifier } from './login-guard'
import { parseJsonObject, serializeJsonObject } from './primitives/json-data'
import { randomBytes } from './primitives/secure-bytes'

/** RFC 5321 caps a path at 256 octets, so an address at 254 characters. */
const maxEmailLength = 254
/** A raw email longer than this is refused before normalizing it, as `LoginGuard` does. */
const maxRawEmailLength = maxEmailLength * 4
/** One `@` with something on each side and no whitespace: the store's sanity check, not a full validation. */
const emailPattern = /^[^\s@]+@[^\s@]+$/u
/** An id: the random default or one imported from an existing table (UUID, cuid…). */
const idPattern = /^[\w-][\w.:-]{0,127}$/
/** Random bytes of a default id: 128 bits, 22 base64url characters. */
const idBytes = 16
const maxExtraBytes = 4096
/** Password hashes and encrypted TOTP secrets are short; this only stops an absurd value. */
const maxSecretLength = 1024
/** The same cap as `verifyRecoveryCode`. */
const maxRecoveryDigests = 100
const recoveryDigestPattern = /^[\x21-\x7e]{1,128}$/
const corrupt = 'Corrupt account record'
/** Node's hook for `console.log` and `util.inspect`, without importing `node:util`. */
const inspectSymbol = Symbol.for('nodejs.util.inspect.custom')

/**
 * Campos propios del proyecto en una cuenta: un objeto JSON simple (textos, números finitos,
 * booleanos, `null`, arrays y objetos) de como mucho 4096 bytes serializado, como el nombre o el
 * rol. El store no los valida más allá de eso: el proyecto los valida con su esquema.
 *
 * @since 2.4.0
 * @example
 * ```ts
 * import type { AccountExtra } from "@meekojs/meeko/auth";
 *
 * const extra: AccountExtra = { name: "Ada Lovelace", role: "editor" };
 * ```
 */
export type AccountExtra = JsonObject

/**
 * Una cuenta tal como la guarda un {@link AccountStore}. Las fechas son milisegundos desde la época.
 *
 * Lleva secretos (`passwordHash`, `totpSecret` y `recoveryCodeDigests`): `JSON.stringify` y
 * `console.log` los omiten, porque el registro devuelve {@link publicAccount} al serializarse.
 * Para enviar la cuenta al navegador, use también {@link publicAccount}.
 *
 * @since 2.4.0
 * @example
 * ```ts
 * import type { AccountRecord } from "@meekojs/meeko/auth";
 *
 * function isActive(account: AccountRecord): boolean {
 *   return account.disabledAt === null && account.emailVerifiedAt !== null;
 * }
 * ```
 */
export interface AccountRecord<X extends AccountExtra = AccountExtra> {
	/** Identificador opaco y estable: 128 bits aleatorios en base64url, o el que se dio al crearla. */
	readonly id: string
	/** Correo normalizado con `normalizeLoginIdentifier` (NFKC, minúsculas y sin espacios en los extremos); único. */
	readonly email: string
	/** Hash de la contraseña (`hashPassword` de `@meekojs/meeko/password`), o `null` en una cuenta sin contraseña (sólo OAuth o passkeys). */
	readonly passwordHash: string | null
	/** Cuándo se verificó el correo, o `null`. */
	readonly emailVerifiedAt: number | null
	/** Cuándo se desactivó la cuenta, o `null` si está activa. */
	readonly disabledAt: number | null
	/** Alta. */
	readonly createdAt: number
	/** Último cambio. Sólo crece, aunque haya dos cambios en el mismo milisegundo: sirve para `expectedUpdatedAt`. */
	readonly updatedAt: number
	/** Campos propios del proyecto; `{}` si no hay. */
	readonly extra: X
	/** Secreto TOTP, guardado tal cual: quien lo escribe lo cifra antes. `null` sin segundo factor. */
	readonly totpSecret: string | null
	/** Cuándo se activó el TOTP, o `null` si no está activo (aunque haya un secreto pendiente de confirmar). */
	readonly totpEnabledAt: number | null
	/** Último paso TOTP aceptado, para rechazar la repetición de un código, o `null`. */
	readonly totpLastUsedStep: number | null
	/** Resúmenes de los códigos de recuperación pendientes (`generateRecoveryCodes`); vacío si no hay. */
	readonly recoveryCodeDigests: readonly string[]
}

/**
 * Una cuenta sin sus secretos: lo que devuelve {@link publicAccount} y lo que escriben
 * `JSON.stringify` y `console.log` de un {@link AccountRecord}.
 *
 * @since 2.4.0
 * @example
 * ```ts
 * import type { PublicAccount } from "@meekojs/meeko/auth";
 *
 * const label = (account: PublicAccount) => `${account.email}${account.totpEnabledAt ? " · 2FA" : ""}`;
 * ```
 */
export type PublicAccount<X extends AccountExtra = AccountExtra> = Omit<AccountRecord<X>, 'passwordHash' | 'totpSecret' | 'totpLastUsedStep' | 'recoveryCodeDigests'>

/**
 * Qué guardar al crear una cuenta con {@link AccountStore.create}.
 *
 * @since 2.4.0
 * @example
 * ```ts
 * import { hashPassword } from "@meekojs/meeko/password";
 * import type { AccountCreate } from "@meekojs/meeko/auth";
 *
 * const input: AccountCreate = { email: "Ada@Example.com", passwordHash: await hashPassword("correct horse battery staple"), extra: { name: "Ada" } };
 * ```
 */
export interface AccountCreate<X extends AccountExtra = AccountExtra> {
	/** Correo, sin normalizar: el store lo normaliza. Como mucho 254 caracteres ya normalizado. */
	readonly email: string
	/** Hash de la contraseña, nunca la contraseña; `null` u omitido en una cuenta sin contraseña. */
	readonly passwordHash?: string | null | undefined
	/** Cuándo se verificó el correo, si ya lo está (por ejemplo, al llegar por OAuth). */
	readonly emailVerifiedAt?: number | null | undefined
	/** Campos propios del proyecto; `{}` por defecto. */
	readonly extra?: X | undefined
	/**
	 * Identificador, sólo para importar cuentas de una tabla existente y conservar sus referencias:
	 * de 1 a 128 caracteres entre letras ASCII, dígitos y `.`, `_`, `:` y `-`, sin empezar por `.` ni
	 * `:`. Por defecto, 128 bits aleatorios en base64url.
	 */
	readonly id?: string | undefined
}

/**
 * Los cambios de {@link AccountStore.update}: cada campo presente sustituye al guardado y `null` lo
 * vacía; uno omitido o `undefined` no cambia. El correo no se cambia aquí.
 *
 * @since 2.4.0
 * @example
 * ```ts
 * import type { AccountPatch } from "@meekojs/meeko/auth";
 *
 * const verify: AccountPatch = { emailVerifiedAt: Date.now() };
 * const disable: AccountPatch = { disabledAt: Date.now() };
 * ```
 */
export interface AccountPatch<X extends AccountExtra = AccountExtra> {
	/** Hash nuevo de la contraseña, o `null` para quitarla. */
	readonly passwordHash?: string | null | undefined
	/** Verificación del correo. */
	readonly emailVerifiedAt?: number | null | undefined
	/** Desactivación; `null` reactiva la cuenta. */
	readonly disabledAt?: number | null | undefined
	/** Campos propios, enteros: sustituyen a los anteriores. */
	readonly extra?: X | undefined
	/** Secreto TOTP ya cifrado. */
	readonly totpSecret?: string | null | undefined
	/** Activación del TOTP. */
	readonly totpEnabledAt?: number | null | undefined
	/** Último paso TOTP aceptado. */
	readonly totpLastUsedStep?: number | null | undefined
	/** Resúmenes de los códigos de recuperación, enteros; `[]` o `null` los borra. */
	readonly recoveryCodeDigests?: readonly string[] | null | undefined
}

/**
 * Opciones de {@link AccountStore.update}.
 *
 * @since 2.4.0
 * @example
 * ```ts
 * import type { AccountUpdateOptions } from "@meekojs/meeko/auth";
 *
 * declare const account: import("@meekojs/meeko/auth").AccountRecord;
 * const options: AccountUpdateOptions = { expectedUpdatedAt: account.updatedAt };
 * ```
 */
export interface AccountUpdateOptions {
	/**
	 * Cambia la cuenta sólo si su `updatedAt` es éste, en la misma operación atómica; si otra
	 * petición la cambió antes, `update` devuelve `undefined` y no toca nada. Así, de dos usos
	 * simultáneos del mismo código TOTP o de recuperación, sólo uno gana.
	 */
	readonly expectedUpdatedAt?: number | undefined
}

/**
 * Almacén de cuentas. {@link MemoryAccountStore} y {@link SqlAccountStore} lo implementan; uno
 * propio debe cumplir lo mismo:
 *
 * - Normaliza el correo con `normalizeLoginIdentifier` al guardar y al buscar, y lo mantiene único:
 *   `Ada@x.com` y `ａｄａ@x.com` son la misma cuenta.
 * - `create` es atómico frente a peticiones concurrentes de todas las instancias: de dos altas con
 *   el mismo correo, una crea la cuenta y la otra recibe `'email-taken'`, sin excepción.
 * - `update` con `expectedUpdatedAt` es una comparación e intercambio atómica, y `updatedAt` sólo crece.
 * - Un error del almacenamiento o un registro corrupto rechaza la promesa (_fail closed_).
 * - Los errores no incluyen correos, hashes, secretos ni datos.
 *
 * Qué responder a un correo ya usado lo decide el servicio, no el store, para no revelar qué
 * cuentas existen.
 *
 * @since 2.4.0
 * @example
 * ```ts
 * import type { AccountStore } from "@meekojs/meeko/auth";
 *
 * declare const accounts: AccountStore;
 * declare const passwordHash: string;
 * const created = await accounts.create({ email: "ada@example.com", passwordHash });
 * if (created === "email-taken") {
 *   // responder igual que a un alta correcta, sin revelar que la cuenta existe
 * }
 * ```
 */
export interface AccountStore<X extends AccountExtra = AccountExtra> {
	/** `true` si las cuentas sobreviven a un reinicio y se comparten entre instancias. `createAccounts` lo exige con `production: true`. */
	readonly persistent: boolean
	/**
	 * Crea una cuenta con el correo normalizado. Devuelve `'email-taken'` si ya hay una con ese correo.
	 * @throws {TypeError} Si el correo, el hash, el id o `extra` no son válidos.
	 * @throws {RangeError} Si `extra` pasa de 4096 bytes.
	 */
	create(input: AccountCreate<X>): Promise<AccountRecord<X> | 'email-taken'>
	/** La cuenta de `id`, o `undefined`; también con un id que no tiene forma de id. */
	findById(id: string): Promise<AccountRecord<X> | undefined>
	/** La cuenta del correo, que se normaliza antes de buscar, o `undefined`; también con un correo mal formado. */
	findByEmail(email: string): Promise<AccountRecord<X> | undefined>
	/**
	 * Aplica `patch` y devuelve la cuenta cambiada, o `undefined` si no existe o, con
	 * `expectedUpdatedAt`, si cambió antes. Un `patch` vacío sólo avanza `updatedAt`.
	 * @throws {TypeError} Si `patch` trae un campo desconocido o un valor no válido.
	 * @throws {RangeError} Si `extra` pasa de 4096 bytes.
	 */
	update(id: string, patch: AccountPatch<X>, options?: AccountUpdateOptions): Promise<AccountRecord<X> | undefined>
	/** Borra la cuenta y devuelve si existía. Sus sesiones y tokens se revocan aparte. */
	delete(id: string): Promise<boolean>
	/** Libera los recursos propios del store. */
	close?(): Promise<void>
}

/**
 * La cuenta sin sus secretos (`passwordHash`, `totpSecret`, `totpLastUsedStep` y
 * `recoveryCodeDigests`), para devolverla al navegador o escribirla en un registro.
 *
 * @param account Una cuenta de un {@link AccountStore}.
 * @returns Una copia sin los campos secretos.
 * @since 2.4.0
 * @example
 * ```ts
 * import { publicAccount } from "@meekojs/meeko/auth";
 *
 * declare const account: import("@meekojs/meeko/auth").AccountRecord;
 * const response = Response.json(publicAccount(account));
 * ```
 */
export function publicAccount<X extends AccountExtra>(account: AccountRecord<X>): PublicAccount<X> {
	const { id, email, emailVerifiedAt, disabledAt, createdAt, updatedAt, extra, totpEnabledAt } = account
	return { id, email, emailVerifiedAt, disabledAt, createdAt, updatedAt, extra, totpEnabledAt }
}

/**
 * Una fila de la tabla de cuentas de {@link SqlAccountStore}. Las fechas son milisegundos desde la
 * época; al leer, también como texto (`pg` devuelve así los `bigint`).
 *
 * @since 2.4.0
 * @example
 * ```ts
 * import type { SqlAccountRow } from "@meekojs/meeko/auth";
 *
 * declare const row: Record<string, string | null>;
 * const fromDatabase = (): SqlAccountRow => ({
 *   id: row.id!, email: row.email!, passwordHash: row.password_hash, emailVerifiedAt: row.email_verified_at,
 *   disabledAt: row.disabled_at, createdAt: row.created_at!, updatedAt: row.updated_at!, extraJson: row.extra_json!,
 *   totpSecret: row.totp_secret, totpEnabledAt: row.totp_enabled_at, totpLastUsedStep: row.totp_last_used_step,
 *   recoveryCodesJson: row.recovery_codes_json,
 * });
 * ```
 */
export interface SqlAccountRow {
	/** Identificador, clave primaria. */
	readonly id: string
	/** Correo normalizado, único. */
	readonly email: string
	/** Hash de la contraseña, o `null`. */
	readonly passwordHash: string | null
	/** Verificación del correo, o `null`. */
	readonly emailVerifiedAt: number | string | null
	/** Desactivación, o `null`. */
	readonly disabledAt: number | string | null
	/** Alta. */
	readonly createdAt: number | string
	/** Último cambio. */
	readonly updatedAt: number | string
	/** Campos propios en JSON (`{}` si no hay). */
	readonly extraJson: string
	/** Secreto TOTP cifrado, o `null`. */
	readonly totpSecret: string | null
	/** Activación del TOTP, o `null`. */
	readonly totpEnabledAt: number | string | null
	/** Último paso TOTP aceptado, o `null`. */
	readonly totpLastUsedStep: number | string | null
	/** Resúmenes de los códigos de recuperación como array JSON, o `null` si no hay. */
	readonly recoveryCodesJson: string | null
}

/**
 * Las columnas que cambia {@link SqlAccountDriver.update}: sólo las presentes, con su valor (`null`
 * vacía la columna).
 *
 * @since 2.4.0
 * @example
 * ```ts
 * import type { SqlAccountChanges } from "@meekojs/meeko/auth";
 *
 * const changes: SqlAccountChanges = { passwordHash: "scrypt$…", totpLastUsedStep: 59_276_533 };
 * ```
 */
export interface SqlAccountChanges {
	/** Columna `password_hash`. */
	readonly passwordHash?: string | null
	/** Columna `email_verified_at`. */
	readonly emailVerifiedAt?: number | null
	/** Columna `disabled_at`. */
	readonly disabledAt?: number | null
	/** Columna `extra_json`. */
	readonly extraJson?: string
	/** Columna `totp_secret`. */
	readonly totpSecret?: string | null
	/** Columna `totp_enabled_at`. */
	readonly totpEnabledAt?: number | null
	/** Columna `totp_last_used_step`. */
	readonly totpLastUsedStep?: number | null
	/** Columna `recovery_codes_json`. */
	readonly recoveryCodesJson?: string | null
}

/**
 * Driver SQL de {@link SqlAccountStore}: la aplicación escribe las sentencias con su cliente, o usa
 * el `accounts` de `createSqlDrivers` (`@meekojs/meeko/server`) con PostgreSQL. `insert` y `update`
 * deben ser una única sentencia atómica cada uno.
 *
 * @since 2.4.0
 * @example
 * ```ts
 * import type { SqlAccountDriver } from "@meekojs/meeko/auth";
 *
 * declare const db: { all(sql: string, ...params: unknown[]): Promise<any[]> };
 * const columns = "id, email, password_hash AS passwordHash, email_verified_at AS emailVerifiedAt, disabled_at AS disabledAt, created_at AS createdAt, updated_at AS updatedAt, extra_json AS extraJson, totp_secret AS totpSecret, totp_enabled_at AS totpEnabledAt, totp_last_used_step AS totpLastUsedStep, recovery_codes_json AS recoveryCodesJson";
 * const driver: Pick<SqlAccountDriver, "insert" | "findById"> = {
 *   // SQLite 3.35+: of two inserts with the same email, the second returns no row.
 *   insert: async (row) => (await db.all(`INSERT INTO meeko_accounts VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT (email) DO NOTHING RETURNING ${columns}`, row.id, row.email, row.passwordHash, row.emailVerifiedAt, row.disabledAt, row.createdAt, row.updatedAt, row.extraJson, row.totpSecret, row.totpEnabledAt, row.totpLastUsedStep, row.recoveryCodesJson))[0],
 *   findById: async (id) => (await db.all(`SELECT ${columns} FROM meeko_accounts WHERE id = ?`, id))[0],
 * };
 * ```
 */
export interface SqlAccountDriver {
	/**
	 * Inserta la fila y la devuelve; si ya hay una con ese correo, no inserta nada y devuelve
	 * `undefined` (`INSERT … ON CONFLICT (email) DO NOTHING RETURNING`). Un id repetido rechaza.
	 */
	insert(row: SqlAccountRow): Promise<SqlAccountRow | undefined>
	/** La fila de `id`, o `undefined`. */
	findById(id: string): Promise<SqlAccountRow | undefined>
	/** La fila del correo ya normalizado, o `undefined`. */
	findByEmail(email: string): Promise<SqlAccountRow | undefined>
	/**
	 * En una única sentencia: cambia las columnas de `changes` y `updated_at` a
	 * `max(now, updated_at + 1)` en la fila de `id` (sólo si su `updated_at` es `expectedUpdatedAt`,
	 * cuando no es `null`) y la devuelve; `undefined` si ninguna fila cumple.
	 */
	update(id: string, changes: SqlAccountChanges, expectedUpdatedAt: number | null, now: number): Promise<SqlAccountRow | undefined>
	/** Borra la fila de `id` y devuelve si existía. */
	delete(id: string): Promise<boolean>
	/** Libera la conexión cuando el store es su dueño. */
	close?(): Promise<void>
}

/**
 * Opciones de {@link MemoryAccountStore}.
 *
 * @since 2.4.0
 * @example
 * ```ts
 * import { MemoryAccountStore } from "@meekojs/meeko/auth";
 * import type { MemoryAccountStoreOptions } from "@meekojs/meeko/auth";
 *
 * let now = Date.UTC(2026, 0, 1);
 * const options: MemoryAccountStoreOptions = { now: () => now };
 * const store = new MemoryAccountStore(options);
 * ```
 */
export interface MemoryAccountStoreOptions {
	/** Reloj en milisegundos desde la época; `Date.now` por defecto. Para pruebas. */
	readonly now?: (() => number) | undefined
}

/**
 * Opciones de {@link SqlAccountStore}.
 *
 * @since 2.4.0
 * @example
 * ```ts
 * import type { SqlAccountStoreOptions } from "@meekojs/meeko/auth";
 *
 * const options: SqlAccountStoreOptions = { closeDriver: true };
 * ```
 */
export interface SqlAccountStoreOptions extends MemoryAccountStoreOptions {
	/** Cierra el driver con `driver.close()` al cerrar el store, cuando el store es dueño de la conexión. */
	readonly closeDriver?: boolean | undefined
}

function checkEmail(email: unknown): string {
	const normalized = typeof email === 'string' && email.length <= maxRawEmailLength ? normalizeLoginIdentifier(email) : ''
	if (normalized.length > maxEmailLength || !emailPattern.test(normalized) || !isWellFormedText(normalized)) throw new TypeError(`Account email must be an address of at most ${maxEmailLength} characters`)
	return normalized
}

/** The normalized email to look up, or `undefined` when no account can have it. */
function lookupEmail(email: unknown): string | undefined {
	try {
		return checkEmail(email)
	} catch {
		return undefined
	}
}

function isId(id: unknown): id is string {
	return typeof id === 'string' && idPattern.test(id)
}

function checkTimestamp(value: unknown, label: string): number | null {
	if (value === null) return null
	if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 0) throw new TypeError(`Account ${label} must be null or a nonnegative integer`)
	return value
}

function checkSecret(value: unknown, label: string): string | null {
	if (value === null) return null
	if (typeof value !== 'string' || value.length === 0 || value.length > maxSecretLength || !isWellFormedText(value)) throw new TypeError(`Account ${label} must be null or a well-formed string of 1 to ${maxSecretLength} characters`)
	return value
}

function checkRecoveryDigests(value: unknown): string | null {
	if (value === null) return null
	if (!Array.isArray(value) || value.length > maxRecoveryDigests || !value.every((digest) => typeof digest === 'string' && recoveryDigestPattern.test(digest))) {
		throw new TypeError(`Account recoveryCodeDigests must be null or an array of at most ${maxRecoveryDigests} digests`)
	}
	return value.length === 0 ? null : JSON.stringify(value)
}

const extraJson = (extra: unknown): string => serializeJsonObject(extra, maxExtraBytes, 'Account extra')

/** How each field of a patch becomes a column change. */
const patchFields: { readonly [K in keyof AccountPatch]-?: (value: unknown) => SqlAccountChanges } = {
	passwordHash: (value) => ({ passwordHash: checkSecret(value, 'passwordHash') }),
	emailVerifiedAt: (value) => ({ emailVerifiedAt: checkTimestamp(value, 'emailVerifiedAt') }),
	disabledAt: (value) => ({ disabledAt: checkTimestamp(value, 'disabledAt') }),
	extra: (value) => ({ extraJson: extraJson(value) }),
	totpSecret: (value) => ({ totpSecret: checkSecret(value, 'totpSecret') }),
	totpEnabledAt: (value) => ({ totpEnabledAt: checkTimestamp(value, 'totpEnabledAt') }),
	totpLastUsedStep: (value) => ({ totpLastUsedStep: checkTimestamp(value, 'totpLastUsedStep') }),
	recoveryCodeDigests: (value) => ({ recoveryCodesJson: checkRecoveryDigests(value) }),
}

function changesOf(patch: unknown): SqlAccountChanges {
	if (patch === null || typeof patch !== 'object' || Array.isArray(patch)) throw new TypeError('Account patch must be an object')
	let changes: SqlAccountChanges = {}
	for (const [key, value] of Object.entries(patch)) {
		if (value === undefined) continue
		// The key is not echoed: a patch spread from a request body must not write its content to the logs.
		if (!Object.hasOwn(patchFields, key)) throw new TypeError(`Account patch only accepts ${Object.keys(patchFields).join(', ')}`)
		changes = { ...changes, ...patchFields[key as keyof AccountPatch](value) }
	}
	return changes
}

/** A row column that must be a safe integer, given as a number or as the text of a `bigint`. */
function rowInteger(value: unknown, nullable: boolean): number | null {
	if (nullable && (value === null || value === undefined)) return null
	if (typeof value !== 'number' && typeof value !== 'string') throw new Error(corrupt)
	const number = Number(value)
	if (!Number.isSafeInteger(number) || number < 0) throw new Error(corrupt)
	return number
}

function rowText(value: unknown, nullable: boolean): string | null {
	if (nullable && (value === null || value === undefined)) return null
	if (typeof value !== 'string') throw new Error(corrupt)
	return value
}

function rowDigests(value: unknown): readonly string[] {
	const json = rowText(value, true)
	if (json === null) return Object.freeze([])
	let list: unknown
	try {
		list = JSON.parse(json) as unknown
	} catch {
		throw new Error(corrupt)
	}
	if (!Array.isArray(list) || !list.every((digest) => typeof digest === 'string')) throw new Error(corrupt)
	return Object.freeze(list as string[])
}

/**
 * The record of a row the driver returned. A row that does not hold what the schema promises, or
 * that is not the one asked for, was altered or comes from a faulty driver: fail closed, without
 * its content.
 */
function recordOf<X extends AccountExtra>(row: SqlAccountRow | undefined, expected: { readonly id?: string; readonly email?: string }): AccountRecord<X> | undefined {
	if (row === undefined || row === null) return undefined
	if (typeof row !== 'object') throw new Error(corrupt)
	const id = rowText(row.id, false)!
	const email = rowText(row.email, false)!
	if (!isId(id) || lookupEmail(email) !== email || (expected.id !== undefined && id !== expected.id) || (expected.email !== undefined && email !== expected.email)) throw new Error(corrupt)
	const extra = parseJsonObject(rowText(row.extraJson, false)!)
	if (extra === undefined) throw new Error(corrupt)
	const record: AccountRecord<X> = {
		id,
		email,
		passwordHash: rowText(row.passwordHash, true),
		emailVerifiedAt: rowInteger(row.emailVerifiedAt, true),
		disabledAt: rowInteger(row.disabledAt, true),
		createdAt: rowInteger(row.createdAt, false)!,
		updatedAt: rowInteger(row.updatedAt, false)!,
		extra: extra as X,
		totpSecret: rowText(row.totpSecret, true),
		totpEnabledAt: rowInteger(row.totpEnabledAt, true),
		totpLastUsedStep: rowInteger(row.totpLastUsedStep, true),
		recoveryCodeDigests: rowDigests(row.recoveryCodesJson),
	}
	// Hidden and not enumerable: a record that reaches a logger or a response leaves its secrets out.
	const safe = () => publicAccount(record)
	Object.defineProperties(record, { toJSON: { value: safe }, [inspectSymbol]: { value: safe } })
	return Object.freeze(record)
}

/** The operations of a store over its driver: the validation, the defaults and the row checks. */
function accountOperations<X extends AccountExtra>(driver: SqlAccountDriver, now: () => number): Omit<AccountStore<X>, 'persistent' | 'close'> {
	return {
		async create(input) {
			if (input === null || typeof input !== 'object') throw new TypeError('Account input must be an object')
			const email = checkEmail(input.email)
			if (input.id !== undefined && !isId(input.id)) throw new TypeError('Account id must be 1 to 128 ASCII letters, digits, ".", "_", ":" or "-", not starting with "." or ":"')
			const id = input.id ?? encodeBase64Url(randomBytes(idBytes))
			const createdAt = now()
			const row: SqlAccountRow = {
				id,
				email,
				passwordHash: checkSecret(input.passwordHash ?? null, 'passwordHash'),
				emailVerifiedAt: checkTimestamp(input.emailVerifiedAt ?? null, 'emailVerifiedAt'),
				disabledAt: null,
				createdAt,
				updatedAt: createdAt,
				extraJson: extraJson(input.extra ?? {}),
				totpSecret: null,
				totpEnabledAt: null,
				totpLastUsedStep: null,
				recoveryCodesJson: null,
			}
			const stored = await driver.insert(row)
			return stored === undefined || stored === null ? 'email-taken' : recordOf<X>(stored, { id, email })!
		},
		async findById(id) {
			return isId(id) ? recordOf<X>(await driver.findById(id), { id }) : undefined
		},
		async findByEmail(email) {
			const normalized = lookupEmail(email)
			return normalized === undefined ? undefined : recordOf<X>(await driver.findByEmail(normalized), { email: normalized })
		},
		async update(id, patch, options = {}) {
			const changes = changesOf(patch)
			const expected = options.expectedUpdatedAt ?? null
			if (expected !== null && (!Number.isSafeInteger(expected) || expected < 0)) throw new TypeError('Account expectedUpdatedAt must be a nonnegative integer')
			if (!isId(id)) return undefined
			return recordOf<X>(await driver.update(id, changes, expected, now()), { id })
		},
		async delete(id) {
			return isId(id) ? (await driver.delete(id)) === true : false
		},
	}
}

/** Row operations on two maps, synchronous inside, so each is atomic within the process. */
function memoryDriver(): Required<Omit<SqlAccountDriver, 'close'>> & { clear(): void } {
	const rows = new Map<string, SqlAccountRow>()
	const byEmail = new Map<string, string>()
	return {
		async insert(row) {
			if (byEmail.has(row.email)) return undefined
			if (rows.has(row.id)) throw new Error('Account id already exists')
			rows.set(row.id, row)
			byEmail.set(row.email, row.id)
			return row
		},
		async findById(id) {
			return rows.get(id)
		},
		async findByEmail(email) {
			const id = byEmail.get(email)
			return id === undefined ? undefined : rows.get(id)
		},
		async update(id, changes, expectedUpdatedAt, now) {
			const row = rows.get(id)
			if (row === undefined || (expectedUpdatedAt !== null && Number(row.updatedAt) !== expectedUpdatedAt)) return undefined
			const updated = { ...row, ...changes, updatedAt: Math.max(now, Number(row.updatedAt) + 1) }
			rows.set(id, updated)
			return updated
		},
		async delete(id) {
			const row = rows.get(id)
			if (row === undefined) return false
			rows.delete(id)
			byEmail.delete(row.email)
			return true
		},
		clear() {
			rows.clear()
			byEmail.clear()
		},
	}
}

/**
 * Store de cuentas en la memoria del proceso, sólo para desarrollo y pruebas: no es persistente
 * (`persistent: false`), así que `createAccounts` lo rechaza con `production: true`. Sus operaciones son
 * síncronas por dentro, de modo que `create` y `update` son atómicos dentro del proceso.
 *
 * @since 2.4.0
 * @example
 * ```ts
 * import { MemoryAccountStore } from "@meekojs/meeko/auth";
 *
 * const accounts = new MemoryAccountStore();
 * const ada = await accounts.create({ email: "Ada@Example.com" });
 * await accounts.findByEmail("ada@example.com"); // la misma cuenta
 * ```
 */
export class MemoryAccountStore<X extends AccountExtra = AccountExtra> implements AccountStore<X> {
	/** Siempre `false`: las cuentas se pierden al reiniciar y no se comparten entre instancias. */
	readonly persistent = false
	private readonly driver = memoryDriver()
	private readonly operations: Omit<AccountStore<X>, 'persistent' | 'close'>

	/** @param options Reloj, para pruebas. */
	constructor(options: MemoryAccountStoreOptions = {}) {
		this.operations = accountOperations<X>(this.driver, options.now ?? Date.now)
	}

	create(input: AccountCreate<X>): Promise<AccountRecord<X> | 'email-taken'> {
		return this.operations.create(input)
	}

	findById(id: string): Promise<AccountRecord<X> | undefined> {
		return this.operations.findById(id)
	}

	findByEmail(email: string): Promise<AccountRecord<X> | undefined> {
		return this.operations.findByEmail(email)
	}

	update(id: string, patch: AccountPatch<X>, options?: AccountUpdateOptions): Promise<AccountRecord<X> | undefined> {
		return this.operations.update(id, patch, options)
	}

	delete(id: string): Promise<boolean> {
		return this.operations.delete(id)
	}

	/** Vacía el store. */
	async close(): Promise<void> {
		this.driver.clear()
	}
}

/**
 * Store persistente de cuentas en una base de datos SQL a través de un {@link SqlAccountDriver}.
 * Con PostgreSQL, use el `accounts` de `createSqlDrivers` y la tabla `meeko_accounts` de
 * `sqlAuthSchema` (`@meekojs/meeko/server`). El correo es `UNIQUE` en la tabla, así que de dos altas
 * simultáneas en cualquier instancia sólo una crea la cuenta. Un fallo del driver o una fila
 * corrupta rechaza (_fail closed_).
 *
 * @since 2.4.0
 * @example
 * ```ts
 * // server/runtime.ts
 * import { SqlAccountStore } from "@meekojs/meeko/auth";
 * import { createSqlDrivers } from "@meekojs/meeko/server";
 * import { Pool } from "pg";
 *
 * const sql = createSqlDrivers(new Pool({ connectionString: process.env.DATABASE_URL }));
 * const accounts = new SqlAccountStore(sql.accounts);
 *
 * const ada = await accounts.findByEmail("Ada@Example.com");
 * if (ada && ada.disabledAt === null) await accounts.update(ada.id, { emailVerifiedAt: Date.now() }, { expectedUpdatedAt: ada.updatedAt });
 * ```
 */
export class SqlAccountStore<X extends AccountExtra = AccountExtra> implements AccountStore<X> {
	/** Siempre `true`. */
	readonly persistent = true
	private readonly operations: Omit<AccountStore<X>, 'persistent' | 'close'>

	/**
	 * @param driver Sentencias SQL de la aplicación, o `createSqlDrivers(…).accounts`.
	 * @param options `closeDriver` cierra el driver al cerrar el store; `now`, el reloj para pruebas.
	 * @throws {TypeError} Si al driver le falta una operación obligatoria.
	 */
	constructor(
		private readonly driver: SqlAccountDriver,
		private readonly options: SqlAccountStoreOptions = {},
	) {
		for (const method of ['insert', 'findById', 'findByEmail', 'update', 'delete'] as const) {
			if (typeof driver?.[method] !== 'function') throw new TypeError(`SqlAccountDriver must implement ${method}`)
		}
		this.operations = accountOperations<X>(driver, options.now ?? Date.now)
	}

	create(input: AccountCreate<X>): Promise<AccountRecord<X> | 'email-taken'> {
		return this.operations.create(input)
	}

	findById(id: string): Promise<AccountRecord<X> | undefined> {
		return this.operations.findById(id)
	}

	findByEmail(email: string): Promise<AccountRecord<X> | undefined> {
		return this.operations.findByEmail(email)
	}

	update(id: string, patch: AccountPatch<X>, options?: AccountUpdateOptions): Promise<AccountRecord<X> | undefined> {
		return this.operations.update(id, patch, options)
	}

	delete(id: string): Promise<boolean> {
		return this.operations.delete(id)
	}

	/** Cierra el driver sólo con `closeDriver`. */
	async close(): Promise<void> {
		if (this.options.closeDriver) await this.driver.close?.()
	}
}
