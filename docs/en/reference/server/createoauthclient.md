---
title: createOAuthClient
group: server
since: 1.15.0
description: OAuth 2 and OpenID Connect client with PKCE, state and nonce for the login and callback routes, with presets for Google, Entra ID and GitHub.
symbols:
  - "@meekojs/meeko/auth#createOAuthClient"
types:
  - "@meekojs/meeko/auth#OAuthClientOptions"
  - "@meekojs/meeko/auth#OAuthClient"
  - "@meekojs/meeko/auth#OAuthLoginOptions"
  - "@meekojs/meeko/auth#OAuthCallbackResult"
  - "@meekojs/meeko/auth#OAuthProfile"
related:
  - "@meekojs/meeko/auth#oidc"
  - "@meekojs/meeko/auth#google"
  - "@meekojs/meeko/auth#microsoftEntraId"
  - "@meekojs/meeko/auth#github"
  - "@meekojs/meeko/auth#oauth2"
  - "@meekojs/meeko/auth#OAuthError"
  - "@meekojs/meeko/server#SessionHandle"
  - docs/framework-auth-oauth.md#las-dos-rutas
  - docs/framework-auth-oauth.md#enlazar-cuentas
  - docs/framework-auth-oauth.md#modelo-de-amenazas
source-hash: ddbb7e990fbb88e553d18bed940af32692eb9084d71f5d90e753acb4496adcab
---

`createOAuthClient` creates the client used by the two routes of a login with an external provider: `login` stores the transaction (`state`, PKCE `code_verifier`, `nonce` and `next`) in a ten-minute `HttpOnly` cookie and redirects to the provider; `callback` requires it and deletes it, checks `state` in constant time and RFC 9207's `iss`, redeems the code and verifies the ID token with the provider's JWKS, or reads the profile in OAuth 2.

The result is a normalized profile (`issuer`, `subject`, `email`, `emailVerified`, `name`, `picture`) with which the application looks up the account and creates the Meeko session. It only uses `fetch` and Web Crypto, so it works on Node, Bun, Deno and Cloudflare Workers.

## Usage

<!-- no-check -->

```ts
// server/utils/oauth.ts
import { createOAuthClient, github, google } from "@meekojs/meeko/auth";

export const oauth = createOAuthClient({
  providers: {
    google: google({ clientId: process.env.GOOGLE_CLIENT_ID!, clientSecret: process.env.GOOGLE_CLIENT_SECRET }),
    github: github({ clientId: process.env.GITHUB_CLIENT_ID!, clientSecret: process.env.GITHUB_CLIENT_SECRET }),
  },
});
```

<!-- no-check -->

```ts
// server/api/auth/[provider]/login.get.ts
import { providerParams } from "../../../../shared/schemas/auth.js";
import { oauth } from "../../../utils/oauth.js";

export default defineApiRoute({
  params: providerParams,
  contentType: "response",
  handler: ({ params, context }) => oauth.login(context, params.provider),
});
```

<!-- no-check -->

```ts
// server/api/auth/[provider]/callback.get.ts
import { providerParams } from "../../../../shared/schemas/auth.js";
import { findOrCreateUser } from "../../../utils/accounts.js";
import { oauth } from "../../../utils/oauth.js";

export default defineApiRoute({
  params: providerParams,
  contentType: "response",
  handler: async ({ params, context }) => {
    const result = await oauth.callback(context, params.provider);
    const user = await findOrCreateUser(result.profile); // por (issuer, subject)
    await context.session.create({ userId: user.id });
    return result.redirect(); // 303 a next
  },
});
```

## Options

