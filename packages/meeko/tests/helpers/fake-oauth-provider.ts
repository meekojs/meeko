// An in-process OAuth 2 / OpenID Connect provider for the tests of `@meekojs/meeko/auth`: keys made
// with Web Crypto, JWTs signed here, and discovery, JWKS, token, userinfo and revocation endpoints
// served through an injected `fetch`. No network.
import type { OAuthRequestContext } from '../../src/auth/oauth/client'

import { encodeBase64Url } from '../../src/server/runtime/base64url'
import { ResponseState } from '../../src/server/runtime/cookies'

export type TestAlgorithm = 'RS256' | 'RS384' | 'RS512' | 'PS256' | 'PS384' | 'PS512' | 'ES256' | 'ES384' | 'EdDSA' | 'HS256'

const encoder = new TextEncoder()
const b64 = (value: unknown): string => encodeBase64Url(encoder.encode(typeof value === 'string' ? value : JSON.stringify(value)))

export interface TestKey {
	readonly kid: string
	readonly alg: TestAlgorithm
	readonly privateKey: CryptoKey
	/** What the JWKS publishes for it. */
	jwk: Record<string, unknown>
}

function generateParams(alg: TestAlgorithm): { generate: RsaHashedKeyGenParams | EcKeyGenParams | Algorithm; sign: AlgorithmIdentifier | RsaPssParams | EcdsaParams } {
	const hash = `SHA-${alg.slice(2)}`
	if (alg.startsWith('RS')) return { generate: { name: 'RSASSA-PKCS1-v1_5', modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash }, sign: { name: 'RSASSA-PKCS1-v1_5' } }
	if (alg.startsWith('PS')) return { generate: { name: 'RSA-PSS', modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash }, sign: { name: 'RSA-PSS', saltLength: Number(alg.slice(2)) / 8 } }
	if (alg === 'ES256') return { generate: { name: 'ECDSA', namedCurve: 'P-256' }, sign: { name: 'ECDSA', hash: 'SHA-256' } }
	if (alg === 'ES384') return { generate: { name: 'ECDSA', namedCurve: 'P-384' }, sign: { name: 'ECDSA', hash: 'SHA-384' } }
	if (alg === 'EdDSA') return { generate: { name: 'Ed25519' }, sign: { name: 'Ed25519' } }
	return { generate: { name: 'HMAC', hash: 'SHA-256' }, sign: { name: 'HMAC' } }
}

/** A key pair and its public JWK. */
export async function generateKey(alg: TestAlgorithm, kid: string, options: { modulusLength?: number } = {}): Promise<TestKey> {
	const params = generateParams(alg)
	const generate = options.modulusLength ? { ...(params.generate as RsaHashedKeyGenParams), modulusLength: options.modulusLength } : params.generate
	const pair = (await crypto.subtle.generateKey(generate, true, ['sign', 'verify'])) as CryptoKeyPair | CryptoKey
	if (!('privateKey' in pair)) return { kid, alg, privateKey: pair, jwk: { kty: 'oct', kid, k: 'x' } }
	const exported = (await crypto.subtle.exportKey('jwk', pair.publicKey)) as Record<string, unknown>
	const jwk: Record<string, unknown> = { kty: exported.kty, kid, use: 'sig', alg }
	for (const member of ['n', 'e', 'crv', 'x', 'y']) if (exported[member] !== undefined) jwk[member] = exported[member]
	return { kid, alg, privateKey: pair.privateKey, jwk }
}

/** Signs a compact JWS with any header: the tests forge tokens with it too. */
export async function signJwt(key: TestKey, payload: Record<string, unknown>, header: Record<string, unknown> = {}): Promise<string> {
	const input = `${b64({ alg: key.alg, kid: key.kid, typ: 'JWT', ...header })}.${b64(payload)}`
	const signature = new Uint8Array(await crypto.subtle.sign(generateParams(key.alg).sign, key.privateKey, encoder.encode(input)))
	return `${input}.${encodeBase64Url(signature)}`
}

