---
source-hash: 561fcbc267cf22ba1b1c997e37978b033519de765487701f0b9b56195dbfa181
---

# OAuth 2 and OpenID Connect

This guide expands [Authentication and sessions](framework-auth.md).

Since `1.15`, `@meekojs/meeko/auth` includes an OAuth 2 / OpenID Connect client for «Sign in with Google», «Sign in with Microsoft», «Sign in with GitHub» or any OIDC provider (Keycloak, Auth0, Okta, Authentik, Zitadel, Cognito…). It implements the Authorization Code flow with PKCE and verifies ID tokens with Web Crypto, with no dependencies: it works the same on Node, Bun, Deno and Cloudflare Workers. The application writes two short routes and decides which account corresponds to each identity; the session is Meeko's (`context.session`).

## What Meeko does for you

- **PKCE always**, with `S256`: the `code_verifier` (32 random bytes) never leaves the server except in the transaction cookie, so a stolen code cannot be redeemed.
- **`state` and `nonce`** of 32 random bytes. The `state` is compared in constant time with the saved one, and the ID token's `nonce` with the transaction's.
- **The transaction lives in a cookie** `__Host-meeko.oauth.<id>`: `HttpOnly`, `Secure`, `SameSite=Lax`, `Path=/`, no `Domain` and a `Max-Age` of ten minutes. The callback requires it, deletes it before checking anything else (a callback cannot be repeated) and rejects those older than ten minutes.
- **Discovery** (`/.well-known/openid-configuration`) with the `issuer` compared exactly, cached for one hour; **JWKS** cached for ten minutes, with a new download on an unknown `kid` (key rotation) at most every 30 seconds and shared among simultaneous requests. If the provider fails when refreshing them, the saved copies remain valid for up to 24 more hours (_stale-if-error_), never for an unknown `kid`.
- **Complete ID token verification**: compact JWS only; `RS256`, `RS384`, `RS512`, `PS256`, `PS384`, `PS512`, `ES256`, `ES384` and `EdDSA` (Ed25519); `none` and `HS*` are always rejected, and an `alg` must be in the provider's list and match the key's `kty`, curve, `alg` and `use`. Then, `iss`, `aud`, `azp`, `exp`, `iat`, `nbf`, `nonce`, `auth_time` with `max_age` and `at_hash`, with 60 seconds of tolerance between clocks.
- **Defense against provider mix-up**: the response's `iss` parameter (RFC 9207) is checked if it arrives and required if the provider announces it; each transaction remembers its provider and each provider has its own redirect URI.
- **Bounded requests** to the provider: time limit (10 s, combined with `context.signal`), size limit, no redirects followed and JSON only.
- **Typed errors** (`OAuthError`, an `ApiError`) that never contain tokens, codes or secrets.
- **Protected `next`** against open redirects: only paths on this origin.

## Configuration

### Variables

```sh
# .env (desarrollo; en producción, las del entorno)
MEEKO_PUBLIC_ORIGIN=https://example.com   # el origen exacto tras el proxy HTTPS
GOOGLE_CLIENT_ID=1234-abc.apps.googleusercontent.com
GOOGLE_CLIENT_SECRET=GOCSPX-…
GITHUB_CLIENT_ID=Iv23li…
GITHUB_CLIENT_SECRET=…
ENTRA_TENANT_ID=0d7c8a4e-1b2f-4c3d-9e8f-7a6b5c4d3e2f
ENTRA_CLIENT_ID=…
ENTRA_CLIENT_SECRET=…
```

The **redirect URI** you register with each provider is, by default, `<origin>/api/auth/<provider>/callback`: `https://example.com/api/auth/google/callback` in production and `http://localhost:4173/api/auth/google/callback` in development. The client computes it with the request's origin, which behind a proxy is that of `MEEKO_PUBLIC_ORIGIN`; the provider compares it character by character, so `localhost` and `127.0.0.1` are different URIs. `redirectUri` changes it: a path (`"/auth/{provider}/callback"`) or an absolute URL, with `{provider}` replaced by the id.

### The client

Create the client once and reuse it: it keeps discovery and the JWKS in memory.

