import type { WebAuthnAuthenticationResponseJSON, WebAuthnCreationOptionsJSON, WebAuthnJsonValue, WebAuthnRegistrationResponseJSON, WebAuthnRequestOptionsJSON } from './webauthn-json'

import { fromBase64Url, toBase64Url } from './base64url'

export type { WebAuthnAuthenticationResponseJSON, WebAuthnCreationOptionsJSON, WebAuthnCredentialDescriptorJSON, WebAuthnHint, WebAuthnJsonValue, WebAuthnRegistrationResponseJSON, WebAuthnRequestOptionsJSON, WebAuthnTransport, WebAuthnUserVerification } from './webauthn-json'

/**
 * Códigos estables de {@link PasskeyError}, para mostrar al usuario un mensaje propio:
 *
 * | Código                       | Cuándo                                                                                              |
 * | ---------------------------- | --------------------------------------------------------------------------------------------------- |
 * | `PASSKEY_UNSUPPORTED`        | El navegador no tiene WebAuthn, la página no es un contexto seguro o falta la interfaz condicional. |
 * | `PASSKEY_CANCELLED`          | `NotAllowedError`: el usuario canceló, se agotó el tiempo o no había ninguna passkey válida.        |
 * | `PASSKEY_ALREADY_REGISTERED` | `InvalidStateError` al registrar: el autenticador ya tiene una passkey de `excludeCredentials`.    |
 * | `PASSKEY_ABORTED`            | `AbortError`: la señal se abortó o una ceremonia nueva sustituyó a esta.                            |
 * | `PASSKEY_SECURITY`           | `SecurityError`: el RP ID no corresponde al origen de la página. Es un error de configuración.     |
 * | `PASSKEY_NOT_SUPPORTED`      | `NotSupportedError`: ningún algoritmo o tipo de autenticador pedido está disponible.               |
 * | `PASSKEY_CONSTRAINT`         | `ConstraintError`: el autenticador no admite la verificación o la credencial descubrible exigidas. |
 * | `PASSKEY_INVALID_OPTIONS`    | Las opciones del servidor no son JSON de WebAuthn válido.                                          |
 * | `PASSKEY_UNKNOWN`            | Cualquier otro fallo; `cause` conserva el error original.                                          |
 *
 * @since 1.15.0
 * @example
 * ```ts
 * import type { PasskeyErrorCode } from "@meekojs/meeko/auth/client";
 *
 * const messages: Partial<Record<PasskeyErrorCode, string>> = {
 *   PASSKEY_CANCELLED: "No se usó ninguna passkey.",
 *   PASSKEY_ALREADY_REGISTERED: "Este dispositivo ya tiene una passkey para su cuenta.",
 * };
 * ```
 */
export type PasskeyErrorCode = 'PASSKEY_ABORTED' | 'PASSKEY_ALREADY_REGISTERED' | 'PASSKEY_CANCELLED' | 'PASSKEY_CONSTRAINT' | 'PASSKEY_INVALID_OPTIONS' | 'PASSKEY_NOT_SUPPORTED' | 'PASSKEY_SECURITY' | 'PASSKEY_UNKNOWN' | 'PASSKEY_UNSUPPORTED'

/**
 * Fallo de una ceremonia de passkey en el navegador (desde `1.15`), con un `code` estable (véase
 * {@link PasskeyErrorCode}) en lugar del `DOMException` del navegador, y el original en `cause`.
 *
 * @since 1.15.0
 * @example
 * ```ts
 * import { authenticateWithPasskey, PasskeyError } from "@meekojs/meeko/auth/client";
 *
 * try {
 *   await authenticateWithPasskey(options);
 * } catch (error) {
 *   if (error instanceof PasskeyError && error.code === "PASSKEY_CANCELLED") return; // el usuario cerró el diálogo
 *   throw error;
 * }
 * ```
 */
