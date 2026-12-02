---
source-hash: 0c94c41e5da7a98945f1f91d61798978d2e63837373eb3b7c81cda044d93909f
---

# Authentication and sessions

This guide expands [the framework overview](framework.md).

## Authentication map

Meeko authentication is built in layers: each one builds on the previous one and can be used without the next ones.

| Layer                                                                    | What it solves                                                                                                                                                                                                             | Guide                                                     |
| ------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------- |
| **1. Sessions** (`@meekojs/meeko/server`)                                | The opaque cookie, the stores, `rateLimit`, passwords (`@meekojs/meeko/password`) and, since `1.15`, a user's sessions: list them, revoke them, close them after inactivity and cap how many a user can have (this guide). | This page                                                 |
| **2. `useAuth()`**                                                       | The user and the session actions in components: show who is signed in, sign out (also on other devices), «Connected devices», and `getAuth()` and `requireUser()` on the server.                                           | [The session in components](framework-auth-composable.md) |
| **3. Accounts and MFA** (`@meekojs/meeko/auth`)                          | One-time tokens (password reset, magic links, email verification), TOTP, recovery codes and `LoginGuard`, the login guard.                                                                                                 | [Accounts, MFA and recovery](framework-auth-accounts.md)  |
| **4. OAuth 2 and OpenID Connect** (`@meekojs/meeko/auth`)                | «Sign in with Google, Microsoft or GitHub» and any OIDC provider: `createOAuthClient`, with PKCE and verified ID tokens.                                                                                                   | [OAuth 2 and OpenID Connect](framework-auth-oauth.md)     |
| **5. Passkeys** (`@meekojs/meeko/auth` and `@meekojs/meeko/auth/client`) | WebAuthn: the server verifies and the browser registers and uses the passkey.                                                                                                                                              | [Passkeys (WebAuthn)](framework-auth-passkeys.md)         |

