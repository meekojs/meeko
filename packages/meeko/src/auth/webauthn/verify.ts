import type { WebAuthnTransport } from '../client/webauthn-json'
import type { CborValue } from './cbor'
import type { WebAuthnAlgorithm } from './cose'
import type { WebAuthnRelyingParty, WebAuthnRelyingPartyOptions } from './relying-party'

import { maxCredentialIdBytes, parseAuthenticatorData } from './authenticator-data'
import { concatBytes, decodeBase64Url, encodeBase64Url, sha256, timingSafeEqual, utf8 } from './bytes'
import { CborError, decodeCbor, isCborBytes, isCborMap } from './cbor'
import { checkClientData, parseClientData } from './client-data'
import { importCoseKey, importStoredCoseKey, maxPublicKeyBytes, supportedAlgorithms, verifySignature } from './cose'
import { WebAuthnError } from './errors'
import { relyingPartyOf } from './relying-party'

const maxAttestationObjectBytes = 64 * 1024
const maxAuthenticatorDataBytes = 16 * 1024
/** RSA-8192 signatures are 1024 bytes; DER ECDSA and Ed25519 are far smaller. */
const maxSignatureBytes = 1024
const maxUserHandleBytes = 64
const maxSignCount = 0xffffffff
const knownTransports: ReadonlySet<string> = new Set<WebAuthnTransport>(['ble', 'hybrid', 'internal', 'nfc', 'smart-card', 'usb'])

/**
 * Lo que la aplicación guarda de una passkey registrada, una fila por credencial con su ID como
 * clave. Ningún campo es secreto, pero `publicKey` y `signCount` deciden quién inicia sesión:
 * protéjalos de escrituras ajenas.
 *
 * @since 1.15.0
 * @example
 * ```ts
 * import type { WebAuthnCredential } from "@meekojs/meeko/auth";
 *
 * const row = (userId: string, credential: WebAuthnCredential) => ({
 *   id: credential.id,
 *   user_id: userId,
 *   public_key: credential.publicKey,
 *   sign_count: credential.signCount,
 *   transports: credential.transports.join(","),
 *   backup_eligible: credential.backupEligible,
 * });
 * ```
 * @see https://github.com/meekojs/meeko/blob/main/docs/framework-auth-passkeys.md
 */
export interface WebAuthnCredential {
	/** ID de la credencial en base64url (hasta 1023 bytes): la clave primaria de la tabla. */
	readonly id: string
	/** Clave pública COSE tal como la envió el autenticador, en base64url. */
	readonly publicKey: string
	/** Algoritmo COSE de la clave: `-7`, `-8` o `-257`. */
	readonly algorithm: WebAuthnAlgorithm
	/** Contador de firmas inicial; muchas passkeys sincronizadas envían siempre `0`. */
	readonly signCount: number
	/** Transportes que informó el navegador, para `allowCredentials` y `excludeCredentials`. */
	readonly transports: readonly WebAuthnTransport[]
	/**
	 * AAGUID del modelo de autenticador como UUID (`00000000-0000-0000-0000-000000000000` si el
	 * navegador lo anonimiza). Sirve para mostrar el gestor de passkeys, no como prueba: con
	 * `attestation: "none"` nada lo certifica.
	 */
	readonly aaguid: string
	/** BE: la credencial puede sincronizarse entre dispositivos (passkey sincronizada). No cambia nunca. */
	readonly backupEligible: boolean
	/** BS: la credencial está respaldada ahora; se actualiza en cada inicio de sesión. */
	readonly backupState: boolean
	/** UV en el registro: el usuario se verificó (PIN o biometría) al crearla. */
	readonly uvInitialized: boolean
}

/**
 * Entrada de {@link verifyRegistration}.
 *
 * @since 1.15.0
 * @example
 * ```ts
 * import type { WebAuthnRegistrationInput } from "@meekojs/meeko/auth";
 *
 * const input = (response: unknown, expectedChallenge: string): WebAuthnRegistrationInput => ({ response, expectedChallenge });
 * ```
 */
