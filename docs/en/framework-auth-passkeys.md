---
source-hash: d6491afe327152bf6cc63de6058ea98b1f1e8236d1809736236e562c0f97260e
---

# Passkeys (WebAuthn)

This guide expands [Authentication and sessions](framework-auth.md).

Since `1.15`, Meeko implements the server side of WebAuthn level 3 in `@meekojs/meeko/auth` and the browser side in `@meekojs/meeko/auth/client`. A passkey is a public-key credential bound to the application's domain: the user creates it with the device's fingerprint, face or PIN, their passkey manager syncs it (iCloud, Google, 1Password, Bitwarden…) and uses it to sign in without a password. The server only stores the public key.

Meeko takes care of the delicate parts: options with random challenges, one-time challenges, origin and RP ID checks, strict and bounded CBOR, COSE keys, signatures with Web Crypto, signature counters and errors with stable codes. The application stores the credentials and decides which user signs in.

- **Portable.** `@meekojs/meeko/auth` uses only Web APIs and Web Crypto (like `@meekojs/meeko/server`): it works on Node, Bun, Deno and Cloudflare Workers. It adds no dependencies.
- **Browser.** `@meekojs/meeko/auth/client` is used only in the browser and never imports server code.

## Concepts

- **RP ID.** The domain passkeys are bound to, such as `example.com`. The browser only uses a passkey on that domain or its subdomains, and signs the page's real origin: a _phishing_ site on another domain cannot request or reuse a signature. Do not change it after registering passkeys.
- **Origins.** The exact list of origins (`https://example.com`, `https://admin.example.com`) where the ceremonies complete. Each one must be in the RP ID or in one of its subdomains.
- **_User handle_.** An opaque, random identifier per user (`createWebAuthnUserHandle()`, 32 bytes) that the authenticator stores and returns at sign-in. Never the email, the name or the database ID: the authenticator keeps it and can display it.
- **Discoverable credential.** A passkey the authenticator can offer without the server saying its ID. It allows signing in without typing the user. Meeko requests it by default (`residentKey: "required"`).
- **User verification (UV).** The PIN or biometrics. The passkey is the only factor, so `verifyRegistration` and `verifyAuthentication` require the UV flag by default.
- **`none` attestation.** Meeko requests `attestation: "none"` and treats any statement as `none`: it does not verify it. A passkey application does not need to know the authenticator's model; verifying it requires maintaining trust roots (FIDO MDS) that synced passkeys do not offer, and it reduces the user's privacy. The AAGUID that is returned is informational, never proof.

## 1. Shared configuration

```ts
// server/lib/passkeys.ts
import { createClient } from 'redis'
import { defineWebAuthnRelyingParty, MemoryWebAuthnChallengeStore, RedisWebAuthnChallengeStore, WebAuthnChallenges } from '@meekojs/meeko/auth'

export const relyingParty = defineWebAuthnRelyingParty({
	id: process.env.PASSKEY_RP_ID ?? 'localhost',
	name: 'Example',
	origins: (process.env.PASSKEY_ORIGINS ?? 'http://localhost:4173').split(','),
})

async function challengeStore() {
	const url = process.env.MEEKO_REDIS_URL
	if (!url) return new MemoryWebAuthnChallengeStore()
	const redis = createClient({ url })
	await redis.connect()
	return new RedisWebAuthnChallengeStore(redis, { prefix: 'example:prod:' })
}

export const challenges = new WebAuthnChallenges({ store: await challengeStore() })
```

```sh
PASSKEY_RP_ID=example.com
PASSKEY_ORIGINS=https://example.com,https://admin.example.com
```

`defineWebAuthnRelyingParty` validates the configuration when the module is imported and stops startup on an error: an RP ID that is not a lowercase domain (or `localhost`), an IP, a bare TLD, an origin with a path or trailing slash, an `http:` origin that is not `localhost` or an origin outside the RP ID throw `TypeError`. Android app origins (`android:apk-key-hash:…`) are accepted as they are. `relatedOrigins` accepts other registrable domains (_related origin requests_), which the browser only allows if `https://<RP ID>/.well-known/webauthn` lists them; `topOrigins`, the pages that can embed the ceremony in an `iframe`.