/** `at_hash` of an access token for a SHA-256 algorithm. */
export async function atHash(accessToken: string): Promise<string> {
	const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', encoder.encode(accessToken)))
	return encodeBase64Url(digest.subarray(0, 16))
}

interface IssuedCode {
	readonly clientId: string
	readonly redirectUri: string
	readonly challenge: string
	readonly nonce: string | undefined
	readonly scope: string
	readonly maxAge: string | null
}

export interface RecordedRequest {
	readonly url: string
	readonly method: string
	readonly headers: Headers
	readonly body: URLSearchParams | undefined
}

export interface FakeProviderOptions {
	readonly issuer?: string
	readonly clientId?: string
	readonly clientSecret?: string
	readonly alg?: TestAlgorithm
	/** Paths of the endpoints, on the issuer's origin. */
	readonly discoveryUrl?: string
}

/** An OpenID provider in memory. Mutate its fields to make it misbehave. */
export class FakeProvider {
	issuer: string
	clientId: string
	clientSecret: string | undefined
	keys: TestKey[] = []
	/** The key that signs new ID tokens. */
	signingKey!: TestKey
	readonly requests: RecordedRequest[] = []
	readonly codes = new Map<string, IssuedCode>()
	/** Overrides of the discovery document (`undefined` removes a member). */
	metadata: Record<string, unknown> = {}
	/** Changes the claims of the next ID tokens. */
	claims: (claims: Record<string, unknown>) => Record<string, unknown> = (claims) => claims
	/** Replaces the whole ID token. */
	idToken: ((claims: Record<string, unknown>) => Promise<string>) | undefined
	/** Changes the token response. */
	tokenResponse: (body: Record<string, unknown>) => Record<string, unknown> = (body) => body
	/** Replaces any response, by path. */
	readonly overrides = new Map<string, (request: Request) => Response | Promise<Response>>()
	userinfo: Record<string, unknown> | undefined
	readonly revoked: string[] = []
	authTime: number | undefined
	/** Sends `iss` in the authorization response. */
	sendIss = false
	clock: () => number = () => Date.now()
	private counter = 0
	private readonly discoveryUrl: string

	constructor(options: FakeProviderOptions = {}) {
		this.issuer = options.issuer ?? 'https://idp.example'
		this.clientId = options.clientId ?? 'client-1'
		this.clientSecret = options.clientSecret === undefined ? 'secret 1:+/' : options.clientSecret
		this.discoveryUrl = options.discoveryUrl ?? `${this.issuer.replace(/\/$/, '')}/.well-known/openid-configuration`
	}

	static async create(options: FakeProviderOptions = {}): Promise<FakeProvider> {
		const provider = new FakeProvider(options)
		provider.signingKey = await generateKey(options.alg ?? 'RS256', 'key-1')
		provider.keys = [provider.signingKey]
		return provider
	}

	get base(): string {
		return new URL(this.issuer.startsWith('http') ? this.issuer : `https://${this.issuer}`).origin
	}

	count(path: string): number {
		return this.requests.filter((request) => new URL(request.url).pathname === path).length
	}

	discoveryDocument(): Record<string, unknown> {
		const base = this.base
		const document: Record<string, unknown> = {
			issuer: this.issuer,
			authorization_endpoint: `${base}/authorize`,
			token_endpoint: `${base}/token`,
			jwks_uri: `${base}/jwks`,
			userinfo_endpoint: `${base}/userinfo`,
			revocation_endpoint: `${base}/revoke`,
			end_session_endpoint: `${base}/logout?tenant=main`,
			id_token_signing_alg_values_supported: ['RS256', 'RS384', 'RS512', 'PS256', 'PS384', 'PS512', 'ES256', 'ES384', 'EdDSA', 'HS256', 'none'],
			code_challenge_methods_supported: ['S256'],
		}
		for (const [name, value] of Object.entries(this.metadata)) {
			if (value === undefined) delete document[name]
			else document[name] = value
		}
		return document
	}