export class PasskeyError extends Error {
	/** Código estable del fallo. */
	readonly code: PasskeyErrorCode
	/**
	 * @param code Código estable del fallo.
	 * @param message Mensaje técnico, en inglés.
	 * @param options `cause`, el error original del navegador.
	 */
	constructor(code: PasskeyErrorCode, message: string, options?: { readonly cause?: unknown }) {
		super(message, options?.cause === undefined ? undefined : { cause: options.cause })
		this.name = 'PasskeyError'
		this.code = code
	}
}

/**
 * Opciones de {@link registerPasskey}.
 *
 * @since 1.15.0
 * @example
 * ```ts
 * import type { RegisterPasskeyOptions } from "@meekojs/meeko/auth/client";
 *
 * const options: RegisterPasskeyOptions = { signal: AbortSignal.timeout(120_000) };
 * ```
 */
export interface RegisterPasskeyOptions {
	/** Cancela la ceremonia; la promesa rechaza con `PASSKEY_ABORTED`. */
	readonly signal?: AbortSignal | undefined
}

/**
 * Opciones de {@link authenticateWithPasskey}.
 *
 * @since 1.15.0
 * @example
 * ```ts
 * import type { AuthenticateWithPasskeyOptions } from "@meekojs/meeko/auth/client";
 *
 * const options: AuthenticateWithPasskeyOptions = { conditional: true };
 * ```
 */
export interface AuthenticateWithPasskeyOptions {
	/**
	 * Interfaz condicional (`mediation: "conditional"`): el navegador ofrece las passkeys en el
	 * autocompletado de un campo con `autocomplete="username webauthn"` en lugar de abrir un diálogo,
	 * y la promesa queda pendiente hasta que el usuario elige una. Rechaza con `PASSKEY_UNSUPPORTED`
	 * si el navegador no la admite. Por defecto, `false`.
	 */
	readonly conditional?: boolean | undefined
	/** Cancela la ceremonia; la promesa rechaza con `PASSKEY_ABORTED`. */
	readonly signal?: AbortSignal | undefined
}

/** The static members of PublicKeyCredential, each of which may be missing in an older browser. */
interface CredentialStatics {
	isConditionalMediationAvailable?(): Promise<boolean>
	isUserVerifyingPlatformAuthenticatorAvailable?(): Promise<boolean>
	getClientCapabilities?(): Promise<Record<string, boolean | undefined>>
	parseCreationOptionsFromJSON?(options: unknown): PublicKeyCredentialCreationOptions
	parseRequestOptionsFromJSON?(options: unknown): PublicKeyCredentialRequestOptions
	signalUnknownCredential?(options: unknown): Promise<void>
	signalAllAcceptedCredentials?(options: unknown): Promise<void>
	signalCurrentUserDetails?(options: unknown): Promise<void>
}

function statics(): CredentialStatics | undefined {
	return typeof PublicKeyCredential === 'function' ? (PublicKeyCredential as unknown as CredentialStatics) : undefined
}

/**
 * Indica si el navegador puede crear y usar passkeys (desde `1.15`): existe `PublicKeyCredential`,
 * `navigator.credentials` y la página es un contexto seguro (HTTPS o `localhost`). Es síncrona y
 * devuelve `false` en el servidor durante el SSR.
 *
 * @returns `true` si WebAuthn está disponible.
 * @since 1.15.0
 * @example
 * ```ts
 * import { isPasskeySupported } from "@meekojs/meeko/auth/client";
 *
 * const showPasskeyButton = isPasskeySupported();
 * ```
 */
export function isPasskeySupported(): boolean {
	return typeof window !== 'undefined' && window.isSecureContext !== false && statics() !== undefined && typeof navigator.credentials?.create === 'function' && typeof navigator.credentials.get === 'function'
}

