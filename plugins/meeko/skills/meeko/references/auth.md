# Meeko auth: user sessions, accounts, MFA, OAuth/OIDC, passkeys, `useAuth`

Applies to `@meekojs/meeko` 2.1.x. Session basics (cookie, stores, `MeekoSession`, zero-config Redis, `rateLimit`, Origin checks, external auth) are in [framework-server.md](framework-server.md); this file covers what is built on top. Everything not tagged is older than 1.15. Every login ends the same way: the app decides who the user is and calls `context.session.create(data, { subject: user.id })`. `subject` ties sessions, devices, resets, OAuth and passkeys together.

## Where each API may be imported

- `@meekojs/meeko/server`: server. `SessionManager`, stores, `ApiError`. In a component: build error `MEEK108`.
- `@meekojs/meeko/password`: Node, Bun, Deno (not Workers). `hashPassword`, `verifyPassword`, `needsRehash`. In a component: error `MEEK109`.
- `@meekojs/meeko/auth` (1.15): server, portable (Web Crypto, Workers OK). `OneTimeTokens`, TOTP, recovery codes, `LoginGuard`, `createOAuthClient`, WebAuthn server. In a component: error `MEEK109`.
- `@meekojs/meeko/auth/client` (1.15): browser only (`registerPasskey`, `authenticateWithPasskey`, `PasskeyError`, ...). Fine in components.
- `@meekojs/meeko/framework`: both. `ClientError`; types `AuthState`, `AuthSession`, `AuthSnapshot`, `AuthUser`.

Auto-imported (do not import): `useAuth` in `app/` code; `getAuth` and `requireUser` in `<script server>`, server route middleware and `server/` (1.15), and `hasPermission`, `requirePermission` in the same places (since 2.1); `defineAccess` in `shared/` (since 2.1); `defineApiRoute`, `defineRpc`, `defineServerRuntime`, `ApiError` in `server/`. Everything from `/auth`, `/auth/client` and `/password` must be imported. Exports of `server/utils/*.ts` (e.g. an `oauth` client) are auto-imported in server code. With the `static` adapter, `useAuth()`, `getAuth()` and `requireUser()` in `app/` fail build/check with `MEEK143`.

```ts
// server/types/session.d.ts
import type {} from '@meekojs/meeko/server'
declare module '@meekojs/meeko/server' {
	interface MeekoSession { userId: string; role: 'owner' | 'staff' }
	interface MeekoUser { name: string; role: 'owner' | 'staff' } // since 1.15: the PUBLIC projection sent to the browser (see useAuth)
}
```

## Sessions per user (since 1.15)

`context.session.create(data, { subject?, ttlMs?, idleMs? })`:

- `subject`: opaque user id, 1 to 256 chars, no control chars or lone surrogates (else `TypeError` before the store is touched). Unlocks list/revoke. `rotate()` keeps it.
- `ttlMs`: absolute lifetime (positive integer ms, since 1.2). `idleMs`: close after that much inactivity; needs a store with `touch`. Manager-wide: `SessionManager({ idleMs })` or env `MEEKO_SESSION_IDLE` (`30m`, `12h`; off by default).
- `create()`/`rotate()` also reject `data` a persistent store cannot read back (lone surrogates, nesting over 512): use `toWellFormed()` on user strings.

```ts
// server/api/auth/login.post.ts
import { hashPassword, verifyPassword } from '@meekojs/meeko/password'

const dummyHash = hashPassword(crypto.randomUUID()) // once per process: a missing account costs the same as a wrong password

export default defineApiRoute({
	body: loginInput, // from shared/schemas, auto-imported
	response: okResult,
	rateLimit: { limit: 20, window: '15m' }, // per IP, all accounts
	handler: async ({ body, context }) => {
		const user = await context.services.auth.login.attempt(context, body.email, async (email) => { // LoginGuard, below
			const found = await context.services.db.users.byEmail(email)
			const valid = await verifyPassword(body.password, found?.passwordHash ?? (await dummyHash))
			return valid && found ? found : undefined
		})
		await context.session.create({ userId: user.id, role: user.role }, { subject: user.id }) // new ID + CSRF token
		return { ok: true as const }
	},
})
```

```ts
// server/api/auth/logout.post.ts  (revokeAll = every device; revoke() = this one)
export default defineApiRoute({ auth: 'required', status: 204, handler: async ({ context }) => { await context.session.revokeAll() } })
```

Handle methods (need a session created with `subject`, else an explanatory error):

