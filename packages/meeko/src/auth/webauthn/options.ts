import type { WebAuthnCreationOptionsJSON, WebAuthnCredentialDescriptorJSON, WebAuthnHint, WebAuthnRequestOptionsJSON, WebAuthnTransport, WebAuthnUserVerification } from '../client/webauthn-json'
import type { WebAuthnAlgorithm } from './cose'
import type { WebAuthnRelyingPartyOptions } from './relying-party'

import { maxCredentialIdBytes } from './authenticator-data'
import { decodeBase64Url, encodeBase64Url, randomBytes } from './bytes'
import { isSupportedAlgorithm, supportedAlgorithms } from './cose'
import { relyingPartyOf } from './relying-party'

/** Random bytes in every challenge: WebAuthn asks for at least 16; 32 leaves a wide margin. */
export const challengeBytes = 32
/** Bytes of a user handle made by `createWebAuthnUserHandle`; WebAuthn allows up to 64. */
const userHandleBytes = 32
const maxUserHandleBytes = 64
const defaultTimeoutMs = 300_000
const minTimeoutMs = 10_000
const maxTimeoutMs = 600_000
const maxDescriptors = 256
const maxUserNameLength = 256
export const transports: ReadonlySet<string> = new Set<WebAuthnTransport>(['ble', 'hybrid', 'internal', 'nfc', 'smart-card', 'usb'])
export const hints: ReadonlySet<string> = new Set<WebAuthnHint>(['client-device', 'hybrid', 'security-key'])
export const requirements: ReadonlySet<string> = new Set<WebAuthnUserVerification>(['discouraged', 'preferred', 'required'])

/**
 * Credencial ya guardada, para `excludeCredentials` del registro o `allowCredentials` de la
 * autenticación: su ID y, si se guardaron, sus transportes.
 *
 * @since 1.15.0
 * @example
 * ```ts
 * import type { WebAuthnCredentialReference } from "@meekojs/meeko/auth";
 *
 * const references = (rows: { id: string; transports: string[] }[]): WebAuthnCredentialReference[] =>
 *   rows.map((row) => ({ id: row.id, transports: row.transports }));
 * ```
 */
export interface WebAuthnCredentialReference {
	/** ID de la credencial en base64url, como lo devuelve `verifyRegistration`. */
	readonly id: string
	/** Transportes guardados; los desconocidos se ignoran. */
	readonly transports?: readonly string[] | undefined
}

/**
 * Entrada de {@link createRegistrationOptions}.
 *
 * @since 1.15.0
 * @example
 * ```ts
 * import type { WebAuthnRegistrationOptionsInput } from "@meekojs/meeko/auth";
 *
 * const input: WebAuthnRegistrationOptionsInput = {
 *   user: { id: "q1w2e3r4t5y6u7i8o9p0a1s2d3f4g5h6j7k8l9z0x1c", name: "ada@example.com", displayName: "Ada Lovelace" },
 *   excludeCredentials: [{ id: "AQIDBA", transports: ["internal"] }],
 * };
 * ```
 */
export interface WebAuthnRegistrationOptionsInput {
	/**
	 * El usuario. `id` es su _user handle_: de 1 a 64 bytes aleatorios en base64url, creados una vez
	 * por usuario con {@link createWebAuthnUserHandle}; nunca el correo ni otro dato personal, porque
	 * el autenticador lo guarda y lo devuelve. `name` (como el correo) y `displayName` se muestran.
	 */
	readonly user: { readonly id: string; readonly name: string; readonly displayName: string }
	/** Credenciales que el usuario ya tiene, para que el autenticador no registre otra. */
	readonly excludeCredentials?: readonly WebAuthnCredentialReference[] | undefined
	/**
	 * `residentKey`. Por defecto, `"required"`: una passkey es una credencial descubrible, la que
	 * permite iniciar sesión sin escribir el usuario.
	 */
	readonly residentKey?: 'discouraged' | 'preferred' | 'required' | undefined
	/** `userVerification`. Por defecto, `"preferred"`. */
	readonly userVerification?: WebAuthnUserVerification | undefined
	/** Limita el tipo de autenticador: `platform` (el dispositivo) o `cross-platform` (una llave, un móvil). Por defecto, cualquiera. */
	readonly authenticatorAttachment?: 'cross-platform' | 'platform' | undefined
	/** Algoritmos aceptados, por preferencia. Por defecto, `[-8, -7, -257]` (EdDSA, ES256, RS256). */
	readonly algorithms?: readonly WebAuthnAlgorithm[] | undefined
	/** Milisegundos que el navegador espera al usuario, entre 10 000 y 600 000. Por defecto, 300 000. */
	readonly timeout?: number | undefined
	/** Pistas de interfaz para el navegador. */
	readonly hints?: readonly WebAuthnHint[] | undefined
}