	/** The `fetch` to inject in the client. */
	readonly fetch = async (input: string, init: RequestInit): Promise<Response> => {
		const request = new Request(input, init)
		const body = init.body instanceof URLSearchParams ? new URLSearchParams(init.body) : undefined
		this.requests.push({ url: request.url, method: request.method, headers: request.headers, body })
		init.signal?.throwIfAborted()
		const url = new URL(request.url)
		const override = this.overrides.get(url.pathname)
		if (override) return override(request)
		const json = (value: unknown, status = 200, type = 'application/json'): Response => new Response(JSON.stringify(value), { status, headers: { 'content-type': type } })
		if (request.url === this.discoveryUrl) return json(this.discoveryDocument())
		if (url.pathname === '/jwks') return json({ keys: this.keys.map((key) => key.jwk) }, 200, 'application/jwk-set+json')
		if (url.pathname === '/token' && request.method === 'POST') return this.token(request.headers, body!)
		if (url.pathname === '/userinfo') {
			if (request.headers.get('authorization') !== 'Bearer access-1') return json({ error: 'invalid_token' }, 401)
			return json(this.userinfo ?? { sub: 'user-1' })
		}
		if (url.pathname === '/revoke' && request.method === 'POST') {
			const client = this.authenticate(request.headers, body!)
			if (!client) return json({ error: 'invalid_client' }, 401)
			this.revoked.push(body!.get('token')!)
			return new Response(null, { status: 200 })
		}
		return new Response('not found', { status: 404 })
	}

	/** Who the client authenticated as, or `undefined`. */
	private authenticate(headers: Headers, body: URLSearchParams): string | undefined {
		const authorization = headers.get('authorization')
		if (authorization?.startsWith('Basic ')) {
			const [id, secret] = atob(authorization.slice(6))
				.split(':')
				.map((part) => decodeURIComponent(part.replaceAll('+', ' ')))
			return id === this.clientId && secret === this.clientSecret ? id : undefined
		}
		if (body.has('client_secret')) return body.get('client_id') === this.clientId && body.get('client_secret') === this.clientSecret ? this.clientId : undefined
		return this.clientSecret === undefined && body.get('client_id') === this.clientId ? this.clientId : undefined
	}

	/** What the user agent does at the authorization endpoint: returns the callback URL. */
	async authorize(authorizationUrl: string | URL, options: { error?: string; deny?: boolean } = {}): Promise<URL> {
		const url = new URL(authorizationUrl)
		const redirect = new URL(url.searchParams.get('redirect_uri')!)
		const state = url.searchParams.get('state')!
		if (this.sendIss) redirect.searchParams.set('iss', this.issuer)
		if (options.deny || options.error) {
			redirect.searchParams.set('error', options.error ?? 'access_denied')
			redirect.searchParams.set('error_description', 'The user said no\u0000')
			redirect.searchParams.set('state', state)
			return redirect
		}
		const code = `code-${++this.counter}`
		this.codes.set(code, {
			clientId: url.searchParams.get('client_id')!,
			redirectUri: url.searchParams.get('redirect_uri')!,
			challenge: url.searchParams.get('code_challenge')!,
			nonce: url.searchParams.get('nonce') ?? undefined,
			scope: url.searchParams.get('scope')!,
			maxAge: url.searchParams.get('max_age'),
		})
		redirect.searchParams.set('code', code)
		redirect.searchParams.set('state', state)
		return redirect
	}

	async signIdToken(claims: Record<string, unknown>, key = this.signingKey, header: Record<string, unknown> = {}): Promise<string> {
		return signJwt(key, claims, header)
	}