```ts
// server/utils/oauth.ts
import { createOAuthClient, github, google, microsoftEntraId } from '@meekojs/meeko/auth'

export const oauth = createOAuthClient({
	providers: {
		google: google({ clientId: process.env.GOOGLE_CLIENT_ID!, clientSecret: process.env.GOOGLE_CLIENT_SECRET }),
		microsoft: microsoftEntraId({ tenant: process.env.ENTRA_TENANT_ID!, clientId: process.env.ENTRA_CLIENT_ID!, clientSecret: process.env.ENTRA_CLIENT_SECRET }),
		github: github({ clientId: process.env.GITHUB_CLIENT_ID!, clientSecret: process.env.GITHUB_CLIENT_SECRET }),
	},
})
```

Each provider's id (letters, digits, `-` and `_`, up to 32) is the `[provider]` segment of the routes. The options of `createOAuthClient`:

| Option           | Default                         | Description                                                                                               |
| ---------------- | ------------------------------- | --------------------------------------------------------------------------------------------------------- |
| `providers`      | —                               | Providers by id, created with `oidc`, `google`, `microsoftEntraId`, `github` or `oauth2`.                 |
| `redirectUri`    | `/api/auth/{provider}/callback` | Path or absolute URL registered with the providers.                                                       |
| `defaultNext`    | `/`                             | Destination after login if no valid `next` arrived.                                                       |
| `clockSkewMs`    | `60000`                         | Tolerance between clocks for `exp`, `iat`, `nbf` and `auth_time` (at most ten minutes).                   |
| `timeoutMs`      | `10000`                         | Limit of each request to the provider.                                                                    |
| `discoveryTtlMs` | one hour                        | How long a discovery document is reused.                                                                  |
| `jwksTtlMs`      | ten minutes                     | How long a JWKS is reused.                                                                                |
| `jwksCooldownMs` | `30000`                         | Minimum time between two downloads of the same JWKS, also on an unknown `kid`.                            |
| `staleIfErrorMs` | 24 hours                        | How far past its expiration the saved discovery and JWKS are used if the provider fails; `0` disables it. |
| `secureCookies`  | the request is `https:`         | `__Host-…` cookie with `Secure`; on `http://localhost` it is called `meeko.oauth.*` without `Secure`.     |
| `fetch`, `now`   | the globals                     | For tests.                                                                                                |

All providers accept `clientId`, `clientSecret`, `clientAuthentication` (`client_secret_basic` by default with a secret, `client_secret_post` or `none` for a public client without a secret), `scopes` and `authorizationParams` (extra parameters, such as `{ prompt: "select_account" }`; the ones the client manages, such as `state` or `redirect_uri`, throw `TypeError`).

### Google

1. In Google Cloud Console, **APIs & Services → Credentials → Create credentials → OAuth client ID**, type «Web application».
2. Under «Authorized redirect URIs», `https://example.com/api/auth/google/callback` and, for development, `http://localhost:4173/api/auth/google/callback`.
3. Copy the ID and the secret into `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET`.

```ts
google({ clientId: process.env.GOOGLE_CLIENT_ID!, clientSecret: process.env.GOOGLE_CLIENT_SECRET })
// Sólo cuentas de un dominio de Google Workspace, con refresh token:
google({ clientId, clientSecret, hostedDomain: 'example.com', offline: true })
```

- It requests `openid email profile`. Google signs with `RS256` and issues `iss` as `https://accounts.google.com` or `accounts.google.com`: both are valid and the profile always uses `https://accounts.google.com`, so the account key does not change.
- `hostedDomain` sends `hd` and requires the ID token to carry that `hd`: the parameter only filters Google's screen, the claim is the check. Without the option, any Google account gets in.
- `offline: true` adds `access_type=offline` and `prompt=consent`; without them, Google does not issue a refresh token.

### Microsoft Entra ID

1. In the Microsoft Entra admin center, **App registrations → New registration**. Choose the account types: one tenant, any organization or also personal accounts.
2. Under **Authentication → Add a platform → Web**, the URI `https://example.com/api/auth/microsoft/callback`.
3. Under **Certificates & secrets**, a client secret; the «Application (client) ID» is `ENTRA_CLIENT_ID` and the «Directory (tenant) ID» is `ENTRA_TENANT_ID`.