| Method                    | Result                                                                                                                      |
| ------------------------- | --------------------------------------------------------------------------------------------------------------------------- |
| `listSessions()`          | `SessionInfo[]`, newest activity first, at most `maxSessionsPerSubject`; `current: true` on this one                        |
| `revokeOthers()`          | revokes all others and **rotates this session's ID and CSRF token**; returns the count                                      |
| `revokeAll()`             | revokes all including this one, empties the cookie; returns the count                                                       |
| `revokeSession(publicId)` | revokes one of the user's sessions by `SessionInfo.id`; `false` if not theirs/not found; the current one acts as `revoke()` |

Also: `current?.data`, `rotate()`, `revoke()` (whole family, all instances), `verify()` (re-reads the store; call before payments/deletes), `signal`.

`SessionManager` (admin, webhooks, reset flows; expose it as a service from `server/runtime.ts`): `listSessions(subject)` (always `current: false`), `revokeSubject(subject, { except?: familyId })` returns the count, `revokeSession(subject, publicId)`.

`SessionInfo`: `id` (22 chars, public, stable across rotation; NOT the family or cookie), `createdAt` (current ID issued), `signedInAt` (kept by rotation), `lastSeenAt`, `expiresAt`, `userAgent?` (only sessions with `subject`), `current`. The IP is never stored.

- `create()` with another `subject` (or none) over a session that had one revokes the old family first. An anonymous session that gets a `subject` keeps its family.
- `maxSessionsPerSubject` (default 50): a login above it revokes the oldest-activity sessions, never the new one.
- Idle: every request that loads the session is activity (written at most once per `min(idleMs/10, 1 min)`); server-initiated socket deliveries are not. A store failure while recording fails closed.
- Stores: `MemorySessionStore` and `RedisSessionStore` support all of it. `SqlSessionStore` needs driver methods `listBySubject` + `revokeSubject` (+ optional `trimSubject`, `touch`) and columns `subject_id`, `last_seen_at`, `idle_ms`, `user_agent`, `signed_in_at`; `D1SessionDriver` needs `userSessions: true`. A store without them works for everything else, but `create(data, { subject })` throws a configuration error. Fail at startup instead: `new SessionManager({ store, production, requires: ['subjects', 'idle'] })`. Zero-config sessions always have both.

## CSRF and Origin

- Every mutation (API `POST/PUT/PATCH/DELETE`, every RPC call, native forms) checks `Origin` against `MEEKO_PUBLIC_ORIGIN`/`allowedOrigins`, with or without a session; `Sec-Fetch-Site: cross-site|same-site` fails unless the Origin is allowed (1.10). `GET` is never checked, so OAuth callbacks and magic links rely on their own `state`/one-time token.
- Cookie-authenticated mutations also need the CSRF token: header `x-meeko-csrf` (sent by `api.*`, `rpc.*`, `useForm`, `useAuth`) or hidden field `_csrf` in native forms. It lives in `<meta name="meeko-csrf-token">` and `useAuth().csrfToken`, and rotates on `create()`, `rotate()` and `revokeOthers()`.
- `session.create()` rejects with `403 INVALID_ORIGIN` on a mutation whose Origin was not validated (login CSRF). Never put `origin: 'none'` on a login route.
- With `sessions: false` there is no CSRF token; Origin, Fetch Metadata and `SameSite=Lax` protect mutations.

## Passwords (`@meekojs/meeko/password`)

`hashPassword(password)` returns `scrypt$131072$8$1$<salt>$<key>` (empty or over 4096 bytes: `RangeError`). `verifyPassword(password, hash)` returns a boolean (`false` for empty/oversized; a malformed hash is a `TypeError`, a config failure). `needsRehash(hash)`. At most two derivations run at once (128 MiB each): always put `rateLimit`/`LoginGuard` in front. `npx meeko auth hash` prints a hash for `.env`.

## Accounts: `@meekojs/meeko/auth` (since 1.15)

Create the helpers once in `server/runtime.ts` (next to the `SessionManager`, same Redis/SQL) and expose them as `services`:

```ts
const live = production && !prerendering
const sessions = new SessionManager({ store, production: live })
const auth = {
	sessions,
	tokens: new OneTimeTokens({ store: redis ? new RedisOneTimeTokenStore(redis, { prefix: 'app:prod:' }) : new MemoryOneTimeTokenStore(), production: live }),
	login: new LoginGuard({ counter: sessions }),
	mfa: new LoginGuard({ counter: sessions, namespace: 'mfa', limit: 5, maxAttempts: 10, window: '1h' }),
}
return { sessions, services: { auth } } // context.services.auth.tokens / .login / .mfa / .sessions
```

### One-time tokens

Password reset, magic links, email verification, invitations. 256 random bits (43 base64url chars); only the SHA-256 is stored.