/**
 * Indica si el navegador admite la interfaz condicional (desde `1.15`): las passkeys en el
 * autocompletado del campo de usuario. Usa `PublicKeyCredential.getClientCapabilities()` cuando
 * existe y, si no, `isConditionalMediationAvailable()`.
 *
 * @returns `true` si `authenticateWithPasskey(options, { conditional: true })` puede usarse.
 * @since 1.15.0
 * @example
 * ```ts
 * import { authenticateWithPasskey, isConditionalMediationAvailable } from "@meekojs/meeko/auth/client";
 *
 * if (await isConditionalMediationAvailable()) {
 *   const response = await authenticateWithPasskey(await fetchLoginOptions(), { conditional: true });
 * }
 * ```
 */
export async function isConditionalMediationAvailable(): Promise<boolean> {
	if (!isPasskeySupported()) return false
	const credential = statics()!
	try {
		if (typeof credential.getClientCapabilities === 'function') {
			const capabilities = await credential.getClientCapabilities()
			if (typeof capabilities?.conditionalGet === 'boolean') return capabilities.conditionalGet
		}
		return typeof credential.isConditionalMediationAvailable === 'function' ? (await credential.isConditionalMediationAvailable()) === true : false
	} catch {
		return false
	}
}

/**
 * Indica si el dispositivo tiene un autenticador de plataforma con verificación del usuario
 * (Touch ID, Windows Hello, el bloqueo de pantalla de Android) (desde `1.15`), para ofrecer «Crear
 * una passkey en este dispositivo».
 *
 * @returns `true` si lo tiene.
 * @since 1.15.0
 * @example
 * ```ts
 * import { isPlatformAuthenticatorAvailable } from "@meekojs/meeko/auth/client";
 *
 * const suggestPasskey = await isPlatformAuthenticatorAvailable();
 * ```
 */
export async function isPlatformAuthenticatorAvailable(): Promise<boolean> {
	if (!isPasskeySupported()) return false
	try {
		return (await statics()!.isUserVerifyingPlatformAuthenticatorAvailable?.()) === true
	} catch {
		return false
	}
}

/** The ceremony in progress in this page: a new one aborts it, since browsers allow only one. */
let pending: AbortController | undefined

function beginCeremony(signal: AbortSignal | undefined): { readonly signal: AbortSignal; readonly end: () => void } {
	pending?.abort(new DOMException('A new WebAuthn ceremony replaced this one', 'AbortError'))
	const controller = new AbortController()
	pending = controller
	const forward = () => controller.abort(signal?.reason ?? new DOMException('The WebAuthn ceremony was aborted', 'AbortError'))
	if (signal?.aborted) forward()
	else signal?.addEventListener('abort', forward, { once: true })
	return {
		signal: controller.signal,
		end: () => {
			signal?.removeEventListener('abort', forward)
			if (pending === controller) pending = undefined
		},
	}
}

function errorName(error: unknown): string | undefined {
	return typeof error === 'object' && error !== null && typeof (error as { name?: unknown }).name === 'string' ? (error as { name: string }).name : undefined
}

function toPasskeyError(error: unknown, ceremony: 'create' | 'get', signal: AbortSignal): PasskeyError {
	if (error instanceof PasskeyError) return error
	// Browsers reject an aborted request with the signal's reason, whatever it is.
	if (signal.aborted && (error === signal.reason || errorName(error) === 'AbortError')) return new PasskeyError('PASSKEY_ABORTED', 'The passkey ceremony was aborted', { cause: error })
	switch (errorName(error)) {
		case 'NotAllowedError':
			return new PasskeyError('PASSKEY_CANCELLED', 'The passkey ceremony was cancelled, timed out or found no credential', { cause: error })
		case 'InvalidStateError':
			return ceremony === 'create' ? new PasskeyError('PASSKEY_ALREADY_REGISTERED', 'The authenticator already holds a passkey for this account', { cause: error }) : new PasskeyError('PASSKEY_UNKNOWN', 'The browser refused the passkey request', { cause: error })
		case 'AbortError':
			return new PasskeyError('PASSKEY_ABORTED', 'The passkey ceremony was aborted', { cause: error })
		case 'SecurityError':
			return new PasskeyError('PASSKEY_SECURITY', 'The RP ID does not match the origin of the page', { cause: error })
		case 'NotSupportedError':
			return new PasskeyError('PASSKEY_NOT_SUPPORTED', 'No requested algorithm or authenticator type is available', { cause: error })
		case 'ConstraintError':
			return new PasskeyError('PASSKEY_CONSTRAINT', 'The authenticator cannot satisfy the requested user verification or discoverable credential', { cause: error })
		default:
			return new PasskeyError('PASSKEY_UNKNOWN', 'The passkey ceremony failed', { cause: error })
	}
}

