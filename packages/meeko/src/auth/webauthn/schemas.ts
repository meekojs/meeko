import type { Schema } from '../../server/schema'
import type { WebAuthnAuthenticationResponseJSON, WebAuthnCreationOptionsJSON, WebAuthnRegistrationResponseJSON, WebAuthnRequestOptionsJSON } from '../client/webauthn-json'

import { hints, requirements, transports } from './options'

/** Largest string field of a response: a 64 KiB attestation object in base64url. */
const maxFieldLength = 90_000
const base64UrlPattern = /^[A-Za-z0-9_-]*$/

type Issue = { readonly message: string; readonly path: readonly string[] }

function field(value: Record<string, unknown>, key: string, path: readonly string[], issues: Issue[], optional = false): void {
	const item = value[key]
	if (item === undefined && optional) return
	if (typeof item !== 'string' || item.length > maxFieldLength || !base64UrlPattern.test(item)) issues.push({ message: 'Expected a base64url string', path: [...path, key] })
}

function envelope(value: unknown, issues: Issue[]): Record<string, unknown> | undefined {
	if (typeof value !== 'object' || value === null || Array.isArray(value)) {
		issues.push({ message: 'Expected a WebAuthn credential object', path: [] })
		return undefined
	}
	const body = value as Record<string, unknown>
	field(body, 'id', [], issues)
	field(body, 'rawId', [], issues)
	if (body.type !== 'public-key') issues.push({ message: 'Expected "public-key"', path: ['type'] })
	if (body.clientExtensionResults !== undefined && (typeof body.clientExtensionResults !== 'object' || body.clientExtensionResults === null || Array.isArray(body.clientExtensionResults))) issues.push({ message: 'Expected an object', path: ['clientExtensionResults'] })
	if (body.authenticatorAttachment !== undefined && body.authenticatorAttachment !== null && typeof body.authenticatorAttachment !== 'string') issues.push({ message: 'Expected a string', path: ['authenticatorAttachment'] })
	const inner = body.response
	if (typeof inner !== 'object' || inner === null || Array.isArray(inner)) {
		issues.push({ message: 'Expected an object', path: ['response'] })
		return undefined
	}
	field(inner as Record<string, unknown>, 'clientDataJSON', ['response'], issues)
	return inner as Record<string, unknown>
}

function schema<T>(check: (value: unknown, issues: Issue[]) => void): Schema<T> {
	return {
		'~standard': {
			version: 1,
			validate: (value) => {
				const issues: Issue[] = []
				check(value, issues)
				return issues.length > 0 ? { issues } : { value: value as T }
			},
		},
	}
}

/**
 * Schema (Standard Schema v1) del cuerpo de una ruta que recibe la respuesta de `registerPasskey`
 * (desde `1.15`). Sólo comprueba la forma (los campos de texto en base64url y sus tamaños) para
 * responder `400` pronto y tipar `body` y el cliente `api`; la verificación criptográfica completa
 * es la de `verifyRegistration`.
 *
 * @since 1.15.0
 * @example
 * ```ts
 * // server/api/passkeys/register.post.ts
 * import { verifyRegistration, webAuthnRegistrationResponse } from "@meekojs/meeko/auth";
 *
 * export default defineApiRoute({
 *   auth: "required",
 *   body: webAuthnRegistrationResponse,
 *   handler: async ({ body, context }) => {
 *     const { challenge } = await challenges.consume(context, "registration", body);
 *     const { credential } = await verifyRegistration(relyingParty, { response: body, expectedChallenge: challenge });
 *     return { id: credential.id };
 *   },
 * });
 * ```
 */
