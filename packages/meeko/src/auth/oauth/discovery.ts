import type { HttpOptions } from './http'

import { OAuthError } from './errors'
import { isJsonObject, providerUrl, requestJson } from './http'

/** The endpoints and capabilities of a provider, from discovery or from a preset. */
export interface ProviderMetadata {
	/** `issuer` of the discovery document, exactly as configured (a template for Entra ID `common`). */
	readonly issuer: string
	readonly authorizationEndpoint: string
	readonly tokenEndpoint: string
	readonly jwksUri: string | undefined
	readonly userinfoEndpoint: string | undefined
	readonly revocationEndpoint: string | undefined
	readonly endSessionEndpoint: string | undefined
	/** `id_token_signing_alg_values_supported`, or `undefined` when the provider does not list them. */
	readonly idTokenAlgorithms: readonly string[] | undefined
	/** RFC 9207: the provider always sends `iss` in its authorization responses. */
	readonly issuerParameterSupported: boolean
}

const maxDiscoveryBytes = 64 * 1024
/** A failed discovery is not retried for this long, so an outage does not multiply the requests. */
const failureCooldownMs = 5000
const maxEntries = 64

interface DiscoveryEntry {
	value: ProviderMetadata | undefined
	fetchedAt: number
	failedAt: number
	failure: unknown
	pending: Promise<ProviderMetadata> | undefined
}

/** An optional endpoint: a valid provider URL, or `undefined` (also when malformed). */
function optionalEndpoint(value: unknown): string | undefined {
	return providerUrl(value)?.href
}

/** The URL of the discovery document of an issuer (OIDC Discovery §4: without its final `/`). */
export function discoveryUrlOf(issuer: string): string {
	return `${issuer.replace(/\/$/, '')}/.well-known/openid-configuration`
}

/**
 * Validates a discovery document: its `issuer` must be exactly `expectedIssuer` (a document that
 * names another issuer is an attack or a misconfiguration, OIDC Discovery §4.3), and its
 * authorization, token and JWKS endpoints must be `https:` URLs.
 */
export function parseMetadata(body: unknown, expectedIssuer: string): ProviderMetadata {
	if (!isJsonObject(body)) throw new OAuthError('OAUTH_INVALID_PROVIDER_RESPONSE', 'the discovery document is not a JSON object')
	if (body.issuer !== expectedIssuer) throw new OAuthError('OAUTH_INVALID_PROVIDER_RESPONSE', `the discovery document names another issuer than ${expectedIssuer}`)
	const authorizationEndpoint = providerUrl(body.authorization_endpoint)
	const tokenEndpoint = providerUrl(body.token_endpoint)
	const jwksUri = providerUrl(body.jwks_uri)
	if (!authorizationEndpoint || !tokenEndpoint || !jwksUri) throw new OAuthError('OAUTH_INVALID_PROVIDER_RESPONSE', 'the discovery document lacks a valid authorization_endpoint, token_endpoint or jwks_uri')
	const algorithms = body.id_token_signing_alg_values_supported
	return {
		issuer: expectedIssuer,
		authorizationEndpoint: authorizationEndpoint.href,
		tokenEndpoint: tokenEndpoint.href,
		jwksUri: jwksUri.href,
		userinfoEndpoint: optionalEndpoint(body.userinfo_endpoint),
		revocationEndpoint: optionalEndpoint(body.revocation_endpoint),
		endSessionEndpoint: optionalEndpoint(body.end_session_endpoint),
		idTokenAlgorithms: Array.isArray(algorithms) ? algorithms.filter((alg): alg is string => typeof alg === 'string') : undefined,
		issuerParameterSupported: body.authorization_response_iss_parameter_supported === true,
	}
}

/**
 * Discovery documents by URL and expected issuer, kept `ttlMs`. Concurrent requests share one fetch
 * (single flight); a failure is remembered for a few seconds and never cached as a document. A
 * document past its `ttlMs` is still served for `staleIfErrorMs` more while the refetch fails.
 */
export class DiscoveryCache {
	private readonly entries = new Map<string, DiscoveryEntry>()
	constructor(
		private readonly http: HttpOptions,
		private readonly ttlMs: number,
		private readonly now: () => number,
		private readonly staleIfErrorMs = 0,
	) {}

	/** The validated metadata at `url`, from the cache or fetched. */
	async get(url: string, expectedIssuer: string): Promise<ProviderMetadata> {
		const key = `${url}\u0000${expectedIssuer}`
		let entry = this.entries.get(key)
		if (!entry) {
			if (this.entries.size >= maxEntries) this.entries.delete(this.entries.keys().next().value!)
			entry = { value: undefined, fetchedAt: -Infinity, failedAt: -Infinity, failure: undefined, pending: undefined }
			this.entries.set(key, entry)
		}
		const now = this.now()
		if (entry.value && now - entry.fetchedAt < this.ttlMs) return entry.value
		// Stale-if-error: the last validated document, while the provider fails to serve a new one.
		const stale = entry.value && now - entry.fetchedAt < this.ttlMs + this.staleIfErrorMs ? entry.value : undefined
		const orStale = (pending: Promise<ProviderMetadata>): Promise<ProviderMetadata> =>
			stale
				? pending.catch((error: unknown) => {
						if (error instanceof OAuthError) return stale
						throw error
					})
				: pending
		if (entry.pending) return orStale(entry.pending)
		if (now - entry.failedAt < failureCooldownMs) {
			if (stale) return stale
			throw entry.failure
		}
		const current = entry
		current.pending = (async () => {
			try {
				// Shared by every waiting request, so not bound to one caller's signal.
				const { body } = await requestJson(this.http, { endpoint: 'discovery', url, maxBytes: maxDiscoveryBytes })
				const value = parseMetadata(body, expectedIssuer)
				current.value = value
				current.fetchedAt = this.now()
				return value
			} catch (error) {
				current.failedAt = this.now()
				current.failure = error
				throw error
			} finally {
				current.pending = undefined
			}
		})()
		return orStale(current.pending)
	}
}