| Call                                         | Result                                                                                                                        |
| -------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------- |
| `issue({ purpose, subject, data?, ttlMs? })` | `{ token, expiresAt }` (shown once). `ttlMs` max 30 days, default 1 h; `data` plain JSON object up to 4096 bytes              |
| `consume(token, { purpose, subject? })`      | atomic single use: `{ subject, data, expiresAt }` or `undefined` (unknown, expired, used, other purpose/subject: same answer) |
| `peek(token, { purpose, subject? })`         | same without spending it; never authorizes anything                                                                           |
| `revokeSubject(subject, purpose?)`           | deletes pending tokens, returns the count                                                                                     |

`purpose` is 1 to 64 chars `[A-Za-z0-9._:-]`, starting with a letter or digit. At most `maxPendingPerSubject` (10, max 100) pending per subject and purpose: a new one invalidates the oldest. `production: true` rejects `MemoryOneTimeTokenStore`. Stores: `RedisOneTimeTokenStore(client, { prefix })` (prefix non-empty, ends with `:`, `{hash tag}` on Cluster), `SqlOneTimeTokenStore(driver)` with `SqlOneTimeTokenDriver { insert, consume, find, revokeSubject, deleteExpired }` (call `store.deleteExpired()` periodically).

Request route: answer `{ ok: true }` immediately and do the lookup in `context.platform.waitUntil(...)`: `normalizeLoginIdentifier(email)`, `findUser`, `tokens.revokeSubject(user.id, 'password-reset')`, `tokens.issue({ purpose: 'password-reset', subject: user.id, ttlMs: 30 * 60 * 1000 })`, then mail `${process.env.MEEKO_PUBLIC_ORIGIN}/reset-password?token=${token}` (never build links from `Host`).

Confirm route (`POST`, schema validates the password first so a weak one does not spend the token): `const grant = await tokens.consume(body.token, { purpose: 'password-reset' })`; `if (!grant) throw new ApiError('INVALID_TOKEN', 400)`; save `await hashPassword(body.password)` for `grant.subject`; then `tokens.revokeSubject(grant.subject)` and `sessions.revokeSubject(grant.subject)` to close every open session of the account.

The link page (`<script server>`) calls `peek`, sets `referrer-policy: same-origin` and `cache-control: no-store` via `context.responseHeaders`, and renders a form with the token in a hidden field. Never redeem on `GET`: email scanners would spend it. Fields named `token`/`password` never return through `form.echo`.

### TOTP and recovery codes

| Function                                               | Result                                                                                                |
| ------------------------------------------------------ | ----------------------------------------------------------------------------------------------------- |
| `generateTotpSecret()`                                 | 20 random bytes as 32-char base32                                                                     |
| `totpUri({ secret, issuer, account })`                 | `otpauth://` URI for a QR code                                                                        |
| `verifyTotp(code, secret, { window?, lastUsedStep? })` | `{ step, drift }` or `undefined`; `window` defaults to 1; `step <= lastUsedStep` is rejected (replay) |
| `generateTotp(secret, options?)`                       | current code (tests)                                                                                  |
| `generateRecoveryCodes({ count?, groups? })`           | `{ codes, digests }`: 10 codes like `7k2m-q9xd-4hpt-z1ca`; show once, store only `digests`            |
| `verifyRecoveryCode(code, digests)`                    | index of the match (delete it) or `undefined`                                                         |

Keep the TOTP secret pending until the user confirms a first code (save `match.step` as last step); encrypt secrets at rest; advance the last step with a conditional write (`WHERE last_step IS NULL OR last_step < $step`) so parallel requests cannot replay; call `revokeOthers()` after enabling MFA. Two-step login: after the password, `create({ userId, stage: 'mfa' }, { ttlMs: 5 * 60 * 1000 })` with no `subject`; make `isAuthenticated: ({ session }) => session.current?.data.stage === 'full'` and page checks reject it; the second step runs under the `mfa` guard and ends with `create({ userId, stage: 'full' }, { subject: userId })`.

### `LoginGuard`

`new LoginGuard({ counter: sessions, namespace?, limit = 5, failureLimit = limit, maxAttempts?, window = '15m', minimumFailureMs = 1000, maxDelayMs = 15000, maxIdentifierLength = 256 })`. `await guard.attempt(context, identifier, verify)` normalizes the identifier (`normalizeLoginIdentifier`: NFKC, lowercase, trim), calls `verify(normalized)` (returns the account or `undefined`/`null`/`false`) and returns it; otherwise throws `ApiError('INVALID_CREDENTIALS', 401)` or `ApiError('RATE_LIMITED', 429)` (`Retry-After`, `details.retryAfter`), never sooner than `minimumFailureMs`.

