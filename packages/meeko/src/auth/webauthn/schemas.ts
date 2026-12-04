import type { Schema } from '../../server/schema'
import type { WebAuthnAuthenticationResponseJSON, WebAuthnRegistrationResponseJSON } from '../client/webauthn-json'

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
