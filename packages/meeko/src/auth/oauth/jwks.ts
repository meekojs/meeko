import type { HttpOptions } from './http'
import type { JwsAlgorithm, ParsedJws, PublicJwk } from './jose'

import { idTokenError, OAuthError } from './errors'
import { isJsonObject, requestJson } from './http'
import { importVerificationKey, keyAccepts, verifySignature } from './jose'

/** Timing of the JWKS cache; `ttlMs` must not be shorter than `cooldownMs`. */
export interface JwksTiming {
	/** How long a fetched JWKS is used before it is fetched again. */
	readonly ttlMs: number
	/** Minimum time between two fetches of the same JWKS, also for an unknown `kid`. */
	readonly cooldownMs: number
	/**
	 * How long after `ttlMs` the keys already fetched keep verifying while every refetch fails
	 * (stale-if-error); 0 disables it. Never used for a `kid` the cached set does not have.
	 */
	readonly staleIfErrorMs: number
}

const maxJwksBytes = 256 * 1024
const maxKeys = 100
/** At most this many JWKS URIs are cached per client; the oldest is dropped first. */
const maxEntries = 64

interface JwksEntry {
	keys: readonly PublicJwk[]
	/** When `keys` was fetched, or `-Infinity` before the first fetch succeeds. */
	fetchedAt: number
	/** When the last fetch started, successful or not: the cooldown counts from here. */
	attemptedAt: number
	pending: Promise<void> | undefined
	/** Imported keys by their position in `keys` and the algorithm, reused until the next fetch. */
	imported: Map<string, Promise<CryptoKey>>
}

/** The members of a JWK the client reads, or `undefined` if it is not a usable JWK. */
function publicJwk(value: unknown): PublicJwk | undefined {
	if (!isJsonObject(value) || typeof value.kty !== 'string') return undefined
	const strings = ['kid', 'use', 'alg', 'crv', 'n', 'e', 'x', 'y'] as const
	for (const name of strings) if (value[name] !== undefined && typeof value[name] !== 'string') return undefined
	if (value.key_ops !== undefined && !(Array.isArray(value.key_ops) && value.key_ops.every((op) => typeof op === 'string'))) return undefined
	return value as unknown as PublicJwk
}

/**
 * The JWKS of the providers, by `jwks_uri`. A set is fetched on first use and again after `ttlMs`;
 * a token whose `kid` (or, without `kid`, whose algorithm) matches no key forces a new fetch, at most
 * once per `cooldownMs` per URI, so a flood of forged tokens cannot turn into a flood of requests to
 * the provider. Concurrent fetches of the same URI share one request (single flight). A fetch that
 * fails never grants access by itself: without usable keys the verification fails. A set past its
 * `ttlMs` keeps verifying for `staleIfErrorMs` more while the provider cannot be reached, so a short
 * outage of the JWKS endpoint does not stop every login; a token whose key is not in that set still
 * needs a successful fetch.
 */
export class JwksCache {
	private readonly entries = new Map<string, JwksEntry>()
	constructor(
		private readonly http: HttpOptions,
		private readonly timing: JwksTiming,
		private readonly now: () => number,
	) {}