export interface WebAuthnRegistrationInput {
	/** La respuesta del navegador (`registerPasskey` o `PublicKeyCredential.toJSON()`), sin validar. */
	readonly response: unknown
	/** El reto de las opciones en base64url, el que devuelve `WebAuthnChallenges.consume`. */
	readonly expectedChallenge: string
	/** Exige el flag UV (PIN o biometría). Por defecto, `true`: una passkey es un único factor. */
	readonly requireUserVerification?: boolean | undefined
	/** Algoritmos aceptados. Por defecto, los de las opciones por defecto: `[-8, -7, -257]`. */
	readonly algorithms?: readonly WebAuthnAlgorithm[] | undefined
}

/**
 * Resultado de {@link verifyRegistration}.
 *
 * @since 1.15.0
 * @example
 * ```ts
 * import type { WebAuthnRegistrationResult } from "@meekojs/meeko/auth";
 *
 * const synced = (result: WebAuthnRegistrationResult) => result.credential.backupEligible;
 * ```
 */
export interface WebAuthnRegistrationResult {
	/** La credencial que la aplicación guarda. */
	readonly credential: WebAuthnCredential
	/** Si el usuario se verificó (flag UV). */
	readonly userVerified: boolean
	/** El origen exacto donde se completó la ceremonia. */
	readonly origin: string
	/** Formato de la atestación que envió el navegador (`none` casi siempre). No se verifica. */
	readonly attestationFormat: string
	/** `platform` o `cross-platform`, según el navegador; sin firmar, sólo informativo. */
	readonly authenticatorAttachment?: 'cross-platform' | 'platform' | undefined
	/** Si la credencial es descubrible según la extensión `credProps`; sin firmar, sólo informativo. */
	readonly discoverable?: boolean | undefined
}

/**
 * Credencial guardada con la que se verifica un inicio de sesión: los campos de
 * {@link WebAuthnCredential} que hacen falta.
 *
 * @since 1.15.0
 * @example
 * ```ts
 * import type { WebAuthnStoredCredential } from "@meekojs/meeko/auth";
 *
 * const fromRow = (row: { id: string; public_key: string; sign_count: number; backup_eligible: boolean }): WebAuthnStoredCredential => ({
 *   id: row.id,
 *   publicKey: row.public_key,
 *   signCount: row.sign_count,
 *   backupEligible: row.backup_eligible,
 * });
 * ```
 */
export interface WebAuthnStoredCredential {
	/** ID en base64url. */
	readonly id: string
	/** Clave pública COSE en base64url. */
	readonly publicKey: string
	/** Último contador de firmas guardado. */
	readonly signCount: number
	/** BE guardado en el registro; si se indica, un cambio rechaza con `WEBAUTHN_BACKUP_ELIGIBILITY_CHANGED`. */
	readonly backupEligible?: boolean | undefined
}

/**
 * Entrada de {@link verifyAuthentication}.
 *
 * @since 1.15.0
 * @example
 * ```ts
 * import type { WebAuthnAuthenticationInput, WebAuthnStoredCredential } from "@meekojs/meeko/auth";
 *
 * const input = (response: unknown, expectedChallenge: string, credential: WebAuthnStoredCredential, userHandle: string): WebAuthnAuthenticationInput =>
 *   ({ response, expectedChallenge, credential, userHandle });
 * ```
 */