```ts
// Un inquilino: iss y tid deben ser exactamente los suyos.
microsoftEntraId({ tenant: process.env.ENTRA_TENANT_ID!, clientId, clientSecret })
// Varias organizaciones, sólo las que usted admite:
microsoftEntraId({ tenant: 'organizations', clientId, clientSecret, allowedTenants: ['0d7c8a4e-…', '6f1e2d3c-…'] })
```

- `tenant` is the tenant GUID, `organizations` (work or school accounts), `consumers` (personal Microsoft accounts) or `common` (both). A domain such as `contoso.onmicrosoft.com` throws `TypeError`: use the GUID, which is the one that appears in `iss`.
- With `common` and `organizations`, discovery publishes the issuer as a template, `https://login.microsoftonline.com/{tenantid}/v2.0`. The client takes the `tid` from the already verified token (it must be a GUID) and requires `iss` to be the template with that `tid`; it never fills the template with another value. `organizations` also rejects personal accounts. **Without `allowedTenants`, any Microsoft organization gets in**: if the application is not public, decide who has access.
- The profile's issuer is the tenant's (`https://login.microsoftonline.com/<tid>/v2.0`), so `(issuer, subject)` identifies the account. `sub` is different per application; if you need the user's id in the directory, read it from `claims.oid`.
- **The Entra ID email does not prove mailbox ownership**: the administrator of any tenant can write any `email` (the attack known as _nOAuth_). `emailVerified` is `true` only with the optional claim `xms_edov` (enable it under **Token configuration → Add optional claim**) or with `email_verified`.
- For a refresh token, add the `offline_access` scope: `scopes: ["openid", "email", "profile", "offline_access"]`.

### GitHub

1. Under **Settings → Developer settings → OAuth Apps → New OAuth App** (or a GitHub App with «Request user authorization»).
2. «Authorization callback URL»: `https://example.com/api/auth/github/callback`. An OAuth App accepts a single URL: create another one for development.

```ts
github({ clientId: process.env.GITHUB_CLIENT_ID!, clientSecret: process.env.GITHUB_CLIENT_SECRET })
github({ clientId, clientSecret, enterpriseUrl: 'https://github.example.com' }) // GitHub Enterprise Server
```

- GitHub is OAuth 2 without OpenID Connect: there is no ID token or discovery. The profile comes from `GET /user` and the email from `GET /user/emails`, with `X-GitHub-Api-Version: 2022-11-28`.
- `subject` is the user's **numeric id**, which does not change; the `login` can change and goes in `name` if there is no name.
- `email` is the **verified primary** one from `/user/emails`. Without the `user:email` scope or without a verified primary, `email` is `undefined`: the public email from `/user` is not used, because it does not have to be verified.
- It requests `read:user user:email` and authenticates with `client_secret_post`. GitHub answers its token errors with `200` and `{ "error": … }`: the client turns them into `OAUTH_TOKEN_ERROR`.
- GitHub has no RFC 7009 revocation (`revoke` throws `OAUTH_UNSUPPORTED`) or logout (`logoutUrl` returns `undefined`).

### Other OpenID Connect providers

`oidc` configures any provider with discovery:

```ts
oidc({ issuer: 'https://sso.example.com/realms/main', clientId: 'web', clientSecret: process.env.KEYCLOAK_SECRET })
oidc({ issuer: 'https://tenant.eu.auth0.com/', clientId, clientSecret }) // Auth0: con la barra final
```

- `issuer` is compared **exactly** with the discovery document's and with the tokens' `iss`, with or without a trailing `/` as the provider writes it. Copy the `issuer` value from its `/.well-known/openid-configuration`.
- The allowed algorithms are those of `id_token_signing_alg_values_supported` that the client knows how to verify (or `RS256` if the provider does not list them); `algorithms: ["ES256"]` restricts them.
- `additionalAudiences` accepts other audiences besides the client id; without it, an `aud` with several is rejected. With several, `azp` must be the client id.
- `userInfo: true` requests UserInfo after the callback and fills in the profile fields that are missing, checking that its `sub` is the ID token's.