- Identifier + client: `limit` attempts per window, right or wrong, then `429` even with the right password.
- Identifier, all IPs: `failureLimit` failures, then each failure waits 1 s, 2 s, 4 s... (cap `maxDelayMs`); never blocks the account.
- `maxAttempts` (all IPs, blocks everyone): second factor only, never passwords.
- `verify` must compare against a dummy hash when the account does not exist. Combine with the route's per-IP `rateLimit`. A throwing `verify` or counter is rethrown (fail closed).

## OAuth 2 / OpenID Connect: `createOAuthClient` (since 1.15)

Authorization Code + PKCE `S256`, `state`, `nonce`, transaction cookie `__Host-meeko.oauth.<id>` (10 min; `meeko.oauth.*` without `Secure` on `http://localhost`), ID tokens verified with Web Crypto (never `none`/`HS*`). Create one client per process.

```ts
// server/utils/oauth.ts
import { createOAuthClient, github, google, microsoftEntraId, oidc } from '@meekojs/meeko/auth'

export const oauth = createOAuthClient({
	providers: {
		google: google({ clientId: process.env.GOOGLE_CLIENT_ID!, clientSecret: process.env.GOOGLE_CLIENT_SECRET }), // hostedDomain, offline
		microsoft: microsoftEntraId({ tenant: process.env.ENTRA_TENANT_ID!, clientId: process.env.ENTRA_CLIENT_ID!, clientSecret: process.env.ENTRA_CLIENT_SECRET }), // allowedTenants
		github: github({ clientId: process.env.GITHUB_CLIENT_ID!, clientSecret: process.env.GITHUB_CLIENT_SECRET }), // enterpriseUrl
		sso: oidc({ issuer: 'https://sso.example.com/realms/main', clientId: 'web', clientSecret: process.env.SSO_SECRET }),
	},
})
```

- Keys of `providers` (letters/digits/`-`/`_`, max 32) are the `[provider]` route segment. Default redirect URI `<origin>/api/auth/<provider>/callback`: register exactly that (`localhost` and `127.0.0.1` differ; behind a proxy the origin is `MEEKO_PUBLIC_ORIGIN`).
- Client options besides `providers`: `redirectUri` (path or URL with `{provider}`), `defaultNext` (`'/'`), `clockSkewMs`, `timeoutMs`, `discoveryTtlMs`, `jwksTtlMs`, `jwksCooldownMs`, `staleIfErrorMs`, `secureCookies`, `fetch`, `now`.
- Provider options: `clientId`, `clientSecret`, `clientAuthentication` (`client_secret_basic` | `client_secret_post` | `none`), `scopes`, `authorizationParams`. `oidc` adds `issuer` (compared exactly, trailing `/` included), `algorithms`, `additionalAudiences`, `userInfo`; `google` `hostedDomain`, `offline`; `microsoftEntraId` `tenant` (GUID, `organizations`, `consumers`, `common`; never a domain) and `allowedTenants` (without it `common`/`organizations` admit any organization; Entra emails are not proof of ownership); `github` `enterpriseUrl` (no ID token; `subject` is the numeric id); `oauth2({ issuer, authorizationEndpoint, tokenEndpoint, revocationEndpoint?, profile({ fetchJson }) })` for non-OIDC providers.

```ts
// server/api/auth/[provider]/login.get.ts  (link with <a href>, not api.*: the response is a redirect)
export default defineApiRoute({
	params: providerParams, // v.object({ provider: v.string() }) in shared/
	contentType: 'response',
	rateLimit: { limit: 20, window: '1m' },
	handler: ({ params, context }) => oauth.login(context, params.provider), // ?next=/path: same-origin paths only
})
```

```ts
// server/api/auth/[provider]/callback.get.ts
import { OAuthError } from '@meekojs/meeko/auth'

export default defineApiRoute({
	params: providerParams,
	contentType: 'response',
	rateLimit: { limit: 20, window: '1m' },
	handler: async ({ params, context }) => {
		try {
			const result = await oauth.callback(context, params.provider) // { provider, profile, tokens, claims, next, redirect() }
			const user = await findOrCreateUser(result.profile) // key on (profile.issuer, profile.subject)
			await context.session.create({ userId: user.id, role: user.role }, { subject: user.id })
			return result.redirect() // 303 to the validated `next`
		} catch (error) {
			if (!(error instanceof OAuthError)) throw error
			console.warn('oauth', error.code, error.reason ?? error.providerError ?? '', context.requestId) // no tokens inside
			return new Response(null, { status: 303, headers: { location: `/login?error=${error.code.toLowerCase()}` } })
		}
	},
})
```