export const webAuthnRegistrationResponse: Schema<WebAuthnRegistrationResponseJSON> = schema<WebAuthnRegistrationResponseJSON>((value, issues) => {
	const inner = envelope(value, issues)
	if (!inner) return
	field(inner, 'attestationObject', ['response'], issues)
	field(inner, 'authenticatorData', ['response'], issues, true)
	field(inner, 'publicKey', ['response'], issues, true)
	if (inner.transports !== undefined && (!Array.isArray(inner.transports) || inner.transports.length > 16 || !inner.transports.every((transport) => typeof transport === 'string' && transport.length <= 32))) issues.push({ message: 'Expected a list of transports', path: ['response', 'transports'] })
	if (inner.publicKeyAlgorithm !== undefined && !Number.isInteger(inner.publicKeyAlgorithm)) issues.push({ message: 'Expected an integer', path: ['response', 'publicKeyAlgorithm'] })
})

/**
 * Schema (Standard Schema v1) del cuerpo de una ruta que recibe la respuesta de
 * `authenticateWithPasskey` (desde `1.15`). Sólo comprueba la forma; la verificación completa es la
 * de `verifyAuthentication`.
 *
 * @since 1.15.0
 * @example
 * ```ts
 * // server/api/passkeys/login.post.ts
 * import { readWebAuthnCredentialId, webAuthnAuthenticationResponse } from "@meekojs/meeko/auth";
 *
 * export default defineApiRoute({
 *   body: webAuthnAuthenticationResponse,
 *   handler: async ({ body }) => ({ id: readWebAuthnCredentialId(body) }),
 * });
 * ```
 */
export const webAuthnAuthenticationResponse: Schema<WebAuthnAuthenticationResponseJSON> = schema<WebAuthnAuthenticationResponseJSON>((value, issues) => {
	const inner = envelope(value, issues)
	if (!inner) return
	field(inner, 'authenticatorData', ['response'], issues)
	field(inner, 'signature', ['response'], issues)
	if (inner.userHandle !== null) field(inner, 'userHandle', ['response'], issues, true)
})

const attachments: ReadonlySet<string> = new Set(['cross-platform', 'platform'])
const attestations: ReadonlySet<string> = new Set(['direct', 'enterprise', 'indirect', 'none'])

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value)
const isListOf = (value: unknown, allowed: ReadonlySet<string>): boolean => Array.isArray(value) && value.every((item) => typeof item === 'string' && allowed.has(item))

function record(value: Record<string, unknown>, key: string, issues: Issue[]): Record<string, unknown> | undefined {
	const item = value[key]
	if (isRecord(item)) return item
	issues.push({ message: 'Expected an object', path: [key] })
	return undefined
}

function text(value: Record<string, unknown>, key: string, path: readonly string[], issues: Issue[]): void {
	if (typeof value[key] !== 'string') issues.push({ message: 'Expected a string', path: [...path, key] })
}

/** An optional member with one of the values that WebAuthn defines for it. */
function choice(value: Record<string, unknown>, key: string, allowed: ReadonlySet<string>, path: readonly string[], issues: Issue[]): void {
	const item = value[key]
	if (item !== undefined && !(typeof item === 'string' && allowed.has(item))) issues.push({ message: `Expected ${[...allowed].join(', ')}`, path: [...path, key] })
}

/** An optional list of credential descriptors. */
function credentials(value: Record<string, unknown>, key: string, issues: Issue[]): void {
	const item = value[key]
	const isDescriptor = (entry: unknown): boolean => isRecord(entry) && entry.type === 'public-key' && typeof entry.id === 'string' && base64UrlPattern.test(entry.id) && (entry.transports === undefined || isListOf(entry.transports, transports))
	if (item !== undefined && !(Array.isArray(item) && item.every(isDescriptor))) issues.push({ message: 'Expected a list of credential descriptors', path: [key] })
}

/** The members that the options of both ceremonies share. */
function ceremonyOptions(value: unknown, issues: Issue[]): Record<string, unknown> | undefined {
	if (!isRecord(value)) {
		issues.push({ message: 'Expected WebAuthn options', path: [] })
		return undefined
	}
	field(value, 'challenge', [], issues)
	if (value.timeout !== undefined && !Number.isFinite(value.timeout)) issues.push({ message: 'Expected a number of milliseconds', path: ['timeout'] })
	if (value.hints !== undefined && !isListOf(value.hints, hints)) issues.push({ message: 'Expected a list of hints', path: ['hints'] })
	if (value.extensions !== undefined) record(value, 'extensions', issues)
	return value
}