function invalidOptions(error?: unknown): PasskeyError {
	return new PasskeyError('PASSKEY_INVALID_OPTIONS', 'The WebAuthn options are not valid JSON options', error === undefined ? undefined : { cause: error })
}

function descriptorsFromJSON(list: WebAuthnCreationOptionsJSON['excludeCredentials']): PublicKeyCredentialDescriptor[] | undefined {
	return list?.map((descriptor) => ({ type: descriptor.type, id: fromBase64Url(descriptor.id), ...(descriptor.transports ? { transports: [...descriptor.transports] as AuthenticatorTransport[] } : {}) }))
}

function creationOptions(json: WebAuthnCreationOptionsJSON): PublicKeyCredentialCreationOptions {
	if (typeof json !== 'object' || json === null || typeof json.challenge !== 'string' || typeof json.user?.id !== 'string') throw invalidOptions()
	try {
		const parse = statics()?.parseCreationOptionsFromJSON
		if (typeof parse === 'function') return parse.call(PublicKeyCredential, json)
		const { challenge, user, excludeCredentials, ...rest } = json
		const excluded = descriptorsFromJSON(excludeCredentials)
		return { ...(rest as unknown as Omit<PublicKeyCredentialCreationOptions, 'challenge' | 'user'>), challenge: fromBase64Url(challenge), user: { ...user, id: fromBase64Url(user.id) }, ...(excluded ? { excludeCredentials: excluded } : {}) } as PublicKeyCredentialCreationOptions
	} catch (error) {
		throw invalidOptions(error)
	}
}

function requestOptions(json: WebAuthnRequestOptionsJSON): PublicKeyCredentialRequestOptions {
	if (typeof json !== 'object' || json === null || typeof json.challenge !== 'string') throw invalidOptions()
	try {
		const parse = statics()?.parseRequestOptionsFromJSON
		if (typeof parse === 'function') return parse.call(PublicKeyCredential, json)
		const { challenge, allowCredentials, ...rest } = json
		const allowed = descriptorsFromJSON(allowCredentials)
		return { ...(rest as unknown as Omit<PublicKeyCredentialRequestOptions, 'challenge'>), challenge: fromBase64Url(challenge), ...(allowed ? { allowCredentials: allowed } : {}) } as PublicKeyCredentialRequestOptions
	} catch (error) {
		throw invalidOptions(error)
	}
}

const base64UrlPattern = /^[A-Za-z0-9_-]+$/

/** Extension outputs with their binary values (such as `prf.results`) as base64url, like `toJSON()`. */
function jsonValue(value: unknown, depth = 0): unknown {
	if (value instanceof ArrayBuffer || ArrayBuffer.isView(value)) return toBase64Url(value)
	if (depth > 6 || typeof value !== 'object' || value === null) return value
	if (Array.isArray(value)) return value.map((item) => jsonValue(item, depth + 1))
	return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, jsonValue(item, depth + 1)]))
}

/** Whether a `toJSON()` result has the shape and the base64url fields the server expects. */
function validJSON(json: unknown, fields: readonly string[]): boolean {
	if (typeof json !== 'object' || json === null) return false
	const { id, rawId, response } = json as { id?: unknown; rawId?: unknown; response?: Record<string, unknown> }
	return typeof id === 'string' && base64UrlPattern.test(id) && rawId === id && typeof response === 'object' && response !== null && fields.every((field) => typeof response[field] === 'string' && base64UrlPattern.test(response[field] as string))
}