/**
 * Entrada de {@link createAuthenticationOptions}.
 *
 * @since 1.15.0
 * @example
 * ```ts
 * import type { WebAuthnAuthenticationOptionsInput } from "@meekojs/meeko/auth";
 *
 * // Inicio de sesión con passkeys descubribles: sin allowCredentials.
 * const input: WebAuthnAuthenticationOptionsInput = { userVerification: "preferred" };
 * ```
 */
export interface WebAuthnAuthenticationOptionsInput {
	/**
	 * Credenciales aceptadas. Vacía o ausente (por defecto) para passkeys descubribles y la interfaz
	 * condicional; llenarla tras pedir el usuario revela qué cuentas existen y cuáles tienen passkeys.
	 */
	readonly allowCredentials?: readonly WebAuthnCredentialReference[] | undefined
	/** `userVerification`. Por defecto, `"preferred"`. */
	readonly userVerification?: WebAuthnUserVerification | undefined
	/** Milisegundos que el navegador espera al usuario, entre 10 000 y 600 000. Por defecto, 300 000. */
	readonly timeout?: number | undefined
	/** Pistas de interfaz para el navegador. */
	readonly hints?: readonly WebAuthnHint[] | undefined
}

/**
 * Crea un _user handle_ nuevo (desde `1.15`): 32 bytes aleatorios en base64url. Guárdelo una vez
 * por usuario, en su fila, y úselo en todos sus registros: el autenticador lo devuelve al iniciar
 * sesión y no debe revelar quién es el usuario.
 *
 * @returns 43 caracteres base64url.
 * @since 1.15.0
 * @example
 * ```ts
 * import { createWebAuthnUserHandle } from "@meekojs/meeko/auth";
 *
 * const userHandle = createWebAuthnUserHandle(); // guárdelo en users.webauthn_user_handle
 * ```
 */
export function createWebAuthnUserHandle(): string {
	return encodeBase64Url(randomBytes(userHandleBytes))
}

function checkTimeout(timeout: unknown): number {
	if (timeout === undefined) return defaultTimeoutMs
	if (typeof timeout !== 'number' || !Number.isInteger(timeout) || timeout < minTimeoutMs || timeout > maxTimeoutMs) throw new RangeError(`WebAuthn timeout must be an integer between ${minTimeoutMs} and ${maxTimeoutMs} milliseconds`)
	return timeout
}

function checkHints(value: unknown): WebAuthnHint[] | undefined {
	if (value === undefined) return undefined
	if (!Array.isArray(value) || !value.every((hint) => typeof hint === 'string' && hints.has(hint))) throw new TypeError('WebAuthn hints must be security-key, client-device or hybrid')
	return [...new Set(value as WebAuthnHint[])]
}

function checkRequirement(value: unknown, name: string): WebAuthnUserVerification {
	if (value === undefined) return 'preferred'
	if (typeof value !== 'string' || !requirements.has(value)) throw new TypeError(`WebAuthn ${name} must be required, preferred or discouraged`)
	return value as WebAuthnUserVerification
}

