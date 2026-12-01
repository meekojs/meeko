import { ApiError } from '../../server/errors'

/**
 * Códigos estables de {@link WebAuthnError}. Son públicos (viajan en la respuesta de API y RPC) y
 * nunca llevan material de la credencial: ni claves, ni firmas, ni el reto.
 *
 * | Código                                   | Estado | Motivo                                                                                |
 * | ---------------------------------------- | ------ | ------------------------------------------------------------------------------------- |
 * | `WEBAUTHN_INVALID_RESPONSE`              | 400    | La respuesta del navegador no tiene la forma de WebAuthn o supera un límite.          |
 * | `WEBAUTHN_INVALID_CLIENT_DATA`           | 400    | `clientDataJSON` no es JSON UTF-8 válido con los campos obligatorios.                 |
 * | `WEBAUTHN_TYPE_MISMATCH`                 | 400    | `clientData.type` no es el de la ceremonia (`webauthn.create` o `webauthn.get`).      |
 * | `WEBAUTHN_CHALLENGE_MISMATCH`            | 400    | El reto firmado no es el esperado.                                                    |
 * | `WEBAUTHN_CHALLENGE_NOT_FOUND`           | 400    | El reto no existe, caducó, ya se usó o se emitió a otro navegador u otra ceremonia.   |
 * | `WEBAUTHN_ORIGIN_MISMATCH`               | 400    | El origen no está en la lista permitida.                                              |
 * | `WEBAUTHN_CROSS_ORIGIN`                  | 400    | Ceremonia en un iframe de otro origen sin `topOrigins`, o `topOrigin` no permitido.   |
 * | `WEBAUTHN_RP_ID_MISMATCH`                | 400    | El `rpIdHash` de `authenticatorData` no es el SHA-256 del `rpId`.                     |
 * | `WEBAUTHN_USER_PRESENCE_REQUIRED`        | 400    | Falta el flag UP.                                                                     |
 * | `WEBAUTHN_USER_VERIFICATION_REQUIRED`    | 400    | Falta el flag UV y la verificación lo exige.                                          |
 * | `WEBAUTHN_INVALID_AUTHENTICATOR_DATA`    | 400    | `authenticatorData` mal formado: longitud, flags incoherentes o bytes de más.         |
 * | `WEBAUTHN_INVALID_ATTESTATION`           | 400    | `attestationObject` no es CBOR válido o le faltan `fmt`, `attStmt` o `authData`.      |
 * | `WEBAUTHN_UNSUPPORTED_ALGORITHM`         | 400    | El algoritmo de la clave no es ES256, EdDSA ni RS256, o no está entre los permitidos. |
 * | `WEBAUTHN_INVALID_PUBLIC_KEY`            | 400    | La clave COSE no es válida: curva, tamaño, RSA de menos de 2048 bits.                 |
 * | `WEBAUTHN_CREDENTIAL_MISMATCH`           | 401    | El ID de la credencial no coincide con el de la respuesta.                            |
 * | `WEBAUTHN_INVALID_SIGNATURE`             | 401    | La firma no es válida o su codificación DER no es estricta.                           |
 * | `WEBAUTHN_COUNTER_REGRESSION`            | 401    | El contador de firmas no avanzó: posible autenticador clonado.                        |
 * | `WEBAUTHN_USER_HANDLE_MISMATCH`          | 401    | El `userHandle` de la respuesta no es el del dueño de la credencial, o falta.         |
 * | `WEBAUTHN_BACKUP_ELIGIBILITY_CHANGED`    | 401    | El flag BE cambió desde el registro, algo que un autenticador legítimo no hace.       |
 *
 * @since 1.15.0
 * @example
 * ```ts
 * import type { WebAuthnErrorCode } from "@meekojs/meeko/auth";
 *
 * const flagsClone = (code: WebAuthnErrorCode) => code === "WEBAUTHN_COUNTER_REGRESSION";
 * ```
 */
export type WebAuthnErrorCode = 'WEBAUTHN_INVALID_RESPONSE' | 'WEBAUTHN_INVALID_CLIENT_DATA' | 'WEBAUTHN_TYPE_MISMATCH' | 'WEBAUTHN_CHALLENGE_MISMATCH' | 'WEBAUTHN_CHALLENGE_NOT_FOUND' | 'WEBAUTHN_ORIGIN_MISMATCH' | 'WEBAUTHN_CROSS_ORIGIN' | 'WEBAUTHN_RP_ID_MISMATCH' | 'WEBAUTHN_USER_PRESENCE_REQUIRED' | 'WEBAUTHN_USER_VERIFICATION_REQUIRED' | 'WEBAUTHN_INVALID_AUTHENTICATOR_DATA' | 'WEBAUTHN_INVALID_ATTESTATION' | 'WEBAUTHN_UNSUPPORTED_ALGORITHM' | 'WEBAUTHN_INVALID_PUBLIC_KEY' | 'WEBAUTHN_CREDENTIAL_MISMATCH' | 'WEBAUTHN_INVALID_SIGNATURE' | 'WEBAUTHN_COUNTER_REGRESSION' | 'WEBAUTHN_USER_HANDLE_MISMATCH' | 'WEBAUTHN_BACKUP_ELIGIBILITY_CHANGED'

const unauthorized: ReadonlySet<WebAuthnErrorCode> = new Set(['WEBAUTHN_CREDENTIAL_MISMATCH', 'WEBAUTHN_INVALID_SIGNATURE', 'WEBAUTHN_COUNTER_REGRESSION', 'WEBAUTHN_USER_HANDLE_MISMATCH', 'WEBAUTHN_BACKUP_ELIGIBILITY_CHANGED'])

/**
 * Fallo de una ceremonia WebAuthn (desde `1.15`). Es un `ApiError`: si escapa de un handler de API
 * o RPC, la respuesta es `400` o `401` con su `code` estable (véase {@link WebAuthnErrorCode}) y el
 * cliente lo recibe como `ClientError`. El mensaje es interno y nunca incluye claves, firmas, retos
 * ni IDs de credencial.
 *
 * `WEBAUTHN_COUNTER_REGRESSION` se lanza sólo después de comprobar la firma: la credencial es
 * auténtica, pero su contador no avanzó, lo que indica un autenticador clonado. Márquela para
 * revisarla en lugar de limitarse a rechazar el inicio de sesión.
 *
 * @since 1.15.0
 * @example
 * ```ts
 * import { WebAuthnError, verifyAuthentication } from "@meekojs/meeko/auth";
 *
 * try {
 *   await verifyAuthentication(relyingParty, { response, expectedChallenge, credential });
 * } catch (error) {
 *   if (error instanceof WebAuthnError && error.code === "WEBAUTHN_COUNTER_REGRESSION") await flagCredential(credential.id);
 *   throw error;
 * }
 * ```
 * @see https://github.com/meekojs/meeko/blob/main/docs/framework-auth-passkeys.md
 */
export class WebAuthnError extends ApiError {
	/** Código estable del fallo. */
	declare public readonly code: WebAuthnErrorCode

	/**
	 * @param code Código estable del fallo.
	 * @param message Mensaje interno, sin material de la credencial. Por defecto, el código.
	 */
	constructor(code: WebAuthnErrorCode, message: string = code) {
		super(code, unauthorized.has(code) ? 401 : 400, message)
		this.name = 'WebAuthnError'
	}
}