/** `toJSON()` when the browser has it and it returns well-formed JSON; some extensions replace it with a broken one. */
function nativeJSON(credential: PublicKeyCredential, fields: readonly string[]): unknown {
	const toJSON = (credential as { toJSON?: () => unknown }).toJSON
	if (typeof toJSON !== 'function') return undefined
	try {
		const json = toJSON.call(credential)
		return validJSON(json, fields) ? json : undefined
	} catch {
		return undefined
	}
}

function optional<T>(read: () => T): T | undefined {
	try {
		return read()
	} catch {
		return undefined
	}
}

function envelope(credential: PublicKeyCredential): Omit<WebAuthnAuthenticationResponseJSON, 'response'> {
	const attachment = credential.authenticatorAttachment
	return {
		id: credential.id,
		rawId: toBase64Url(credential.rawId),
		type: 'public-key',
		...(attachment ? { authenticatorAttachment: attachment } : {}),
		clientExtensionResults: (jsonValue(optional(() => credential.getClientExtensionResults()) ?? {}) ?? {}) as Record<string, WebAuthnJsonValue>,
	}
}

function registrationJSON(credential: PublicKeyCredential): WebAuthnRegistrationResponseJSON {
	const native = nativeJSON(credential, ['clientDataJSON', 'attestationObject'])
	if (native) return native as WebAuthnRegistrationResponseJSON
	const response = credential.response as AuthenticatorAttestationResponse
	const publicKey = optional(() => response.getPublicKey?.())
	const authenticatorData = optional(() => response.getAuthenticatorData?.())
	const publicKeyAlgorithm = optional(() => response.getPublicKeyAlgorithm?.())
	return {
		...envelope(credential),
		response: {
			clientDataJSON: toBase64Url(response.clientDataJSON),
			attestationObject: toBase64Url(response.attestationObject),
			transports: optional(() => response.getTransports?.()) ?? [],
			...(typeof publicKeyAlgorithm === 'number' ? { publicKeyAlgorithm } : {}),
			...(publicKey ? { publicKey: toBase64Url(publicKey) } : {}),
			...(authenticatorData ? { authenticatorData: toBase64Url(authenticatorData) } : {}),
		},
	}
}

function authenticationJSON(credential: PublicKeyCredential): WebAuthnAuthenticationResponseJSON {
	const native = nativeJSON(credential, ['clientDataJSON', 'authenticatorData', 'signature'])
	if (native) return native as WebAuthnAuthenticationResponseJSON
	const response = credential.response as AuthenticatorAssertionResponse
	return {
		...envelope(credential),
		response: {
			clientDataJSON: toBase64Url(response.clientDataJSON),
			authenticatorData: toBase64Url(response.authenticatorData),
			signature: toBase64Url(response.signature),
			...(response.userHandle && response.userHandle.byteLength > 0 ? { userHandle: toBase64Url(response.userHandle) } : {}),
		},
	}
}

function assertSupported(): void {
	if (!isPasskeySupported()) throw new PasskeyError('PASSKEY_UNSUPPORTED', 'WebAuthn is not available in this browser or context')
}

/**
 * Registra una passkey en el navegador (desde `1.15`): convierte las opciones JSON del servidor con
 * `PublicKeyCredential.parseCreationOptionsFromJSON` (o una conversión base64url propia en los
 * navegadores sin ella), llama a `navigator.credentials.create` y devuelve la respuesta en JSON con
 * `toJSON()` (o su equivalente), lista para enviarla a la ruta que llama a `verifyRegistration`.
 *
 * Una ceremonia pendiente de esta página, como una petición condicional del formulario de inicio de
 * sesión, se aborta antes de empezar: el navegador sólo admite una a la vez.
 *
 * @param options Las opciones de `createRegistrationOptions`.
 * @param settings `signal` para cancelar.
 * @returns La respuesta de registro en JSON.
 * @throws {PasskeyError} Con su código estable (véase {@link PasskeyErrorCode}).
 * @since 1.15.0
 * @example
 * ```ts
 * import { PasskeyError, registerPasskey } from "@meekojs/meeko/auth/client";
 *
 * async function addPasskey() {
 *   const options = await api.passkeys.registerOptions.post();
 *   try {
 *     const response = await registerPasskey(options);
 *     await api.passkeys.register.post({ body: response });
 *   } catch (error) {
 *     if (error instanceof PasskeyError && error.code === "PASSKEY_ALREADY_REGISTERED") return "Este dispositivo ya tiene una passkey.";
 *     throw error;
 *   }
 * }
 * ```
 * @see https://github.com/meekojs/meeko/blob/main/docs/framework-auth-passkeys.md
 */