function descriptors(references: unknown, name: string): WebAuthnCredentialDescriptorJSON[] {
	if (references === undefined) return []
	if (!Array.isArray(references) || references.length > maxDescriptors) throw new TypeError(`WebAuthn ${name} must be an array of at most ${maxDescriptors} credentials`)
	const seen = new Set<string>()
	const list: WebAuthnCredentialDescriptorJSON[] = []
	for (const reference of references as unknown[]) {
		const { id, transports: stored } = (reference ?? {}) as { id?: unknown; transports?: unknown }
		const bytes = decodeBase64Url(id, maxCredentialIdBytes)
		if (!bytes || bytes.length === 0) throw new TypeError(`Every WebAuthn ${name} entry needs a base64url credential id of at most ${maxCredentialIdBytes} bytes`)
		if (seen.has(id as string)) continue
		seen.add(id as string)
		const known = Array.isArray(stored) ? [...new Set((stored as unknown[]).filter((transport): transport is WebAuthnTransport => typeof transport === 'string' && transports.has(transport)))] : []
		list.push(known.length > 0 ? { type: 'public-key', id: id as string, transports: known } : { type: 'public-key', id: id as string })
	}
	return list
}

function userText(value: unknown, name: string, allowEmpty: boolean): string {
	if (typeof value !== 'string' || (!allowEmpty && value.trim().length === 0) || value.length > maxUserNameLength) throw new TypeError(`WebAuthn user ${name} must be a ${allowEmpty ? '' : 'nonempty '}string of at most ${maxUserNameLength} characters`)
	return value
}

/** A fresh base64url challenge. */
export function createChallenge(): string {
	return encodeBase64Url(randomBytes(challengeBytes))
}

/**
 * Crea las opciones de registro de una passkey (desde `1.15`), en el JSON de WebAuthn que acepta
 * `PublicKeyCredential.parseCreationOptionsFromJSON` y `registerPasskey`: un reto nuevo de 32 bytes
 * aleatorios, `attestation: "none"`, `residentKey: "required"` y `userVerification: "preferred"`
 * por defecto, ES256, EdDSA y RS256, y la extensión `credProps`.
 *
 * Guarde el reto con `WebAuthnChallenges.save` antes de responder: `verifyRegistration` lo necesita
 * y sólo puede usarse una vez.
 *
 * @param relyingParty La parte confiante, de {@link defineWebAuthnRelyingParty}.
 * @param input El usuario y, opcionalmente, sus credenciales y preferencias.
 * @returns Las opciones en JSON, con el reto en `challenge`.
 * @throws {TypeError} Si el _user handle_ no es base64url de 1 a 64 bytes, si un nombre está vacío o
 * es demasiado largo, o si una opción no es válida.
 * @throws {RangeError} Si `timeout` está fuera de los límites.
 * @since 1.15.0
 * @example
 * ```ts
 * // server/api/passkeys/register-options.post.ts
 * import { createRegistrationOptions, webAuthnRegistrationOptions } from "@meekojs/meeko/auth";
 * import { challenges, relyingParty } from "../../lib/passkeys.js";
 *
 * export default defineApiRoute({
 *   auth: "required",
 *   response: webAuthnRegistrationOptions,
 *   handler: async ({ context }) => {
 *     const user = await users.find(context.session.current!.data.userId);
 *     const options = createRegistrationOptions(relyingParty, {
 *       user: { id: user.webauthnUserHandle, name: user.email, displayName: user.name },
 *       excludeCredentials: await passkeys.listFor(user.id),
 *     });
 *     await challenges.save(context, "registration", options.challenge, { userHandle: user.webauthnUserHandle });
 *     return options;
 *   },
 * });
 * ```
 * @see https://meekojs.com/docs/framework-auth-passkeys
 */