- `login(context, provider, { next?, scopes?, prompt?, loginHint?, maxAgeSeconds?, authorizationParams? })` (`maxAgeSeconds` forces a recent `auth_time`: re-authentication); `authorizationUrl(...)` returns a `URL`. `context` needs `request`, `cookies`, optional `responseHeaders`/`signal`: a `RequestContext` fits.
- `OAuthProfile`: `issuer`, `subject`, `email`, `emailVerified`, `name`, `picture`, `raw`. Link accounts by `(issuer, subject)`; by email only if `emailVerified`. `OAuthTokens`: `accessToken`, `tokenType`, `expiresAt`, `refreshToken`, `idToken`, `scope`: never log or send to the browser; encrypt refresh tokens at rest.
- Other methods: `refresh(provider, refreshToken, { subject?, scopes? })`, `revoke(provider, token, { tokenTypeHint? })`, `userInfo(provider, accessToken, { subject })`, `verifyIdToken(provider, idToken, { nonce?, maxAgeSeconds?, accessToken? })`, `logoutUrl(provider, { idTokenHint?, postLogoutRedirectUri?, state? })` (`undefined` for GitHub/`oauth2`).
- `OAuthError` (an `ApiError`, with `reason`, `providerError`) `code`: `OAUTH_UNKNOWN_PROVIDER` (404), `OAUTH_ACCESS_DENIED` (403), `OAUTH_INVALID_ID_TOKEN` and `OAUTH_USERINFO_MISMATCH` (401), `OAUTH_PROVIDER_UNAVAILABLE` and `OAUTH_INVALID_PROVIDER_RESPONSE` (502), `OAUTH_UNSUPPORTED` (500), and 400 for `OAUTH_INVALID_CALLBACK`, `OAUTH_TRANSACTION_MISSING|INVALID|EXPIRED`, `OAUTH_STATE_MISMATCH`, `OAUTH_PROVIDER_MISMATCH`, `OAUTH_ISSUER_MISMATCH`, `OAUTH_AUTHORIZATION_ERROR`, `OAUTH_TOKEN_ERROR`. The callback deletes its cookie before checking anything.
- On Workers there is no `process.env` without `nodejs_compat`: build the client inside `defineServerRuntime(({ env }) => ...)` and return it in `services`.

## Passkeys / WebAuthn (since 1.15)

Server in `/auth`, browser in `/auth/client`. Defaults: `attestation: 'none'`, discoverable credentials, random per-user handle, user verification required.

```ts
// server/utils/passkeys.ts  (`relyingParty` and `challenges` are auto-imported in server code)
import { defineWebAuthnRelyingParty, MemoryWebAuthnChallengeStore, RedisWebAuthnChallengeStore, WebAuthnChallenges } from '@meekojs/meeko/auth'

export const relyingParty = defineWebAuthnRelyingParty({ id: 'example.com', name: 'Example', origins: ['https://example.com'] }) // dev: 'localhost' + 'http://localhost:4173'
export const challenges = new WebAuthnChallenges({ store: new MemoryWebAuthnChallengeStore() }) // RedisWebAuthnChallengeStore(redis, { prefix }) with several instances
```

`defineWebAuthnRelyingParty({ id, name, origins, relatedOrigins?, topOrigins? })` throws `TypeError` for a bad RP ID/origin (paths, non-localhost `http:`, origins outside the RP ID). Never change the RP ID once passkeys exist. `WebAuthnChallenges({ store, ttlMs?, cookieName? })`: TTL 5 min (10 s to 1 h), bound to a `__Host-meeko.webauthn` cookie; a custom store implements `set(key, value, ttlMs)` and atomic `take(key)`. Store per credential: `id` (primary key), user, `publicKey`, `algorithm`, `signCount`, `transports`, `aaguid`, `backupEligible`, `backupState`, `uvInitialized`; per user a `createWebAuthnUserHandle()` string.

`createRegistrationOptions(relyingParty, { user: { id: handle, name, displayName }, excludeCredentials?, residentKey?, userVerification?, authenticatorAttachment?, algorithms?, timeout?, hints? })` returns the JSON for the browser; save its `challenge` with `challenges.save(context, 'registration', options.challenge, { userHandle })` and return it (route: `auth: 'required'`, `rateLimit`, a recent-sign-in check).

```ts
// register.post.ts (import verifyRegistration, webAuthnRegistrationResponse from '@meekojs/meeko/auth'): body: webAuthnRegistrationResponse (shape-only schema), status: 201, auth: 'required'
const { challenge, userHandle } = await challenges.consume(context, 'registration', body) // spends the challenge FIRST
if (user.webauthnUserHandle !== userHandle) throw new ApiError('PASSKEY_USER_CHANGED', 409)
const { credential } = await verifyRegistration(relyingParty, { response: body, expectedChallenge: challenge })
await saveCredential(user.id, credential) // id, publicKey, algorithm, signCount, transports, aaguid, backupEligible, backupState, uvInitialized
```