### Other OAuth 2 providers

For a provider without OpenID Connect, `oauth2` receives the endpoints and a `profile` function that reads the user with the access token. `fetchJson` makes a `GET` to an `https:` URL with `Authorization: Bearer`, the same time and size limit and without following redirects:

```ts
oauth2({
	issuer: 'https://discord.com',
	clientId: process.env.DISCORD_CLIENT_ID!,
	clientSecret: process.env.DISCORD_CLIENT_SECRET,
	authorizationEndpoint: 'https://discord.com/oauth2/authorize',
	tokenEndpoint: 'https://discord.com/api/oauth2/token',
	revocationEndpoint: 'https://discord.com/api/oauth2/token/revoke',
	scopes: ['identify', 'email'],
	profile: async ({ fetchJson }) => {
		const user = (await fetchJson('https://discord.com/api/users/@me')) as { id: string; email?: string; verified?: boolean; global_name?: string }
		return { subject: user.id, email: user.email, emailVerified: user.verified === true, name: user.global_name }
	},
})
```

`issuer` is the provider's identifier in `OAuthProfile.issuer`: it forms the account key, so do not change it afterwards. `subject` must be a stable id, never the email or a username that can change. If `profile` throws another error, the callback throws `OAUTH_INVALID_PROVIDER_RESPONSE` with the original in `cause`. If the provider offers OIDC, use `oidc`: it verifies identity with a signature instead of trusting an API call.

## The two routes

The route parameter, in `shared/`:

```ts
// shared/schemas/auth.ts
import * as v from 'valibot'
export const providerParams = v.object({ provider: v.string() })
```

The login answers a redirect to the provider:

```ts
// server/api/auth/[provider]/login.get.ts
import { providerParams } from '../../../../shared/schemas/auth.js'
import { oauth } from '../../../utils/oauth.js'

export default defineApiRoute({
	params: providerParams,
	contentType: 'response',
	rateLimit: { limit: 20, window: '1m' },
	handler: ({ params, context }) => oauth.login(context, params.provider),
})
```

The callback verifies, finds or creates the account, starts the session and returns to `next`:

```ts
// server/api/auth/[provider]/callback.get.ts
import { OAuthError } from '@meekojs/meeko/auth'
import { providerParams } from '../../../../shared/schemas/auth.js'
import { findOrCreateUser } from '../../../utils/accounts.js'
import { oauth } from '../../../utils/oauth.js'

export default defineApiRoute({
	params: providerParams,
	contentType: 'response',
	rateLimit: { limit: 20, window: '1m' },
	handler: async ({ params, context }) => {
		try {
			const result = await oauth.callback(context, params.provider)
			const user = await findOrCreateUser(result.profile)
			await context.session.create({ userId: user.id }, { subject: user.id })
			return result.redirect()
		} catch (error) {
			if (!(error instanceof OAuthError)) throw error
			console.warn('oauth', params.provider, error.code, error.reason ?? error.providerError ?? '', context.requestId)
			return new Response(null, { status: 303, headers: { location: `/login?error=${error.code.toLowerCase()}` } })
		}
	},
})
```

And the link, a normal navigation (not `api.*`, because the response is a redirect):

```html
<a href="/api/auth/google/login?next=%2Fdashboard">Entrar con Google</a>
```