export async function registerPasskey(options: WebAuthnCreationOptionsJSON, settings: RegisterPasskeyOptions = {}): Promise<WebAuthnRegistrationResponseJSON> {
	assertSupported()
	const publicKey = creationOptions(options)
	const ceremony = beginCeremony(settings.signal)
	try {
		const credential = await navigator.credentials.create({ publicKey, signal: ceremony.signal })
		if (!credential || credential.type !== 'public-key') throw new PasskeyError('PASSKEY_UNKNOWN', 'The browser returned no public key credential')
		return registrationJSON(credential as PublicKeyCredential)
	} catch (error) {
		throw toPasskeyError(error, 'create', ceremony.signal)
	} finally {
		ceremony.end()
	}
}

/**
 * Inicia sesión con una passkey (desde `1.15`): convierte las opciones JSON del servidor con
 * `PublicKeyCredential.parseRequestOptionsFromJSON` (o una conversión propia), llama a
 * `navigator.credentials.get` y devuelve la respuesta en JSON, lista para la ruta que llama a
 * `verifyAuthentication`.
 *
 * Con `conditional: true` usa la interfaz condicional: la promesa queda pendiente hasta que el
 * usuario elige una passkey del autocompletado. Cualquier ceremonia nueva de esta página (un botón
 * «Iniciar sesión con passkey», un registro) aborta la pendiente, que rechaza con
 * `PASSKEY_ABORTED`; ignore ese código en la petición condicional.
 *
 * @param options Las opciones de `createAuthenticationOptions`.
 * @param settings `conditional` y `signal`.
 * @returns La respuesta de autenticación en JSON.
 * @throws {PasskeyError} Con su código estable (véase {@link PasskeyErrorCode}).
 * @since 1.15.0
 * @example
 * ```ts
 * import { authenticateWithPasskey, isConditionalMediationAvailable, PasskeyError } from "@meekojs/meeko/auth/client";
 *
 * async function offerPasskeysInAutofill() {
 *   if (!(await isConditionalMediationAvailable())) return;
 *   try {
 *     const response = await authenticateWithPasskey(await api.passkeys.loginOptions.post(), { conditional: true });
 *     await api.passkeys.login.post({ body: response });
 *     location.assign("/dashboard");
 *   } catch (error) {
 *     if (error instanceof PasskeyError && error.code === "PASSKEY_ABORTED") return;
 *     throw error;
 *   }
 * }
 * ```
 * @see https://github.com/meekojs/meeko/blob/main/docs/framework-auth-passkeys.md
 */
export async function authenticateWithPasskey(options: WebAuthnRequestOptionsJSON, settings: AuthenticateWithPasskeyOptions = {}): Promise<WebAuthnAuthenticationResponseJSON> {
	assertSupported()
	if (settings.conditional && !(await isConditionalMediationAvailable())) throw new PasskeyError('PASSKEY_UNSUPPORTED', 'Conditional mediation is not available in this browser')
	const publicKey = requestOptions(options)
	const ceremony = beginCeremony(settings.signal)
	try {
		const credential = await navigator.credentials.get({ publicKey, signal: ceremony.signal, ...(settings.conditional ? { mediation: 'conditional' as CredentialMediationRequirement } : {}) })
		if (!credential || credential.type !== 'public-key') throw new PasskeyError('PASSKEY_UNKNOWN', 'The browser returned no public key credential')
		return authenticationJSON(credential as PublicKeyCredential)
	} catch (error) {
		throw toPasskeyError(error, 'get', ceremony.signal)
	} finally {
		ceremony.end()
	}
}