Login options: `createAuthenticationOptions(relyingParty, { allowCredentials?, userVerification?, timeout?, hints? })` without `allowCredentials` (discoverable / conditional UI), then `challenges.save(context, 'authentication', options.challenge)` and return it.

```ts
// login.post.ts (import readWebAuthnCredentialId, verifyAuthentication, webAuthnAuthenticationResponse from '@meekojs/meeko/auth'): body: webAuthnAuthenticationResponse, rateLimit
const { challenge } = await challenges.consume(context, 'authentication', body)
const stored = await findCredential(readWebAuthnCredentialId(body)) // plus its owner's user handle
if (!stored) throw new ApiError('PASSKEY_NOT_FOUND', 401)
const result = await verifyAuthentication(relyingParty, { // WebAuthnError on failure; on COUNTER_REGRESSION / BACKUP_ELIGIBILITY_CHANGED flag the credential (possible clone) and rethrow
	response: body,
	expectedChallenge: challenge,
	credential: { id: stored.id, publicKey: stored.publicKey, signCount: stored.signCount, backupEligible: stored.backupEligible },
	userHandle: stored.userHandle,
	requireUserHandle: true, // discoverable flow
})
await updateCredential(stored.id, { signCount: result.signCount, backupState: result.backupState })
await context.session.create({ userId: stored.userId }, { subject: stored.userId })
```

Browser (`PasskeyError.code`: `PASSKEY_ABORTED`, `PASSKEY_CANCELLED` (closed, timed out or no passkey: indistinguishable on purpose), `PASSKEY_ALREADY_REGISTERED`, `PASSKEY_CONSTRAINT`, `PASSKEY_INVALID_OPTIONS`, `PASSKEY_NOT_SUPPORTED`, `PASSKEY_SECURITY`, `PASSKEY_UNSUPPORTED`, `PASSKEY_UNKNOWN`):

```html
<script lang="ts">
	import { authenticateWithPasskey, isPasskeySupported, PasskeyError } from '@meekojs/meeko/auth/client'

	const supported = signal(false)
	onMounted(() => { supported.value = isPasskeySupported() }) // decide on mount: no WebAuthn on the server

	// add a passkey: api.passkeys.register.post({ body: await registerPasskey(await api.passkeys.registerOptions.post()) })
	async function signIn(conditional = false, abort?: AbortSignal) {
		try {
			const options = await api.passkeys.loginOptions.post()
			await api.passkeys.login.post({ body: await authenticateWithPasskey(options, { conditional, signal: abort }) })
			await navigate('/dashboard')
		} catch (error) {
			if (error instanceof PasskeyError && (error.code === 'PASSKEY_ABORTED' || error.code === 'PASSKEY_CANCELLED')) return
			throw error
		}
	}
</script>
```

Conditional UI: `isConditionalMediationAvailable()`, an input with `autocomplete="username webauthn"`, `signIn(true, controller.signal)` on mount, abort on unmount. Also exported: `isPlatformAuthenticatorAvailable`, `signalUnknownCredential`, `signalAllAcceptedCredentials`, `signalCurrentUserDetails`. `WebAuthnError` is an `ApiError` (400; 401 for `..._CREDENTIAL_MISMATCH`, `_INVALID_SIGNATURE`, `_COUNTER_REGRESSION`, `_USER_HANDLE_MISMATCH`, `_BACKUP_ELIGIBILITY_CHANGED`); `WEBAUTHN_CHALLENGE_NOT_FOUND` means a reused or expired challenge. Require a recent authentication before adding/removing a passkey; never remove the last way to sign in.

## `useAuth()`, `getAuth()`, `requireUser()` (since 1.15)

By default only `loggedIn` reaches the browser; `user` is `null` until `server/runtime.ts` declares a public projection:

```ts
export default defineServerRuntime(() => ({
	auth: {
		user: ({ session }) => {
			const data = session.current?.data
			return data ? { name: data.name, role: data.role } : null // new object, field by field
		},
		// loginPath: '/login' (default); logout(context, { scope }) and logoutScopes: ['others', 'all'] for custom providers (sessions: false)
	},
}))
```

`auth.user` runs once per request, only when authenticated, and returns a plain JSON object or `null`. It travels in the HTML of every page and in `GET /_meeko/session`: never return `session.current.data`, a DB row or a spread. Types reject fields not in `MeekoUser` (no `MeekoUser`: only `null`); returning the session itself is a runtime `500`; secret-looking names or over 4 KiB warn once. `auth` also works with `sessions: false` + `isAuthenticated`; `auth.logout` receives `scope` `'current' | 'others' | 'all'`, and with `sessions: false` only the scopes in `logoutScopes` are allowed (else `400 LOGOUT_SCOPE_UNSUPPORTED`).