export function createRegistrationOptions(relyingParty: WebAuthnRelyingPartyOptions, input: WebAuthnRegistrationOptionsInput): WebAuthnCreationOptionsJSON {
	const rp = relyingPartyOf(relyingParty)
	const user = (input?.user ?? {}) as { id?: unknown; name?: unknown; displayName?: unknown }
	const handle = decodeBase64Url(user.id, maxUserHandleBytes)
	if (!handle || handle.length === 0) throw new TypeError(`WebAuthn user id must be a base64url user handle of 1 to ${maxUserHandleBytes} bytes`)
	const name = userText(user.name, 'name', false)
	const displayName = userText(user.displayName, 'displayName', true)
	const algorithms = input.algorithms ?? supportedAlgorithms
	if (!Array.isArray(algorithms) || algorithms.length === 0 || !algorithms.every(isSupportedAlgorithm)) throw new TypeError('WebAuthn algorithms must be a nonempty list of -7, -8 and -257')
	const residentKey = input.residentKey ?? 'required'
	if (!['discouraged', 'preferred', 'required'].includes(residentKey)) throw new TypeError('WebAuthn residentKey must be required, preferred or discouraged')
	const attachment = input.authenticatorAttachment
	if (attachment !== undefined && attachment !== 'platform' && attachment !== 'cross-platform') throw new TypeError('WebAuthn authenticatorAttachment must be platform or cross-platform')
	const excludeCredentials = descriptors(input.excludeCredentials, 'excludeCredentials')
	const selectedHints = checkHints(input.hints)
	return {
		rp: { id: rp.id, name: rp.name },
		user: { id: user.id as string, name, displayName },
		challenge: createChallenge(),
		pubKeyCredParams: [...new Set(algorithms)].map((alg) => ({ type: 'public-key' as const, alg })),
		timeout: checkTimeout(input.timeout),
		excludeCredentials,
		authenticatorSelection: {
			...(attachment ? { authenticatorAttachment: attachment } : {}),
			residentKey,
			requireResidentKey: residentKey === 'required',
			userVerification: checkRequirement(input.userVerification, 'userVerification'),
		},
		...(selectedHints ? { hints: selectedHints } : {}),
		attestation: 'none',
		extensions: { credProps: true },
	}
}

/**
 * Crea las opciones de un inicio de sesión con passkey (desde `1.15`), en el JSON de WebAuthn que
 * acepta `PublicKeyCredential.parseRequestOptionsFromJSON` y `authenticateWithPasskey`: un reto
 * nuevo de 32 bytes, el RP ID y, por defecto, `allowCredentials` vacía (passkeys descubribles e
 * interfaz condicional) y `userVerification: "preferred"`.
 *
 * Guarde el reto con `WebAuthnChallenges.save` antes de responder.
 *
 * @param relyingParty La parte confiante.
 * @param input Credenciales aceptadas y preferencias; nada para el inicio de sesión descubrible.
 * @returns Las opciones en JSON, con el reto en `challenge`.
 * @throws {TypeError} Si una credencial o una opción no es válida.
 * @throws {RangeError} Si `timeout` está fuera de los límites.
 * @since 1.15.0
 * @example
 * ```ts
 * // server/api/passkeys/login-options.post.ts
 * import { createAuthenticationOptions, webAuthnAuthenticationOptions } from "@meekojs/meeko/auth";
 * import { challenges, relyingParty } from "../../lib/passkeys.js";
 *
 * export default defineApiRoute({
 *   rateLimit: { limit: 30, window: "5m" },
 *   response: webAuthnAuthenticationOptions,
 *   handler: async ({ context }) => {
 *     const options = createAuthenticationOptions(relyingParty);
 *     await challenges.save(context, "authentication", options.challenge);
 *     return options;
 *   },
 * });
 * ```
 * @see https://meekojs.com/docs/framework-auth-passkeys
 */
export function createAuthenticationOptions(relyingParty: WebAuthnRelyingPartyOptions, input: WebAuthnAuthenticationOptionsInput = {}): WebAuthnRequestOptionsJSON {
	const rp = relyingPartyOf(relyingParty)
	const selectedHints = checkHints(input.hints)
	return {
		challenge: createChallenge(),
		timeout: checkTimeout(input.timeout),
		rpId: rp.id,
		allowCredentials: descriptors(input.allowCredentials, 'allowCredentials'),
		userVerification: checkRequirement(input.userVerification, 'userVerification'),
		...(selectedHints ? { hints: selectedHints } : {}),
	}
}
