// The two route files of docs/framework-auth-oauth.md, served by a real Meeko server app: the login
// redirects, the callback verifies, creates the session on a GET and redirects to `next`.
import assert from 'node:assert/strict'
import test from 'node:test'

import type { AppManifest, Schema } from '../src/framework-server.ts'

import { createOAuthClient, OAuthError, oidc } from '../src/auth'
import { createServerApp, defineApiRoute, MemorySessionStore, SessionManager } from '../src/framework-server.ts'
import { FakeProvider } from './helpers/fake-oauth-provider'

const own = 'https://app.example'

const providerParams: Schema<{ provider: string }> = {
	'~standard': {
		version: 1,
		validate: (value) => {
			const provider = (value as { provider?: unknown }).provider
			return typeof provider === 'string' ? { value: { provider } } : { issues: [{ message: 'provider', path: ['provider'] }] }
		},
	},
}
const anySchema: Schema<unknown> = { '~standard': { version: 1, validate: (value) => ({ value }) } }

const manifest: AppManifest = {
	version: 1,
	routes: [],
	server: {
		api: [
			{ kind: 'api', file: '/login', pathname: '/api/auth/[provider]/login', method: 'GET', clientKey: 'auth.provider.login.get' },
			{ kind: 'api', file: '/callback', pathname: '/api/auth/[provider]/callback', method: 'GET', clientKey: 'auth.provider.callback.get' },
			{ kind: 'api', file: '/me', pathname: '/api/me', method: 'GET', clientKey: 'me.get' },
		],
		rpc: [],
		socket: [],
	},
	routeMiddleware: [],
	serverMiddleware: [],
	client: { entry: '/assets/entry.js', css: [], preload: [] },
}

function cookieHeader(setCookies: readonly string[], previous = ''): string {
	const jar = new Map(previous ? previous.split('; ').map((pair) => pair.split('=') as [string, string]) : [])
	for (const line of setCookies) {
		const [pair] = line.split(';')
		const [name, value] = pair!.split('=') as [string, string]
		if (/Max-Age=0/.test(line)) jar.delete(name)
		else jar.set(name, value)
	}
	return [...jar].map(([name, value]) => `${name}=${value}`).join('; ')
}

test('login.get.ts and callback.get.ts: redirect, verify, create the session on a GET, go to next', async () => {
	const idp = await FakeProvider.create()
	const oauth = createOAuthClient({ providers: { idp: oidc({ issuer: idp.issuer, clientId: idp.clientId, clientSecret: idp.clientSecret }) }, fetch: idp.fetch })
	const modules: Record<string, unknown> = {
		'/login': { default: defineApiRoute({ params: providerParams, contentType: 'response', handler: ({ params, context }) => oauth.login(context, params.provider) }) },
		'/callback': {
			default: defineApiRoute({
				params: providerParams,
				contentType: 'response',
				handler: async ({ params, context }) => {
					try {
						const result = await oauth.callback(context, params.provider)
						await context.session.create({ issuer: result.profile.issuer, subject: result.profile.subject })
						return result.redirect()
					} catch (error) {
						if (error instanceof OAuthError) return new Response(null, { status: 303, headers: { location: `/login?error=${error.code.toLowerCase()}` } })
						throw error
					}
				},
			}),
		},
		'/me': { default: defineApiRoute({ response: anySchema, handler: ({ context }) => context.session.current?.data ?? null }) },
	}
	const sessions = new SessionManager({ store: new MemorySessionStore(), production: false })
	const server = await createServerApp({ manifest, production: false, load: async (key) => modules[key], runtime: () => ({ sessions, onError: () => {} }) })
	try {
		const login = await server.fetch(new Request(`${own}/api/auth/idp/login?next=%2Forders%3Fpage%3D2`))
		assert.equal(login.status, 302)
		assert.equal(login.headers.get('cache-control'), 'no-store')
		let cookies = cookieHeader(login.headers.getSetCookie())
		assert.match(cookies, /^__Host-meeko\.oauth\./)
		const callbackUrl = await idp.authorize(login.headers.get('location')!)
		// The callback is a cross-site navigation: no Origin, a GET, and it may create the session.
		const callback = await server.fetch(new Request(callbackUrl, { headers: { cookie: cookies, 'sec-fetch-site': 'cross-site' } }))
		assert.equal(callback.status, 303)
		assert.equal(callback.headers.get('location'), '/orders?page=2')
		assert.equal(callback.headers.get('referrer-policy'), 'no-referrer')
		const setCookies = callback.headers.getSetCookie()
		assert.ok(
			setCookies.some((line) => line.startsWith('__Host-meeko.oauth.') && line.includes('Max-Age=0')),
			'the transaction is deleted',
		)
		assert.ok(
			setCookies.some((line) => line.startsWith('__Host-meeko.sid=')),
			'the session is created',
		)
		cookies = cookieHeader(setCookies, cookies)
		assert.doesNotMatch(cookies, /meeko\.oauth/)
		const me = await server.fetch(new Request(`${own}/api/me`, { headers: { cookie: cookies } }))
		assert.deepEqual(await me.json(), { issuer: 'https://idp.example', subject: 'user-1' })

		// Replaying the callback (or a login CSRF with the attacker's callback URL) never signs in.
		const replay = await server.fetch(new Request(callbackUrl, { headers: { cookie: '' } }))
		assert.equal(replay.status, 303)
		assert.equal(replay.headers.get('location'), '/login?error=oauth_transaction_missing')
		assert.ok(!replay.headers.getSetCookie().some((line) => line.startsWith('__Host-meeko.sid=')))
		// Without the try/catch an OAuthError is a JSON 4xx with its code, never its message.
		const unknown = await server.fetch(new Request(`${own}/api/auth/nope/login`))
		assert.equal(unknown.status, 404)
		assert.equal(((await unknown.json()) as { code: string }).code, 'OAUTH_UNKNOWN_PROVIDER')
	} finally {
		await server.close?.()
	}
})