| Option           | Type                                 | Default                         | Description                                                                                                                                                                         |
| ---------------- | ------------------------------------ | ------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `providers`      | `Record<string, OAuthProvider>`      | —                               | Providers by id (letters, digits, `-` and `_`, up to 32), created with `oidc`, `google`, `microsoftEntraId`, `github` or `oauth2`.                                                  |
| `redirectUri`    | `string`                             | `/api/auth/{provider}/callback` | Path on this origin or absolute URL registered with the provider; `{provider}` is replaced by the id.                                                                               |
| `defaultNext`    | `string`                             | `/`                             | Destination after the callback if the login did not receive a valid `next`.                                                                                                         |
| `clockSkewMs`    | `number`                             | `60000`                         | Tolerance between clocks for `exp`, `iat`, `nbf` and `auth_time`; at most `600000`.                                                                                                 |
| `timeoutMs`      | `number`                             | `10000`                         | Limit of each request to the provider, combined with `context.signal`.                                                                                                              |
| `discoveryTtlMs` | `number`                             | `3600000`                       | How long a discovery document is reused.                                                                                                                                            |
| `jwksTtlMs`      | `number`                             | `600000`                        | How long a JWKS is reused.                                                                                                                                                          |
| `jwksCooldownMs` | `number`                             | `30000`                         | Minimum time between two downloads of the same JWKS, also on an unknown `kid`; it does not exceed `jwksTtlMs`.                                                                      |
| `staleIfErrorMs` | `number`                             | `86400000` (24 hours)           | Since `1.15`. How far past its expiration the saved discovery and JWKS are used if the provider fails when refreshing them; `0` disables it. It is never used for an unknown `kid`. |
| `secureCookies`  | `boolean`                            | the request is `https:`         | `__Host-meeko.oauth.*` cookie with `Secure`; otherwise, `meeko.oauth.*` without `Secure` (development on `http:`).                                                                  |
| `fetch`          | `(input, init) => Promise<Response>` | the global                      | `fetch` used to talk to the providers; useful in tests.                                                                                                                             |
| `now`            | `() => number`                       | `Date.now`                      | Clock in milliseconds; useful in tests.                                                                                                                                             |

## Return value

An immutable `OAuthClient`:

| Member                                          | Returns                            | What it does                                                                                     |
| ----------------------------------------------- | ---------------------------------- | ------------------------------------------------------------------------------------------------ |
| `providers`                                     | `readonly string[]`                | The configured ids.                                                                              |
| `login(context, provider, options?)`            | `Promise<Response>`                | Writes the transaction cookie and answers `302` to the provider, uncached and without `Referer`. |
| `authorizationUrl(context, provider, options?)` | `Promise<URL>`                     | The same, but returns the authorization URL.                                                     |
| `callback(context, provider)`                   | `Promise<OAuthCallbackResult>`     | `{ provider, profile, tokens, claims, next, redirect() }`, after all the checks.                 |
| `refresh(provider, refreshToken, options?)`     | `Promise<OAuthTokens>`             | Redeems a refresh token; keeps the previous one if the provider does not rotate it.              |
| `revoke(provider, token, options?)`             | `Promise<void>`                    | RFC 7009 revocation.                                                                             |
| `userInfo(provider, accessToken, { subject })`  | `Promise<Record<string, unknown>>` | Reads UserInfo and requires its `sub` to be `subject`.                                           |
| `verifyIdToken(provider, idToken, options?)`    | `Promise<IdTokenClaims>`           | Verifies an ID token received by another route.                                                  |
| `logoutUrl(provider, options?)`                 | `Promise<URL \| undefined>`        | `end_session_endpoint` URL with `id_token_hint` and `post_logout_redirect_uri`, or `undefined`.  |

`login` and `authorizationUrl` accept `{ next, scopes, prompt, loginHint, maxAgeSeconds, authorizationParams }`. Without `next`, the request's `?next=` parameter is read; any value that is not a path on this origin is replaced by `defaultNext`.

## Examples

### A sign-in button

```html
<a href="/api/auth/google/login?next=%2Fdashboard">Entrar con Google</a>
```

It is a normal navigation: the route answers a redirect, so it is not called with `api.*`.

### Provider errors as a page

<!-- no-check -->

```ts
// server/api/auth/[provider]/callback.get.ts
import { OAuthError } from "@meekojs/meeko/auth";

export default defineApiRoute({
  params: providerParams,
  contentType: "response",
  handler: async ({ params, context }) => {
    try {
      const result = await oauth.callback(context, params.provider);
      await context.session.create({ userId: (await findOrCreateUser(result.profile)).id });
      return result.redirect();
    } catch (error) {
      if (!(error instanceof OAuthError)) throw error;
      return new Response(null, { status: 303, headers: { location: `/login?error=${error.code.toLowerCase()}` } });
    }
  },
});
```

If the user cancels at the provider, `error.code` is `OAUTH_ACCESS_DENIED`; the transaction cookie is deleted anyway.

### Asking for credentials again before a sensitive action

<!-- no-check -->