In development, the RP ID is `localhost` and the origin is the development server's. With a `.localhost` domain over HTTPS (such as `https://app.localhost`), use `app.localhost` as the RP ID and that origin. The challenge cookie is `Secure`: Chrome and Firefox accept it on `http://localhost`; Safari needs HTTPS.

### One-time challenges

`WebAuthnChallenges` stores each ceremony's challenge and consumes it once:

- `save(context, ceremony, challenge, { userHandle? })` stores in the store, keyed by the challenge's SHA-256, its ceremony (`registration` or `authentication`), its expiration (5 minutes by default, `ttlMs`) and the digest of a random `__Host-meeko.webauthn` cookie (`HttpOnly`, `Secure`, `SameSite=Strict`, `Path=/`, no `Domain`) that binds the challenge to that browser. The cookie does not contain the challenge and is reused: several tabs and the conditional UI coexist.
- `consume(context, ceremony, response)` reads the challenge from `clientDataJSON`, takes it out of the store with an atomic operation (`take`) and checks ceremony, expiration and cookie. It takes it out **before** verifying anything: a challenge is spent even if verification fails, and a second request with the same response, on any instance, receives `400 WEBAUTHN_CHALLENGE_NOT_FOUND`.

**Why a cookie is not enough.** A challenge stored only in a cookie, even signed, can be resent with the same response until it expires: the server does not remember it was already used, and whoever captures the request (a log, a proxy) can repeat it from another browser by setting that cookie. The store with an atomic `take` makes reuse impossible. The Meeko session does not work either: sign-in happens without a session, and its data is not modified without creating another one.

Stores:

- `MemoryWebAuthnChallengeStore`: process memory, for development or a single instance. It keeps at most 10 000 challenges (`maxEntries`) and forgets the oldest.
- `RedisWebAuthnChallengeStore(client, { prefix })`: the same client as `RedisSessionStore`; `SET … PX` and a Lua `GET`+`DEL` script. Keys `<prefix>webauthn:<digest>`.
- Your own with `set(key, value, ttlMs)` and `take(key)`; in SQL:

```sql
CREATE TABLE webauthn_challenges (
  key text PRIMARY KEY,
  value text NOT NULL,
  expires_at bigint NOT NULL
);
-- set: INSERT INTO webauthn_challenges (key, value, expires_at) VALUES ($1, $2, $3)
-- take: DELETE FROM webauthn_challenges WHERE key = $1 AND expires_at > $2 RETURNING value
-- limpieza periódica: DELETE FROM webauthn_challenges WHERE expires_at <= $1
```

## 2. Storage

A credentials table with the credential ID as the primary key, and one _user handle_ per user:

```sql
ALTER TABLE users ADD COLUMN webauthn_user_handle text UNIQUE; -- createWebAuthnUserHandle(), una vez por usuario

CREATE TABLE webauthn_credentials (
  id text PRIMARY KEY,                 -- credential.id (base64url, hasta 1364 caracteres)
  user_id bigint NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  public_key text NOT NULL,            -- credential.publicKey: COSE en base64url
  algorithm integer NOT NULL,          -- -7, -8 o -257
  sign_count bigint NOT NULL,          -- 0 a 2^32 - 1
  transports text NOT NULL DEFAULT '', -- credential.transports.join(',')
  aaguid uuid NOT NULL,
  backup_eligible boolean NOT NULL,
  backup_state boolean NOT NULL,
  uv_initialized boolean NOT NULL,
  name text NOT NULL,                  -- lo elige el usuario: «MacBook», «Llave de la oficina»
  created_at timestamptz NOT NULL DEFAULT now(),
  last_used_at timestamptz,
  flagged_at timestamptz               -- contador que retrocede o BE que cambia: posible clon
);
CREATE INDEX webauthn_credentials_user_id ON webauthn_credentials (user_id);
```

- The ID is unique across the whole system: `PRIMARY KEY` means a credential cannot be registered twice or on two accounts.
- `public_key` and `sign_count` decide who signs in: they are not secrets, but only the application should be able to write them.
- The examples use a `server/lib/db.ts` module that exports `pool` (`node-postgres`).