	/**
	 * Verifies the signature of `jws` with a key of the JWKS at `uri`.
	 * @throws {OAuthError} `OAUTH_INVALID_ID_TOKEN` with reason `key` or `signature`, or the error of
	 * the fetch.
	 */
	async verify(uri: string, jws: ParsedJws, signal: AbortSignal | undefined): Promise<void> {
		let entry = this.entry(uri)
		const age = this.now() - entry.fetchedAt
		if (age >= this.timing.ttlMs) {
			// Stale-if-error: keys fetched recently enough keep verifying while the refetch fails.
			const stale = entry.keys.length > 0 && age < this.timing.ttlMs + this.timing.staleIfErrorMs
			// A JWKS endpoint that keeps failing is asked at most once per cooldown, too.
			if (this.now() - entry.attemptedAt < this.timing.cooldownMs && !entry.pending) {
				if (!stale) throw new OAuthError('OAUTH_PROVIDER_UNAVAILABLE', 'the JWKS could not be fetched; retrying after the cooldown')
			} else await this.refresh(uri, entry, signal, !stale)
		}
		let candidates = this.select(entry, jws.alg, jws.kid)
		if (candidates.length === 0) {
			// Key rotation: the provider may have published a key after the last fetch.
			if (this.now() - entry.attemptedAt >= this.timing.cooldownMs || entry.pending) {
				await this.refresh(uri, entry, signal, false)
				entry = this.entry(uri)
				candidates = this.select(entry, jws.alg, jws.kid)
			}
			if (candidates.length === 0) throw idTokenError('key', jws.kid === undefined ? `no key of the JWKS accepts ${jws.alg}` : `no key of the JWKS has that kid for ${jws.alg}`)
		}
		for (const index of candidates) {
			const cacheKey = `${String(index)}:${jws.alg}`
			let imported = entry.imported.get(cacheKey)
			if (!imported) {
				imported = importVerificationKey(entry.keys[index]!, jws.alg)
				entry.imported.set(cacheKey, imported)
			}
			let key: CryptoKey
			try {
				key = await imported
			} catch {
				entry.imported.delete(cacheKey)
				continue
			}
			if (await verifySignature(jws, key)) return
		}
		throw idTokenError('signature', 'the signature does not verify')
	}

	private entry(uri: string): JwksEntry {
		let entry = this.entries.get(uri)
		if (!entry) {
			if (this.entries.size >= maxEntries) this.entries.delete(this.entries.keys().next().value!)
			entry = { keys: [], fetchedAt: -Infinity, attemptedAt: -Infinity, pending: undefined, imported: new Map() }
			this.entries.set(uri, entry)
		}
		return entry
	}

	/** Positions of the keys that may verify a token with `alg` and `kid`. */
	private select(entry: JwksEntry, alg: JwsAlgorithm, kid: string | undefined): number[] {
		const result: number[] = []
		entry.keys.forEach((key, index) => {
			if (kid !== undefined && key.kid !== kid) return
			if (keyAccepts(key, alg)) result.push(index)
		})
		return result
	}

	/**
	 * Fetches the JWKS once for all concurrent callers. `required`: a failure throws (an expired cache
	 * without stale keys to fall back on).
	 */
	private async refresh(uri: string, entry: JwksEntry, signal: AbortSignal | undefined, required: boolean): Promise<void> {
		entry.pending ??= this.fetchKeys(uri, entry).finally(() => {
			entry.pending = undefined
		})
		try {
			await entry.pending
		} catch (error) {
			// An unknown kid with a failed refetch is still a token without a usable key.
			if (required || !(error instanceof OAuthError)) throw error
			if (signal?.aborted) throw signal.reason
		}
	}

	private async fetchKeys(uri: string, entry: JwksEntry): Promise<void> {
		entry.attemptedAt = this.now()
		// Not bound to one caller's signal: the fetch is shared by every request waiting on it.
		const { body } = await requestJson(this.http, { endpoint: 'jwks', url: uri, maxBytes: maxJwksBytes })
		if (!isJsonObject(body) || !Array.isArray(body.keys)) throw new OAuthError('OAUTH_INVALID_PROVIDER_RESPONSE', 'the JWKS has no keys array')
		if (body.keys.length > maxKeys) throw new OAuthError('OAUTH_INVALID_PROVIDER_RESPONSE', `the JWKS has more than ${maxKeys} keys`)
		entry.keys = body.keys.map(publicJwk).filter((key): key is PublicJwk => key !== undefined)
		entry.fetchedAt = this.now()
		entry.imported = new Map()
		// Most recently fetched last, so the oldest entry is the one dropped when the cache is full.
		this.entries.delete(uri)
		this.entries.set(uri, entry)
	}
}