export interface WebAuthnAuthenticationInput {
	/** La respuesta del navegador (`authenticateWithPasskey` o `PublicKeyCredential.toJSON()`), sin validar. */
	readonly response: unknown
	/** El reto de las opciones en base64url, el que devuelve `WebAuthnChallenges.consume`. */
	readonly expectedChallenge: string
	/** La credencial guardada cuyo ID es el de la respuesta. */
	readonly credential: WebAuthnStoredCredential
	/** _User handle_ del dueño de la credencial; si la respuesta trae uno, debe coincidir. */
	readonly userHandle: string
	/** Exige el flag UV. Por defecto, `true`. */
	readonly requireUserVerification?: boolean | undefined
	/**
	 * Exige que la respuesta traiga `userHandle`, como hace toda credencial descubrible. Por defecto,
	 * `false`; póngalo a `true` cuando las opciones no tenían `allowCredentials`.
	 */
	readonly requireUserHandle?: boolean | undefined
}

/**
 * Resultado de {@link verifyAuthentication}. Guarde `signCount` y `backupState` en la fila de la
 * credencial antes de crear la sesión.
 *
 * @since 1.15.0
 * @example
 * ```ts
 * import type { WebAuthnAuthenticationResult } from "@meekojs/meeko/auth";
 *
 * const update = (result: WebAuthnAuthenticationResult) => ({ sign_count: result.signCount, backup_state: result.backupState, last_used_at: Date.now() });
 * ```
 */
export interface WebAuthnAuthenticationResult {
	/** ID de la credencial usada, en base64url. */
	readonly credentialId: string
	/** Contador de firmas nuevo, para guardarlo. */
	readonly signCount: number
	/** BE de esta firma. */
	readonly backupEligible: boolean
	/** BS actual, para guardarlo: la passkey pasó a estar respaldada o dejó de estarlo. */
	readonly backupState: boolean
	/** Si el usuario se verificó (flag UV). */
	readonly userVerified: boolean
	/** El origen exacto donde se completó la ceremonia. */
	readonly origin: string
	/** `platform` o `cross-platform`, según el navegador; sin firmar, sólo informativo. */
	readonly authenticatorAttachment?: 'cross-platform' | 'platform' | undefined
}

function malformed(message: string): WebAuthnError {
	return new WebAuthnError('WEBAUTHN_INVALID_RESPONSE', message)
}

function record(value: unknown, message: string): Record<string, unknown> {
	if (typeof value !== 'object' || value === null || Array.isArray(value)) throw malformed(message)
	return value as Record<string, unknown>
}

/** The common envelope of both responses: `type`, `id`, `rawId` and the decoded credential ID. */
function credentialEnvelope(response: unknown): { readonly body: Record<string, unknown>; readonly inner: Record<string, unknown>; readonly id: string; readonly idBytes: Uint8Array } {
	const body = record(response, 'WebAuthn response must be an object')
	if (body.type !== 'public-key') throw malformed('WebAuthn response type must be public-key')
	if (typeof body.id !== 'string' || body.rawId !== body.id) throw malformed('WebAuthn response id and rawId must be the same base64url string')
	const idBytes = decodeBase64Url(body.id, maxCredentialIdBytes)
	if (!idBytes || idBytes.length === 0) throw malformed(`Credential id must be base64url of 1 to ${maxCredentialIdBytes} bytes`)
	if (body.clientExtensionResults !== undefined) record(body.clientExtensionResults, 'clientExtensionResults must be an object')
	return { body, inner: record(body.response, 'WebAuthn response lacks its response object'), id: body.id, idBytes }
}

function attachmentOf(value: unknown): 'cross-platform' | 'platform' | undefined {
	return value === 'platform' || value === 'cross-platform' ? value : undefined
}