The session carries the user and the moment of the last authentication, to require a recent one before changing passkeys:

```ts
// server/types/session.d.ts
import type {} from '@meekojs/meeko/server'
declare module '@meekojs/meeko/server' {
	interface MeekoSession {
		userId: string
		authenticatedAt: number
	}
}
```

## 3. The routes

Four API routes: registration options and verification, and sign-in options and verification. The options go through `POST`: they write the cookie and must not be cached. `defineApiRoute` and `ApiError` are auto-imported in `server/`.

### Registration: options

```ts
// server/api/passkeys/register-options.post.ts
import { createRegistrationOptions } from '@meekojs/meeko/auth'
import { pool } from '../../lib/db'
import { challenges, relyingParty } from '../../lib/passkeys'
import { requireRecentAuthentication } from '../../lib/reauth'

export default defineApiRoute({
	auth: 'required',
	rateLimit: { limit: 10, window: '5m' },
	handler: async ({ context }) => {
		const session = requireRecentAuthentication(context)
		const { rows } = await pool.query('SELECT email, name, webauthn_user_handle FROM users WHERE id = $1', [session.userId])
		const user = rows[0]
		const credentials = await pool.query('SELECT id, transports FROM webauthn_credentials WHERE user_id = $1', [session.userId])
		const options = createRegistrationOptions(relyingParty, {
			user: { id: user.webauthn_user_handle, name: user.email, displayName: user.name },
			excludeCredentials: credentials.rows.map((row) => ({ id: row.id, transports: row.transports.split(',') })),
		})
		await challenges.save(context, 'registration', options.challenge, { userHandle: user.webauthn_user_handle })
		return options
	},
})
```

`createRegistrationOptions` returns the WebAuthn JSON accepted by `PublicKeyCredential.parseCreationOptionsFromJSON`: a 32-byte challenge, ES256, EdDSA and RS256, `residentKey: "required"`, `userVerification: "preferred"`, `attestation: "none"`, a 5-minute `timeout` and the `credProps` extension. `excludeCredentials` avoids registering two passkeys on the same authenticator: the browser answers `InvalidStateError`, which the client turns into `PASSKEY_ALREADY_REGISTERED`. The _user handle_ is saved with the challenge to check at verification that the session still belongs to the same user.

### Registration: verification

```ts
// server/api/passkeys/register.post.ts
import { verifyRegistration, webAuthnRegistrationResponse } from '@meekojs/meeko/auth'
import { pool } from '../../lib/db'
import { challenges, relyingParty } from '../../lib/passkeys'

export default defineApiRoute({
	auth: 'required',
	rateLimit: { limit: 10, window: '5m' },
	body: webAuthnRegistrationResponse,
	status: 201,
	handler: async ({ body, context }) => {
		const { challenge, userHandle } = await challenges.consume(context, 'registration', body)
		const userId = context.session.current!.data.userId
		const { rows } = await pool.query('SELECT webauthn_user_handle FROM users WHERE id = $1', [userId])
		if (rows[0]?.webauthn_user_handle !== userHandle) throw new ApiError('PASSKEY_USER_CHANGED', 409)
		const { credential } = await verifyRegistration(relyingParty, { response: body, expectedChallenge: challenge })
		const inserted = await pool.query(
			`INSERT INTO webauthn_credentials (id, user_id, public_key, algorithm, sign_count, transports, aaguid, backup_eligible, backup_state, uv_initialized, name)
			 VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11) ON CONFLICT (id) DO NOTHING`,
			[credential.id, userId, credential.publicKey, credential.algorithm, credential.signCount, credential.transports.join(','), credential.aaguid, credential.backupEligible, credential.backupState, credential.uvInitialized, 'Passkey'],
		)
		if (inserted.rowCount === 0) throw new ApiError('PASSKEY_ALREADY_REGISTERED', 409)
		return { id: credential.id }
	},
})
```

`webAuthnRegistrationResponse` is a Standard Schema that only checks the body's shape (base64url fields and sizes): it answers `400` early and types `body` and the `api` client. `verifyRegistration` checks everything else (see [What Meeko checks](#what-meeko-checks)) and returns the row. If something fails, it throws a `WebAuthnError` (an `ApiError`) that reaches the browser as `400` with its code.