In a component: `const auth = useAuth()`, then `auth.loggedIn.value`, `auth.user.value?.name`, `auth.logout({ redirect: '/' })`.

| `useAuth()` member                         | Meaning                                                                                                                                                                |
| ------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `user`, `loggedIn`, `pending`, `csrfToken` | read-only signals; `csrfToken` is `undefined` without a Meeko session                                                                                                  |
| `can(permission)`                          | since 2.1: `boolean`, reactive; `true` if the user has the permission (or every one of a list). `false` without session or `auth.access`. Display only                 |
| `logout({ redirect?, everywhere? })`       | `POST /_meeko/session/logout`, clears state, notifies other tabs, reloads (`redirect`: same-site path). `everywhere` revokes all the user's sessions (needs `subject`) |
| `logoutOthers()`                           | closes the other sessions, keeps this one (rotates ID + CSRF), no reload; resolves the count (`undefined` with `sessions: false`)                                      |
| `sessions()`                               | `Promise<readonly AuthSession[]>` (`id`, `createdAt`, `signedInAt`, `lastSeenAt`, `expiresAt`, `userAgent?`, `current`); browser only                                  |
| `revokeSession(id, { redirect? })`         | `Promise<boolean>` (`false` if already gone); the current one acts as `logout()`                                                                                       |
| `refresh()`                                | re-reads `GET /_meeko/session`; call after a login by a route Meeko does not see                                                                                       |

`ClientError` codes: `SESSION_SUBJECT_REQUIRED` (409), `SESSION_SUBJECTS_UNSUPPORTED` (500), `UNAUTHENTICATED` (401), `SESSION_NOT_FOUND` (404), `LOGOUT_SCOPE_UNSUPPORTED` (400), `SESSIONS_DISABLED` (501). Meeko's endpoints (Origin + CSRF + Fetch Metadata, `no-store`): `GET /_meeko/session`, `POST /_meeko/session/logout` (also a native form with `_csrf`, `scope`, `redirect`; answers `303`), `GET /_meeko/session/devices`, `POST /_meeko/session/devices/revoke`.

Server: `await getAuth()` returns `{ loggedIn, user }` anywhere in a request (page, loader, route middleware, API, RPC). `await requireUser({ login? })` returns the user or redirects to `auth.loginPath` with `?next=<path+query>`; it works only in top-level `<script server>` code and server route middleware (`MEEK073` elsewhere), so it is a page guard, not an API/RPC guard. Validate `next` (same-site path) before navigating. A `cache`d page that reads auth state with a session (or with `isAuthenticated`/`sessions: false`) is sent `no-store`; `prerender` pages render anonymous and read the session on hydration, so use `render: 'ssr'` for pages that show the user.

```html
<!-- app/pages/dashboard.meeko -->
<script server lang="ts">
	const user = await requireUser() // redirects to /login?next=/dashboard when anonymous
	export const name = user.name
</script>
```

```ts
// server/rpc/billing/invoices.ts: RPC and API need their own guards
export default defineRpc({
	auth: 'required', // 401; with isAuthenticated declared, that decides
	authorize: ({ session }) => session.current?.data.role === 'owner', // 403
	output: invoiceList,
	locals: async ({ session }) => ({ user: await findUser(session.current!.data.userId) }), // before handler
	handler: ({ locals }) => listInvoices(locals.user.id),
})
```

### Roles and permissions (since 2.1)

Declare once in `shared/`, check permissions (never role names) everywhere:

```ts
// shared/utils/access.ts (defineAccess is auto-imported in shared/)
export const access = defineAccess({
	permissions: ['orders.read', 'orders.refund', 'users.manage'],
	roles: { admin: '*', staff: ['orders.read', 'orders.refund'], client: ['orders.read'] }, // '*' = all, also future ones
})
```

```ts
// shared/types/access.d.ts: without it no permission name type-checks
import type { access } from '../utils/access'
declare module '@meekojs/meeko/framework' {
	interface MeekoAccess { definition: typeof access }
}
```

```ts
// server/runtime.ts: access and roles need each other (startup TypeError otherwise)
export default defineServerRuntime(() => ({
	auth: {
		access,
		roles: ({ session }) => session.current?.data.role ?? null, // a role, an array (permissions add up) or null
	},
}))
```