function formatAaguid(bytes: Uint8Array): string {
	const hex = Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('')
	return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`
}

function checkFlags(flags: { readonly userPresent: boolean; readonly userVerified: boolean }, requireUserVerification: boolean | undefined): void {
	if (!flags.userPresent) throw new WebAuthnError('WEBAUTHN_USER_PRESENCE_REQUIRED', 'The authenticator did not confirm user presence')
	if ((requireUserVerification ?? true) && !flags.userVerified) throw new WebAuthnError('WEBAUTHN_USER_VERIFICATION_REQUIRED', 'The authenticator did not verify the user')
}

async function checkRpIdHash(rpIdHash: Uint8Array, relyingParty: WebAuthnRelyingParty): Promise<void> {
	if (!timingSafeEqual(rpIdHash, await sha256(utf8(relyingParty.id)))) throw new WebAuthnError('WEBAUTHN_RP_ID_MISMATCH', 'Authenticator data is for another RP ID')
}

function decodeAttestationObject(encoded: unknown): { readonly fmt: string; readonly authData: Uint8Array<ArrayBuffer> } {
	const bytes = decodeBase64Url(encoded, maxAttestationObjectBytes)
	if (!bytes) throw malformed('attestationObject is not base64url or is too large')
	let value: CborValue
	try {
		value = decodeCbor(bytes)
	} catch (error) {
		if (error instanceof CborError) throw new WebAuthnError('WEBAUTHN_INVALID_ATTESTATION', `attestationObject is not valid CBOR: ${error.message}`)
		throw error
	}
	if (!isCborMap(value)) throw new WebAuthnError('WEBAUTHN_INVALID_ATTESTATION', 'attestationObject is not a CBOR map')
	const fmt = value.get('fmt')
	const attStmt = value.get('attStmt')
	const authData = value.get('authData')
	if (typeof fmt !== 'string' || fmt.length === 0 || fmt.length > 32) throw new WebAuthnError('WEBAUTHN_INVALID_ATTESTATION', 'attestationObject fmt must be a short text string')
	if (attStmt === undefined || !isCborMap(attStmt)) throw new WebAuthnError('WEBAUTHN_INVALID_ATTESTATION', 'attestationObject attStmt must be a map')
	if (authData === undefined || !isCborBytes(authData)) throw new WebAuthnError('WEBAUTHN_INVALID_ATTESTATION', 'attestationObject authData must be a byte string')
	// §8.7: the none format has an empty statement. Other formats are accepted but not verified.
	if (fmt === 'none' && attStmt.size !== 0) throw new WebAuthnError('WEBAUTHN_INVALID_ATTESTATION', 'none attestation must have an empty statement')
	return { fmt, authData }
}

/**
 * Lee y valida el ID de la credencial de una respuesta de WebAuthn (desde `1.15`), sin verificar
 * nada más, para buscar la credencial guardada antes de llamar a {@link verifyAuthentication}.
 *
 * @param response La respuesta del navegador, sin validar.
 * @returns El ID en base64url canónico.
 * @throws {WebAuthnError} `WEBAUTHN_INVALID_RESPONSE` si la respuesta no tiene un `id` válido o
 * `rawId` es distinto.
 * @since 1.15.0
 * @example
 * ```ts
 * import { readWebAuthnCredentialId } from "@meekojs/meeko/auth";
 *
 * const credential = await passkeys.findById(readWebAuthnCredentialId(body));
 * ```
 */
export function readWebAuthnCredentialId(response: unknown): string {
	return credentialEnvelope(response).id
}

/**
 * Verifica el registro de una passkey (desde `1.15`), según WebAuthn nivel 3 §7.1:
 *
 * - `clientDataJSON`: tipo `webauthn.create`, el reto en tiempo constante, el origen en la lista
 *   exacta de la parte confiante y, si viene de un iframe de otro origen, `topOrigin` permitido;
 * - `attestationObject` en CBOR estricto y acotado;
 * - `authenticatorData`: `rpIdHash` igual al SHA-256 del RP ID, UP, UV (por defecto), BE y BS
 *   coherentes, los datos de la credencial presentes y las extensiones bien formadas, sin bytes de
 *   más;
 * - el ID de la credencial (hasta 1023 bytes) igual al de la respuesta;
 * - la clave COSE: ES256 en P-256, EdDSA en Ed25519 o RS256 de al menos 2048 bits, importada con
 *   Web Crypto.
 *
 * La atestación se trata como `none`: las opciones la piden así y su declaración no se verifica.
 * Una parte confiante de passkeys no necesita saber el modelo del autenticador, y verificarla
 * obligaría a mantener raíces de confianza (FIDO MDS) que los gestores de passkeys sincronizadas
 * no ofrecen. `aaguid` es informativo.
 *
 * Compruebe antes que el reto no se ha usado (`WebAuthnChallenges.consume`) y, después, que el ID
 * no existe ya en la tabla de credenciales.
 *
 * @param relyingParty La parte confiante.
 * @param input La respuesta del navegador y el reto esperado.
 * @returns La credencial que hay que guardar y datos informativos.
 * @throws {WebAuthnError} Con su código estable si algo no cumple (véase {@link WebAuthnErrorCode}).
 * @throws {TypeError} Si `expectedChallenge` no es un reto en base64url.
 * @since 1.15.0
 * @example
 * ```ts
 * // server/api/passkeys/register.post.ts
 * import { verifyRegistration } from "@meekojs/meeko/auth";
 * import { challenges, relyingParty } from "../../lib/passkeys.js";
 *
 * export default defineApiRoute({
 *   auth: "required",
 *   handler: async ({ context }) => {
 *     const body: unknown = await context.request.json();
 *     const { challenge, userHandle } = await challenges.consume(context, "registration", body);
 *     const user = await users.find(context.session.current!.data.userId);
 *     if (userHandle !== user.webauthnUserHandle) throw new ApiError("PASSKEY_USER_CHANGED", 409);
 *     const { credential } = await verifyRegistration(relyingParty, { response: body, expectedChallenge: challenge });
 *     await passkeys.insert(user.id, credential);
 *     return { id: credential.id };
 *   },
 * });
 * ```
 * @see https://github.com/meekojs/meeko/blob/main/docs/framework-auth-passkeys.md
 */
export async function verifyRegistration(relyingParty: WebAuthnRelyingPartyOptions, input: WebAuthnRegistrationInput): Promise<WebAuthnRegistrationResult> {
	const rp = relyingPartyOf(relyingParty)
	const { body, inner, id, idBytes } = credentialEnvelope(input.response)
	const clientData = parseClientData(inner.clientDataJSON)
	checkClientData(clientData, { type: 'webauthn.create', challenge: input.expectedChallenge, relyingParty: rp })
	const { fmt, authData } = decodeAttestationObject(inner.attestationObject)
	const parsed = parseAuthenticatorData(authData)
	await checkRpIdHash(parsed.rpIdHash, rp)
	checkFlags(parsed.flags, input.requireUserVerification)
	const attested = parsed.attested
	if (!attested) throw new WebAuthnError('WEBAUTHN_INVALID_AUTHENTICATOR_DATA', 'Registration authenticator data lacks the attested credential data')
	if (!timingSafeEqual(attested.credentialId, idBytes)) throw new WebAuthnError('WEBAUTHN_CREDENTIAL_MISMATCH', 'Credential id differs from the attested credential data')
	const { algorithm } = await importCoseKey(attested.publicKey, input.algorithms ?? supportedAlgorithms)
	if (inner.publicKeyAlgorithm !== undefined && inner.publicKeyAlgorithm !== algorithm) throw malformed('publicKeyAlgorithm differs from the credential public key')
	const reported = Array.isArray(inner.transports) ? (inner.transports as unknown[]) : []
	const transports = [...new Set(reported.filter((transport): transport is WebAuthnTransport => typeof transport === 'string' && knownTransports.has(transport)))]
	const extensions = (body.clientExtensionResults ?? {}) as Record<string, unknown>
	const credProps = typeof extensions.credProps === 'object' && extensions.credProps !== null ? (extensions.credProps as Record<string, unknown>) : undefined
	const authenticatorAttachment = attachmentOf(body.authenticatorAttachment)
	return {
		credential: {
			id,
			publicKey: encodeBase64Url(attested.publicKeyBytes),
			algorithm,
			signCount: parsed.signCount,
			transports,
			aaguid: formatAaguid(attested.aaguid),
			backupEligible: parsed.flags.backupEligible,
			backupState: parsed.flags.backupState,
			uvInitialized: parsed.flags.userVerified,
		},
		userVerified: parsed.flags.userVerified,
		origin: clientData.origin,
		attestationFormat: fmt,
		...(authenticatorAttachment ? { authenticatorAttachment } : {}),
		...(typeof credProps?.rk === 'boolean' ? { discoverable: credProps.rk } : {}),
	}
}

/**
 * Verifica un inicio de sesión con passkey (desde `1.15`), según WebAuthn nivel 3 §7.2:
 *
 * - el ID de la respuesta es el de la credencial guardada y su `userHandle`, si viene, el del dueño;
 * - `clientDataJSON` como en el registro, con tipo `webauthn.get`;
 * - `authenticatorData`: `rpIdHash`, UP, UV (por defecto), BE y BS coherentes, sin datos de
 *   credencial y sin bytes de más;
 * - la firma sobre `authenticatorData ‖ SHA-256(clientDataJSON)` con Web Crypto: ES256 en DER
 *   estricto convertido a `r ‖ s`, RS256 PKCS#1 v1.5 o Ed25519;
 * - el contador: si el guardado o el recibido no son `0`, el recibido debe ser mayor. Si no lo es,
 *   lanza `WEBAUTHN_COUNTER_REGRESSION` después de comprobar la firma: la credencial es auténtica,
 *   pero puede estar clonada;
 * - BE no cambia desde el registro, si la credencial guardada lo indica.
 *
 * @param relyingParty La parte confiante.
 * @param input La respuesta, el reto esperado, la credencial guardada y el _user handle_ del dueño.
 * @returns El contador y el estado de respaldo nuevos, para guardarlos, y datos informativos.
 * @throws {WebAuthnError} Con su código estable si algo no cumple (véase {@link WebAuthnErrorCode}).
 * @throws {TypeError} Si `expectedChallenge`, la credencial guardada o `userHandle` no son válidos.
 * @since 1.15.0
 * @example
 * ```ts
 * // server/api/passkeys/login.post.ts
 * import { readWebAuthnCredentialId, verifyAuthentication } from "@meekojs/meeko/auth";
 * import { challenges, relyingParty } from "../../lib/passkeys.js";
 *
 * export default defineApiRoute({
 *   rateLimit: { limit: 10, window: "5m" },
 *   handler: async ({ context }) => {
 *     const body: unknown = await context.request.json();
 *     const { challenge } = await challenges.consume(context, "authentication", body);
 *     const stored = await passkeys.findById(readWebAuthnCredentialId(body));
 *     if (!stored) throw new ApiError("PASSKEY_NOT_FOUND", 401);
 *     const result = await verifyAuthentication(relyingParty, {
 *       response: body,
 *       expectedChallenge: challenge,
 *       credential: stored,
 *       userHandle: stored.userHandle,
 *       requireUserHandle: true,
 *     });
 *     await passkeys.touch(stored.id, result.signCount, result.backupState);
 *     await context.session.create({ userId: stored.userId });
 *     return { ok: true as const };
 *   },
 * });
 * ```
 * @see https://github.com/meekojs/meeko/blob/main/docs/framework-auth-passkeys.md
 */
export async function verifyAuthentication(relyingParty: WebAuthnRelyingPartyOptions, input: WebAuthnAuthenticationInput): Promise<WebAuthnAuthenticationResult> {
	const rp = relyingPartyOf(relyingParty)
	const stored = input.credential
	if (typeof stored !== 'object' || stored === null || typeof stored.id !== 'string' || typeof stored.publicKey !== 'string') throw new TypeError('The stored WebAuthn credential needs its id and publicKey')
	if (!Number.isInteger(stored.signCount) || stored.signCount < 0 || stored.signCount > maxSignCount) throw new TypeError('The stored WebAuthn signCount must be an integer between 0 and 2^32 - 1')
	const ownerHandle = decodeBase64Url(input.userHandle, maxUserHandleBytes)
	if (!ownerHandle || ownerHandle.length === 0) throw new TypeError('The WebAuthn userHandle of the credential owner must be base64url of 1 to 64 bytes')
	const { body, inner, id } = credentialEnvelope(input.response)
	if (id !== stored.id) throw new WebAuthnError('WEBAUTHN_CREDENTIAL_MISMATCH', 'Response credential id is not the stored credential')
	if (typeof inner.signature !== 'string' || typeof inner.authenticatorData !== 'string') throw malformed('Assertion lacks its signature or authenticator data')
	if (inner.userHandle !== undefined && inner.userHandle !== null && inner.userHandle !== '') {
		const received = decodeBase64Url(inner.userHandle, maxUserHandleBytes)
		if (!received) throw malformed('Assertion userHandle is not base64url of at most 64 bytes')
		if (!timingSafeEqual(received, ownerHandle)) throw new WebAuthnError('WEBAUTHN_USER_HANDLE_MISMATCH', 'Assertion userHandle is not the credential owner')
	} else if (input.requireUserHandle) {
		throw new WebAuthnError('WEBAUTHN_USER_HANDLE_MISMATCH', 'Assertion lacks the userHandle of a discoverable credential')
	}
	const clientData = parseClientData(inner.clientDataJSON)
	checkClientData(clientData, { type: 'webauthn.get', challenge: input.expectedChallenge, relyingParty: rp })
	const authData = decodeBase64Url(inner.authenticatorData, maxAuthenticatorDataBytes)
	if (!authData) throw malformed('authenticatorData is not base64url or is too large')
	const signature = decodeBase64Url(inner.signature, maxSignatureBytes)
	if (!signature || signature.length === 0) throw malformed('signature is not base64url or is too large')
	const parsed = parseAuthenticatorData(authData)
	if (parsed.attested) throw new WebAuthnError('WEBAUTHN_INVALID_AUTHENTICATOR_DATA', 'Assertion authenticator data must not carry attested credential data')
	await checkRpIdHash(parsed.rpIdHash, rp)
	checkFlags(parsed.flags, input.requireUserVerification)
	const keyBytes = decodeBase64Url(stored.publicKey, maxPublicKeyBytes)
	if (!keyBytes) throw new TypeError('The stored WebAuthn publicKey must be the base64url COSE key of the registration')
	const publicKey = await importStoredCoseKey(keyBytes)
	const signed = concatBytes(authData, await sha256(clientData.bytes))
	if (!(await verifySignature(publicKey, signature, signed))) throw new WebAuthnError('WEBAUTHN_INVALID_SIGNATURE', 'Assertion signature is not valid')
	// After the signature: from here on the credential is authentic, so these errors flag a clone.
	if (stored.backupEligible !== undefined && stored.backupEligible !== parsed.flags.backupEligible) throw new WebAuthnError('WEBAUTHN_BACKUP_ELIGIBILITY_CHANGED', 'Backup eligibility changed since registration')
	if ((parsed.signCount !== 0 || stored.signCount !== 0) && parsed.signCount <= stored.signCount) throw new WebAuthnError('WEBAUTHN_COUNTER_REGRESSION', 'Signature counter did not increase')
	const authenticatorAttachment = attachmentOf(body.authenticatorAttachment)
	return {
		credentialId: id,
		signCount: parsed.signCount,
		backupEligible: parsed.flags.backupEligible,
		backupState: parsed.flags.backupState,
		userVerified: parsed.flags.userVerified,
		origin: clientData.origin,
		...(authenticatorAttachment ? { authenticatorAttachment } : {}),
	}
}