- **`next`** comes from `?next=` (or from `login(context, provider, { next })`) and must be a path on this origin: it starts with a single `/`, has no `\` or control characters, and stays on the same origin when resolved, at most 512 characters. An absolute URL (also one on this origin), `//other.example`, `/\other.example` or `/.//other.example` are replaced by `defaultNext`. It is validated at login and again at the callback.
- **`{ subject: user.id }`** associates the session with the user (your account's ID, not the provider's `sub`, which only identifies the external identity): without it there are no «Connected devices» or `revokeAll()`, `revokeOthers()` or `SessionManager.revokeSubject` (see [A user's sessions](framework-auth.md#a-users-sessions)). With [`useAuth()`](framework-auth-composable.md), `logout()` closes the Meeko session and `logout({ everywhere: true })` all of the user's sessions.
- **The callback is a `GET`.** Meeko does not check `Origin` on a `GET` (the navigation from the provider does not carry it); the `state` bound to the cookie is the protection against CSRF and _login CSRF_. `context.session.create()` works in a `GET` and rotates the session ID.
- **The cookie is deleted in any case**, also if the callback fails, and the response carries `Cache-Control: no-store` and `Referrer-Policy: no-referrer`, the error one too.
- **Without `try/catch`**, an `OAuthError` answers its status with `{ code }`, like any `ApiError`; with it, the application chooses the error page. Log `code`, `reason` and `providerError`: they contain no tokens.
- `login` accepts `{ next, scopes, prompt, loginHint, maxAgeSeconds, authorizationParams }`. `maxAgeSeconds` sends `max_age` and makes the callback require a recent `auth_time`: use it to ask for credentials again before a sensitive action.
- `authorizationUrl(context, provider, options)` does the same as `login` but returns the URL, to redirect with `redirect()` from a page.

### Several tabs at once

Each login writes its own cookie, whose name carries the first 16 characters (96 bits) of its `state`, so two tabs can sign in at once without overwriting each other and the callback finds its own without trying the others. At most five remain: a new login deletes the oldest, so that abandoned logins do not make the `Cookie` header grow (each takes about 300 bytes). The alternative, a single cookie with a list, would lose transactions when two tabs rewrite it at the same time.

The cookie is neither encrypted nor signed, on purpose: it is `HttpOnly` and `__Host-` (no subdomain can write or read it), and the only thing it contains that a third party must not see, the `code_verifier`, is only useful with a code issued for that same browser. That way there is no key to manage or rotate.

## Linking accounts

Identify each external account by **`(profile.issuer, profile.subject)`** and never by the email:

```sql
CREATE TABLE oauth_accounts (
  issuer text NOT NULL,
  subject text NOT NULL,
  user_id bigint NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (issuer, subject)
);
```

```ts
// server/utils/accounts.ts
import type { OAuthProfile } from '@meekojs/meeko/auth'

export async function findOrCreateUser(profile: OAuthProfile): Promise<{ id: number }> {
	const linked = await db.oneOrNone('SELECT user_id AS id FROM oauth_accounts WHERE issuer = $1 AND subject = $2', [profile.issuer, profile.subject])
	if (linked) return linked
	// Sólo un correo verificado por el proveedor puede unir esta identidad a una cuenta existente.
	const existing = profile.emailVerified && profile.email ? await db.oneOrNone('SELECT id FROM users WHERE email = lower($1)', [profile.email]) : null
	const user = existing ?? (await db.one('INSERT INTO users (email, name) VALUES (lower($1), $2) RETURNING id', [profile.emailVerified ? profile.email : null, profile.name]))
	await db.none('INSERT INTO oauth_accounts (issuer, subject, user_id) VALUES ($1, $2, $3)', [profile.issuer, profile.subject, user.id])
	return user
}
```

- `subject` is stable and unique within its issuer; an email changes owner, repeats across providers and some providers do not verify it.
- **Use `email` to link only if `emailVerified` is `true`**. Otherwise, whoever writes another person's email into their provider account would get into the victim's account. When in doubt, `emailVerified` is `false`: Entra ID without `xms_edov`, GitHub without a verified primary, an `email_verified` that is not the boolean `true`.
- Safer still: do not link automatically. If the verified email already has an account, ask the user to sign in with their previous method and link the provider from their profile, with their session already open.
- For Google with `hostedDomain` or Entra ID with one tenant, `profile.issuer` already restricts the organization; with several, check `claims.tid` or `claims.hd` if authorization depends on them.

## Renewing, revoking and signing out

Meeko's session is independent of the provider's tokens: you do not need to save them to log in. Save them only if the application calls the provider's API (Google Drive, the GitHub API) and, then, **encrypt the refresh token at rest** and never send it to the browser.

```ts
const tokens = await oauth.refresh('google', storedRefreshToken, { subject: account.subject })
// tokens.refreshToken es el nuevo si el proveedor lo rotó, o el mismo si no.
```

- `refresh` throws `OAUTH_TOKEN_ERROR` with `providerError: "invalid_grant"` if the refresh token expired or was revoked: delete the saved one and ask the user to sign in again. A new ID token is verified (without `nonce`) and, with `subject`, must belong to the same user.
- `revoke(provider, token, { tokenTypeHint })` revokes at the provider (RFC 7009). An already invalid token is not an error; a provider without `revocation_endpoint` throws `OAUTH_UNSUPPORTED`.
- `userInfo(provider, accessToken, { subject })` reads UserInfo and throws `OAUTH_USERINFO_MISMATCH` if its `sub` is not `subject`.
- `verifyIdToken(provider, idToken, { nonce, maxAgeSeconds, accessToken })` verifies an ID token received by another route. Without `nonce`, the claim is not checked: always pass it if you sent one.

To also close the provider's session (RP-Initiated Logout), first revoke Meeko's and return the `logoutUrl` URL, which the browser opens:

```ts
// server/api/auth/logout.post.ts
import { logoutResult } from '../../../shared/schemas/auth.js'
import { oauth } from '../../utils/oauth.js'

export default defineApiRoute({
	auth: 'required',
	response: logoutResult, // v.object({ url: v.nullable(v.string()) })
	handler: async ({ context }) => {
		const { provider, idToken } = context.session.current!.data
		await context.session.revoke()
		const url = await oauth.logoutUrl(provider, { idTokenHint: idToken, postLogoutRedirectUri: 'https://example.com/' })
		return { url: url?.href ?? null }
	},
})
```

```ts
const { url } = await api.auth.logout.post()
location.assign(url ?? '/')
```

`logoutUrl` adds `client_id`, `id_token_hint`, `post_logout_redirect_uri` (an absolute URL registered with the provider) and `state`, keeping the `end_session_endpoint`'s query; it returns `undefined` if the provider has none (GitHub and `oauth2`). To use `id_token_hint`, save `result.tokens.idToken` in the session when starting it; without it, the provider usually asks which account to close.

## Cloudflare Workers and other runtimes

The client only uses `fetch`, Web Crypto (`crypto.subtle`, also Ed25519), `AbortSignal.timeout` and `AbortSignal.any`, which exist in Node 24, Bun, Deno and Workers; requests use `redirect: "manual"` and reject any `3xx`, which all runtimes support. In Workers there is no `process.env` without `nodejs_compat`: create the client in the `server/runtime.ts` factory, which receives the bindings and runs once per isolate, and pass it as a service:

```ts
// server/runtime.ts
import { createOAuthClient, google } from '@meekojs/meeko/auth'
import { defineServerRuntime } from '@meekojs/meeko/server'

export default defineServerRuntime(({ env }) => {
	const oauth = createOAuthClient({ providers: { google: google({ clientId: env.GOOGLE_CLIENT_ID!, clientSecret: env.GOOGLE_CLIENT_SECRET }) } })
	return {
		// sessions: su SessionManager con D1 o Upstash, como en framework-deployment.md.
		services: { oauth },
	}
})
```

```ts
// server/api/auth/[provider]/login.get.ts
export default defineApiRoute({
	params: providerParams,
	contentType: 'response',
	handler: ({ params, context }) => context.services.oauth.login(context, params.provider),
})
```

The discovery and JWKS cache lives in each isolate's memory: the first request of a new isolate downloads them. Secrets go in `wrangler secret put`, never in `wrangler.toml`.

## Errors

`OAuthError` is an `ApiError` with `code`, `status`, `reason` (with `OAUTH_INVALID_ID_TOKEN`), `providerError` (the provider's `error`, only with valid characters and at most 64) and `providerErrorDescription` (without control characters, at most 256; provider text, do not show it as HTML). Its internal message never includes tokens, codes, the `code_verifier` or secrets.

| `code`                            | Status | When                                                                                                  |
| --------------------------------- | ------ | ----------------------------------------------------------------------------------------------------- |
| `OAUTH_UNKNOWN_PROVIDER`          | 404    | The route's `[provider]` is not configured.                                                           |
| `OAUTH_INVALID_CALLBACK`          | 400    | `code` or `state` are missing, repeated, have another shape or the URL is too long.                   |
| `OAUTH_TRANSACTION_MISSING`       | 400    | There is no cookie for that `state`: another browser, a repeated callback or an expired cookie.       |
| `OAUTH_TRANSACTION_INVALID`       | 400    | The cookie cannot be read.                                                                            |
| `OAUTH_TRANSACTION_EXPIRED`       | 400    | More than ten minutes passed since the login.                                                         |
| `OAUTH_STATE_MISMATCH`            | 400    | The `state` is not the transaction's.                                                                 |
| `OAUTH_PROVIDER_MISMATCH`         | 400    | The transaction was started with another provider.                                                    |
| `OAUTH_ISSUER_MISMATCH`           | 400    | The response's `iss` (RFC 9207) is missing when the provider announces it, or is from another issuer. |
| `OAUTH_ACCESS_DENIED`             | 403    | The user rejected the permission (`error=access_denied`).                                             |
| `OAUTH_AUTHORIZATION_ERROR`       | 400    | Another `error=` from the provider in the callback.                                                   |
| `OAUTH_TOKEN_ERROR`               | 400    | The token or revocation endpoint answered an OAuth error, such as `invalid_grant`.                    |
| `OAUTH_INVALID_ID_TOKEN`          | 401    | The ID token fails verification; `reason` says which check.                                           |
| `OAUTH_USERINFO_MISMATCH`         | 401    | UserInfo's `sub` is not the ID token's.                                                               |
| `OAUTH_PROVIDER_UNAVAILABLE`      | 502    | No response in time, a `5xx`, a redirect, another content type or a response that is too large.       |
| `OAUTH_INVALID_PROVIDER_RESPONSE` | 502    | Discovery, JWKS, tokens or profile with another shape, or a discovery with another `issuer`.          |
| `OAUTH_UNSUPPORTED`               | 500    | The operation does not exist for that provider, such as `revoke` without `revocation_endpoint`.       |

The `reason`s of `OAUTH_INVALID_ID_TOKEN` are `malformed`, `type`, `algorithm`, `key`, `signature`, `issuer`, `audience`, `azp`, `expired`, `issued_in_future`, `not_yet_valid`, `nonce`, `auth_time`, `subject`, `at_hash`, `tenant` and `hosted_domain`. If `context.signal` aborts (the client left or the session was revoked), the callback rejects with the abort reason, not with an `OAuthError`. Configuration errors (`createOAuthClient`, the presets, a reserved `authorizationParams`) are `TypeError` at startup or when called.

## Troubleshooting

- **`redirect_uri_mismatch` at the provider.** Register exactly the URI the client sends: the scheme, the host (`localhost` is not `127.0.0.1`), the port and the path. Behind a proxy, configure `MEEKO_PUBLIC_ORIGIN`; without it, the origin would be the internal one.
- **`OAUTH_TRANSACTION_MISSING` on the first attempt.** The login and the callback must have the same origin: a `__Host-` cookie from `https://` does not reach a callback on `http://`, nor does the `localhost` one reach `127.0.0.1`. Check that the browser accepts cookies and that nothing in between (a CDN) removes them. The client does not support `response_mode=form_post`: with a cross-site `POST`, the browser does not send a `SameSite=Lax` cookie.
- **`OAUTH_INVALID_PROVIDER_RESPONSE` at startup.** Almost always, the configured `issuer` is not exactly the discovery document's (Auth0's trailing `/`, `http` versus `https`, a Keycloak realm) or an endpoint is not `https:`.
- **`expired` or `issued_in_future`.** The server clock is off: synchronize it with NTP. `clockSkewMs` widens the tolerance, to at most ten minutes.
- **`algorithm`.** The provider signs with an algorithm that is not in the list: `HS256` (in Auth0, change it to `RS256` in the application's advanced settings) or one that `algorithms` excludes.
- **`key` after a key rotation.** The JWKS is downloaded again on an unknown `kid` at most every `jwksCooldownMs` (30 s): logins in those seconds fail and the following ones work.
- **`tenant` with Entra ID.** The user's tenant is not in `allowedTenants`, or with `organizations` a personal account got in.
- **GitHub without email.** The `user:email` scope is missing or the user has no verified primary email.
- **`OAUTH_PROVIDER_UNAVAILABLE`.** The provider did not answer within `timeoutMs` or answered an error; in Workers, check that outbound Internet access is not restricted. Since `1.15`, if discovery and the JWKS were already downloaded once, a failure to refresh them does not cut off logins for `staleIfErrorMs` (24 hours): the saved copies keep being used and a retry happens at most every `jwksCooldownMs`. A token signed with a `kid` that the saved copy does not have still needs a successful download, and a key the provider withdrew in a successful download does not come back.

## Threat model

| Threat                                                                                    | Defense                                                                                                                                                                                                                                                                             |
| ----------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| CSRF at the callback and _login CSRF_ (signing the victim in with the attacker's account) | The random `state` must match, in constant time, the one in that browser's `HttpOnly` and `__Host-` cookie; another browser does not have it.                                                                                                                                       |
| Injection or theft of the authorization code                                              | PKCE `S256`: the code is only redeemed with the `code_verifier` from that browser's cookie. The redirect URI is sent the same in both steps.                                                                                                                                        |
| Replay of a callback or an ID token                                                       | The cookie is deleted before any other check and expires after ten minutes; the `nonce` binds the ID token to the transaction; the provider only redeems each code once.                                                                                                            |
| Provider mix-up                                                                           | Each transaction remembers its provider; RFC 9207's `iss` is checked and required if the provider announces it; discovery must name exactly its `issuer`; one redirect URI per provider.                                                                                            |
| Open redirect through `next`                                                              | Only paths on this origin, validated at login and at the callback; anything else is `defaultNext`.                                                                                                                                                                                  |
| Tokens in logs or in `Referer`                                                            | Errors never include tokens, codes or secrets; the callback answers with a redirect, uncached and with `Referrer-Policy: no-referrer`, so the URL with the code does not reach another site.                                                                                        |
| ID token forgery                                                                          | Signature verified with the discovery document's JWKS (never with keys from the header: `jwk`, `jku`, `x5u`); `none` and `HS*` rejected; `alg` in the list and consistent with the key; RSA of at least 2048 bits.                                                                  |
| Key rotation and a compromised JWKS                                                       | A new download on an unknown `kid`, limited to one every 30 s and shared among requests; the JWKS expires after ten minutes, so a withdrawn key stops being valid on the next successful download (if the provider is down, the saved copy is valid at most `staleIfErrorMs` more). |
| Clock skew                                                                                | A configurable 60 s tolerance for `exp`, `iat`, `nbf` and `auth_time`; the transaction also expires by time.                                                                                                                                                                        |
| A slow, down or malicious provider                                                        | Time limit, size limit (64 KiB of discovery, 256 KiB of JWKS and tokens), no redirects and JSON only; a failure never grants access.                                                                                                                                                |
| Account takeover by email                                                                 | `(issuer, subject)` as the key; strict `emailVerified` (Entra ID only with `xms_edov`, GitHub only the verified primary).                                                                                                                                                           |
| `Cookie` header inflated by abandoned logins                                              | At most five transactions per browser. A foreign site can start logins in the victim's browser and thereby discard one in progress: the user only has to repeat it.                                                                                                                 |

## Security checklist

- [ ] `MEEKO_PUBLIC_ORIGIN` is the public `https://` origin and the registered redirect URIs are exactly `https://<origin>/api/auth/<provider>/callback`.
- [ ] Client secrets live in the environment (or in `wrangler secret`), never in code or in `shared/`.
- [ ] Accounts are looked up by `(profile.issuer, profile.subject)`; the email only links if `emailVerified` is `true`.
- [ ] With multi-tenant Entra ID, `allowedTenants` limits the organizations; with Google Workspace, `hostedDomain`.
- [ ] The callback creates the session with `context.session.create(data, { subject: user.id })` (which rotates the ID) and returns with `result.redirect()`.
- [ ] Errors are logged by `code`, `reason` and `providerError`, never with the tokens.
- [ ] If you save refresh tokens, they are encrypted at rest and revoked when the account is unlinked.
- [ ] The login and callback routes have `rateLimit`.
- [ ] The server clock is synchronized (NTP).
- [ ] The client is created once per process or isolate, not on every request.