async function signal(method: 'signalAllAcceptedCredentials' | 'signalCurrentUserDetails' | 'signalUnknownCredential', options: object): Promise<boolean> {
	const call = statics()?.[method]
	if (typeof window === 'undefined' || typeof call !== 'function') return false
	try {
		await call.call(PublicKeyCredential, options)
		return true
	} catch {
		return false
	}
}

/**
 * Avisa al gestor de passkeys de que una credencial ya no existe en el servidor (Signal API,
 * desde `1.15`), para que deje de ofrecerla; por ejemplo, cuando un inicio de sesión llega con un ID
 * que la aplicación no conoce. Sólo actúa si el navegador tiene
 * `PublicKeyCredential.signalUnknownCredential`.
 *
 * @param options RP ID e ID de la credencial en base64url.
 * @returns `true` si el navegador recibió el aviso; `false` si no lo admite o lo rechazó. Nunca lanza.
 * @since 1.15.0
 * @example
 * ```ts
 * import { signalUnknownCredential } from "@meekojs/meeko/auth/client";
 *
 * await signalUnknownCredential({ rpId: "example.com", credentialId: response.id });
 * ```
 */
export function signalUnknownCredential(options: { readonly rpId: string; readonly credentialId: string }): Promise<boolean> {
	return signal('signalUnknownCredential', { rpId: options.rpId, credentialId: options.credentialId })
}

/**
 * Comunica al gestor de passkeys la lista completa de credenciales vigentes de un usuario (Signal
 * API, desde `1.15`), para que oculte las que se borraron desde otro dispositivo. Llámelo tras
 * iniciar sesión o al borrar una passkey en los ajustes de la cuenta.
 *
 * @param options RP ID, _user handle_ y los IDs de todas sus credenciales, en base64url.
 * @returns `true` si el navegador recibió el aviso; `false` si no lo admite o lo rechazó. Nunca lanza.
 * @since 1.15.0
 * @example
 * ```ts
 * import { signalAllAcceptedCredentials } from "@meekojs/meeko/auth/client";
 *
 * await signalAllAcceptedCredentials({ rpId: "example.com", userId: account.userHandle, allAcceptedCredentialIds: account.passkeys.map((passkey) => passkey.id) });
 * ```
 */
export function signalAllAcceptedCredentials(options: { readonly rpId: string; readonly userId: string; readonly allAcceptedCredentialIds: readonly string[] }): Promise<boolean> {
	return signal('signalAllAcceptedCredentials', { rpId: options.rpId, userId: options.userId, allAcceptedCredentialIds: [...options.allAcceptedCredentialIds] })
}

/**
 * Actualiza en el gestor de passkeys el nombre y el nombre visible de un usuario (Signal API, desde
 * `1.15`), por ejemplo tras cambiar su correo.
 *
 * @param options RP ID, _user handle_ en base64url, `name` y `displayName`.
 * @returns `true` si el navegador recibió el aviso; `false` si no lo admite o lo rechazó. Nunca lanza.
 * @since 1.15.0
 * @example
 * ```ts
 * import { signalCurrentUserDetails } from "@meekojs/meeko/auth/client";
 *
 * await signalCurrentUserDetails({ rpId: "example.com", userId: account.userHandle, name: account.email, displayName: account.name });
 * ```
 */
export function signalCurrentUserDetails(options: { readonly rpId: string; readonly userId: string; readonly name: string; readonly displayName: string }): Promise<boolean> {
	return signal('signalCurrentUserDetails', { rpId: options.rpId, userId: options.userId, name: options.name, displayName: options.displayName })
}