| Where                                            | Write                                                 | No session                    | No permission                          |
| ------------------------------------------------ | ----------------------------------------------------- | ----------------------------- | -------------------------------------- |
| API, RPC, Socket channel                         | `auth: { can: 'orders.refund' }`                      | `401 UNAUTHENTICATED`         | `403 FORBIDDEN` (Socket closes `4403`) |
| Page `<script server>` / server route middleware | `await requirePermission('users.manage', { login? })` | redirect like `requireUser()` | `403` with the nearest error page      |
| Any server request code                          | `await hasPermission('orders.refund')`                | `false`                       | `false`                                |
| Component                                        | `useAuth().can('orders.refund')`                      | `false`                       | `false`                                |

- A list (`{ can: ['a', 'b'] }`) requires all; an empty list never passes. `auth: 'required'` is unchanged. `Permission`, `Role`, `RequiredPermissions` types come from `@meekojs/meeko/framework`; use `Role` for `MeekoSession.role`.
- `defineAccess` throws `TypeError` on an empty, `'*'` or duplicate name, or a role granting an undeclared permission.
- `auth: { can }` without `auth.access` fails each request with `500` (`auth: { can } needs the roles of the application…`).
- `auth.roles` runs once per request, only when authenticated. A role not in `defineAccess` grants nothing and warns once. A role read from session data changes only when the session renews: read it from the DB or `sessions.revokeSubject(id)` after a role change.
- The browser receives the user's permission names (page state, `GET /_meeko/session`), never the roles. `can()` only hides UI: always enforce on the server.
- `requirePermission()` is a page guard like `requireUser()`: in API/RPC handlers it throws `MEEK073`; use `auth: { can }` there.

### In plugins and for machines (since 2.0)

- `app.auth()` in a `definePlugin` callback resolves `{ loggedIn }` without waiting for hydration; do not `await` it in the plugin body (it delays hydration), read it where you need it.
- Non-browser callers authenticate with API keys (`createApiKey`, `apiKeyAuth(store, { permissions })`) and MCP clients with `mcpOAuthServer`; both are in [framework-server](framework-server.md#server-features-added-in-20).
- `requireUser()` works only at the top level of `<script server>` and in server route middleware; in API and RPC it is `MEEK073` (use `auth: 'required'` + `authorize`). It omits `?next` when the current page already is the login page. A one-time token `purpose` must start with a letter or a digit.

## Common mistakes

- **No `subject`.** `create(data)` still logs in, but `listSessions`, `revokeOthers`, `revokeAll`, `revokeSession`, `revokeSubject`, `useAuth().sessions()` and `logout({ everywhere: true })` then fail with `SESSION_SUBJECT_REQUIRED`. Use your account id, not an OAuth `sub` or an email.
- **Store without per-user methods.** A custom `SessionStore`/SQL driver needs `listSubject`/`revokeSubject` (and `touch` for idle). Declare `requires: [subjects, idle]` so it fails at startup.
- **Importing `/auth` or `/password` in a component** (`MEEK109`; `/server` is `MEEK108`). Call routes through `api`/`rpc`. Only `/auth/client` is for components.
- **Leaking the session through `auth.user`.** Return a new object with public fields only.
- **`requireUser()` in API/RPC** (`MEEK073`). It is a page redirect; use `auth: required`, `authorize`, `getAuth()`. A guarded page does not protect the endpoints it calls. Same for `requirePermission()` (since 2.1): use `auth: { can }`.
- **Checking role names** (`user.role === 'admin'`) instead of permissions (since 2.1): declare roles in `defineAccess` and check `auth: { can }`, `requirePermission()`, `hasPermission()`, `useAuth().can()`.
- **Redeeming a link on `GET`**, or building email links from `Host`. `GET` shows a form (`peek`), `POST` calls `consume`.
- **Account enumeration.** Reset requests answer instantly and identically; login uses `LoginGuard` and a dummy hash. `maxAttempts` is for the second factor only.
- **TOTP replay / full session before MFA.** Pass `lastUsedStep` with a conditional write; keep the partial session unauthenticated. Never log secrets, tokens or recovery codes.
- **No revocation after a security change.** After a password reset/change or enabling MFA call `revokeOthers()` (same session) or `sessions.revokeSubject(id)` (link/admin).
- **Linking OAuth accounts by email.** Key identities on `(issuer, subject)`; email only if `emailVerified`. Log `error.code`/`reason`, never tokens.
- **OAuth login through `api.*`.** `login` returns a redirect: use `<a href>`. The callback is a `GET` without an Origin check: `state` is the protection.
- **WebAuthn.** `challenges.consume` first, then verify against its challenge; never change the RP ID; no `isPasskeySupported()` during SSR.
- **Static adapter / Workers.** `useAuth()`/`getAuth()`/`requireUser()` (and, since 2.1, `hasPermission()`/`requirePermission()`) fail with `MEEK143` under `static`; `/password` does not run on Workers (delegate hashing), `/auth` does.