### Sign-in: options

```ts
// server/api/passkeys/login-options.post.ts
import { createAuthenticationOptions } from '@meekojs/meeko/auth'
import { challenges, relyingParty } from '../../lib/passkeys'

export default defineApiRoute({
	rateLimit: { limit: 30, window: '5m' },
	handler: async ({ context }) => {
		const options = createAuthenticationOptions(relyingParty)
		await challenges.save(context, 'authentication', options.challenge)
		return options
	},
})
```

Without `allowCredentials`: the authenticator offers the RP ID's discoverable passkeys, without the server yet knowing who the user is. This is what allows the conditional UI and avoids revealing which accounts exist.

### Sign-in: verification

```ts
// server/api/passkeys/login.post.ts
import { readWebAuthnCredentialId, verifyAuthentication, WebAuthnError, webAuthnAuthenticationResponse } from '@meekojs/meeko/auth'
import { pool } from '../../lib/db'
import { challenges, relyingParty } from '../../lib/passkeys'

export default defineApiRoute({
	rateLimit: { limit: 10, window: '5m' },
	body: webAuthnAuthenticationResponse,
	handler: async ({ body, context }) => {
		// Primero el reto: una respuesta repetida falla aquí, antes de consultar nada.
		const { challenge } = await challenges.consume(context, 'authentication', body)
		const { rows } = await pool.query(
			`SELECT c.id, c.public_key, c.sign_count, c.backup_eligible, c.user_id, u.webauthn_user_handle
			 FROM webauthn_credentials c JOIN users u ON u.id = c.user_id WHERE c.id = $1 AND c.flagged_at IS NULL`,
			[readWebAuthnCredentialId(body)],
		)
		const stored = rows[0]
		if (!stored) throw new ApiError('PASSKEY_NOT_FOUND', 401)
		let result
		try {
			result = await verifyAuthentication(relyingParty, {
				response: body,
				expectedChallenge: challenge,
				credential: { id: stored.id, publicKey: stored.public_key, signCount: Number(stored.sign_count), backupEligible: stored.backup_eligible },
				userHandle: stored.webauthn_user_handle,
				requireUserHandle: true,
			})
		} catch (error) {
			// Firma auténtica, pero contador que retrocede o BE que cambia: posible autenticador clonado.
			if (error instanceof WebAuthnError && (error.code === 'WEBAUTHN_COUNTER_REGRESSION' || error.code === 'WEBAUTHN_BACKUP_ELIGIBILITY_CHANGED')) {
				await pool.query('UPDATE webauthn_credentials SET flagged_at = now() WHERE id = $1', [stored.id])
			}
			throw error
		}
		await pool.query('UPDATE webauthn_credentials SET sign_count = $2, backup_state = $3, last_used_at = now() WHERE id = $1', [stored.id, result.signCount, result.backupState])
		await context.session.create({ userId: String(stored.user_id), authenticatedAt: Date.now() }, { subject: String(stored.user_id) })
		return { ok: true as const }
	},
})
```

