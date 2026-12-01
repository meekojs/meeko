// The WebAuthn JSON wire format (WebAuthn Level 3 §5.1.8 and §5.1.11): what the server sends to
// `PublicKeyCredential.parseCreationOptionsFromJSON` / `parseRequestOptionsFromJSON` and what
// `PublicKeyCredential.toJSON()` sends back. Binary fields are unpadded base64url. Types only: the
// server entry re-exports them, so both sides share one definition without sharing code.

/**
 * Valor JSON de las extensiones de WebAuthn (`extensions` de las opciones y
 * `clientExtensionResults` de las respuestas). Es un tipo concreto, sin `unknown`, para que los
 * schemas de API y RPC que lo usan generen el cliente `api`.
 *
 * @since 1.15.0
 * @example
 * ```ts
 * import type { WebAuthnJsonValue } from "@meekojs/meeko/auth/client";
 *
 * const credProps: WebAuthnJsonValue = { rk: true };
 * ```
 */
export type WebAuthnJsonValue = boolean | null | number | string | readonly WebAuthnJsonValue[] | { readonly [key: string]: WebAuthnJsonValue }

/**
 * Transporte por el que el navegador llega al autenticador, como lo informa `getTransports()`.
 *
 * @since 1.15.0
 * @example
 * ```ts
 * import type { WebAuthnTransport } from "@meekojs/meeko/auth/client";
 *
 * const roaming: WebAuthnTransport[] = ["usb", "nfc", "hybrid"];
 * ```
 */
export type WebAuthnTransport = 'ble' | 'hybrid' | 'internal' | 'nfc' | 'smart-card' | 'usb'

/**
 * Pista para el navegador sobre qué interfaz mostrar primero (`hints`, WebAuthn nivel 3):
 * `security-key` (una llave física), `client-device` (el propio dispositivo) o `hybrid` (un móvil
 * por código QR).
 *
 * @since 1.15.0
 * @example
 * ```ts
 * import type { WebAuthnHint } from "@meekojs/meeko/auth/client";
 *
 * const hints: WebAuthnHint[] = ["client-device", "hybrid"];
 * ```
 */
export type WebAuthnHint = 'client-device' | 'hybrid' | 'security-key'

/**
 * Requisito de verificación del usuario (PIN, biometría o el bloqueo del dispositivo).
 *
 * @since 1.15.0
 * @example
 * ```ts
 * import type { WebAuthnUserVerification } from "@meekojs/meeko/auth/client";
 *
 * const userVerification: WebAuthnUserVerification = "preferred";
 * ```
 */
export type WebAuthnUserVerification = 'discouraged' | 'preferred' | 'required'

/**
 * Referencia a una credencial en `excludeCredentials` o `allowCredentials`.
 *
 * @since 1.15.0
 * @example
 * ```ts
 * import type { WebAuthnCredentialDescriptorJSON } from "@meekojs/meeko/auth/client";
 *
 * const descriptor: WebAuthnCredentialDescriptorJSON = { type: "public-key", id: "AQIDBA", transports: ["internal"] };
 * ```
 */
export interface WebAuthnCredentialDescriptorJSON {
	/** Siempre `"public-key"`. */
	readonly type: 'public-key'
	/** ID de la credencial en base64url. */
	readonly id: string
	/** Transportes que se guardaron al registrarla, si se conocen. */
	readonly transports?: readonly WebAuthnTransport[] | undefined
}

/**
 * Opciones de registro en JSON, listas para `PublicKeyCredential.parseCreationOptionsFromJSON` o
 * para `registerPasskey`. Las produce `createRegistrationOptions` de `@meekojs/meeko/auth`.
 *
 * @since 1.15.0
 * @example
 * ```ts
 * import type { WebAuthnCreationOptionsJSON } from "@meekojs/meeko/auth/client";
 *
 * const challengeOf = (options: WebAuthnCreationOptionsJSON) => options.challenge;
 * ```
 */
export interface WebAuthnCreationOptionsJSON {
	/** La parte confiante: su RP ID y su nombre visible. */
	readonly rp: { readonly id: string; readonly name: string }
	/** El usuario: `id` es su _user handle_ opaco en base64url; `name` y `displayName` se muestran. */
	readonly user: { readonly id: string; readonly name: string; readonly displayName: string }
	/** Reto aleatorio en base64url. */
	readonly challenge: string
	/** Algoritmos COSE aceptados, por orden de preferencia. */
	readonly pubKeyCredParams: ReadonlyArray<{ readonly type: 'public-key'; readonly alg: number }>
	/** Milisegundos que el navegador espera al usuario; es orientativo. */
	readonly timeout?: number | undefined
	/** Credenciales que el usuario ya tiene, para no registrar dos en el mismo autenticador. */
	readonly excludeCredentials?: readonly WebAuthnCredentialDescriptorJSON[] | undefined
	/** Requisitos del autenticador: credencial descubrible, verificación y tipo. */
	readonly authenticatorSelection?:
		| {
				readonly authenticatorAttachment?: 'cross-platform' | 'platform' | undefined
				readonly residentKey?: 'discouraged' | 'preferred' | 'required' | undefined
				readonly requireResidentKey?: boolean | undefined
				readonly userVerification?: WebAuthnUserVerification | undefined
		  }
		| undefined
	/** Pistas de interfaz para el navegador. */
	readonly hints?: readonly WebAuthnHint[] | undefined
	/** Atestación pedida; Meeko pide siempre `"none"`. */
	readonly attestation?: 'direct' | 'enterprise' | 'indirect' | 'none' | undefined
	/** Extensiones del cliente, como `{ credProps: true }`. */
	readonly extensions?: Readonly<Record<string, WebAuthnJsonValue>> | undefined
}