/**
 * Schema (Standard Schema v1) de la respuesta de una ruta que devuelve las opciones de
 * `createRegistrationOptions` (desde `2.3`): el `response` que `meeko check` exige a toda ruta de
 * API. Con él, `api.passkeys.registerOptions.post()` devuelve lo que acepta `registerPasskey`.
 * Comprueba la forma y deja pasar el objeto entero, sin quitar ni cambiar campos.
 *
 * @since 2.3.0
 * @example
 * ```ts
 * // server/api/passkeys/register-options.post.ts
 * import { createRegistrationOptions, webAuthnRegistrationOptions } from "@meekojs/meeko/auth";
 *
 * export default defineApiRoute({
 *   auth: "required",
 *   response: webAuthnRegistrationOptions,
 *   handler: async ({ context }) => {
 *     const options = createRegistrationOptions(relyingParty, { user: await currentPasskeyUser(context) });
 *     await challenges.save(context, "registration", options.challenge);
 *     return options;
 *   },
 * });
 * ```
 * @see https://meekojs.com/docs/framework-auth-passkeys
 */
export const webAuthnRegistrationOptions: Schema<WebAuthnCreationOptionsJSON> = schema<WebAuthnCreationOptionsJSON>((value, issues) => {
	const options = ceremonyOptions(value, issues)
	if (!options) return
	const rp = record(options, 'rp', issues)
	if (rp) for (const key of ['id', 'name']) text(rp, key, ['rp'], issues)
	const user = record(options, 'user', issues)
	if (user) {
		field(user, 'id', ['user'], issues)
		for (const key of ['name', 'displayName']) text(user, key, ['user'], issues)
	}
	const algorithms = options.pubKeyCredParams
	if (!Array.isArray(algorithms) || !algorithms.every((entry) => isRecord(entry) && entry.type === 'public-key' && Number.isInteger(entry.alg))) issues.push({ message: 'Expected a list of public key algorithms', path: ['pubKeyCredParams'] })
	credentials(options, 'excludeCredentials', issues)
	const selection = options.authenticatorSelection === undefined ? undefined : record(options, 'authenticatorSelection', issues)
	if (selection) {
		const path = ['authenticatorSelection']
		choice(selection, 'authenticatorAttachment', attachments, path, issues)
		choice(selection, 'residentKey', requirements, path, issues)
		choice(selection, 'userVerification', requirements, path, issues)
		if (selection.requireResidentKey !== undefined && typeof selection.requireResidentKey !== 'boolean') issues.push({ message: 'Expected a boolean', path: [...path, 'requireResidentKey'] })
	}
	choice(options, 'attestation', attestations, [], issues)
})

/**
 * Schema (Standard Schema v1) de la respuesta de una ruta que devuelve las opciones de
 * `createAuthenticationOptions` (desde `2.3`). Con él, `api.passkeys.loginOptions.post()` devuelve
 * lo que acepta `authenticateWithPasskey`. Comprueba la forma y deja pasar el objeto entero, como
 * {@link webAuthnRegistrationOptions}.
 *
 * @since 2.3.0
 * @example
 * ```ts
 * // server/api/passkeys/login-options.post.ts
 * import { createAuthenticationOptions, webAuthnAuthenticationOptions } from "@meekojs/meeko/auth";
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
export const webAuthnAuthenticationOptions: Schema<WebAuthnRequestOptionsJSON> = schema<WebAuthnRequestOptionsJSON>((value, issues) => {
	const options = ceremonyOptions(value, issues)
	if (!options) return
	if (options.rpId !== undefined) text(options, 'rpId', [], issues)
	credentials(options, 'allowCredentials', issues)
	choice(options, 'userVerification', requirements, [], issues)
})
