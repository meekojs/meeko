---
source-hash: 8b5300cf3fbe99727b290b7a60fa363ba88035c736eb98e997732d1704ce87e3
---

# Accounts: one-time tokens, TOTP, recovery codes and login guard

This guide expands [Authentication and sessions](framework-auth.md). Since `1.15`, `@meekojs/meeko/auth` brings together the pieces an application with user accounts needs besides the session and the password:

| Piece                                                                                   | What it is for                                                                             |
| --------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------ |
| [`OneTimeTokens`](#one-time-tokens)                                                     | Password reset, magic links, email verification and invitations.                           |
| [`generateTotpSecret`, `totpUri`, `verifyTotp`](#totp)                                  | A second factor with an authenticator app (RFC 6238).                                      |
| [`generateRecoveryCodes`, `verifyRecoveryCode`](#recovery-codes)                        | The second factor for someone who lost their phone.                                        |
| [`LoginGuard`](#login-guard)                                                            | Attempt limit per account and client, and failures that take the same time whatever fails. |
| [`MemoryOneTimeTokenStore`, `RedisOneTimeTokenStore`, `SqlOneTimeTokenStore`](#storage) | Where the tokens live.                                                                     |

Like `@meekojs/meeko/server`, the subpath is portable: it only uses Web APIs and Web Crypto, so it works on Node, Bun, Deno and Cloudflare Workers. It does not store accounts or send emails: the application has its users table and its email provider, and Meeko takes care of the delicate part (randomness, digests, atomicity, constant-time comparisons, limits and timing).

## Setup

The examples in this guide share a `server/runtime.ts`, a session type and some schemas. The session distinguishes the **partial** session of a login that is waiting for the second factor (`stage: "mfa"`) from the **full** one (`stage: "full"`):

```ts
// server/types/session.d.ts
import type {} from '@meekojs/meeko/server'
declare module '@meekojs/meeko/server' {
	interface MeekoSession {
		user: string
		stage: 'mfa' | 'full'
	}
}
```

```ts
// server/runtime.ts
import { createClient } from 'redis'
import { LoginGuard, MemoryOneTimeTokenStore, OneTimeTokens, RedisOneTimeTokenStore } from '@meekojs/meeko/auth'
import { defineServerRuntime, MemorySessionStore, RedisSessionStore, SessionManager } from '@meekojs/meeko/server'

export default defineServerRuntime(async ({ env, production, prerendering }) => {
	const live = production && !prerendering
	const redis = env.MEEKO_REDIS_URL ? createClient({ url: env.MEEKO_REDIS_URL }) : undefined
	await redis?.connect()
	const sessions = new SessionManager({
		store: redis ? new RedisSessionStore(redis, { prefix: 'app:prod:session:' }) : new MemorySessionStore(),
		production: live,
	})
	const auth = {
		sessions,
		// Producción rechaza el store en memoria, como hace SessionManager.
		tokens: new OneTimeTokens({ store: redis ? new RedisOneTimeTokenStore(redis, { prefix: 'app:prod:' }) : new MemoryOneTimeTokenStore(), production: live }),
		login: new LoginGuard({ counter: sessions }),
		mfa: new LoginGuard({ counter: sessions, namespace: 'mfa', limit: 5, maxAttempts: 10, window: '1h' }),
	}
	return {
		sessions,
		services: { auth },
		// `auth: "required"` sólo acepta la sesión completa, nunca la que espera el segundo factor.
		isAuthenticated: ({ session }) => session.current?.data.stage === 'full',
		close: async () => {
			await redis?.quit()
		},
	}
})
```

```ts
// shared/schemas/auth.ts
import * as v from 'valibot'

export const emailInput = v.object({ email: v.pipe(v.string(), v.trim(), v.maxLength(254), v.email('Escribe un correo válido.')) })
export const tokenInput = v.object({ token: v.pipe(v.string(), v.length(43)) })
export const newPasswordInput = v.object({
	token: v.pipe(v.string(), v.length(43)),
	password: v.pipe(v.string(), v.minLength(12, 'Usa al menos 12 caracteres.'), v.maxLength(1024)),
})
export const loginInput = v.object({ email: v.pipe(v.string(), v.maxLength(254)), password: v.pipe(v.string(), v.maxLength(1024)) })
export const codeInput = v.object({ code: v.pipe(v.string(), v.maxLength(64)) })
export const okResult = v.object({ ok: v.literal(true) })
export const loginResult = v.object({ next: v.picklist(['home', 'mfa']) })
export const totpSetupResult = v.object({ secret: v.string(), uri: v.string() })
export const recoveryCodesResult = v.object({ recoveryCodes: v.array(v.string()) })
```

Email links are built with the configured public origin, never with the `Host` header or `X-Forwarded-Host`: someone sending a request with another `Host` would receive, in the victim's email, a link to their own domain with the token inside (_password reset poisoning_):

```ts
// server/utils/app-url.ts
import type { RequestContext } from '@meekojs/meeko/server'

export function appUrl(context: RequestContext, path: string, token: string): string {
	const origin = (context.platform.env as Record<string, string | undefined>).MEEKO_PUBLIC_ORIGIN
	if (!origin) throw new Error('MEEKO_PUBLIC_ORIGIN is required to build e-mail links')
	const url = new URL(path, origin)
	url.searchParams.set('token', token)
	return url.href
}
```

Also define `MEEKO_PUBLIC_ORIGIN` in the development `.env`. `findUserByEmail`, `findUser`, `setPassword`, `sendMail` and the other `server/utils` functions in the examples belong to the application.

## One-time tokens

`OneTimeTokens` issues random tokens bound to a **purpose** (`password-reset`, `magic-link`, `email-verification`, `invitation`…) and to a **subject** (normally the user's ID), with optional JSON data and an expiration:

```ts
const { token, expiresAt } = await tokens.issue({ purpose: 'password-reset', subject: user.id, ttlMs: 30 * 60 * 1000 })
const grant = await tokens.consume(token, { purpose: 'password-reset' }) // { subject, data, expiresAt } o undefined
```

| Method                                       | What it does                                                                                                                                                               |
| -------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `issue({ purpose, subject, data?, ttlMs? })` | Issues a token and stores its digest. Returns `{ token, expiresAt }`; the token is not available again.                                                                    |
| `consume(token, { purpose, subject? })`      | If the token is valid for that purpose (and that subject, if given), deletes it in an atomic operation and returns `{ subject, data, expiresAt }`. Otherwise, `undefined`. |
| `peek(token, { purpose, subject? })`         | The same without spending it: it lets the link page already say that it expired. It authorizes nothing.                                                                    |
| `revokeSubject(subject, purpose?)`           | Deletes the subject's pending tokens (only those of that purpose if given) and returns how many.                                                                           |

- **Format.** Each token is 32 bytes from the cryptographic generator (256 bits) in unpadded base64url: 43 characters that fit in a URL without encoding. A string with another shape returns `undefined` without querying the store.
- **Only the digest.** The store saves the token's SHA-256, never the token: whoever reads the table or a Redis dump cannot redeem anything. With 256 random bits, inverting the digest is infeasible, so a slow digest or a salt is not needed.
- **One use.** `consume` is a single atomic operation in the three stores: a Lua script in Redis, a `DELETE … RETURNING` in SQL and a wait-free operation in memory. Of two simultaneous redemptions, on the same instance or on others, only one wins.
- **No oracle.** An unknown, expired, already used, other-purpose or other-subject token returns the same thing, `undefined`. The one with another purpose or subject is not spent: it cannot be used to burn another flow's token.
- **Limits.** The purpose is 1 to 64 characters among ASCII letters, digits and `.`, `_`, `:` and `-`; the subject, 1 to 256 characters; `data`, a plain JSON object of at most 4096 bytes (a `Date`, `undefined`, `NaN` or an object with its own prototype are `TypeError`); `ttlMs`, a positive integer of at most 30 days (1 hour by default). Each subject has at most `maxPendingPerSubject` pending tokens per purpose (10 by default, up to 100): issuing another makes the oldest stop being valid, so requesting links nonstop does not fill the store.
- **Fail closed.** A store failure rejects the promise (the route answers `500`); nothing is ever granted without checking. A tampered record (data that is no longer JSON, fields of another type) also rejects, with `Corrupt one-time token record`. No message includes the token, the digest or the subject.
- **Production.** `new OneTimeTokens({ store, production: true })` requires `store.persistent === true` and throws `Persistent one-time token storage is required in production` with `MemoryOneTimeTokenStore`.

### Threat model

| Threat                                                           | Defense                                                                                                                                                      |
| ---------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Guessing a token                                                 | 256 random bits: infeasible, even without an attempt limit. The route's `rateLimit` also curbs the noise.                                                    |
| Database or Redis leak                                           | Only the token's SHA-256 is stored.                                                                                                                          |
| Reusing a link (history, a forward, a proxy)                     | `consume` deletes it in the same operation; the second redemption returns `undefined`.                                                                       |
| Two tabs or two instances redeeming at once                      | Atomic operation: only one wins.                                                                                                                             |
| Email scanners that open links                                   | The `GET` only shows the page; the token is redeemed on the `POST` (see [Why it is not redeemed on GET](#why-it-is-not-redeemed-on-get)).                    |
| Old links after changing the password or requesting another link | `revokeSubject`.                                                                                                                                             |
| Enumerating accounts with «request link»                         | The route answers the same and in the same time whether or not the account exists: the work goes in `waitUntil` (see the flow).                              |
| The token in the URL leaking through `Referer`                   | The link page answers with `Referrer-Policy: same-origin` and loads no third-party resources.                                                                |
| Links with the attacker's domain (_password reset poisoning_)    | Links are built with `MEEKO_PUBLIC_ORIGIN`, never with `Host`.                                                                                               |
| _Login CSRF_ with a magic link                                   | The redemption is a `POST` with the `Origin` check of every mutation (see [Origin in anonymous mutations](framework-auth.md#origin-in-anonymous-mutations)). |

### Password reset

There are four steps: the user requests the link, receives an email, opens the link page (`GET`) and submits the new password (`POST`), which is what redeems the token.

**1. Request the link.** The response is the same whether or not the account exists, and arrives before looking it up: the lookup, the token and the email go in `waitUntil`, so the response time does not give the account away either. A failure there reaches `onError`.

```ts
// server/api/auth/password-reset/request.post.ts
import { normalizeLoginIdentifier } from '@meekojs/meeko/auth'
import { defineApiRoute } from '@meekojs/meeko/server'
import { emailInput, okResult } from '../../../../shared/schemas/auth.js'
import { appUrl } from '../../../utils/app-url.js'
import { findUserByEmail } from '../../../utils/users.js'
import { sendMail } from '../../../utils/mail.js'

export default defineApiRoute({
	body: emailInput,
	response: okResult,
	rateLimit: { limit: 5, window: '15m' },
	handler: ({ body, context }) => {
		const { tokens } = context.services.auth
		const email = normalizeLoginIdentifier(body.email)
		context.platform.waitUntil(
			(async () => {
				const user = await findUserByEmail(email)
				if (!user) return
				// Un enlace nuevo invalida los anteriores.
				await tokens.revokeSubject(user.id, 'password-reset')
				const { token } = await tokens.issue({ purpose: 'password-reset', subject: user.id, ttlMs: 30 * 60 * 1000 })
				await sendMail(user.email, 'Restablecer la contraseña', `Abra este enlace en los próximos 30 minutos: ${appUrl(context, '/reset-password', token)}`)
			})(),
		)
		return { ok: true as const }
	},
})
```

**2. The email** carries `https://example.com/reset-password?token=…`. Do not write the token in the application's logs or in the email provider's.

**3. The link page** (`GET`) redeems nothing: it checks the token with `peek`, only to say right away whether the link expired, and shows the form with the token in a hidden field. `Referrer-Policy: same-origin` keeps the URL with the token from reaching another site in `Referer` and preserves the `Origin` the form's `POST` needs (with `no-referrer`, the browser would send it as `null` and the native form would answer `403`). `cache-control: no-store` keeps a proxy or the browser from saving the page.

```html
<!-- app/pages/reset-password.meeko -->
<script
	server
	lang="ts"
>
	const { search, context } = usePage()
	context.responseHeaders.set('referrer-policy', 'same-origin')
	context.responseHeaders.set('cache-control', 'no-store')
	const candidate = typeof search.token === 'string' ? search.token : ''
	const grant = candidate ? await context.services.auth.tokens.peek(candidate, { purpose: 'password-reset' }) : undefined
	export const token = grant ? candidate : ''
</script>

<script lang="ts">
	import { newPasswordInput } from '../../shared/schemas/auth.js'
	const form = useForm({
		schema: newPasswordInput,
		initial: { token, password: '' },
		action: '/api/auth/password-reset/confirm',
		submit: (values) => api.auth.passwordReset.confirm.post({ body: values }),
	})
</script>

<template>
	<main>
		<p if="!token">El enlace no es válido o caducó. Pida otro desde «¿Olvidó su contraseña?».</p>
		<form
			else
			method="post"
			action="/api/auth/password-reset/confirm"
			on:submit="form.submit"
			novalidate
		>
			<input
				type="hidden"
				name="_csrf"
				bind:value="form.csrfToken"
			/>
			<input
				type="hidden"
				name="token"
				bind:value="form.fields.token.value"
			/>
			<label>
				Contraseña nueva
				<input
					type="password"
					name="password"
					autocomplete="new-password"
					model="form.fields.password"
				/>
			</label>
			<p if:when="form.errors.value.password">{form.errors.value.password}</p>
			<p
				if:when="form.error.value"
				role="alert"
			>
				{form.error.value}
			</p>
			<button>Guardar</button>
		</form>
	</main>
</template>
```

**4. Redeem** on the `POST`. The schema validates the password before the handler, so a password that does not meet the policy does not spend the token. After saving it, `tokens.revokeSubject` invalidates the account's other links (another reset, a magic link) and `sessions.revokeSubject` closes all the account's open sessions:

```ts
// server/api/auth/password-reset/confirm.post.ts
import { hashPassword } from '@meekojs/meeko/password'
import { ApiError, defineApiRoute } from '@meekojs/meeko/server'
import { newPasswordInput, okResult } from '../../../../shared/schemas/auth.js'
import { setPassword } from '../../../utils/users.js'

export default defineApiRoute({
	body: newPasswordInput,
	response: okResult,
	rateLimit: { limit: 10, window: '15m' },
	form: { redirect: () => '/login?reset=1' },
	handler: async ({ body, context }) => {
		const { sessions, tokens } = context.services.auth
		const grant = await tokens.consume(body.token, { purpose: 'password-reset' })
		if (!grant) throw new ApiError('INVALID_TOKEN', 400)
		await setPassword(grant.subject, await hashPassword(body.password))
		await tokens.revokeSubject(grant.subject)
		// Quien conocía la contraseña anterior puede tener sesiones abiertas: se cierran todas.
		await sessions.revokeSubject(grant.subject)
		return { ok: true as const }
	},
})
```

A field whose name contains `token` or `password` never comes back in the native form's cookie, even if `form.echo` lists it. For `sessions.revokeSubject` to find them, full sessions are created with `{ subject: user.id }` (see [A user's sessions](framework-auth.md#a-users-sessions)); the second factor's partial session carries no `subject`, so it does not appear in `listSessions()` or count toward the limit, and expires in minutes. If the user changes the password with the session open, use `context.session.revokeOthers()`, which also rotates the current one.

### Why it is not redeemed on GET

A link in an email is not always opened by a person. Email security filters (Microsoft Defender Safe Links, Proofpoint, Mimecast, the computer's antivirus) and messaging apps' previews request the URL before the user, to analyze it. If the `GET` redeemed the token, the scanner would spend it and the user would find «link expired»; with a magic link, worse: the scanner would start the session in its own browser. Also, `GET` must be safe and idempotent (HTTP promises it, and browsers prefetch and repeat it), and it carries no `Origin`, so another site could trigger it. That is why the `GET` only paints a form and the redemption is a `POST` by the user themselves, with the `Origin` check of every mutation.

### Magic link

The same scheme with another purpose and a shorter life. Requesting the link is like the reset, with `purpose: 'magic-link'`, `ttlMs: 15 * 60 * 1000` and the `/auth/magic` page. The page shows a button that submits a form with the token, and the `POST` creates the session:

```ts
// server/api/auth/magic-link.post.ts
import { ApiError, defineApiRoute } from '@meekojs/meeko/server'
import { loginResult, tokenInput } from '../../../shared/schemas/auth.js'
import { findUser } from '../../utils/users.js'

export default defineApiRoute({
	body: tokenInput,
	response: loginResult,
	origin: 'required',
	rateLimit: { limit: 10, window: '15m' },
	form: { redirect: (result) => (result.next === 'mfa' ? '/login/mfa' : '/') },
	handler: async ({ body, context }) => {
		const grant = await context.services.auth.tokens.consume(body.token, { purpose: 'magic-link' })
		const user = grant && (await findUser(grant.subject))
		if (!user) throw new ApiError('INVALID_TOKEN', 400)
		// El enlace sustituye a la contraseña, no al segundo factor.
		if (user.totpEnabled) {
			await context.session.create({ user: user.id, stage: 'mfa' }, { ttlMs: 5 * 60 * 1000 })
			return { next: 'mfa' as const }
		}
		await context.session.create({ user: user.id, stage: 'full' }, { subject: user.id })
		return { next: 'home' as const }
	},
})
```

`session.create` gives the session a new ID and CSRF token, and `origin: "required"` (the default since `1.8`) prevents another site from redeeming an attacker's link in the victim's browser (_login CSRF_).

### Email verification

When registering the account or changing the email, issue a token with the email being verified in `data`. When redeeming, check that it is still the account's: an old link does not verify an email that has since changed.

```ts
// Al registrar la cuenta (dentro del handler):
const { token } = await tokens.issue({ purpose: 'email-verification', subject: user.id, data: { email: user.email }, ttlMs: 24 * 60 * 60 * 1000 })
```

```ts
// server/api/auth/verify-email.post.ts
import { ApiError, defineApiRoute } from '@meekojs/meeko/server'
import { okResult, tokenInput } from '../../../shared/schemas/auth.js'
import { findUser, markEmailVerified } from '../../utils/users.js'

export default defineApiRoute({
	body: tokenInput,
	response: okResult,
	rateLimit: { limit: 10, window: '15m' },
	form: { redirect: () => '/account?verified=1' },
	handler: async ({ body, context }) => {
		const grant = await context.services.auth.tokens.consume(body.token, { purpose: 'email-verification' })
		const user = grant && (await findUser(grant.subject))
		if (!grant || !user || grant.data?.email !== user.email) throw new ApiError('INVALID_TOKEN', 400)
		await markEmailVerified(user.id, user.email)
		return { ok: true as const }
	},
})
```

With an open session, `consume(token, { purpose, subject: context.session.current.data.user })` also requires the link to belong to that account; another account's is not spent. An invitation is the same, with `subject` being the team or organization and `data: { email, role }`.

## TOTP

TOTP (RFC 6238) is the 6-digit code that changes every 30 seconds in Google Authenticator, 1Password, Authy or Aegis. Meeko implements HOTP (RFC 4226) with Web Crypto's HMAC and checks it against the vectors in appendix B of RFC 6238.

| Function                                  | What it does                                                                                                                                                                                                                      |
| ----------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `generateTotpSecret()`                    | 20 random bytes (160 bits, what RFC 4226 recommends) in unpadded RFC 4648 base32: 32 characters.                                                                                                                                  |
| `totpUri({ secret, issuer, account, … })` | The QR code's `otpauth://totp/Issuer:account?secret=…&issuer=Issuer` URI. Issuer and account go through `encodeURIComponent` and cannot contain `:`. `algorithm`, `digits` and `period` only appear if they are not the defaults. |
| `verifyTotp(code, secret, options?)`      | `{ step, drift }` if the code is valid, or `undefined`.                                                                                                                                                                           |
| `generateTotp(secret, options?)`          | The code for an instant, as the user's app computes it; for tests and tools.                                                                                                                                                      |

By default, `SHA1`, 6 digits and 30-second steps: what every app understands. `algorithm: "SHA256"` or `"SHA512"`, `digits: 7 | 8` and `period` (15 to 300 seconds) exist for devices that use them, but several popular apps ignore them and generate codes that do not match: do not change them unless you know which app your users will use. The secret, in base32 (uppercase, spaces, hyphens and `=` padding are ignored) or as a `Uint8Array`, must be 16 to 128 bytes; an invalid one throws `TypeError` or `RangeError`, because it is a configuration failure, not an incorrect code.

`verifyTotp`:

- accepts the steps within `±window` of the current one (`window: 1` by default, 0 to 10) to tolerate the phone's clock drift, and returns `drift`, the difference from the current step;
- computes and compares in constant time **all** the steps in the window, without stopping at the one that matches;
- allows spaces (`123 456`); with another length or something that is not a digit, it returns `undefined`;
- with `lastUsedStep`, rejects a code from that step or an earlier one, even if correct: so the same code cannot be used twice (replay protection).

### Threat model

| Threat                                                                                  | Defense                                                                                                                                                   |
| --------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Guessing the code (1 in a million; three valid steps)                                   | `LoginGuard` with `maxAttempts` per account from all IPs (see [Second factor with another guard](#second-factor-with-another-guard)).                     |
| Replaying a seen code (over the shoulder, a real-time _phishing_ that forwards it late) | `lastUsedStep` and a conditional write that only advances the step.                                                                                       |
| Two requests with the same code at once                                                 | The conditional write: only one advances `totp_last_step`.                                                                                                |
| Database theft                                                                          | The secret generates valid codes: encrypt it at rest (Web Crypto AES-GCM with a key outside the database).                                                |
| Activating TOTP with a secret the user does not have                                    | The secret stays pending until confirmed with a first code.                                                                                               |
| A session stolen before the second factor                                               | The partial session lasts minutes and `auth: "required"` does not accept it; after the second factor, `session.create` changes the ID and the CSRF token. |
| Real-time _phishing_ (a proxy that forwards password and code)                          | TOTP does not prevent it. For that, passkeys (WebAuthn), bound to the origin.                                                                             |

### Enrollment: a pending secret confirmed with a first code

The secret is not activated until the user shows that their app generates codes with it. If they abandon midway, the account still has no TOTP.

```ts
// server/api/account/totp/setup.post.ts
import { generateTotpSecret, totpUri } from '@meekojs/meeko/auth'
import { defineApiRoute } from '@meekojs/meeko/server'
import { totpSetupResult } from '../../../../shared/schemas/auth.js'
import { findUser, savePendingTotpSecret } from '../../../utils/users.js'

export default defineApiRoute({
	auth: 'required',
	response: totpSetupResult,
	handler: async ({ context }) => {
		const user = await findUser(context.session.current!.data.user)
		const secret = generateTotpSecret()
		await savePendingTotpSecret(user!.id, secret) // totp_pending_secret, cifrado
		context.responseHeaders.set('cache-control', 'no-store')
		// El cliente pinta el URI como código QR y muestra el secreto para escribirlo a mano.
		return { secret, uri: totpUri({ secret, issuer: 'Example', account: user!.email }) }
	},
})
```

```ts
// server/api/account/totp/confirm.post.ts
import { generateRecoveryCodes, verifyTotp } from '@meekojs/meeko/auth'
import { ApiError, defineApiRoute } from '@meekojs/meeko/server'
import { codeInput, recoveryCodesResult } from '../../../../shared/schemas/auth.js'
import { enableTotp, findPendingTotpSecret } from '../../../utils/users.js'

export default defineApiRoute({
	auth: 'required',
	body: codeInput,
	response: recoveryCodesResult,
	rateLimit: { limit: 10, window: '15m', key: ({ session }) => session.current?.data.user ?? 'anonymous' },
	handler: async ({ body, context }) => {
		const userId = context.session.current!.data.user
		const secret = await findPendingTotpSecret(userId)
		const match = secret ? await verifyTotp(body.code, secret) : undefined
		if (!secret || !match) throw new ApiError('INVALID_CODE', 400)
		const { codes, digests } = await generateRecoveryCodes()
		// En una transacción: totp_secret = pendiente, totp_pending_secret = NULL,
		// totp_last_step = match.step y los resúmenes de los códigos de recuperación.
		await enableTotp(userId, { secret, lastStep: match.step, recoveryDigests: digests })
		// La seguridad de la cuenta cambió: ID y token CSRF nuevos para esta sesión y fuera las demás.
		await context.session.revokeOthers()
		context.responseHeaders.set('cache-control', 'no-store')
		return { recoveryCodes: [...codes] }
	},
})
```

Saving `match.step` as `totp_last_step` on activation prevents reusing the confirmation code to sign in. To disable TOTP or regenerate the recovery codes, ask first for the password or a code: a stolen session must not be able to remove the second factor.

### Two-step sign-in

The first step checks the password with [`LoginGuard`](#login-guard). If the account has TOTP, it creates a 5-minute **partial** session, `{ user, stage: "mfa" }`, which `isAuthenticated` does not accept:

```ts
// server/api/auth/login.post.ts
import { hashPassword, verifyPassword } from '@meekojs/meeko/password'
import { defineApiRoute } from '@meekojs/meeko/server'
import { loginInput, loginResult } from '../../../shared/schemas/auth.js'
import { findUserByEmail } from '../../utils/users.js'

// Un hash con los parámetros actuales y una contraseña que nadie conoce, una vez por proceso: una
// cuenta que no existe cuesta lo mismo que una contraseña incorrecta.
const dummyHash = hashPassword(crypto.randomUUID())

export default defineApiRoute({
	body: loginInput,
	response: loginResult,
	rateLimit: { limit: 20, window: '15m' },
	handler: async ({ body, context }) => {
		const user = await context.services.auth.login.attempt(context, body.email, async (email) => {
			const found = await findUserByEmail(email)
			const valid = await verifyPassword(body.password, found?.passwordHash ?? (await dummyHash))
			return valid && found ? found : undefined
		})
		if (user.totpEnabled) {
			await context.session.create({ user: user.id, stage: 'mfa' }, { ttlMs: 5 * 60 * 1000 })
			return { next: 'mfa' as const }
		}
		await context.session.create({ user: user.id, stage: 'full' }, { subject: user.id })
		return { next: 'home' as const }
	},
})
```

The second step only accepts the partial session. `mfa` is another guard, with its own counters and `maxAttempts`. `advanceTotpStep`'s conditional write is what prevents replay across simultaneous requests: only one of them advances the step. When it finishes, `session.create` replaces the partial session with the full one atomically, with a new ID and CSRF token and the same family:

```ts
// server/api/auth/mfa.post.ts
import { verifyTotp } from '@meekojs/meeko/auth'
import { ApiError, defineApiRoute } from '@meekojs/meeko/server'
import { codeInput, okResult } from '../../../shared/schemas/auth.js'
import { advanceTotpStep, findTotp } from '../../utils/users.js'

export default defineApiRoute({
	body: codeInput,
	response: okResult,
	rateLimit: { limit: 20, window: '15m' },
	handler: async ({ body, context }) => {
		const session = context.session.current
		if (session?.data.stage !== 'mfa') throw new ApiError('UNAUTHENTICATED', 401)
		const userId = session.data.user
		await context.services.auth.mfa.attempt(context, userId, async () => {
			const totp = await findTotp(userId) // { secret, lastStep }, con el secreto descifrado
			if (!totp) return undefined
			const match = await verifyTotp(body.code, totp.secret, { lastUsedStep: totp.lastStep ?? undefined })
			// UPDATE users SET totp_last_step = $2 WHERE id = $1 AND (totp_last_step IS NULL OR totp_last_step < $2)
			return match !== undefined && (await advanceTotpStep(userId, match.step))
		})
		await context.session.create({ user: userId, stage: 'full' }, { subject: userId })
		return { ok: true as const }
	},
})
```

Pages check the full session, not just that there is a session:

```html
<!-- app/pages/account.meeko -->
<script
	server
	lang="ts"
>
	const { context } = usePage()
	const session = context.session.current
	if (session?.data.stage !== 'full') redirect(session ? '/login/mfa' : '/login')
	export const user = session.data.user
</script>
```

## Recovery codes

They are the second factor for someone who lost their phone. `generateRecoveryCodes()` returns `{ codes, digests }`: `codes`, 10 codes like `7k2m-q9xd-4hpt-z1ca` that are shown once, and `digests`, the SHA-256 of each one, which is what gets stored. `verifyRecoveryCode(code, digests)` returns the index of the matching code, to delete it, or `undefined`.

- **Format.** The lowercase Crockford base32 alphabet, without `i`, `l`, `o` or `u`, in groups of 4 characters; 4 groups by default (80 bits per code) and between 3 (60 bits) and 8 with `groups`. `count` goes from 1 to 50.
- **Normalization.** When checking, uppercase, spaces and hyphens are ignored, and `o` is read as `0` and `i` or `l` as `1`, which is how people copy them from paper. A string of more than 64 characters, or one that does not fit the alphabet, returns `undefined`.
- **Comparison.** Against all the digests, in constant time and without stopping at the first. At most 100 digests; more is `RangeError`.

**Why a fast digest is enough.** Passwords are stored with scrypt because people choose them: a dictionary and a GPU try billions of candidates per second against a leaked SHA-256, and a cost of 128 MiB per computation is what prevents it. Nobody chooses a recovery code: it has 80 bits from the cryptographic generator. Going through half of 2^80 digests at 10^10 per second and GPU would take more than a million years, so a slow digest adds nothing and would cost 128 MiB and a fraction of a second for each of the 10 codes of every attempt. With `groups: 3` (60 bits), finding one of an account's 10 codes in a leaked table drops to a few months of a single GPU: use it only if the table is protected as well as the TOTP secrets. The digest carries a fixed domain prefix (`meeko:recovery-code:v1:`) so that it does not match the SHA-256 of the same text in another system.

```ts
// server/api/auth/mfa/recovery.post.ts
import { verifyRecoveryCode } from '@meekojs/meeko/auth'
import { ApiError, defineApiRoute } from '@meekojs/meeko/server'
import { codeInput, okResult } from '../../../../shared/schemas/auth.js'
import { deleteRecoveryCode, listRecoveryCodes } from '../../../utils/users.js'

export default defineApiRoute({
	body: codeInput,
	response: okResult,
	rateLimit: { limit: 20, window: '15m' },
	handler: async ({ body, context }) => {
		const session = context.session.current
		if (session?.data.stage !== 'mfa') throw new ApiError('UNAUTHENTICATED', 401)
		const userId = session.data.user
		// La misma guarda que TOTP: los intentos de los dos caminos cuentan juntos.
		await context.services.auth.mfa.attempt(context, userId, async () => {
			const digests = await listRecoveryCodes(userId) // SELECT digest … ORDER BY digest
			const index = await verifyRecoveryCode(body.code, digests)
			// DELETE … WHERE user_id = $1 AND digest = $2: sólo la petición que lo borra gana.
			return index !== undefined && (await deleteRecoveryCode(userId, digests[index]!))
		})
		await context.session.create({ user: userId, stage: 'full' }, { subject: userId })
		return { ok: true as const }
	},
})
```

Notify the user by email every time a code is used, and offer to regenerate them when few remain (regenerating replaces all the digests in one transaction).

## Login guard

`LoginGuard` generalizes the Meeko dashboard's login. `attempt(context, identifier, verify)`:

1. normalizes the identifier with `normalizeLoginIdentifier` (NFKC, language-independent lowercase and no surrounding spaces: `Ada@Example.com`, ` ada@example.com` and `ａｄａ@example.com` are the same account);
2. counts the attempt and decides with the counters in the table;
3. calls `verify(identifier)`, which checks the credentials and returns the account or `undefined`, `null` or `false`, **unless the identifier + client pair or `maxAttempts` is already blocked**: the `429` already tells the client it cannot sign in, so an expensive hash is not spent on the attacker. Outside that case, `verify` is always called and the counters never shorten the check:

| Counter                                                  | What it counts                | Above the limit                                                                                                                                                       |
| -------------------------------------------------------- | ----------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Identifier + client (`limit`, 5)                         | Every attempt, right or wrong | `429 RATE_LIMITED` for that client and that identifier until the next window, also with the correct password, with `Retry-After` and `details.retryAfter` in seconds. |
| Identifier, all IPs (`failureLimit`, `limit` by default) | Only failures                 | Each failure waits longer: 1 s, 2 s, 4 s… up to `maxDelayMs` (15 s). It never blocks: the correct password from another client gets in.                               |
| Identifier, all IPs (`maxAttempts`, no limit by default) | Every attempt                 | `429` for everyone. For the second factor only.                                                                                                                       |

4. If the credentials are correct and nothing blocks, it returns what `verify` returned. Otherwise, it throws `ApiError("INVALID_CREDENTIALS", 401)` or `ApiError("RATE_LIMITED", 429)` once **at least** `minimumFailureMs` (1000 ms) plus the extra wait have passed since the attempt started; a `429` takes the same even if `verify` was saved.

The client is `context.clientAddress` (the IPv6, by its /64 network), with the same proxy policy as `rateLimit` (see [Client IP behind a proxy](framework-auth.md#client-ip-behind-a-proxy)); without it, all clients share the counter. The counters use `SessionManager.rateLimit`, so they live where `rateLimit`'s do: in Redis, in SQL or in memory, shared across instances, and are stored as a SHA-256 of the namespace, the identifier and the IP, never in the clear. The window is fixed, 15 minutes by default (`window`).

### Threat model

| Threat                                                | Defense                                                                                                                                                               |
| ----------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Brute force from one IP                               | The route's `rateLimit` (all accounts) and the identifier + client counter.                                                                                           |
| Distributed brute force against one account           | The per-identifier failure counter slows each attempt; the slow password (scrypt) and the per-IP limit do the rest. For the second factor, `maxAttempts` cuts it off. |
| Locking out the legitimate user (denial of service)   | Only the attacker's identifier + client pair is blocked; from another IP, the correct password gets in.                                                               |
| Enumerating accounts by the response                  | A nonexistent user and a wrong password give the same `401 INVALID_CREDENTIALS`, without `details`, and count the same.                                               |
| Enumerating accounts by timing                        | Every failure takes at least `minimumFailureMs`; `verify` compares against a dummy hash when the account does not exist.                                              |
| Identifiers with another form (uppercase, full width) | `normalizeLoginIdentifier`, also when registering the account.                                                                                                        |
| Spending server CPU on password hashes                | With the pair blocked, `verify` is not called; an identifier of more than 1024 characters is not normalized.                                                          |
| Counter store down                                    | The error is rethrown after the same wait (_fail closed_, `500`): access is never granted without counting.                                                           |
| _Credential stuffing_ (many accounts, few times each) | The route's per-IP `rateLimit`; the guard does not solve it alone. Consider a CAPTCHA or a proof of work above a certain volume, and alerts for new logins.           |

### Usage

The comparison against a dummy hash is what equalizes the time of a user who does not exist: without it, the response would arrive sooner than with a wrong password (scrypt takes a fraction of a second), and the 1 s minimum only hides it as long as the server is not so loaded that scrypt takes longer. Compute the dummy hash once per process, with `hashPassword` and the current parameters, as in [two-step sign-in](#two-step-sign-in). Combine the guard with the route's `rateLimit`, which limits every attempt from each IP before reading the body:

```ts
export default defineApiRoute({
	body: loginInput,
	response: loginResult,
	rateLimit: { limit: 20, window: '15m' }, // por IP, todas las cuentas
	handler: async ({ body, context }) => {
		const user = await context.services.auth.login.attempt(context, body.email, async (email) => {
			/* findUserByEmail + verifyPassword con dummyHash */
		})
		/* … */
	},
})
```

`context` is the route's `RequestContext`: the guard reads `clientAddress` and writes `Retry-After` to `responseHeaders`, which reaches the error response. An error from `verify` (the database down) or from the counter is rethrown after the same wait, without counting the attempt as a failure (it does count as an attempt of the identifier + client pair, which is counted before `verify`). An empty identifier, or one longer than `maxIdentifierLength` characters (256), fails without calling `verify`, and one received at more than four times that (1024) is not even normalized, so that a huge string does not cost an NFKC normalization.

While a failure waits, the request stays open until `minimumFailureMs + maxDelayMs` (16 s with the default values). The route's `rateLimit` bounds how many each IP can open; behind a proxy, check that its timeout is longer.

### Second factor with another guard

The 6-digit code has a million values and three of them are valid at any moment (`window: 1`): a network of thousands of IPs would guess it despite the exponential wait, which slows each request but not those that arrive in parallel. That is why the second factor uses another guard, with its own `namespace`, and `maxAttempts`:

```ts
new LoginGuard({ counter: sessions, namespace: 'mfa', limit: 5, maxAttempts: 10, window: '1h' })
```

With 10 attempts per hour and account, the probability of guessing is 3 in 100 000 per hour. The block also affects the legitimate user, but only someone who already got past the password: if it happens, the password is compromised, and it is advisable to notify the user by email and ask them to change it. The identifier is the account ID, not the email; `verify` can ignore the one it receives (normalized to lowercase) and use the partial session's.

## Storage

| Store                     | Persistent | `consume` atomicity                     | Use                                           |
| ------------------------- | ---------- | --------------------------------------- | --------------------------------------------- |
| `MemoryOneTimeTokenStore` | No         | Within the process                      | Development and tests; production rejects it. |
| `RedisOneTimeTokenStore`  | Yes        | Lua script                              | With Redis, the same client as the sessions.  |
| `SqlOneTimeTokenStore`    | Yes        | A single `DELETE … RETURNING` statement | PostgreSQL, SQLite, D1…                       |

### Memory

`new MemoryOneTimeTokenStore({ maxEntries })` stores at most `maxEntries` tokens (10 000 by default); above that, it discards the oldest, and when issuing it deletes the expired ones. Tokens are lost on restart and each instance has its own.

### Redis

`new RedisOneTimeTokenStore(client, { prefix })` accepts the same client as `RedisSessionStore` (`get`, `set` with `PX`, `del` and `eval`: node-redis 4 or later, or the Upstash adapter from [Redis through the Upstash REST API](framework-deployment.md#redis-through-the-upstash-rest-api)). The prefix must be unique per application and environment, nonempty, without spaces and ending in `:`. It can be the same as the sessions' or the WebAuthn challenges': all token keys go under `<prefix>ott:`, the challenges' under `<prefix>webauthn:` and the sessions' never start with either, so the same user can have sessions and tokens without their indexes colliding.

| Key                                        | Contents                                                                                                                                |
| ------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------- |
| `<prefix>ott:token:<digest>`               | The record as JSON (purpose, subject, data, creation and expiration), with `PX` equal to its duration.                                  |
| `<prefix>ott:subject:<SHA-256 of subject>` | A sorted set of `<digest> <purpose>` by creation date, with the duration of the longest token. The subject never appears in a key name. |

The subject must be well-formed Unicode, without lone _surrogates_: Lua's JSON decoder rejects their escape and the token could never be redeemed, so `issue` rejects it with `TypeError`.

Issuing (`meeko:ott:insert`), redeeming (`meeko:ott:consume`) and revoking (`meeko:ott:revoke`) are atomic Lua scripts. Redeeming reads, checks the purpose and the subject and deletes in the same script; issuing removes from the index the tokens that no longer exist and discards the oldest of the same purpose above the limit. The scripts delete tokens from the index that they do not declare in `KEYS`, like the sessions' `revokeFamily`: in Redis Cluster, include a _hash tag_ in the prefix (`{app}:prod:`) so that all keys live in the same slot. `tests/auth-redis.integration.ts` runs the scripts against a real Redis with `MEEKO_REDIS_URL=redis://127.0.0.1:6379 pnpm exec tsx --test tests/auth-redis.integration.ts`.

### PostgreSQL

```sql
-- Una vez, en una migración.
CREATE TABLE IF NOT EXISTS meeko_one_time_tokens (
  digest text PRIMARY KEY,          -- SHA-256 del token en base64url, 43 caracteres
  purpose text NOT NULL,
  subject text NOT NULL,
  data_json text,
  created_at bigint NOT NULL,
  expires_at bigint NOT NULL
);
CREATE INDEX IF NOT EXISTS meeko_one_time_tokens_subject ON meeko_one_time_tokens (subject, purpose, created_at);
CREATE INDEX IF NOT EXISTS meeko_one_time_tokens_expires_at ON meeko_one_time_tokens (expires_at);
```

```ts
// server/utils/one-time-token-driver.ts
import type pg from 'pg'
import type { SqlOneTimeTokenDriver, SqlOneTimeTokenRow } from '@meekojs/meeko/auth'

const columns = 'digest, purpose, subject, data_json AS "dataJson", created_at AS "createdAt", expires_at AS "expiresAt"'

export function postgresTokenDriver(pool: pg.Pool): SqlOneTimeTokenDriver {
	return {
		async insert(row, maxPending) {
			const client = await pool.connect()
			try {
				await client.query('BEGIN')
				await client.query('INSERT INTO meeko_one_time_tokens (digest, purpose, subject, data_json, created_at, expires_at) VALUES ($1, $2, $3, $4, $5, $6)', [row.digest, row.purpose, row.subject, row.dataJson, row.createdAt, row.expiresAt])
				// Quedan como mucho maxPending tokens del sujeto con ese propósito: los más nuevos.
				await client.query('DELETE FROM meeko_one_time_tokens WHERE subject = $1 AND purpose = $2 AND digest NOT IN (SELECT digest FROM meeko_one_time_tokens WHERE subject = $1 AND purpose = $2 ORDER BY created_at DESC, digest DESC LIMIT $3)', [row.subject, row.purpose, maxPending])
				await client.query('COMMIT')
			} catch (error) {
				await client.query('ROLLBACK')
				throw error
			} finally {
				client.release()
			}
		},
		async consume(digest, purpose, subject, now) {
			const { rows } = await pool.query<SqlOneTimeTokenRow>(`DELETE FROM meeko_one_time_tokens WHERE digest = $1 AND purpose = $2 AND expires_at > $3 AND ($4::text IS NULL OR subject = $4) RETURNING ${columns}`, [digest, purpose, now, subject])
			return rows[0]
		},
		async find(digest, purpose, subject, now) {
			const { rows } = await pool.query<SqlOneTimeTokenRow>(`SELECT ${columns} FROM meeko_one_time_tokens WHERE digest = $1 AND purpose = $2 AND expires_at > $3 AND ($4::text IS NULL OR subject = $4)`, [digest, purpose, now, subject])
			return rows[0]
		},
		async revokeSubject(subject, purpose) {
			const result = await pool.query('DELETE FROM meeko_one_time_tokens WHERE subject = $1 AND ($2::text IS NULL OR purpose = $2)', [subject, purpose])
			return result.rowCount ?? 0
		},
		async deleteExpired(now) {
			const result = await pool.query('DELETE FROM meeko_one_time_tokens WHERE expires_at <= $1', [now])
			return result.rowCount ?? 0
		},
	}
}
```

```ts
// En server/runtime.ts
const store = new SqlOneTimeTokenStore(postgresTokenDriver(pool))
const tokens = new OneTimeTokens({ store, production: live })
```

`consume`'s `DELETE … RETURNING` is atomic: with two simultaneous redemptions, the second waits for the row lock and, when the first commits, no longer finds it. A redemption with another purpose or subject does not touch the row. `bigint` arrives from `node-postgres` as text: `SqlOneTimeTokenStore` converts it with `Number()`. With two simultaneous issues for the same subject, the trim can leave one extra token until the next issue; the limit stays bounded. Run `await store.deleteExpired()` periodically (cron, `pg_cron` or an application task): `consume` does not delete expired rows.

### SQLite

The same schema with `TEXT` and `INTEGER` (SQLite 3.35 or later, because of `RETURNING`), and numbered parameters:

```sql
CREATE TABLE IF NOT EXISTS meeko_one_time_tokens (
  digest TEXT PRIMARY KEY,
  purpose TEXT NOT NULL,
  subject TEXT NOT NULL,
  data_json TEXT,
  created_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL
) WITHOUT ROWID;
CREATE INDEX IF NOT EXISTS meeko_one_time_tokens_subject ON meeko_one_time_tokens (subject, purpose, created_at);
CREATE INDEX IF NOT EXISTS meeko_one_time_tokens_expires_at ON meeko_one_time_tokens (expires_at);

-- insert, en una transacción: ?1…?6 = digest, purpose, subject, data_json, created_at, expires_at
INSERT INTO meeko_one_time_tokens (digest, purpose, subject, data_json, created_at, expires_at) VALUES (?, ?, ?, ?, ?, ?);
-- ?1 = subject, ?2 = purpose, ?3 = maxPending
DELETE FROM meeko_one_time_tokens WHERE subject = ?1 AND purpose = ?2 AND digest NOT IN (
  SELECT digest FROM meeko_one_time_tokens WHERE subject = ?1 AND purpose = ?2 ORDER BY created_at DESC, digest DESC LIMIT ?3);

-- consume: ?1 = digest, ?2 = purpose, ?3 = now, ?4 = subject o NULL
DELETE FROM meeko_one_time_tokens WHERE digest = ?1 AND purpose = ?2 AND expires_at > ?3 AND (?4 IS NULL OR subject = ?4)
RETURNING digest, purpose, subject, data_json AS dataJson, created_at AS createdAt, expires_at AS expiresAt;

-- find: la misma condición con SELECT.
-- revokeSubject: ?1 = subject, ?2 = purpose o NULL
DELETE FROM meeko_one_time_tokens WHERE subject = ?1 AND (?2 IS NULL OR purpose = ?2);
-- deleteExpired: ?1 = now
DELETE FROM meeko_one_time_tokens WHERE expires_at <= ?;
```

`tests/auth-one-time-tokens.test.ts` runs these statements with `node:sqlite`, also with simultaneous redemptions from two stores on the same database. In Cloudflare D1, the same statements with `env.DB.prepare(…).bind(…)`; the `insert` and its trim go in an `env.DB.batch([…])`, which D1 runs in a transaction.

### The accounts

TOTP and recovery codes live in the application's tables. An example PostgreSQL schema:

```sql
ALTER TABLE users
  ADD COLUMN totp_secret text,          -- cifrado con AES-GCM; NULL sin TOTP
  ADD COLUMN totp_pending_secret text,  -- durante el alta, hasta confirmar el primer código
  ADD COLUMN totp_last_step bigint;     -- el step del último código aceptado

CREATE TABLE IF NOT EXISTS user_recovery_codes (
  user_id text NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  digest text NOT NULL,
  PRIMARY KEY (user_id, digest)
);

-- advanceTotpStep: avanza sólo si el paso es posterior; rowCount 1 = este código gana.
UPDATE users SET totp_last_step = $2 WHERE id = $1 AND (totp_last_step IS NULL OR totp_last_step < $2);
-- deleteRecoveryCode: rowCount 1 = este código gana.
DELETE FROM user_recovery_codes WHERE user_id = $1 AND digest = $2;
```

## Security checklist

- [ ] Production uses `RedisOneTimeTokenStore` or `SqlOneTimeTokenStore` with `production: true`; `MemoryOneTimeTokenStore` only in development and tests.
- [ ] Each Redis prefix is unique per application and environment, and different from the sessions'.
- [ ] Links are built with `MEEKO_PUBLIC_ORIGIN`, never with `Host` or `X-Forwarded-Host`.
- [ ] The link's `GET` never redeems: it shows a form, and the `POST` redeems.
- [ ] Link pages answer with `Referrer-Policy: same-origin` (never `no-referrer` if they use native forms) and `cache-control: no-store`, with no third-party resources.
- [ ] Requesting a link answers the same and in the same time whether or not the account exists, with `rateLimit`; the work goes in `waitUntil`.
- [ ] A new link and a password change call `tokens.revokeSubject`; a reset, `sessions.revokeSubject`, and a change with an open session, `session.revokeOthers()`.
- [ ] Full sessions are created with `{ subject }`; the second factor's partial one, without it and with a `ttlMs` of minutes.
- [ ] Neither tokens, nor TOTP secrets, nor `otpauth://` URIs, nor recovery codes appear in logs, errors, analytics or `form.echo`.
- [ ] TOTP secrets are encrypted at rest with a key outside the database.
- [ ] TOTP enrollment confirms a first code before activating the secret and saves its `step`.
- [ ] `totp_last_step` and the deletion of recovery codes use conditional writes.
- [ ] The partial session lasts minutes, `isAuthenticated` and the pages require `stage: "full"`, and the second factor ends with `session.create`.
- [ ] Login uses `LoginGuard` with a dummy hash for nonexistent accounts, and the route's `rateLimit`.
- [ ] The second factor uses another guard (`namespace: "mfa"`) with `maxAttempts`.
- [ ] Identifiers are normalized with `normalizeLoginIdentifier` also when registering the account.
- [ ] `MEEKO_TRUST_PROXY` is configured properly, or all clients share the guard's counters.
- [ ] Disabling TOTP or regenerating the codes asks for the password or a code, and the user is notified by email.
- [ ] `deleteExpired` is run periodically with `SqlOneTimeTokenStore`.