- **Counter.** If the stored or the received counter is not `0`, the received one must be greater; otherwise, `401 WEBAUTHN_COUNTER_REGRESSION`, always after checking the signature. Many synced passkeys always send `0`, and that is accepted. Save the new counter before creating the session.
- **_User handle_.** `requireUserHandle: true` because the options had no `allowCredentials`: every discoverable credential sends it, and it must be the row owner's.
- **Session.** `session.create()` changes the session ID and checks Origin, as in a password sign-in. `{ subject }` associates the session with the user, to list it in «Connected devices» and close it with `revokeAll()`, `revokeOthers()` or `SessionManager.revokeSubject` (see [A user's sessions](framework-auth.md#a-users-sessions)). `rateLimit` curbs brute force, even though a signature cannot be guessed; a `LoginGuard` is not needed, since it protects secrets that can be guessed, such as a password or a code (see [Login guard](framework-auth-accounts.md#login-guard)).

## 4. The pages

### Sign-in with conditional UI

The conditional UI shows passkeys in the username field's autofill, without opening a dialog. The field needs `autocomplete="username webauthn"`, and the request starts when the page mounts and stays pending until the user picks a passkey. The «Sign in with a passkey» button opens the modal dialog: `authenticateWithPasskey` first aborts the pending conditional request, which rejects with `PASSKEY_ABORTED`.

```html
<!-- app/pages/login.meeko -->
<script lang="ts">
	import { isClientError } from '@meekojs/meeko/framework'
	import { authenticateWithPasskey, isConditionalMediationAvailable, isPasskeySupported, PasskeyError, signalUnknownCredential } from '@meekojs/meeko/auth/client'

	const supported = signal(false)
	const message = signal('')

	async function signIn(conditional: boolean, abort?: AbortSignal) {
		try {
			const options = await api.passkeys.loginOptions.post()
			const response = await authenticateWithPasskey(options, { conditional, signal: abort })
			try {
				await api.passkeys.login.post({ body: response })
			} catch (error) {
				// La passkey ya no existe en el servidor: que el gestor deje de ofrecerla.
				if (isClientError(error, 'PASSKEY_NOT_FOUND')) await signalUnknownCredential({ rpId: options.rpId!, credentialId: response.id })
				throw error
			}
			await navigate('/dashboard')
		} catch (error) {
			if (error instanceof PasskeyError && (error.code === 'PASSKEY_ABORTED' || error.code === 'PASSKEY_CANCELLED')) return
			message.value = 'No se pudo iniciar sesión con esa passkey.'
		}
	}

	onMounted(() => {
		supported.value = isPasskeySupported()
		const controller = new AbortController()
		void isConditionalMediationAvailable().then((available) => (available ? signIn(true, controller.signal) : undefined))
		return () => controller.abort()
	})

	const withDialog = () => signIn(false)
</script>

<template>
	<form
		method="post"
		action="/api/auth/login"
	>
		<label for="email">Correo</label>
		<input
			id="email"
			name="email"
			type="email"
			autocomplete="username webauthn"
		/>
		<label for="password">Contraseña</label>
		<input
			id="password"
			name="password"
			type="password"
			autocomplete="current-password"
		/>
		<button type="submit">Entrar</button>
		<button
			if:when="supported.value"
			type="button"
			on:click="withDialog"
		>
			Iniciar sesión con passkey
		</button>
		<p
			if:when="message.value"
			role="alert"
		>
			{message.value}
		</p>
	</form>
</template>
```

- The conditional request's options are requested on mount: if the user takes longer than the challenges' `ttlMs` (5 minutes), the challenge expires and the server answers `WEBAUTHN_CHALLENGE_NOT_FOUND`. For pages that stay open a long time, increase `ttlMs` (up to 1 hour) or start the conditional request again after that error.
- `PASSKEY_CANCELLED` (`NotAllowedError`) deliberately groups «the user closed the dialog», «it timed out» and «there was no passkey»: browsers do not distinguish them so as not to reveal which credentials exist.
- The `onMounted` cleanup aborts the conditional request when leaving the page. If the user cancels the modal dialog, the conditional request is no longer pending: call `signIn(true, …)` again if you want to offer it again in the autofill.

### Adding a passkey from settings

```html
<!-- app/pages/settings/passkeys.meeko -->
<script lang="ts">
	import { isClientError } from '@meekojs/meeko/framework'
	import { isPasskeySupported, PasskeyError, registerPasskey } from '@meekojs/meeko/auth/client'

	const supported = signal(false)
	const message = signal('')

	// En el servidor no hay WebAuthn: decidirlo al montar evita un desajuste de hidratación.
	onMounted(() => {
		supported.value = isPasskeySupported()
	})

	async function addPasskey() {
		try {
			const options = await api.passkeys.registerOptions.post()
			await api.passkeys.register.post({ body: await registerPasskey(options) })
			message.value = 'Passkey añadida.'
		} catch (error) {
			if (isClientError(error, 'REAUTHENTICATION_REQUIRED')) return navigate('/settings/reauthenticate?next=/settings/passkeys')
			if (error instanceof PasskeyError && error.code === 'PASSKEY_ALREADY_REGISTERED') message.value = 'Este dispositivo ya tiene una passkey para su cuenta.'
			else if (error instanceof PasskeyError && error.code === 'PASSKEY_CANCELLED') message.value = ''
			else message.value = 'No se pudo añadir la passkey.'
		}
	}
</script>

<template>
	<button
		if:when="supported.value"
		type="button"
		on:click="addPasskey"
	>
		Añadir una passkey
	</button>
	<p role="status">{message.value}</p>
</template>
```

### Reauthentication

Adding or removing a passkey changes who can get into the account. With a stolen session (an unlocked computer, an XSS), an attacker would add their own passkey and keep access even if the user changes the password. Require a recent authentication:

```ts
// server/lib/reauth.ts
import type { RequestContext } from '@meekojs/meeko/server'

const maxAgeMs = 5 * 60_000

export function requireRecentAuthentication(context: RequestContext) {
	const data = context.session.current?.data
	if (!data) throw new ApiError('UNAUTHENTICATED', 401)
	if (Date.now() - data.authenticatedAt > maxAgeMs) throw new ApiError('REAUTHENTICATION_REQUIRED', 403)
	return data
}
```

Reauthentication is another sign-in restricted to the current account: options with `allowCredentials` of its passkeys and `userVerification: "required"`, `verifyAuthentication` with `requireUserVerification` (the default) and, at the end, `context.session.create({ ...data, authenticatedAt: Date.now() }, { subject: data.userId })`, which rotates the session ID (without `subject`, a `create()` over a session that had one revokes its family). Also check that the credential used belongs to `data.userId`. For an account without passkeys, ask for the password and check it with `verifyPassword`.

### Removing a passkey

```ts
// server/api/passkeys/[id].delete.ts
import { passkeyParams } from '../../../shared/schemas/passkeys'
import { pool } from '../../lib/db'
import { requireRecentAuthentication } from '../../lib/reauth'

export default defineApiRoute({
	auth: 'required',
	params: passkeyParams,
	status: 204,
	handler: async ({ params, context }) => {
		const { userId } = requireRecentAuthentication(context)
		// No deje la cuenta sin forma de entrar: una passkey es la última si no hay contraseña.
		const { rows } = await pool.query('SELECT count(*)::int AS passkeys, bool_or(u.password_hash IS NOT NULL) AS has_password FROM webauthn_credentials c JOIN users u ON u.id = c.user_id WHERE c.user_id = $1', [userId])
		if (rows[0].passkeys <= 1 && !rows[0].has_password) throw new ApiError('LAST_SIGN_IN_METHOD', 409)
		const deleted = await pool.query('DELETE FROM webauthn_credentials WHERE id = $1 AND user_id = $2', [params.id, userId])
		if (deleted.rowCount === 0) throw new ApiError('PASSKEY_NOT_FOUND', 404)
	},
})
```

The `user_id = $2` condition prevents deleting another account's passkey. Afterwards, in the browser, `signalAllAcceptedCredentials({ rpId, userId: userHandle, allAcceptedCredentialIds })` with the remaining ones asks the passkey manager to stop offering the deleted one; `signalCurrentUserDetails` updates the name it shows after an email change. The three Signal API functions return `false` if the browser does not have it, and never throw.

### Recovery

If the user loses all their passkeys (a single device without sync, a lost passkey-manager account), they need another way in that is no weaker than the passkey:

- **One-time recovery codes**, generated when the first passkey is registered and stored hashed: `generateRecoveryCodes()` and `verifyRecoveryCode()` (see [Recovery codes](framework-auth-accounts.md#recovery-codes)).
- **A one-time link** to the verified email, with a short expiration, that only allows registering a new passkey after reauthenticating another way, never just signing in: `OneTimeTokens` with its own `purpose` (see [One-time tokens](framework-auth-accounts.md#one-time-tokens)). Both recovery paths go with `LoginGuard` and `rateLimit`, because they are secrets that can be guessed.
- **Several passkeys:** encourage registering a second one (another device or a physical key) and show in settings how many there are and when each was used.

After a recovery, notify the user by email and revoke the other sessions with `context.session.revokeOthers()` or, if the recovery has no session, with `sessions.revokeSubject(userId)`.

## What Meeko checks

`verifyRegistration` (WebAuthn level 3 §7.1) and `verifyAuthentication` (§7.2):

| Check                                                                                                                                | Code if it fails                          |
| ------------------------------------------------------------------------------------------------------------------------------------ | ----------------------------------------- |
| Response shape, `id` equal to `rawId`, canonical base64url, ID of 1 to 1023 bytes, sizes                                             | `400 WEBAUTHN_INVALID_RESPONSE`           |
| `clientDataJSON`: strict UTF-8, JSON object with `type`, `challenge` and `origin`                                                    | `400 WEBAUTHN_INVALID_CLIENT_DATA`        |
| `type` is `webauthn.create` or `webauthn.get`                                                                                        | `400 WEBAUTHN_TYPE_MISMATCH`              |
| The challenge, in constant time                                                                                                      | `400 WEBAUTHN_CHALLENGE_MISMATCH`         |
| The exact origin is in `origins` or `relatedOrigins`                                                                                 | `400 WEBAUTHN_ORIGIN_MISMATCH`            |
| `crossOrigin: true` only with a `topOrigin` from `topOrigins`; `topOrigin` without `crossOrigin` is rejected                         | `400 WEBAUTHN_CROSS_ORIGIN`               |
| `rpIdHash` is the SHA-256 of the RP ID                                                                                               | `400 WEBAUTHN_RP_ID_MISMATCH`             |
| UP flag                                                                                                                              | `400 WEBAUTHN_USER_PRESENCE_REQUIRED`     |
| UV flag, unless `requireUserVerification: false`                                                                                     | `400 WEBAUTHN_USER_VERIFICATION_REQUIRED` |
| `authenticatorData`: BS without BE, AT absent at registration or present at sign-in, extensions that are not a CBOR map, extra bytes | `400 WEBAUTHN_INVALID_AUTHENTICATOR_DATA` |
| `attestationObject`: canonical CBOR with `fmt`, `attStmt` and `authData`; `none` with an empty statement                             | `400 WEBAUTHN_INVALID_ATTESTATION`        |
| Algorithm ES256, EdDSA or RS256 (and among the allowed ones)                                                                         | `400 WEBAUTHN_UNSUPPORTED_ALGORITHM`      |
| COSE key: P-256 on the curve, 32-byte Ed25519, RSA of 2048 to 8192 bits                                                              | `400 WEBAUTHN_INVALID_PUBLIC_KEY`         |
| Credential ID equal in the response, in `authenticatorData` and in the stored row                                                    | `401 WEBAUTHN_CREDENTIAL_MISMATCH`        |
| Signature over `authenticatorData ‖ SHA-256(clientDataJSON)`; strict DER in ES256                                                    | `401 WEBAUTHN_INVALID_SIGNATURE`          |
| Increasing signature counter, unless both are `0`                                                                                    | `401 WEBAUTHN_COUNTER_REGRESSION`         |
| The owner's `userHandle` (and present with `requireUserHandle`)                                                                      | `401 WEBAUTHN_USER_HANDLE_MISMATCH`       |
| BE the same as at registration                                                                                                       | `401 WEBAUTHN_BACKUP_ELIGIBILITY_CHANGED` |

The CBOR decoder is Meeko's own, strict and bounded: definite lengths, headers in their shortest form, no tags or floating-point numbers, no repeated keys, at most 8 levels and 256 elements per container. Error messages are internal (they are not sent to the client) and never include keys, signatures, challenges or credential IDs.

In the browser, `registerPasskey` and `authenticateWithPasskey` use `parseCreationOptionsFromJSON`, `parseRequestOptionsFromJSON` and `toJSON()` when they exist, with their own base64url conversion in browsers without them or when an extension returns a broken `toJSON()`, and convert `DOMException`s into `PasskeyError` with a stable code:

| Code                         | Cause                                                                                              |
| ---------------------------- | -------------------------------------------------------------------------------------------------- |
| `PASSKEY_UNSUPPORTED`        | No WebAuthn, outside a secure context or without conditional UI when it is requested.              |
| `PASSKEY_CANCELLED`          | `NotAllowedError`: cancelled, timed out or no valid passkey.                                       |
| `PASSKEY_ALREADY_REGISTERED` | `InvalidStateError` when registering: the authenticator already has one from `excludeCredentials`. |
| `PASSKEY_ABORTED`            | `AbortError`, the caller's signal or a new ceremony replacing the pending one.                     |
| `PASSKEY_SECURITY`           | `SecurityError`: the RP ID does not match the origin. It is a configuration error.                 |
| `PASSKEY_NOT_SUPPORTED`      | `NotSupportedError`: no algorithm or authenticator type available.                                 |
| `PASSKEY_CONSTRAINT`         | `ConstraintError`: the authenticator does not support verification or the discoverable credential. |
| `PASSKEY_INVALID_OPTIONS`    | The options are not valid WebAuthn JSON.                                                           |
| `PASSKEY_UNKNOWN`            | Any other failure; the original stays in `cause`.                                                  |

## Threat model

- **Phishing.** _Phishing_ resistance depends on two checks: the exact origin in `clientDataJSON` against the list and the `rpIdHash` against the RP ID. The browser writes the real origin and the authenticator only signs for its RP ID, so a site on another domain does not obtain a valid signature here. Do not loosen the origin list (neither with wildcards nor with unnecessary `relatedOrigins`) and do not use `topOrigins` unless you embed the sign-in on purpose.
- **Challenge replay.** Each challenge is random (32 bytes), expires after 5 minutes and is consumed with an atomic operation before verifying: a captured response is useless a second time, on any instance. Use a shared store with several instances; `MemoryWebAuthnChallengeStore` only protects its own.
- **Cloned authenticators.** A credential copied from an authenticator with a counter produces valid signatures with repeated counters. `WEBAUTHN_COUNTER_REGRESSION` (and `WEBAUTHN_BACKUP_ELIGIBILITY_CHANGED`) are thrown only after a valid signature: flag the credential, notify the user and require review. Synced passkeys usually send `0` and do not offer this signal.
- **Account takeover by adding a passkey.** With a stolen session, adding a passkey gives persistent access. Require a recent authentication to add or remove passkeys, notify by email of each addition and show passkeys with their last-used date in settings.
- **Account enumeration.** With `allowCredentials` after asking for the user, the response reveals whether the account exists and which passkeys it has. Use discoverable credentials (no `allowCredentials`) for sign-in and reserve `allowCredentials` for the reauthentication of a session that is already started. Answer the same to a nonexistent user and to one without passkeys.
- **Loss of all passkeys.** Without another way, the user loses the account; with a weak way (an SMS, security questions), the attacker uses it instead of attacking the passkey. See [Recovery](#recovery).
- **Login CSRF and session.** `session.create()` changes the session ID and the verification route checks Origin and Fetch Metadata like any mutation. The challenge cookie is `SameSite=Strict` and host-only.
- **Database contents.** Public keys are not secret, but whoever can write to `webauthn_credentials` can add their own key to another account: protect that table like the passwords one.

## Checklist

- [ ] Stable, lowercase RP ID and exact HTTPS origins; no wildcards or unnecessary `relatedOrigins` or `topOrigins`.
- [ ] `defineWebAuthnRelyingParty` in a shared module, so that a configuration error stops startup.
- [ ] Shared challenge store (Redis or SQL) with several instances; `consume` before looking up the credential.
- [ ] Random _user handle_ per user (`createWebAuthnUserHandle`), never the email or the internal ID.
- [ ] Credentials table with the ID as the primary key and `ON CONFLICT DO NOTHING` when inserting.
- [ ] `requireUserVerification` not disabled, and `requireUserHandle: true` with discoverable credentials.
- [ ] Counter and BS saved after each sign-in, before creating the session; credentials flagged on `WEBAUTHN_COUNTER_REGRESSION`.
- [ ] `rateLimit` on the four routes.
- [ ] Recent reauthentication to add and remove passkeys, and an email notice of each change.
- [ ] Never delete the last way in; a recovery path as strong as the passkey.
- [ ] `autocomplete="username webauthn"` on the username field and the conditional request aborted when leaving the page.
- [ ] `PasskeyError` errors shown with your own messages; `PASSKEY_ABORTED` ignored on the conditional request.