	baseClaims(nonce?: string): Record<string, unknown> {
		const now = Math.floor(this.clock() / 1000)
		return { iss: this.issuer, sub: 'user-1', aud: this.clientId, exp: now + 300, iat: now, ...(nonce === undefined ? {} : { nonce }), email: 'ada@example.com', email_verified: true, name: 'Ada Lovelace', picture: 'https://idp.example/ada.png', ...(this.authTime === undefined ? {} : { auth_time: this.authTime }) }
	}

	private async token(headers: Headers, body: URLSearchParams): Promise<Response> {
		const json = (value: unknown, status = 200): Response => new Response(JSON.stringify(value), { status, headers: { 'content-type': 'application/json; charset=utf-8' } })
		if (headers.get('content-type') !== 'application/x-www-form-urlencoded') return json({ error: 'invalid_request' }, 400)
		if (!this.authenticate(headers, body)) return json({ error: 'invalid_client' }, 401)
		const grant = body.get('grant_type')
		if (grant === 'refresh_token') {
			if (body.get('refresh_token') !== 'refresh-1') return json({ error: 'invalid_grant', error_description: 'Refresh token revoked' }, 400)
			const claims = this.claims(this.baseClaims())
			return json(this.tokenResponse({ access_token: 'access-2', token_type: 'Bearer', expires_in: 3600, id_token: this.idToken ? await this.idToken(claims) : await this.signIdToken(claims) }))
		}
		if (grant !== 'authorization_code') return json({ error: 'unsupported_grant_type' }, 400)
		const code = body.get('code')!
		const issued = this.codes.get(code)
		this.codes.delete(code)
		if (!issued) return json({ error: 'invalid_grant', error_description: 'Unknown code' }, 400)
		if (issued.redirectUri !== body.get('redirect_uri')) return json({ error: 'invalid_grant', error_description: 'redirect_uri mismatch' }, 400)
		const verifier = body.get('code_verifier') ?? ''
		const challenge = encodeBase64Url(new Uint8Array(await crypto.subtle.digest('SHA-256', encoder.encode(verifier))))
		if (challenge !== issued.challenge) return json({ error: 'invalid_grant', error_description: 'PKCE verification failed' }, 400)
		const claims = this.claims({ ...this.baseClaims(issued.nonce), at_hash: await atHash('access-1') })
		const idToken = this.idToken ? await this.idToken(claims) : await this.signIdToken(claims)
		return json(this.tokenResponse({ access_token: 'access-1', token_type: 'Bearer', expires_in: 3600, refresh_token: 'refresh-1', id_token: idToken, scope: issued.scope }))
	}
}

/** A browser's cookie jar for one origin: enough to carry the transaction cookies. */
export class CookieJar {
	readonly cookies = new Map<string, string>()
	/** Every `Set-Cookie` received, in order. */
	readonly received: string[] = []

	header(): string {
		return [...this.cookies].map(([name, value]) => `${name}=${value}`).join('; ')
	}

	store(setCookies: readonly string[]): void {
		for (const line of setCookies) {
			this.received.push(line)
			const [pair] = line.split(';')
			const separator = pair!.indexOf('=')
			const name = pair!.slice(0, separator)
			const value = pair!.slice(separator + 1)
			if (/;\s*Max-Age=(0|-\d+)/i.test(line)) this.cookies.delete(name)
			else this.cookies.set(name, value)
		}
	}
}

/** A request context with real Meeko cookies, as an API route receives it. */
export function testContext(url: string, jar: CookieJar, signal?: AbortSignal): OAuthRequestContext & { readonly state: ResponseState } {
	const headers = new Headers()
	const cookie = jar.header()
	if (cookie) headers.set('cookie', cookie)
	const request = new Request(url, { headers })
	const state = new ResponseState(request, { secure: url.startsWith('https:') })
	return { request, cookies: state.cookies, responseHeaders: state.headers, state, ...(signal ? { signal } : {}) }
}

/** Applies what a context wrote to the jar, as the browser would on the response. */
export function finish(context: { readonly state: ResponseState }, jar: CookieJar): void {
	jar.store(context.state.setCookies)
}