```ts
// server/api/auth/[provider]/reauth.get.ts
export default defineApiRoute({
  params: providerParams,
  contentType: "response",
  handler: ({ params, context }) => oauth.login(context, params.provider, { prompt: "login", maxAgeSeconds: 300, next: "/settings/security" }),
});
```

With `maxAgeSeconds`, the callback requires an `auth_time` from at most five minutes ago (plus clock tolerance) and rejects it with `reason: "auth_time"` otherwise.

### Tests without a network

```ts
import { createOAuthClient, oidc } from "@meekojs/meeko/auth";

const responses: Record<string, unknown> = {
  "https://idp.test/.well-known/openid-configuration": {
    issuer: "https://idp.test",
    authorization_endpoint: "https://idp.test/authorize",
    token_endpoint: "https://idp.test/token",
    jwks_uri: "https://idp.test/jwks",
  },
};

export const oauth = createOAuthClient({
  providers: { idp: oidc({ issuer: "https://idp.test", clientId: "test" }) },
  fetch: async (url) => new Response(JSON.stringify(responses[url] ?? {}), { headers: { "content-type": "application/json" } }),
});
```

The injected `fetch` serves a fake provider's discovery, JWKS and token endpoint; the package's tests sign the ID tokens with Web Crypto keys.

## Common mistakes

### Passing an object instead of a preset

```ts bad
createOAuthClient({ providers: { google: { type: "oidc", issuer: "https://accounts.google.com", clientId: "x" } } });
```

It throws `TypeError: createOAuthClient(): provider google was not created with oidc(), google(), microsoftEntraId(), github() or oauth2()`. The presets validate the configuration and keep each provider's own rules, such as Google's two `iss` values.

<!-- no-check -->

```ts good
createOAuthClient({ providers: { google: google({ clientId: process.env.GOOGLE_CLIENT_ID!, clientSecret: process.env.GOOGLE_CLIENT_SECRET }) } });
```

### Setting by hand a parameter the client manages

```ts bad
google({ clientId, clientSecret, authorizationParams: { redirect_uri: "https://app.example/cb" } });
```

It throws `TypeError: google(): redirect_uri is set by the OAuth client and cannot be in authorizationParams`. The same goes for `state`, `nonce`, `code_challenge`, `scope` or `client_id`.

<!-- no-check -->

```ts good
createOAuthClient({ providers: { google: google({ clientId, clientSecret }) }, redirectUri: "https://app.example/cb/{provider}" });
```

### Identifying the account by email

<!-- no-check -->

```ts bad
const user = await db.users.findByEmail(result.profile.email);
```

There is no error, and it is an account takeover: in Entra ID the administrator of any tenant can write any `email`, and other providers do not always verify it.

<!-- no-check -->

```ts good
const user = (await db.accounts.find(result.profile.issuer, result.profile.subject)) ?? (result.profile.emailVerified ? await db.users.findByEmail(result.profile.email!) : undefined);
```

### Redirecting to `next` without validating it

<!-- no-check -->

```ts bad
return Response.redirect(new URL(context.request.url).searchParams.get("next")!, 303);
```

An open redirect: `?next=https://evil.example` leads to another site after signing in. Also, at the callback the original `next` is not in the URL, but in the transaction.

<!-- no-check -->

```ts good
return result.redirect(); // next ya validado: una ruta de este origen, o defaultNext
```

## Notes

- **Server.** It is imported from `@meekojs/meeko/auth`; it only uses Web APIs, `fetch` and Web Crypto. In Workers, create it in the `server/runtime.ts` factory with the bindings and pass it in `services`.
- **One instance.** Create the client once per process or isolate: it keeps discovery (one hour) and the JWKS (ten minutes) in memory.
- **CSRF.** The callback is a `GET` and Meeko does not check `Origin` on a `GET`: the `state` bound to that browser's `__Host-` cookie is the protection. `context.session.create()` works in a `GET` and rotates the session ID.
- **Several tabs.** Each login has its own cookie (by the first 16 characters of the `state`); at most five remain per browser.
- **Security.** PKCE `S256` always; `none` and `HS*` are never accepted; RFC 9207's `iss` is required if the provider announces it; errors never include tokens or secrets.
- **Tokens.** `result.tokens` are credentials: do not log them or send them to the browser; if you save the refresh token, encrypt it at rest.