/**
 * Opciones de autenticación en JSON, listas para `PublicKeyCredential.parseRequestOptionsFromJSON`
 * o para `authenticateWithPasskey`. Las produce `createAuthenticationOptions` de
 * `@meekojs/meeko/auth`.
 *
 * @since 1.15.0
 * @example
 * ```ts
 * import type { WebAuthnRequestOptionsJSON } from "@meekojs/meeko/auth/client";
 *
 * const discoverable = (options: WebAuthnRequestOptionsJSON) => (options.allowCredentials ?? []).length === 0;
 * ```
 */
export interface WebAuthnRequestOptionsJSON {
	/** Reto aleatorio en base64url. */
	readonly challenge: string
	/** Milisegundos que el navegador espera al usuario; es orientativo. */
	readonly timeout?: number | undefined
	/** RP ID de las credenciales que se aceptan. */
	readonly rpId?: string | undefined
	/** Credenciales aceptadas; vacía o ausente para passkeys descubribles y la interfaz condicional. */
	readonly allowCredentials?: readonly WebAuthnCredentialDescriptorJSON[] | undefined
	/** Requisito de verificación del usuario. */
	readonly userVerification?: WebAuthnUserVerification | undefined
	/** Pistas de interfaz para el navegador. */
	readonly hints?: readonly WebAuthnHint[] | undefined
	/** Extensiones del cliente. */
	readonly extensions?: Readonly<Record<string, WebAuthnJsonValue>> | undefined
}

/**
 * Respuesta de registro en JSON, la de `PublicKeyCredential.toJSON()` tras `navigator.credentials.create`.
 * La devuelve `registerPasskey` y la verifica `verifyRegistration` en el servidor.
 *
 * @since 1.15.0
 * @example
 * ```ts
 * import type { WebAuthnRegistrationResponseJSON } from "@meekojs/meeko/auth/client";
 *
 * const transportsOf = (response: WebAuthnRegistrationResponseJSON) => response.response.transports ?? [];
 * ```
 */
export interface WebAuthnRegistrationResponseJSON {
	/** ID de la credencial en base64url. */
	readonly id: string
	/** El mismo ID, en base64url. */
	readonly rawId: string
	/** Siempre `"public-key"`. */
	readonly type: 'public-key'
	/** `platform` o `cross-platform`, si el navegador lo informa. */
	readonly authenticatorAttachment?: string | null | undefined
	/** Resultados de las extensiones del cliente, sin firmar. */
	readonly clientExtensionResults: Readonly<Record<string, WebAuthnJsonValue>>
	/** La respuesta del autenticador. */
	readonly response: {
		/** `clientDataJSON` en base64url. */
		readonly clientDataJSON: string
		/** `attestationObject` CBOR en base64url. */
		readonly attestationObject: string
		/** Transportes del autenticador. */
		readonly transports?: readonly string[] | undefined
		/** Algoritmo COSE de la clave, si el navegador lo informa. */
		readonly publicKeyAlgorithm?: number | undefined
		/** Clave pública SPKI en base64url, si el navegador la conoce. Meeko usa la COSE de `attestationObject`. */
		readonly publicKey?: string | undefined
		/** `authenticatorData` en base64url, la misma que va dentro de `attestationObject`. */
		readonly authenticatorData?: string | undefined
	}
}

/**
 * Respuesta de autenticación en JSON, la de `PublicKeyCredential.toJSON()` tras
 * `navigator.credentials.get`. La devuelve `authenticateWithPasskey` y la verifica
 * `verifyAuthentication` en el servidor.
 *
 * @since 1.15.0
 * @example
 * ```ts
 * import type { WebAuthnAuthenticationResponseJSON } from "@meekojs/meeko/auth/client";
 *
 * const credentialId = (response: WebAuthnAuthenticationResponseJSON) => response.id;
 * ```
 */
export interface WebAuthnAuthenticationResponseJSON {
	/** ID de la credencial en base64url. */
	readonly id: string
	/** El mismo ID, en base64url. */
	readonly rawId: string
	/** Siempre `"public-key"`. */
	readonly type: 'public-key'
	/** `platform` o `cross-platform`, si el navegador lo informa. */
	readonly authenticatorAttachment?: string | null | undefined
	/** Resultados de las extensiones del cliente, sin firmar. */
	readonly clientExtensionResults: Readonly<Record<string, WebAuthnJsonValue>>
	/** La respuesta del autenticador. */
	readonly response: {
		/** `clientDataJSON` en base64url. */
		readonly clientDataJSON: string
		/** `authenticatorData` en base64url. */
		readonly authenticatorData: string
		/** Firma en base64url. */
		readonly signature: string
		/** _User handle_ del dueño en base64url; lo envían las credenciales descubribles. */
		readonly userHandle?: string | null | undefined
	}
}