Every login ends the same way: the application decides who the user is and calls `context.session.create(data, { subject: user.id })`. The `subject` is what ties the layers together: with it, `useAuth()` can show the devices, and a password change, a reset or an administrator can close all of the user's sessions with `revokeAll()`, `revokeOthers()` or `SessionManager.revokeSubject` (see [A user's sessions](#a-users-sessions)). A password reset, a second factor, an OAuth login and a passkey share those two pieces: the session and, wherever there is a secret that can be guessed, `rateLimit` and `LoginGuard`.

`@meekojs/meeko/auth` is portable server code (Web APIs and Web Crypto: Node, Bun, Deno and Cloudflare Workers) and is not imported in a component: `meeko check` warns with `MEEK109`. `@meekojs/meeko/auth/client` is the browser side of passkeys and never imports server code. With the `static` adapter, `useAuth()`, `getAuth()` and `requireUser()` fail with `MEEK143`, because there is no server to read the session.

## Authentication

Since `1.2`, Meeko handles the delicate parts of login: an opaque `HttpOnly`, `Secure`, host-only cookie, Redis sessions across instances with revocation, Origin and CSRF, scrypt passwords, attempt limiting and session types. The application only decides who can log in. A private panel for one account looks like this:

**1. Variables** (`.env` in development, ignored by git; environment variables in production):

```sh
MEEKO_PUBLIC_ORIGIN=https://example.com       # the exact origin behind the HTTPS proxy
MEEKO_REDIS_URL=rediss://default:…@redis.example.com:6380
MEEKO_TRUST_PROXY=1                           # a proxy (Traefik, Caddy, nginx) in front
ADMIN_USERNAME=ada
ADMIN_PASSWORD_HASH=scrypt$131072$8$1$…       # npx meeko auth hash
```

The last two belong to the application, without the reserved `MEEKO_` prefix. Install the Redis client with `npm install redis`; in development sessions live in memory and Redis is unnecessary. There is no `server/runtime.ts`: see [Sessions without configuration](#sessions-without-configuration).

**2. The session type**, defined once for pages, API, RPC and Socket:

```ts
// server/types/session.d.ts
import type {} from '@meekojs/meeko/server'
declare module '@meekojs/meeko/server' {
	interface MeekoSession {
		user: string
		role: 'owner'
	}
}
```

**3. Login and logout:**

```ts
// server/api/auth/login.post.ts
import { verifyPassword } from '@meekojs/meeko/password'

export default defineApiRoute({
	body: loginInput,
	response: okResult,
	origin: 'required',
	rateLimit: { limit: 5, window: '5m' },
	handler: async ({ body, context }) => {
		const valid = await verifyPassword(body.password, process.env.ADMIN_PASSWORD_HASH ?? '')
		if (!valid || body.username !== process.env.ADMIN_USERNAME) throw new ApiError('INVALID_CREDENTIALS', 401)
		await context.session.create({ user: body.username, role: 'owner' })
		return { ok: true as const }
	},
})
```

```ts
// server/api/auth/logout.post.ts
export default defineApiRoute({
	auth: 'required',
	status: 204,
	handler: async ({ context }) => {
		await context.session.revoke()
	},
})
```

`verifyPassword` always runs, even for an incorrect username, so the response time does not reveal which of the two failed. `defineApiRoute` and `ApiError` are auto-imported in `server/`, and `loginInput` and `okResult`, exported from `shared/schemas/auth.ts`, everywhere in the project: do not import them. Only `verifyPassword` needs its import. From the browser, `await api.auth.login.post({ body })` and `await api.auth.logout.post()`: the client sends Origin and the CSRF token.

**4. A protected page:**

```html
<!-- app/pages/dashboard.meeko -->
<script
	server
	lang="ts"
>
	const { context } = usePage()
	const session = context.session.current
	if (session?.data.role !== 'owner') redirect('/login')
	export const user = session.data.user
</script>

<template>
	<h1>Hello, {user}</h1>
</template>
```

What Meeko does for you in this example:

- The `__Host-meeko.sid` cookie is opaque, `HttpOnly`, `Secure`, `SameSite=Lax` and host-only; `MEEKO_SESSION_TTL` and `MEEKO_SESSION_SAMESITE` configure it. The ID changes on login and the entire family is revoked on logout, including on other instances.
- The `Origin` check on every mutation (since `1.8`; `origin: "required"` makes it explicit) and `session.create()` itself prevent _login CSRF_ (see [Origin in anonymous mutations](#origin-in-anonymous-mutations)); `auth: "required"` and the CSRF token protect logout.
- `rateLimit` counts attempts per IP in Redis (or, without Redis, in SQL; see [SQL rate limiting](#sql-rate-limiting)), and `MEEKO_TRUST_PROXY` ensures the IP is the client's rather than the proxy's.
- `verifyPassword` compares in constant time and accepts existing hashes with the same format.

### Session types: `MeekoSession`

Without a declaration, `context.session.current.data` is `unknown`, as through `1.1`, and `session.create(data)` accepts any serializable value. Since `1.2`, a module augmentation of the `MeekoSession` interface from `@meekojs/meeko/server` sets the shape throughout the application: `RequestContext.session` becomes `SessionHandle<MeekoSession>`, so `context.session.current?.data` and `create(data)` are typed in pages' `<script server>` (`usePage().context`), in API, RPC and Socket, and in `authorize` and `locals`. The resulting type is called `SessionData`. Declare it in a `.d.ts` file under `server/` (for example, `server/types/session.d.ts`), which `meeko check` and the editor include in all projects, and start with `import type {} from "@meekojs/meeko/server";`: this makes the file a module and ensures TypeScript always loads the module it augments, even if the code reading the session only imports `@meekojs/meeko/framework` (with `export {}`, the augmentation would be lost in those files). The type does not validate at runtime: if you change the shape, previously stored sessions keep the old one until they expire or are recreated.

### Passwords

`@meekojs/meeko/password` (since `1.2`) stores and checks passwords with scrypt:

- `hashPassword(password)` returns `scrypt$<N>$<r>$<p>$<sal>$<hash>`, with N = 2^17, r = 8, p = 1 (128 MiB per calculation), a random 16-byte salt and a 32-byte key, both in base64url. The format describes its own parameters, so a stored hash remains valid even if the defaults change.
- `verifyPassword(password, hash)` recalculates with the hash's parameters and compares in constant time (`timingSafeEqual`). It accepts manually written hashes with the same format, such as `scrypt$131072$8$1$…` with a 32-byte salt and a 64-byte key, without regenerating them. A malformed hash or parameters outside the limits (N a power of two between 2^10 and 2^20, `r` up to 32, `p` up to 16) throws `TypeError`: this is a configuration failure, rather than an incorrect password. An empty password or one larger than 4096 bytes returns `false` without any calculation.
- `needsRehash(hash)` indicates whether the hash uses weaker parameters than the current ones; after a successful login, store `await hashPassword(password)` in its place.

At most two hashes are calculated concurrently per process, to bound memory (256 MiB) and avoid occupying all `libuv` threads; combine login with [`rateLimit`](#rate-limiting-ratelimit). When the user does not exist, still compare against a fixed hash so response time does not reveal which accounts exist.

**Why a separate subpath.** Web Crypto, the only cryptography in `@meekojs/meeko/server`, does not offer memory-hard derivation functions (scrypt, Argon2), and a JavaScript implementation would be dozens of times slower, requiring a lower cost. `node:crypto` implements them natively and exists in Node, Bun and Deno, so `/password` imports it while `/server` remains portable (Web APIs and `node:async_hooks`). It is unsuitable for Cloudflare Workers: although `nodejs_compat` offers scrypt, the 128 MiB of a calculation with these parameters exhaust an isolate's memory; in Workers, delegate verification to an external service.

To obtain a hash without writing code:

```sh
npx meeko auth hash                       # prompts for the password twice, without displaying it
printf '%s' "$PASSWORD" | npx meeko auth hash   # or reads it from stdin
```

The command writes only the hash line to stdout, ready for `.env` (`ADMIN_PASSWORD_HASH=…`); warnings go to stderr.

### Rate limiting: `rateLimit`

Since `1.2`, `defineApiRoute` and `defineRpc` accept `rateLimit: { limit, window, key? }`: at most `limit` requests per fixed `window` (milliseconds or text such as `"30s"`, `"5m"`, `"1h"`). A request exceeding it receives `429 RATE_LIMITED` with `Retry-After` (seconds until the next window), without validating input or running the handler. It is checked after Origin and CSRF and before `auth`, `authorize`, input and `locals`, so it also limits anonymous clients.

```ts
export default defineApiRoute({
	body: loginInput,
	response: okResult,
	origin: 'required',
	rateLimit: { limit: 5, window: '5m' },
	handler: async ({ body, context }) => {
		/* … */
	},
})
```

- **Key.** Without `key`, each client IP has its own counter per route (IPv6 addresses by their /64 network, because a client has an entire /64). The IP is `context.clientAddress`: the connection IP provided by the adapter (Node, Bun, Deno; in Workers, `CF-Connecting-IP`, set by Cloudflare). If Meeko does not know it, all clients share the route's counter. `key: (context) => string` counts by another subject, such as the session user; it runs before input validation, so it receives no body. A dynamic route (`/api/users/[id]`) has a single counter for all its values.
- **Proxies.** `X-Forwarded-For` is never read without `MEEKO_TRUST_PROXY`, because any client can send it. With a number `n`, the IP is the entry added by the outermost trusted proxy, the `n`th from the right: with a single proxy (Traefik in Coolify, Caddy, nginx), use `MEEKO_TRUST_PROXY=1`, and entries forged by the client on the left are ignored. `true` takes the leftmost entry: this is only safe if the entry proxy replaces the header instead of appending itself. An entry with a port, such as one written by Azure Application Gateway (`203.0.113.7:5678` or `[2001:db8::1]:5678`), counts by its IP; if the selected entry is not an IP, the request counts with the connection's IP (the proxy's), never with the shared counter for unknown clients. Without the variable, behind a proxy all clients share the proxy's counter. An invalid value stops startup.
- **Middleware and local calls.** Server middleware passing a new request to `next()` (`next(new Request(request, { headers }))`) retains the connection IP. `createLocalCalls` uses the same route counter as the HTTP dispatcher and the IP of the `context` it receives, so a local call does not bypass the route limit. A custom host creating its `Request` objects without a Meeko adapter (`serveNode`, `toNodeListener`, `createBunServer`, `serveDeno` or `createWorker`) has no connection IP: its clients share the route counter unless it declares `key`.
- **Storage.** Counters live in the session store: in memory with `MemorySessionStore` and, with `RedisSessionStore` (including [Sessions without configuration](#sessions-without-configuration)), in `<prefix>ratelimit:<resumen>`, with a Lua script that performs `INCR` and `PEXPIRE` atomically across all instances. The key stores a SHA-256 digest of the route and subject, never the plaintext IP or key. If Redis fails, the request is rejected with `500` (_fail closed_) and the error reaches `onError`.
- **Custom store.** A `SessionStore` can implement `rateLimit(key, windowMs)`, which counts one request in fixed window `key` and resolves `{ count, resetInMs }` (type `RateLimitHit`); it must be atomic across instances and reject on failure. Since `1.7`, `SqlSessionStore` implements it when its driver provides `rateLimit` (see [SQL rate limiting](#sql-rate-limiting)); without it, counters live in each instance's or isolate's memory, and Meeko warns once in production.
- A `limit` that is not a positive integer, an invalid `window` or an empty `key` responds with `500 INVALID_RATE_LIMIT`.

### SQL rate limiting

Since `1.7`, an application without Redis shares `rateLimit` counters across instances through its database: `SqlSessionDriver.rateLimit(key, windowMs, now)` is optional and, if the driver implements it, `SqlSessionStore` delegates to it. Without it everything works as through `1.6`: counters in each instance's memory and a production warning.

The semantics match Redis and memory: a **fixed window** per key. The first request opens the window (`count = 1`, `window_ends_at = now + windowMs`); subsequent requests add one and retain its end; the first request after the end resets it. A route changing `window` does not shorten or extend an already open window. The driver returns the resulting row, `{ count, windowEndsAt }` (type `SqlRateLimitRow`; `Number()` accepts a `bigint` returned as text); Meeko calculates `resetInMs = windowEndsAt - now` and, above the limit, responds with `429` and `Retry-After` in seconds rounded up (at least 1). `now` is the instance's clock, as in `replace`. If the statement fails, the request is rejected with `500` (_fail closed_).

`key` arrives as the 32 bytes of the SHA-256 of the counter key, which Meeko already calculates as a SHA-256 digest of the route and subject: the table never stores a plaintext IP or key (including those from manually calling `SessionManager.rateLimit`) and the column has fixed width. The statement must be atomic against concurrent requests from all instances; in PostgreSQL, a single `INSERT … ON CONFLICT DO UPDATE … RETURNING` suffices:

```sql
-- Once, in a migration. UNLOGGED: no WAL, faster; after a server crash
-- the table is emptied and counters restart, which is acceptable for a limit.
CREATE UNLOGGED TABLE IF NOT EXISTS meeko_rate_limits (
  key bytea PRIMARY KEY,
  window_ends_at bigint NOT NULL,
  count integer NOT NULL
);
CREATE INDEX IF NOT EXISTS meeko_rate_limits_window_ends_at ON meeko_rate_limits (window_ends_at);

-- Each rate-limited request: $1 = key, $2 = now, $3 = windowMs.
INSERT INTO meeko_rate_limits AS r (key, window_ends_at, count) VALUES ($1, $2::bigint + $3::bigint, 1)
ON CONFLICT (key) DO UPDATE SET
  count = CASE WHEN r.window_ends_at <= $2 THEN 1 ELSE r.count + 1 END,
  window_ends_at = CASE WHEN r.window_ends_at <= $2 THEN EXCLUDED.window_ends_at ELSE r.window_ends_at END
RETURNING count, window_ends_at;

-- Periodic cleanup (cron, pg_cron or an application task): $1 = now.
DELETE FROM meeko_rate_limits WHERE window_ends_at <= $1;
```

Both `UPDATE` assignments read the previous row, so resetting `count` and `window_ends_at` happens together. A driver with `node-postgres`:

```ts
// server/runtime.ts (excerpt)
import pg from 'pg'
import type { SqlSessionDriver } from '@meekojs/meeko/server'

const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL })
const rateLimitSql = `INSERT INTO meeko_rate_limits AS r …` // the statement above

const driver: SqlSessionDriver = {
	// read, write, remove, replace and revokeFamily, as usual.
	...sessionStatements(pool),
	async rateLimit(key, windowMs, now) {
		const { rows } = await pool.query<{ count: number; window_ends_at: string }>(rateLimitSql, [Buffer.from(key), now, windowMs])
		return { count: rows[0]!.count, windowEndsAt: Number(rows[0]!.window_ends_at) }
	},
}
```

In Cloudflare D1, `D1SessionDriver` implements it with the `rateLimitTable` option (see [Sessions in D1](framework-deployment.md#sessions-in-d1)).

### Client IP behind a proxy

The client IP has two access paths, with the same policy as `rateLimit`:

- **`context.clientAddress`**, wherever there is a `RequestContext`: API, RPC, pages' `<script server>`, server route middleware (`context.clientAddress`) and Socket channels.
- **`clientAddress(request, env?)`** from `@meekojs/meeko/server` (since `1.7`), wherever there is only a `Request`: `defineServerMiddleware` and `addServerHandler` handlers.

```ts
// server/middleware/10-access-log.ts
import { clientAddress } from '@meekojs/meeko/server'

export default defineServerMiddleware(async (request, next) => {
	// Behind Traefik with MEEKO_TRUST_PROXY=1, the visitor's address rather than the proxy's.
	const ip = clientAddress(request) ?? 'unknown'
	const response = await next()
	console.log(`${request.method} ${new URL(request.url).pathname} ${response.status} ${ip}`)
	return response
})
```

The policy is always the same:

- **Without `MEEKO_TRUST_PROXY`**, the IP is the connection IP provided by the adapter: the remote socket in Node (`serveNode`, `toNodeListener`), `server.requestIP()` in Bun, `remoteAddr` in Deno and `CF-Connecting-IP` in Workers, a header set by Cloudflare's edge that replaces the one sent by the client. `X-Forwarded-For` is never read: behind a proxy, all clients have the proxy's IP.
- **With `MEEKO_TRUST_PROXY=n`**, the IP is the `n`th `X-Forwarded-For` entry from the right, added by the outermost trusted proxy, without its port. Anything the client wrote to its left is ignored. With Traefik (Coolify), Caddy or nginx as the only proxy, `MEEKO_TRUST_PROXY=1`; with a CDN in front of Traefik that adds its entry, `2`. `true` takes the leftmost entry and is only safe if the entry proxy replaces the header. If the selected entry is not an IP, the connection IP is used.
- **With `MEEKO_TRUST_PROXY=cloudflare`** (since `1.8`), the IP is from `CF-Connecting-IP` (or, if absent, `True-Client-IP`), but only if the connection and every `X-Forwarded-For` hop come from the networks in `MEEKO_TRUSTED_PROXIES`; see [Cloudflare Tunnel and Traefik](#cloudflare-tunnel-and-traefik). In Workers nothing changes: the connection IP is already `CF-Connecting-IP`.
- The IP is normalized: IPv6 in lowercase without a zone, and IPv4 mapped into IPv6 (`::ffff:192.0.2.1`) as IPv4. It is `undefined` if unknown, as in a custom host creating its `Request` objects without a Meeko adapter.

Without `env`, `clientAddress` applies `MEEKO_TRUST_PROXY` from the environment of the application handling the request (the `platform.env` received by `ServerApp.fetch`), including on a new request passed to `next()` by middleware. With a request not handled by a `ServerApp`, it only uses the connection IP unless given the environment: `clientAddress(request, process.env)`. An invalid `MEEKO_TRUST_PROXY` throws `TypeError` (and stops application startup); with `cloudflare`, so does an invalid `MEEKO_TRUSTED_PROXIES`.

#### Cloudflare Tunnel and Traefik

With Cloudflare Tunnel, the request arrives as follows: Cloudflare → `cloudflared` → a proxy such as Traefik (Coolify) → the server. Traefik without `trustedIPs` replaces `X-Forwarded-For` with its peer's IP, `cloudflared`, so with `MEEKO_TRUST_PROXY=1` all visitors would share `cloudflared`'s IP and per-client `rateLimit` would be global. Cloudflare does send the visitor IP in `CF-Connecting-IP`, replacing it if the client sends it:

```dotenv
MEEKO_TRUST_PROXY=cloudflare
# Optional. Defaults to loopback and private networks:
# MEEKO_TRUSTED_PROXIES=127.0.0.0/8, 10.0.0.0/8, 172.16.0.0/12, 192.168.0.0/16, ::1/128, fc00::/7
```

The header is only valid when the request passed exclusively through your own infrastructure:

- **The connection** must come from a network in `MEEKO_TRUSTED_PROXIES`, where `cloudflared` and Traefik live: a comma- or space-separated list of CIDRs or IPs replacing the defaults (RFC 1918 networks, loopback and ULA `fc00::/7`). If it comes from outside, or the adapter does not know it, the header is ignored and the connection IP is used.
- **Every `X-Forwarded-For` hop**, from right to left, must also come from those networks. The first one that does not is the client seen by a trusted proxy: if someone directly reaches Traefik's public entry point with a forged `CF-Connecting-IP`, Traefik writes their IP into `X-Forwarded-For` and Meeko uses it. A hop that is not an IP returns the connection IP.
- **The value** must be a single IPv4 or IPv6 address, without a port or brackets. A list or arbitrary text returns the connection IP; `True-Client-IP` is only read if `CF-Connecting-IP` is absent.

If the server shares a private network with untrusted clients, restrict `MEEKO_TRUSTED_PROXIES` to the IPs or subnets of `cloudflared` and the proxy, such as Coolify's Docker network (`MEEKO_TRUSTED_PROXIES=10.0.1.0/24, 172.17.0.1`). Include the address from which `cloudflared` reaches the proxy, which the proxy writes in `X-Forwarded-For`: if excluded, Meeko treats it as the client and all visitors share an IP again. The default networks exclude CGNAT (`100.64.0.0/10`, used by Tailscale) and link-local: add them if `cloudflared` arrives through them. `MEEKO_TRUSTED_PROXIES` is only read in `cloudflare` mode.

## Sessions and security

Sessions use random opaque IDs in `HttpOnly`, host-only cookies, with `Secure` and `SameSite=Lax` by default. Each new session also receives an opaque `familyId` that stays unchanged when its ID rotates. `SessionHandle` supports creation, rotation and revocation; rotation and revocation of the entire family require atomic store operations. Thus, logout started with an earlier handle invalidates the active ID even if another request already rotated it. Cookie-authenticated mutations verify Origin and `x-meeko-csrf`; since `1.8`, anonymous mutations verify Origin (see [Origin in anonymous mutations](#origin-in-anonymous-mutations)). SSR and API responses deliver the CSRF token through a same-origin meta tag or header. The application must define identity verification and authorization rules; Meeko does not store authentication secrets in the browser.

`MemorySessionStore` is for development only. `SessionManager({ production: true, store })` requires `persistent: true`, atomic `replace` and `revokeFamily`; an application without `MEEKO_REDIS_URL` or its own `sessions` does not start in production. `RedisSessionStore` accepts a client compatible with `get`, `set` with `PX`, `del` and `eval`; it uses a family index with the active session's TTL. Use a dedicated prefix per application and environment. Earlier Redis records without `familyId` remain readable and acquire a family on their first rotation. `SqlSessionStore` accepts a `SqlSessionDriver` with `read`, `write`, `remove`, transactional `replace`, `revokeFamily`, optional `close`, since `1.7`, optional `rateLimit` (see [SQL rate limiting](#sql-rate-limiting)) and, since `1.15`, optional `listBySubject`, `revokeSubject`, `trimSubject` and `touch` (see [A user's sessions in SQL](#a-users-sessions-in-sql)). The executable example in `tests/fixtures/fullstack-consumer/server/runtime.ts` uses real SQLite; the framework does not depend on a SQL library or a particular database engine. `SessionManager.close()` disposes of the store when the host owns the resource.

Every custom persistent `SessionStore` must store `familyId` and guarantee atomic `replace` and `revokeFamily` against concurrent requests. Before upgrading, migrate existing records and the indexes needed to locate the active session by family. Do not deploy the new runtime over an old store: in production, construction deliberately fails when safe family rotation and revocation cannot be guaranteed. Since `1.2`, a store can also implement `rateLimit(key, windowMs)` for [`rateLimit`](#rate-limiting-ratelimit) counters and, since `1.15`, `listSubject`, `revokeSubject`, `trimSubject` and `touch` for [a user's sessions](#a-users-sessions) and [idle timeout](#idle-timeout); all of them are optional and a store without them is still valid.

**Migrating existing SQL drivers:** add a family column to the table (for example, `family_id`), populate existing rows with `family_id = id` and create a unique index on it. `read` and `write` must transfer `SqlSessionRow.familyId`; `replace` must check the same family and replace the row in a transaction; `revokeFamily(familyId)` must delete the active row by family. Migrate the schema before starting the new version. An old driver without `revokeFamily` fails when constructing `SqlSessionStore`; it is not silently accepted in production.

Without `server/runtime.ts`, Meeko does all this for you with `MEEKO_REDIS_URL` (see the next section). For a custom client, install `redis` in the application, create the client with `createClient({ url: process.env.MEEKO_REDIS_URL })`, call `connect()` before serving traffic and pass it to `RedisSessionStore` with a dedicated prefix. The host must close its client with `quit()` on shutdown; `SessionManager.close()` closes the store but does not take ownership of external clients. The `tests/redis.integration.ts` integration test uses a random namespace and deletes only its own keys. It runs against real Redis with `MEEKO_REDIS_URL=redis://127.0.0.1:6379 pnpm exec tsx --test tests/redis.integration.ts`; CI has a dedicated Redis service. Local testing requires accessible Redis and does not use other applications' databases.

### Sessions without configuration

Since `1.2`, an application does not need `server/runtime.ts` for secure sessions. If the file does not exist, or its factory does not return `sessions`, `createServerApp` creates them:

- **Development** (`meeko dev`) and `meeko build` prerendering: `MemorySessionStore`.
- **Production** on Node, Bun and Deno: with `MEEKO_REDIS_URL` (`redis://` or `rediss://`), Meeko imports the project's `redis` package, connects a client and dedicated subscriber (`client.duplicate()`) **before serving traffic**, creates a `RedisSessionStore` with cross-instance revocation and closes both connections on shutdown, after the application's `close`. Install the package with `npm install redis`: the build includes it only if installed, and without it startup fails with a message requesting it. If the first connection fails, startup fails; if it disconnects later, the client reconnects and, meanwhile, requests reading the session fail immediately instead of waiting (_fail closed_). Messages never include the URL, which contains the password.
- **Production without `MEEKO_REDIS_URL`**: the application does not start, as before. Workers has no TCP, so `MEEKO_REDIS_URL` also stops startup: declare a `SessionManager` with D1 or Upstash (see [Cloudflare Workers](framework-deployment.md#cloudflare-workers)).

Keys use the prefix from `MEEKO_REDIS_PREFIX` or, by default, `meeko:<name de package.json>:prod:`. `MEEKO_SESSION_TTL` (`30m`, `12h`, `7d`…; 7 days by default), `MEEKO_SESSION_IDLE` (since `1.15`, [idle timeout](#idle-timeout); disabled by default) and `MEEKO_SESSION_SAMESITE` (`Lax` by default, or `Strict`) configure these sessions, including during development; an invalid value stops startup. The cookie retains secure values: `__Host-meeko.sid`, `Secure`, `HttpOnly`, `Path=/` and no `Domain` (host-only). With custom `sessions` in `server/runtime.ts`, these variables do not apply and Meeko warns once.

### Session duration

`SessionManager({ ttlMs })` sets the default duration (7 days). Since `1.2`, `context.session.create(data, { ttlMs })` gives a session its own duration, a positive integer in milliseconds; for example, 30 days for owners and 12 hours for staff. An invalid value rejects with `RangeError` without touching the store. This duration sets the cookie's `Max-Age` and store expiration (`expiresAt`, applied by Redis with `PX` and stored by SQL and D1 in `expires_at`), is saved in `SessionRecord.ttlMs` and is retained by `rotate()`: each rotation counts that duration again from the rotation time.

```ts
const ttlMs = user.role === 'staff' ? 12 * 60 * 60 * 1000 : 30 * 24 * 60 * 60 * 1000
await context.session.create({ userId: user.id }, { ttlMs })
```

Sessions created without `ttlMs`, and records written before `1.2`, use the manager's duration on rotation too. `SqlSessionStore` needs no new column: it derives each row's duration as `expiresAt - createdAt`, so an earlier row retains its original duration on rotation. A custom `SessionStore` must preserve the record's `ttlMs` field if the duration is to survive rotation; if lost, the session rotates with the manager's duration.

### Data a store can save

Since `1.15`, `create()` and `rotate()` reject with `TypeError`, before touching the store, `data` that a persistent store could not read back: a string or key with a lone _surrogate_ (malformed Unicode, such as `'\ud800'`) or more than 512 levels of nesting. `JSON.stringify` writes a lone surrogate as the escape `"\ud800"`, which the JSON decoder of Lua in Redis rejects and which SQL drivers replace with U+FFFD; Redis also rejects more than 1000 levels. Surrogate pairs (emoji and other characters outside the basic plane) are well-formed Unicode and are accepted. The error message never repeats the value. The same applies to the `subject` (see [A user's sessions](#a-users-sessions)). If a string comes from the user, normalize it first with `String.prototype.toWellFormed()`.

### A user's sessions

Since `1.15`, a session can belong to a user: `context.session.create(data, { subject })` saves with it an opaque string that identifies the user, such as their database ID (better than the email, which can change). It is a string of 1 to 256 characters without control characters or lone _surrogates_ (well-formed Unicode); any other value rejects with `TypeError` without touching the store, and the message never repeats the value. `rotate()` keeps it. With it, Meeko knows which sessions belong to each user and can list them and revoke them all at once:

```ts
// server/api/auth/login.post.ts (fragmento)
await context.session.create({ userId: user.id, role: user.role }, { subject: user.id })
```

On the request's handle, for the user of the current session:

| Method                    | Result                                                                                                                                                                                                            |
| ------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `listSessions()`          | `SessionInfo[]` of their active sessions, from the most recent activity to the oldest and at most `maxSessionsPerSubject`, with `current: true` on the request's session.                                         |
| `revokeOthers()`          | Revokes all the others («sign out on other devices») and **rotates the current session's ID and CSRF token**. Returns how many it revoked.                                                                        |
| `revokeAll()`             | Revokes all, including the current one («sign out on all devices»), and empties the cookie like `revoke()`. Returns how many it revoked.                                                                          |
| `revokeSession(publicId)` | Revokes one of their sessions by its `SessionInfo.id`, only if it is theirs; `false` if it is not, if it no longer exists or if the ID does not have the expected format. With the current one, it is `revoke()`. |

Without a session, or with a session created without `subject`, they throw an error that explains it. `SessionManager` offers the same per user, for an admin panel, an identity provider webhook or a task: `listSessions(subject)` (always with `current: false`), `revokeSubject(subject, { except? })`, where `except` is the `familyId` of a session to keep, and `revokeSession(subject, publicId)`.

Each revoked session follows the path of `revoke()`: it is deleted from the store, its in-flight requests are aborted (`context.signal`), its sockets are closed with `1008` and, with a store that notifies, so are those on the other instances (see [Revocation during a request](#revocation-during-a-request)). The request that calls is never aborted.

`SessionInfo` is what can be shown to the user and returned from the browser:

- `id`: a public identifier of 22 base64url characters, stable across rotation. It is a SHA-256 digest of the family, not the family: the `familyId` never leaves the server, because it is the key of the store's indexes and of the revocation channel, and knowing the `id` does not allow authenticating or deducing it. It does not show the cookie ID, the CSRF token or the session data.
- `createdAt` (when the current ID was issued: the login or the last rotation), `lastSeenAt` (the last recorded activity; `createdAt` if there is none) and `expiresAt`.
- `signedInAt`: the sign-in, what a "Devices" screen shows as "Signed in". Every `create()` sets it and `rotate()` and `revokeOthers()` keep it, unlike `createdAt`. A session stored without it (before `1.15`, or by a SQL driver without the `signed_in_at` column) takes `createdAt`, and its first rotation stores it that way.
- `userAgent`: the `User-Agent` header of the request that created the session, without control characters and trimmed to 256 characters, to recognize the device. It is saved only in sessions with `subject`. **Meeko does not save the IP**: it is more sensitive personal data and almost never helps recognize a device; if you need it, save it in `data`, knowing that it becomes part of the personal data the application processes.

A «Connected devices» screen:

```ts
// server/api/account/sessions.get.ts
export default defineApiRoute({
	auth: 'required',
	handler: ({ context }) => context.session.listSessions(),
})
```

```ts
// server/api/account/sessions/revoke.post.ts
export default defineApiRoute({
	auth: 'required',
	body: revokeSessionInput, // { id: string }
	handler: async ({ body, context }) => {
		if (!(await context.session.revokeSession(body.id))) throw new ApiError('SESSION_NOT_FOUND', 404)
		return { ok: true as const }
	},
})
```

**Signing out on all devices:**

```ts
// server/api/auth/logout-everywhere.post.ts
export default defineApiRoute({
	auth: 'required',
	status: 204,
	handler: async ({ context }) => {
		await context.session.revokeAll()
	},
})
```

**After a password change**, revoke the other sessions, which could have been opened by someone who knew the old password:

```ts
// server/api/account/password.post.ts
export default defineApiRoute({
	auth: 'required',
	body: changePasswordInput,
	rateLimit: { limit: 5, window: '15m' },
	handler: async ({ body, context }) => {
		const userId = context.session.current!.data.userId
		await changePassword(userId, body.currentPassword, body.newPassword)
		const closed = await context.session.revokeOthers()
		return { ok: true as const, closed }
	},
})
```

`revokeOthers()` also rotates the current session because «sign out on other devices» is used mostly when theft is suspected: if someone copied the cookie of this same browser, it shares its family and keeping it would leave them signed in. After the rotation, the previous ID stops being valid and the response carries the new cookie and CSRF token, as with `rotate()`. If the password change arrives through another channel (a recovery link, an admin panel), use `sessions.revokeSubject(userId)`.

A `create()` with a `subject` different from the current session's (another user signs in in the same browser without signing out the previous one) revokes the previous user's family and starts a new one, so a family never changes user and `revokeSession` can trust that a listed session still belongs to that user. The same happens with a `create()` without `subject` over a session that had one. An anonymous session (a shopping cart) that receives a user keeps its family.

#### Session limit per user

Since `1.15`, each user has at most `SessionManager({ maxSessionsPerSubject })` active sessions: **50 by default**, a positive integer. When a login (a `create(data, { subject })` that adds a family to the user) exceeds the limit, Meeko revokes the sessions with the **oldest activity** (`lastSeenAt`, or `createdAt` if there is no activity), never the one just created, and each follows the path of `revoke()`: its requests are aborted and its sockets are closed, also on the other instances if the store notifies. Rotations and `revokeOthers()` keep the family and do not count. `listSessions()` returns at most that number.

The limit bounds what a loop of logins with a stolen password can accumulate: the user's index in the store, the work of each write and the size of the «Connected devices» screen. 50 leaves plenty of room for one person's browsers, phones and applications; a service account that signs in from many machines may need more.

- **`MemorySessionStore`** and **`RedisSessionStore`** apply it with an atomic operation (`trimSubject`; in Redis, a single Lua script), so two simultaneous logins never leave more than the limit. A record that Redis Lua cannot decode is revoked first.
- **`SqlSessionStore`** applies it with the driver's optional `trimSubject` method, a single statement (see [A user's sessions in SQL](#a-users-sessions-in-sql)); `D1SessionDriver` implements it with `userSessions: true`.
- **Without `trimSubject`** (an earlier SQL driver or custom `SessionStore`), Meeko applies it after the login with `listSubject` and `revokeFamily`. It is not atomic: two simultaneous logins can briefly leave an extra session, which the next login trims; `listSessions()` never returns more than the limit.

**Stores and atomicity.** `revokeSubject` is atomic against concurrent logins and rotations of the same user to the extent each store allows: a rotation or a login happens entirely before the revocation (and is revoked) or after it (and survives); a session of the user is never left outside the index.

- **`MemorySessionStore`**: an in-memory per-user index; each operation is synchronous within the process, so it is atomic among the managers of the same process that share the store, and it notifies all of them.
- **`RedisSessionStore`**: a set `<prefix>subject:<SHA-256 of the user>` with the `familyId`s (the digest keeps an ID or an email out of the key names). The creation and rotation Lua scripts maintain it in the same operation as the session, extend its expiration to that of the longest session and remove the members whose family has already ended, from a sample of at most 16, so that the work of each write is bounded; `listSubject` and the session limit walk the whole index. `revokeSubject` is a single script that deletes each session, its family index and publishes each `familyId` to `<prefix>revoked`, like `revokeFamily`. A record that the Lua JSON decoder cannot read (a lone-surrogate escape or more than 1000 levels, written before Meeko rejected them) is revoked anyway (_fail closed_) and `listSubject` returns it so that the server can check it, instead of removing it from the index and leaving a live session out of reach of any revocation. Like the store's other scripts, it uses several keys without _hash tags_, so it does not support Redis Cluster. It requires Redis 5 or later (effects replication in scripts).
- **`SqlSessionStore`**: with the driver's optional methods `listBySubject` and `revokeSubject` (see [A user's sessions in SQL](#a-users-sessions-in-sql)); the atomicity is that of the `revokeSubject` statement. It does not notify other instances, which detect the revocation when they re-read the session.
- **D1**: `D1SessionDriver` with `userSessions: true` (see [A user's sessions in D1](framework-deployment.md#a-users-sessions-in-d1)).

A store without those methods (a custom `SessionStore` from before `1.15`, or a SQL driver without `listBySubject` and `revokeSubject`) keeps working for everything else, but `create(data, { subject })`, in development and in production, and any other function in this section throw a configuration error before touching the store: a session with a user that `revokeSubject` could not reach is never created. For that error to appear at startup rather than at the first login, declare `requires: ['subjects']` (see [Checking the store at startup](#checking-the-store-at-startup)). A custom `SessionStore` implements them with `listSubject(subject)`, which returns the user's active records, and `revokeSubject(subject, exceptFamilyId?)`, which returns the revoked `familyId`s, must be atomic against `set` and `replace` and must notify each family like `revokeFamily`. It can also implement `trimSubject(subject, max, keepFamilyId)`, which atomically revokes the sessions with the oldest activity until `max` remain and returns their `familyId`s, for the [session limit per user](#session-limit-per-user).

#### Checking the store at startup

Since `1.15`, `SessionManager({ requires })` declares the store capabilities the application uses, and the constructor checks them. A store that lacks them stops the startup with a configuration error that names the missing methods and the stores that have them, instead of failing at the first login in production.

| Capability   | Requires from the store           | For                                                                                              |
| ------------ | --------------------------------- | ------------------------------------------------------------------------------------------------ |
| `"subjects"` | `listSubject` and `revokeSubject` | `create(data, { subject })` and the rest of this section.                                        |
| `"idle"`     | `touch`                           | `create(data, { idleMs })`. `SessionManager({ idleMs })` already checks it without declaring it. |

```ts
// server/runtime.ts (fragmento)
sessions: new SessionManager({ store: new SqlSessionStore(driver), production, requires: ['subjects', 'idle'] }),
```

An unknown value, such as `'subject'`, also stops the startup. Without `requires` nothing changes: the first `create(data, { subject })` or `create(data, { idleMs })` on a store without those methods fails the same way, before touching the store, with a message that suggests declaring it. Sessions without configuration (memory in development, Redis with `MEEKO_REDIS_URL`) always have both capabilities.

`requires` checks that the store has the methods, not that the database has the columns the driver's statements use: `SqlSessionStore` cannot see that schema. Check it in the factory of `server/runtime.ts`, which can be asynchronous, before returning the manager:

```ts
// server/runtime.ts (fragmento), con node-postgres.
const required = ['subject_id', 'last_seen_at', 'idle_ms', 'user_agent']
const { rows } = await pool.query<{ column_name: string }>("SELECT column_name FROM information_schema.columns WHERE table_schema = current_schema() AND table_name = 'meeko_sessions'")
const missing = required.filter((column) => !rows.some((row) => row.column_name === column))
if (missing.length) throw new Error(`A meeko_sessions le faltan las columnas ${missing.join(', ')}: aplique la migración antes de arrancar`)
```

`SqlSessionDriver` has no check method that `SessionManager` calls for you, on purpose: the constructor is synchronous and the manager has no other startup moment, so the check would end up in the first request, which is exactly the late failure to avoid. The factory of `server/runtime.ts` is already where the application opens the connection and decides how long to wait and whether a database that cannot be reached yet stops the startup. The repository's dashboard follows this pattern with `dashboardSessionSchemaProblem()` (`packages/docs-content/src/db/sessions.ts`) and a 15-second wait limit.

#### A user's sessions in SQL

Since `1.15`, `SqlSessionDriver` supports four optional methods and five new columns, which `SqlSessionRow` carries as `subjectId`, `lastSeenAt`, `idleMs`, `userAgent` and `signedInAt` (`null` when empty). `read`, `write`, `replace` and `listBySubject` must transfer them; `replace` must give a `subject_id` only to a row that did not have one. Earlier rows, with empty columns, remain valid sessions without a user. `signed_in_at` is optional: a driver that neither reads nor writes it keeps working, and [`SessionInfo.signedInAt`](#a-users-sessions) then takes `createdAt`, which every rotation changes. Migration in PostgreSQL:

```sql
ALTER TABLE meeko_sessions ADD COLUMN subject_id text;
ALTER TABLE meeko_sessions ADD COLUMN last_seen_at bigint;
ALTER TABLE meeko_sessions ADD COLUMN idle_ms bigint;
ALTER TABLE meeko_sessions ADD COLUMN user_agent text;
ALTER TABLE meeko_sessions ADD COLUMN signed_in_at bigint;
CREATE INDEX meeko_sessions_subject_id ON meeko_sessions (subject_id);

-- listBySubject: $1 = subjectId, $2 = now.
SELECT * FROM meeko_sessions WHERE subject_id = $1 AND expires_at > $2;

-- revokeSubject, una sola sentencia atómica: $1 = subjectId, $2 = la familia que se conserva o NULL.
DELETE FROM meeko_sessions WHERE subject_id = $1 AND family_id IS DISTINCT FROM $2 RETURNING family_id;

-- trimSubject, una sola sentencia: $1 = subjectId, $2 = la familia del inicio de sesión, que nunca se
-- borra, $3 = max, $4 = now. Borra las filas vivas más allá de las $3 de actividad más reciente.
DELETE FROM meeko_sessions WHERE subject_id = $1 AND family_id <> $2 AND family_id IN (
  SELECT family_id FROM meeko_sessions WHERE subject_id = $1 AND expires_at > $4
  ORDER BY (family_id = $2) DESC, COALESCE(last_seen_at, created_at) DESC, created_at DESC OFFSET $3
) RETURNING family_id;

-- touch: $1 = id, $2 = lastSeenAt, $3 = now. La actividad nunca retrocede.
UPDATE meeko_sessions SET last_seen_at = GREATEST(COALESCE(last_seen_at, 0), $2) WHERE id = $1 AND expires_at > $3;

-- replace, en una sola sentencia: la familia conserva su fila y sólo recibe usuario si no tenía.
UPDATE meeko_sessions SET id = $1, csrf_token = $2, data_json = $3, created_at = $4, expires_at = $5,
  subject_id = $6, last_seen_at = $7, idle_ms = $8, user_agent = $9, signed_in_at = $10
WHERE id = $11 AND family_id = $12 AND expires_at > $13 AND (subject_id IS NULL OR subject_id = $6);
```

In SQLite, the same columns with `TEXT` and `INTEGER`; `family_id IS NOT ?` instead of `IS DISTINCT FROM`, `MAX(…)` instead of `GREATEST(…)` and, in `trimSubject`, `family_id IS ?2` in the `ORDER BY` and `LIMIT -1 OFFSET ?3` (`RETURNING` exists since SQLite 3.35). `listBySubject` and `revokeSubject` go together: a driver with only one of them fails when constructing `SqlSessionStore`. `trimSubject` is optional and requires both; without it, the [session limit per user](#session-limit-per-user) is applied without atomicity. `touch` is independent and is required by [idle timeout](#idle-timeout). The driver in `tests/fixtures/fullstack-consumer/server/runtime.ts` is an executable example with real SQLite that migrates an earlier table.

### Idle timeout

Since `1.15`, in addition to its absolute duration, a session can be closed for inactivity: `SessionManager({ idleMs })` sets the maximum time without activity for all of them, and `context.session.create(data, { idleMs })` sets it for one, which `rotate()` keeps, like `ttlMs`. It is disabled by default, so nothing changes without the option. In sessions without configuration, `MEEKO_SESSION_IDLE` (`15m`, `30m`, `2h`…, with the syntax of `MEEKO_SESSION_TTL`) enables it; an invalid value stops startup.

```ts
// server/runtime.ts (fragmento): 12 horas como máximo, y 30 minutos sin actividad.
sessions: new SessionManager({ store, production, ttlMs: 12 * 60 * 60 * 1000, idleMs: 30 * 60 * 1000 }),
```

```ts
// Una sesión de administración más estricta:
await context.session.create({ userId: user.id, role: 'admin' }, { subject: user.id, idleMs: 10 * 60 * 1000 })
```

- **Expiration.** When `SessionManager.load` reads a session that has `idleMs` or more without activity, it treats it as expired: it revokes its family (it is deleted from the store and the in-flight requests and sockets of that family are aborted, as with `revoke()`), the request is left without a session and no cookie is written. The absolute duration still rules: an active session expires anyway at `expiresAt`.
- **Activity.** Each request that loads the session counts as activity, and so does each event the browser sends over a [Socket](framework.md#websocket). What the server initiates does not count: server-to-browser Socket deliveries (broadcasts and `emit`) re-read the session to check it, but do not record activity, so an open tab that only receives messages does not keep an inactive session alive; once `idleMs` is reached, the next delivery revokes the family and closes the socket with `1008`. To avoid writing to the store on every request, `lastSeenAt` is updated at most once per `min(idleMs / 10, 1 minute)`; because of that, a session can be closed after 90 % of `idleMs` of real inactivity. Sessions with `subject` also record their activity without `idleMs`, at most once a minute, for `SessionInfo.lastSeenAt`; the rest write nothing new.
- **Failures.** If the store fails when recording the activity, the request fails (_fail closed_) instead of continuing with a session that may have expired. If the session no longer exists when recording it (another instance revoked it), the request is left without a session.
- **Stores.** It requires `touch` on the store: `SessionManager({ idleMs })` with a store without `touch` fails when constructed, and `create(data, { idleMs })` rejects before writing; if only some sessions carry `idleMs`, declare `requires: ['idle']` so the failure also arrives at startup (see [Checking the store at startup](#checking-the-store-at-startup)). `MemorySessionStore` keeps it in memory. `RedisSessionStore` updates `lastSeenAt` with an atomic compare-and-swap on the record (the Lua script does not re-encode the JSON) and shortens the expiration of the session and its family index to `min(remaining absolute expiration, idleMs)`, so Redis deletes the inactive session by itself; a session with its own `idleMs` is born with that expiration already. When it expires in Redis there is no notification to the other instances, but the session no longer exists on the next read. `SqlSessionStore` uses the driver's optional `touch` method (see [A user's sessions in SQL](#a-users-sessions-in-sql)), and `D1SessionDriver` implements it with `userSessions: true`. SQL and D1 do not delete rows by themselves: an inactive session occupies its row until it is read or until the periodic cleanup (`deleteExpired(now, idleMs)` in D1).

### Origin in anonymous mutations

Since `1.8`, **every mutation checks `Origin` by default**, with or without a session cookie: `defineApiRoute`'s `POST`, `PUT`, `PATCH` and `DELETE`, all `defineRpc` calls (always `POST`) and native forms. Through `1.7`, a mutation without a session only checked it with `origin: "required"`, so any anonymous route accepting JSON sent as `text/plain`, or a form, was exposed to CSRF; an endpoint creating a session, such as login, was exposed to _login CSRF_: another website could log the victim's browser into an attacker account.

The rule matches authenticated mutations:

- The request origin is accepted, which after `createServerApp` is the configured `publicOrigin` (or `MEEKO_PUBLIC_ORIGIN`), along with origins in `SessionManager({ allowedOrigins })`. `MEEKO_TRUST_PROXY` only decides which `X-Forwarded-For` address is the client's: neither `X-Forwarded-Host` nor `X-Forwarded-Proto` changes the application's own origin. Behind a TLS-terminating proxy, configure `MEEKO_PUBLIC_ORIGIN`.
- An absent, `null` or foreign `Origin` (another scheme, host or port) responds with `403 INVALID_ORIGIN` before reading or validating input, `rateLimit` and the handler. `Sec-Fetch-Site` and `Referer` do not replace `Origin`: browsers send `Origin` on every `POST`, `PUT`, `PATCH` and `DELETE` request, including same-origin ones, so `Sec-Fetch-Site: same-origin` without `Origin` is also `403`, as with a session. Conversely, an origin in `allowedOrigins` passes even if the browser marks it `cross-site`. Since `1.10`, `Sec-Fetch-Site: cross-site` or `same-site` also rejects a mutation whose `Origin` is not in `allowedOrigins` (see [Fetch Metadata](#fetch-metadata)).
- `GET`, `HEAD` and `OPTIONS` are not checked, because navigation has no `Origin`, and an OAuth callback or magic link arrives from another site. These flows must validate their own `state` or one-time token.
- Calls from `api.*` and `rpc.*` clients during SSR send the current request's origin, so local dispatch keeps working. `createLocalCalls` does the same since `1.8`: it sends the application's origin instead of the original request's `Origin`, so a local mutation works even if the page was requested with `GET` (without `Origin`); with a session it still needs the original request's CSRF token.
- A call from outside the browser (a script, test, native app or service) must send an allowed `Origin` header, or the route must declare `origin: "none"`.

`origin: "required"` (since `1.2`) matches the default and remains valid for making it explicit, for example in login:

```ts
// server/rpc/auth/login.ts
export default defineRpc({
	input: loginInput,
	output: loginOutput,
	origin: 'required',
	handler: async ({ input, context }) => {
		/* … */
	},
})
```

**`origin: "none"` disables checking on a route.** It is the escape hatch for webhooks, public APIs and clients that do not send `Origin`. It is **unsafe** against CSRF and _login CSRF_: use it only with another proof that the request does not come from another website, such as a webhook signature, an API token in `authorization` or an app secret the browser does not have. With `"none"`:

- a request without a session cookie is served with any `Origin`, or none, and `session.create()` can create the session;
- a request with a session still requires `Origin` and the CSRF token;
- a native form (`form`) without a session also does not need `Origin`, for webhooks sending `application/x-www-form-urlencoded` (Twilio, Slack…); with a session, it still requires `Origin` and `_csrf`.

```ts
// server/api/webhooks/payments.post.ts
export default defineApiRoute({
	origin: 'none',
	contentType: 'response',
	handler: async ({ context }) => {
		const payload = await context.request.text()
		if (!(await verifySignature(payload, context.request.headers.get('x-signature')))) throw new ApiError('INVALID_SIGNATURE', 401)
		return new Response(null, { status: 204 })
	},
})
```

A webhook sending `application/x-www-form-urlencoded` (Twilio, Slack) works the same: without `form`, the handler with `contentType: "response"` reads the body with `context.request.formData()`; with `form` and `origin: "none"`, submission without a session also needs no `Origin` and the body is validated with `body` (add `contentType: "response"` to use the handler's response rather than a `303`).

A public API called from other origins with `fetch` and CORS needs, besides `origin: "none"`, CORS headers in its middleware or proxy; Meeko does not add them. Without a session cookie (a token in `authorization`), the visitor's browser provides no credentials another website could exploit.

**`session.create()` protects login even outside guards.** Since `1.2`, on a `POST`, `PUT`, `PATCH` or `DELETE` request, `context.session.create()` only creates the session if the request's `Origin` was already checked (by the route guard or in an authenticated mutation that passed Origin and CSRF) or is allowed at that moment; otherwise, it rejects with `403 INVALID_ORIGIN` without touching the store or sending the cookie. Since `1.8`, the route guard rejects these requests earlier, so this check mainly covers a custom host calling `SessionManager.load` without passing through `executeApiRoute` or `executeRpc`; during development, its first rejection logs a warning. A `SessionHandle` not loaded by `SessionManager.load` (constructed manually) does not know its request and creates the session as before.

Both are incompatible changes published in a minor release as security fixes, under the [stability policy](stability.md#approved-exceptions): the `1.2` change for `session.create()` and the `1.8` change for all mutations. The [`1.8` guide](migration-1.8.md#origin-in-all-mutations) explains what to do with webhooks, public APIs and cross-origin clients.

### Fetch Metadata

Since `1.10`, before comparing `Origin`, Meeko reads the `Sec-Fetch-Site` header that current browsers send on every request. It applies wherever `Origin` is checked (the `POST`, `PUT`, `PATCH` and `DELETE` of `defineApiRoute`, every `defineRpc` call, native forms and `session.create()`), with or without a Meeko session, so it protects an application that authenticates with its own cookies just the same:

| `Sec-Fetch-Site`     | Result                                                                                                   |
| -------------------- | -------------------------------------------------------------------------------------------------------- |
| `same-origin`        | `Origin` decides, as before.                                                                             |
| `none`               | `Origin` decides (a user action, such as a bookmark; browsers do not use it on mutations).               |
| `same-site`          | `403 INVALID_ORIGIN`, unless `Origin` is in `allowedOrigins` (for example, `https://admin.example.com`). |
| `cross-site`         | `403 INVALID_ORIGIN`, unless `Origin` is in `allowedOrigins`.                                            |
| absent (script, SSR) | `Origin` decides, as before.                                                                             |

It is defense in depth: a browser already sends an `Origin` that gives away another website, and `Sec-Fetch-Site` adds the browser's word against an `Origin` rewritten by an intermediary or a misconfigured proxy. It relaxes nothing: `Origin` is still required with or without the header, and `same-site` only passes with an origin the application declares, because a sibling subdomain (another application, user content) is not trusted just for sharing a domain. Routes with `origin: "none"` (webhooks, cron, public APIs) stay exempt without a session. The SSR `api.*` and `rpc.*` clients, `createLocalCalls`, scripts and native apps do not send the header and do not change. In `meeko dev`, the origins of `dev.allowedHosts` count as declared.

### Revocation during a request

Revoking a family also stops work that already passed authentication:

- **In-flight requests.** `SessionHandle.signal` aborts with `SessionRevokedError` when its session family is revoked, and `RequestContext.signal` combines that signal with the request's (`AbortSignal.any`, created on first access). Both signals abort even if the code only retains the signal rather than the handle or context. Pass `context.signal` to `fetch`, queries and other cancelable operations. `SessionRevokedError` is an `ApiError` with code `SESSION_REVOKED` and status `401`; if it escapes the handler, the response is that `401`. The request calling `revoke()` does not abort, because it must send the empty cookie.
- **Open sockets.** Socket connections whose handshake session belongs to the revoked family close immediately with `1008` ("Session revoked"), without waiting for another event.
- **Other instances.** Within the same instance, `revoke()` always aborts. To reach other instances, the store implements `subscribeRevocations(listener)`, returning or promising an `Unsubscribe`. `RedisSessionStore` provides it when given `subscriber` (a dedicated connection, for example `client.duplicate()`). The `revokeFamily` script publishes `familyId` to `<prefix>revoked` in the same atomic operation that deletes the session. `MemorySessionStore` notifies `SessionManager` instances sharing it within the same process. `SqlSessionStore` has no notification: without it, other instances only detect revocation when rereading the store.
- **Subscription startup.** `SessionManager` subscribes on the first call to `load` and waits for confirmation before authenticating. If subscribing fails, `load` rejects that request and the next one retries. `SessionManager.close()` cancels the subscription.

Notification is asynchronous: between deletion in the store and notification arrival, another instance may keep executing code. Before an irreversible effect (a payment, sending something, deletion), call `await context.session.verify()`. It rereads the store and throws `SessionRevokedError` if the session was revoked, replaced by rotation or expired; without a session, it does nothing.

Known notification limitations:

- **Disconnected Redis subscriber.** Redis pub/sub does not store messages: revocations published while an instance's `subscriber` is disconnected are lost for that instance, even if node-redis restores the subscription on reconnection. Store deletion is atomic, so those sessions become invalid as soon as reread: every new request and every Socket event rereads the session, and broadcast delivery rereads it if more than `sessionRefreshMs` has passed since the last read. What remains undetected is work already authenticated on that instance: an in-flight request does not abort and an idle socket stays open until its next event or delivery. Use `verify()` before irreversible effects and monitor Redis client reconnection events.
- **Recent revocation window.** Each instance remembers revoked families for 60 seconds, up to 4096; with more revocations in that window, it forgets the oldest first. A handle whose record was read before the notification and created after its family leaves this memory does not abort on registration, but `verify()` and the next reread detect revocation, because the record no longer exists.
- **Forgeable notifications.** Anyone with Redis `PUBLISH` permission can publish a `familyId` to `<prefix>revoked`. The notification neither deletes data nor grants access, but it aborts in-flight requests and closes that family's sockets across all instances (denial of service). Restrict who can publish to that channel with Redis ACLs.

A storage outage propagates an error and grants no access. Do not use an in-memory store in production. `Secure` requires HTTPS in deployment; configure the proxy and `MEEKO_PUBLIC_ORIGIN` to match the public origin.

## External authentication

Since `1.10`, an application that authenticates with another provider (Supabase Auth, Auth.js, an in-house IdP with cookies or tokens) can do without Meeko sessions. There are three pieces:

- **`sessions: false`** in `server/runtime.ts`: production starts without `MEEKO_REDIS_URL` or a store. Using `context.session` (also `session` in server route middleware and in Socket) throws an error that explains it, instead of returning an empty session. `rateLimit` counts in each instance's memory, with a warning in production. The `MEEKO_SESSION_*` variables do not apply.
- **The per-request `services` receives `cookies`**, the same as `context.cookies`: the provider's client reads and writes its cookies during sign-in, sign-out and token renewal, and what it writes reaches the response. Since they are the same services for the whole request, the middleware, the page and its API and RPC calls share the client.
- **`isAuthenticated(context)`** decides `auth: "required"` for API, RPC and Socket; returning `false` responds `401 UNAUTHENTICATED`. With `sessions: false` and without it, `auth: "required"` is a configuration error (`500`), never a silent `401`. To have the user in the handler, use `locals`; for per-resource rules, `authorize`.

```ts
// server/runtime.ts
import { createServerClient } from '@supabase/ssr'

export default defineServerRuntime(({ env }) => ({
	sessions: false,
	allowedOrigins: ['https://admin.example.com'],
	services: (request, { cookies }) => {
		const supabase = createServerClient(env.SUPABASE_URL!, env.SUPABASE_ANON_KEY!, {
			cookies: {
				getAll: () => cookies.getAll(),
				setAll: (list) => list.forEach(({ name, value, options }) => cookies.set(name, value, options)),
			},
		})
		// Una sola consulta al proveedor por petición, aunque varios sitios pregunten por el usuario.
		let user: ReturnType<typeof supabase.auth.getUser> | undefined
		return { supabase, user: () => (user ??= supabase.auth.getUser()) }
	},
	isAuthenticated: async ({ services }) => (await services.user()).data.user !== null,
}))
```

```ts
// server/rpc/projects/create.ts
export default defineRpc({
	auth: 'required',
	input: projectInput,
	output: projectOutput,
	locals: async ({ services }) => (await services.user()).data.user!,
	handler: async ({ input, locals, context }) => {
		const { data, error } = await context.services.supabase.from('projects').insert({ ...input, owner: locals.id }).select().single()
		if (error) throw new ApiError('PROJECT_NOT_CREATED', 409)
		return data
	},
})
```

Pages are protected with a server route middleware, which can also renew the provider's session before the `<script server>`:

```ts
// app/middleware/auth.server.ts
export default defineServerRouteMiddleware(
	async ({ services, url }) => {
		const { data } = await services.user()
		if (!data.user) redirect(`/login?next=${encodeURIComponent(url.pathname)}`)
	},
	{ global: false },
)
```

The runtime's `allowedOrigins` only applies when Meeko creates the manager (without `sessions` or with `sessions: false`); with your own `SessionManager`, declare them in it. Without a Meeko session there is no CSRF token: mutations are protected by [`Origin`](#origin-in-anonymous-mutations), [Fetch Metadata](#fetch-metadata) and `SameSite=Lax`, the default value of `context.cookies`. Do not relax `SameSite` on authentication cookies to `None` unless another site needs them. `isAuthenticated` also works with Meeko sessions, for example to accept a session or a token in `authorization`: `({ session, services }) => session.current !== undefined || services.apiToken() !== undefined`.

In Socket, `isAuthenticated` decides the handshake and every incoming event; broadcast deliveries do not ask it again. The handshake reads cookies but cannot write them: there is no HTTP response to carry them.

### Request cookies

`context.cookies` (since `1.10`) is available in all server code that receives a context: `usePage().context` of the `<script server>` and of `load`, `defineApiRoute`, `defineRpc` (including `authorize`, `locals` and `rateLimit.key`), `defineServerRouteMiddleware` (`cookies` and `context.cookies`), the runtime's `services` function and, read-only, the Socket handshake.

```ts
context.cookies.get('locale') // valor decodificado, o undefined
context.cookies.getAll() // [{ name, value }], lo que espera @supabase/ssr
context.cookies.has('sb-access-token')
context.cookies.set('locale', 'es', { maxAge: 365 * 24 * 60 * 60 })
context.cookies.delete('locale')
```

- **Safe defaults.** `Path=/`, `HttpOnly`, `SameSite=Lax` and `Secure` in production (and in development over HTTPS); any of them can be changed in `options`. It accepts the shape of `CookieSerializeOptions` from the `cookie` package (`sameSite: "lax"`, `priority: "high"`, `httpOnly: false`), so an SDK's options pass through as they are.
- **Validation.** A name that is not an RFC 6265 _token_, a path that does not start with `/`, an invalid domain, `SameSite=None` or `Partitioned` without `Secure`, the `__Secure-` and `__Host-` prefixes without their requirements, or a cookie of more than 4096 bytes throw an error and nothing is sent. Values are encoded with `encodeURIComponent` and decoded when read, as the `cookie` package does.
- **Reading what was written.** A read sees what was written earlier in the same request: if a middleware renews a token, `load`, the `<script server>` and the SSR `api.*` and `rpc.*` calls read the new one. Deleting or writing with `maxAge` `0` removes it from reads.
- **Any response.** The cookies written are added as `Set-Cookie` to the response that is produced: JSON, `204`, a `redirect()` or middleware redirect, an error (also one from the page or an `ApiError`), the `303` of a native form, a page or a stream, and a handler's own `Response` with `contentType: "response"`, which keeps its own `Set-Cookie`. Another write with the same name, path and domain replaces the previous one, so each cookie is sent once.
- **The Meeko session** is read like any cookie, but is only written with `context.session`: `set` and `delete` with its name throw an error. Its cookie and CSRF token stay the same.
- **Streaming.** In a `render: "stream"` page, headers go out with the first byte. Writing a cookie or a header afterwards, for example inside a `defer()`, throws `RESPONSE_LOCKED` (`500`) and only that deferred value fails, like `SESSION_LOCKED` with the session. Write in the middleware, in `load` or in the `<script server>` before returning the deferred values.
- **Cache.** A page with `cache` whose response writes a cookie is not stored or served as shared, as when it creates a session. A page that only reads authentication cookies can be stored: do not declare `cache` on personalized pages.

`context.responseHeaders` adds headers in the same way; see [Response headers](framework-server.md#response-headers). `defineServerMiddleware` has no context: it reads `request.headers.get("cookie")` and modifies the `Response` that `next()` returns.
