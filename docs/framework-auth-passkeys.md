# Passkeys (WebAuthn)

Esta guía desarrolla [Autenticación y sesiones](framework-auth.md).

Desde `1.15`, Meeko implementa la parte del servidor de WebAuthn nivel 3 en `@meekojs/meeko/auth` y la del navegador en `@meekojs/meeko/auth/client`. Una passkey es una credencial de clave pública ligada al dominio de la aplicación: el usuario la crea con la huella, la cara o el PIN del dispositivo, la sincroniza su gestor de passkeys (iCloud, Google, 1Password, Bitwarden…) y la usa para iniciar sesión sin contraseña. El servidor sólo guarda la clave pública.

Meeko se ocupa de las piezas delicadas: opciones con retos aleatorios, retos de un solo uso, comprobación de origen y RP ID, CBOR estricto y acotado, claves COSE, firmas con Web Crypto, contador de firmas y errores con códigos estables. La aplicación guarda las credenciales y decide qué usuario inicia sesión.

- **Portátil.** `@meekojs/meeko/auth` usa sólo Web APIs y Web Crypto (como `@meekojs/meeko/server`): funciona en Node, Bun, Deno y Cloudflare Workers. No añade dependencias.
- **Navegador.** `@meekojs/meeko/auth/client` sólo se usa en el navegador y nunca importa código de servidor.

## Conceptos

- **RP ID.** El dominio al que quedan ligadas las passkeys, como `example.com`. El navegador sólo usa una passkey en ese dominio o sus subdominios, y firma el origen real de la página: una web de _phishing_ en otro dominio no puede pedir ni reutilizar una firma. No lo cambie después de registrar passkeys.
- **Orígenes.** La lista exacta de orígenes (`https://example.com`, `https://admin.example.com`) donde se completan las ceremonias. Cada uno debe estar en el RP ID o en un subdominio suyo.
- **_User handle_.** Un identificador opaco y aleatorio por usuario (`createWebAuthnUserHandle()`, 32 bytes) que el autenticador guarda y devuelve al iniciar sesión. Nunca el correo, el nombre ni el ID de la base de datos: el autenticador lo conserva y puede mostrarlo.
- **Credencial descubrible.** Una passkey que el autenticador puede ofrecer sin que el servidor diga su ID. Permite iniciar sesión sin escribir el usuario. Meeko la pide por defecto (`residentKey: "required"`).
- **Verificación del usuario (UV).** El PIN o la biometría. La passkey es el único factor, así que `verifyRegistration` y `verifyAuthentication` exigen el flag UV por defecto.
- **Atestación `none`.** Meeko pide `attestation: "none"` y trata cualquier declaración como `none`: no la verifica. Una aplicación de passkeys no necesita saber el modelo del autenticador; verificarlo exige mantener raíces de confianza (FIDO MDS) que las passkeys sincronizadas no ofrecen, y reduce la privacidad del usuario. El AAGUID que se devuelve es informativo, nunca una prueba.

## 1. Configuración compartida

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

`defineWebAuthnRelyingParty` valida la configuración al importar el módulo y detiene el arranque ante un error: un RP ID que no es un dominio en minúsculas (o `localhost`), una IP, un TLD suelto, un origen con ruta o barra final, un origen `http:` que no es `localhost` o un origen fuera del RP ID lanzan `TypeError`. Los orígenes de apps Android (`android:apk-key-hash:…`) se aceptan tal cual. `relatedOrigins` admite otros dominios registrables (_related origin requests_), que el navegador sólo permite si `https://<RP ID>/.well-known/webauthn` los lista; `topOrigins`, las páginas que pueden incrustar la ceremonia en un `iframe`.

En desarrollo, el RP ID es `localhost` y el origen el del servidor de desarrollo. Con un dominio `.localhost` en HTTPS (como `https://app.localhost`), use `app.localhost` como RP ID y ese origen. La cookie de los retos es `Secure`: Chrome y Firefox la aceptan en `http://localhost`; Safari necesita HTTPS.

### Retos de un solo uso

`WebAuthnChallenges` guarda el reto de cada ceremonia y lo consume una vez:

- `save(context, ceremony, challenge, { userHandle? })` guarda en el almacén, con la clave SHA-256 del reto, su ceremonia (`registration` o `authentication`), su caducidad (5 minutos por defecto, `ttlMs`) y el resumen de una cookie aleatoria `__Host-meeko.webauthn` (`HttpOnly`, `Secure`, `SameSite=Strict`, `Path=/`, sin `Domain`) que liga el reto a ese navegador. La cookie no contiene el reto y se reutiliza: varias pestañas y la interfaz condicional conviven.
- `consume(context, ceremony, response)` lee el reto del `clientDataJSON`, lo saca del almacén con una operación atómica (`take`) y comprueba ceremonia, caducidad y cookie. Lo saca **antes** de verificar nada: un reto se gasta aunque la verificación falle, y una segunda petición con la misma respuesta, en cualquier instancia, recibe `400 WEBAUTHN_CHALLENGE_NOT_FOUND`.

**Por qué no basta una cookie.** Un reto guardado sólo en una cookie, aunque vaya firmado, se puede reenviar con la misma respuesta mientras no caduque: el servidor no recuerda que ya se usó, y quien capture la petición (un registro, un proxy) puede repetirla desde otro navegador poniendo esa cookie. El almacén con `take` atómico hace imposible la reutilización. La sesión de Meeko tampoco sirve: el inicio de sesión ocurre sin sesión, y sus datos no se modifican sin crear otra.

Almacenes:

- `MemoryWebAuthnChallengeStore`: memoria del proceso, para desarrollo o una sola instancia. Guarda como mucho 10 000 retos (`maxEntries`) y olvida los más antiguos.
- `RedisWebAuthnChallengeStore(client, { prefix })`: el mismo cliente que `RedisSessionStore`; `SET … PX` y un script Lua `GET`+`DEL`. Claves `<prefix>webauthn:<resumen>`.
- Uno propio con `set(key, value, ttlMs)` y `take(key)`; en SQL:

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

## 2. Almacenamiento

Una tabla de credenciales con el ID de la credencial como clave primaria, y un _user handle_ por usuario:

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

- El ID es único en todo el sistema: `PRIMARY KEY` hace que una credencial no pueda registrarse dos veces ni en dos cuentas.
- `public_key` y `sign_count` deciden quién inicia sesión: no son secretos, pero sólo la aplicación debe poder escribirlos.
- Los ejemplos usan un módulo `server/lib/db.ts` que exporta `pool` (`node-postgres`).

La sesión lleva el usuario y el momento de la última autenticación, para exigir una reciente antes de cambiar las passkeys:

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

## 3. Las rutas

Cuatro rutas de API: opciones y verificación del registro, y opciones y verificación del inicio de sesión. Las opciones van por `POST`: escriben la cookie y no deben guardarse en caché. `defineApiRoute` y `ApiError` se autoimportan en `server/`.

### Registro: opciones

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

`createRegistrationOptions` devuelve el JSON de WebAuthn que acepta `PublicKeyCredential.parseCreationOptionsFromJSON`: un reto de 32 bytes, ES256, EdDSA y RS256, `residentKey: "required"`, `userVerification: "preferred"`, `attestation: "none"`, `timeout` de 5 minutos y la extensión `credProps`. `excludeCredentials` evita registrar dos passkeys en el mismo autenticador: el navegador responde `InvalidStateError`, que el cliente convierte en `PASSKEY_ALREADY_REGISTERED`. El _user handle_ se guarda con el reto para comprobar en la verificación que la sesión sigue siendo del mismo usuario.

### Registro: verificación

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

`webAuthnRegistrationResponse` es un Standard Schema que sólo comprueba la forma del cuerpo (campos base64url y tamaños): responde `400` pronto y tipa `body` y el cliente `api`. `verifyRegistration` comprueba todo lo demás (véase [Qué comprueba Meeko](#qué-comprueba-meeko)) y devuelve la fila. Si algo falla, lanza un `WebAuthnError` (un `ApiError`) que llega al navegador como `400` con su código.

### Inicio de sesión: opciones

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

Sin `allowCredentials`: el autenticador ofrece las passkeys descubribles del RP ID, sin que el servidor sepa todavía quién es el usuario. Es lo que permite la interfaz condicional y evita revelar qué cuentas existen.

### Inicio de sesión: verificación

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

- **Contador.** Si el contador guardado o el recibido no son `0`, el recibido debe ser mayor; si no, `401 WEBAUTHN_COUNTER_REGRESSION`, siempre después de comprobar la firma. Muchas passkeys sincronizadas envían siempre `0`, y eso se acepta. Guarde el contador nuevo antes de crear la sesión.
- **_User handle_.** `requireUserHandle: true` porque las opciones no tenían `allowCredentials`: toda credencial descubrible lo envía, y debe ser el del dueño de la fila.
- **Sesión.** `session.create()` cambia el ID de la sesión y comprueba Origin, como en un inicio de sesión con contraseña. `{ subject }` asocia la sesión al usuario, para listarla en «Dispositivos conectados» y cerrarla con `revokeAll()`, `revokeOthers()` o `SessionManager.revokeSubject` (véase [Sesiones de un usuario](framework-auth.md#sesiones-de-un-usuario)). `rateLimit` frena la fuerza bruta, aunque una firma no se puede adivinar; no hace falta una `LoginGuard`, que protege secretos que se pueden adivinar, como una contraseña o un código (véase [Guarda de inicio de sesión](framework-auth-accounts.md#guarda-de-inicio-de-sesión)).

## 4. Las páginas

### Inicio de sesión con interfaz condicional

La interfaz condicional muestra las passkeys en el autocompletado del campo de usuario, sin abrir un diálogo. El campo necesita `autocomplete="username webauthn"`, y la petición empieza al montar la página y queda pendiente hasta que el usuario elige una passkey. El botón «Iniciar sesión con passkey» abre el diálogo modal: `authenticateWithPasskey` aborta antes la petición condicional pendiente, que rechaza con `PASSKEY_ABORTED`.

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

- Las opciones de la petición condicional se piden al montar: si el usuario tarda más que el `ttlMs` de los retos (5 minutos), el reto caduca y el servidor responde `WEBAUTHN_CHALLENGE_NOT_FOUND`. Para páginas que quedan abiertas mucho tiempo, aumente `ttlMs` (hasta 1 hora) o vuelva a empezar la petición condicional tras ese error.
- `PASSKEY_CANCELLED` (`NotAllowedError`) agrupa a propósito «el usuario cerró el diálogo», «se agotó el tiempo» y «no había ninguna passkey»: los navegadores no los distinguen para no revelar qué credenciales existen.
- La limpieza de `onMounted` aborta la petición condicional al salir de la página. Si el usuario cancela el diálogo modal, la petición condicional ya no está pendiente: vuelva a llamar a `signIn(true, …)` si quiere ofrecerla de nuevo en el autocompletado.

### Añadir una passkey desde los ajustes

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

### Reautenticación

Añadir o quitar una passkey cambia quién puede entrar en la cuenta. Con una sesión robada (un equipo desbloqueado, un XSS), un atacante añadiría su propia passkey y conservaría el acceso aunque el usuario cambie la contraseña. Exija una autenticación reciente:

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

La reautenticación es otro inicio de sesión restringido a la cuenta actual: opciones con `allowCredentials` de sus passkeys y `userVerification: "required"`, `verifyAuthentication` con `requireUserVerification` (el valor por defecto) y, al terminar, `context.session.create({ ...data, authenticatedAt: Date.now() }, { subject: data.userId })`, que rota el ID de la sesión (sin `subject`, un `create()` sobre una sesión que lo tenía revoca su familia). Compruebe además que la credencial usada es de `data.userId`. Para una cuenta sin passkeys, pida la contraseña y compruébela con `verifyPassword`.

### Quitar una passkey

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

La condición `user_id = $2` impide borrar la passkey de otra cuenta. Después, en el navegador, `signalAllAcceptedCredentials({ rpId, userId: userHandle, allAcceptedCredentialIds })` con las que quedan pide al gestor de passkeys que deje de ofrecer la borrada; `signalCurrentUserDetails` actualiza el nombre que muestra tras un cambio de correo. Las tres funciones de la Signal API devuelven `false` si el navegador no la tiene, y nunca lanzan.

### Recuperación

Si el usuario pierde todas sus passkeys (un único dispositivo sin sincronización, una cuenta del gestor de passkeys perdida), necesita otra forma de entrar que no sea más débil que la passkey:

- **Códigos de recuperación** de un solo uso, generados al registrar la primera passkey y guardados con hash: `generateRecoveryCodes()` y `verifyRecoveryCode()` (véase [Códigos de recuperación](framework-auth-accounts.md#códigos-de-recuperación)).
- **Un enlace de un solo uso** al correo verificado, con caducidad corta, que sólo permite registrar una passkey nueva tras reautenticar por otra vía, nunca entrar sin más: `OneTimeTokens` con su propio `purpose` (véase [Tokens de un solo uso](framework-auth-accounts.md#tokens-de-un-solo-uso)). Los dos caminos de recuperación van con `LoginGuard` y `rateLimit`, porque son secretos que se pueden adivinar.
- **Varias passkeys:** anime a registrar una segunda (otro dispositivo o una llave física) y muestre en los ajustes cuántas hay y cuándo se usó cada una.

Tras una recuperación, avise al usuario por correo y revoque las demás sesiones con `context.session.revokeOthers()` o, si la recuperación no tiene sesión, con `sessions.revokeSubject(userId)`.

## Qué comprueba Meeko

`verifyRegistration` (WebAuthn nivel 3 §7.1) y `verifyAuthentication` (§7.2):

| Comprobación                                                                                                                              | Código si falla                           |
| ----------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------- |
| Forma de la respuesta, `id` igual a `rawId`, base64url canónico, ID de 1 a 1023 bytes, tamaños                                            | `400 WEBAUTHN_INVALID_RESPONSE`           |
| `clientDataJSON`: UTF-8 estricto, objeto JSON con `type`, `challenge` y `origin`                                                          | `400 WEBAUTHN_INVALID_CLIENT_DATA`        |
| `type` es `webauthn.create` o `webauthn.get`                                                                                              | `400 WEBAUTHN_TYPE_MISMATCH`              |
| El reto, en tiempo constante                                                                                                              | `400 WEBAUTHN_CHALLENGE_MISMATCH`         |
| El origen exacto está en `origins` o `relatedOrigins`                                                                                     | `400 WEBAUTHN_ORIGIN_MISMATCH`            |
| `crossOrigin: true` sólo con un `topOrigin` de `topOrigins`; `topOrigin` sin `crossOrigin`, rechazado                                     | `400 WEBAUTHN_CROSS_ORIGIN`               |
| `rpIdHash` es el SHA-256 del RP ID                                                                                                        | `400 WEBAUTHN_RP_ID_MISMATCH`             |
| Flag UP                                                                                                                                   | `400 WEBAUTHN_USER_PRESENCE_REQUIRED`     |
| Flag UV, salvo `requireUserVerification: false`                                                                                           | `400 WEBAUTHN_USER_VERIFICATION_REQUIRED` |
| `authenticatorData`: BS sin BE, AT ausente en el registro o presente al iniciar sesión, extensiones que no son un mapa CBOR, bytes de más | `400 WEBAUTHN_INVALID_AUTHENTICATOR_DATA` |
| `attestationObject`: CBOR canónico con `fmt`, `attStmt` y `authData`; `none` con declaración vacía                                        | `400 WEBAUTHN_INVALID_ATTESTATION`        |
| Algoritmo ES256, EdDSA o RS256 (y entre los permitidos)                                                                                   | `400 WEBAUTHN_UNSUPPORTED_ALGORITHM`      |
| Clave COSE: P-256 en la curva, Ed25519 de 32 bytes, RSA de 2048 a 8192 bits                                                               | `400 WEBAUTHN_INVALID_PUBLIC_KEY`         |
| ID de la credencial igual en la respuesta, en `authenticatorData` y en la fila guardada                                                   | `401 WEBAUTHN_CREDENTIAL_MISMATCH`        |
| Firma sobre `authenticatorData ‖ SHA-256(clientDataJSON)`; DER estricto en ES256                                                          | `401 WEBAUTHN_INVALID_SIGNATURE`          |
| Contador de firmas creciente, salvo ambos a `0`                                                                                           | `401 WEBAUTHN_COUNTER_REGRESSION`         |
| `userHandle` del dueño (y presente con `requireUserHandle`)                                                                               | `401 WEBAUTHN_USER_HANDLE_MISMATCH`       |
| BE igual que en el registro                                                                                                               | `401 WEBAUTHN_BACKUP_ELIGIBILITY_CHANGED` |

El decodificador CBOR es propio, estricto y acotado: longitudes definidas, cabeceras en su forma más corta, sin etiquetas ni números de coma flotante, sin claves repetidas, como mucho 8 niveles y 256 elementos por contenedor. Los mensajes de los errores son internos (no se envían al cliente) y nunca incluyen claves, firmas, retos ni IDs de credencial.

En el navegador, `registerPasskey` y `authenticateWithPasskey` usan `parseCreationOptionsFromJSON`, `parseRequestOptionsFromJSON` y `toJSON()` cuando existen, con una conversión base64url propia en los navegadores sin ellos o cuando una extensión devuelve un `toJSON()` roto, y convierten los `DOMException` en `PasskeyError` con un código estable:

| Código                       | Causa                                                                                     |
| ---------------------------- | ----------------------------------------------------------------------------------------- |
| `PASSKEY_UNSUPPORTED`        | Sin WebAuthn, fuera de un contexto seguro o sin interfaz condicional cuando se pide.      |
| `PASSKEY_CANCELLED`          | `NotAllowedError`: cancelado, tiempo agotado o ninguna passkey válida.                    |
| `PASSKEY_ALREADY_REGISTERED` | `InvalidStateError` al registrar: el autenticador ya tiene una de `excludeCredentials`.   |
| `PASSKEY_ABORTED`            | `AbortError`, la señal del llamante o una ceremonia nueva que sustituye a la pendiente.   |
| `PASSKEY_SECURITY`           | `SecurityError`: el RP ID no corresponde al origen. Es un error de configuración.         |
| `PASSKEY_NOT_SUPPORTED`      | `NotSupportedError`: ningún algoritmo o tipo de autenticador disponible.                  |
| `PASSKEY_CONSTRAINT`         | `ConstraintError`: el autenticador no admite la verificación o la credencial descubrible. |
| `PASSKEY_INVALID_OPTIONS`    | Las opciones no son JSON de WebAuthn válido.                                              |
| `PASSKEY_UNKNOWN`            | Cualquier otro fallo; el original queda en `cause`.                                       |

## Modelo de amenazas

- **Phishing.** La resistencia al _phishing_ depende de dos comprobaciones: el origen exacto de `clientDataJSON` contra la lista y el `rpIdHash` contra el RP ID. El navegador escribe el origen real y el autenticador sólo firma para su RP ID, así que una web en otro dominio no consigue una firma válida aquí. No relaje la lista de orígenes (ni con comodines ni con `relatedOrigins` innecesarios) y no use `topOrigins` salvo que incruste el inicio de sesión a propósito.
- **Repetición del reto.** Cada reto es aleatorio (32 bytes), caduca a los 5 minutos y se consume con una operación atómica antes de verificar: una respuesta capturada no sirve una segunda vez, en ninguna instancia. Use un almacén compartido con varias instancias; `MemoryWebAuthnChallengeStore` sólo protege la suya.
- **Autenticadores clonados.** Una credencial copiada de un autenticador con contador produce firmas válidas con contadores repetidos. `WEBAUTHN_COUNTER_REGRESSION` (y `WEBAUTHN_BACKUP_ELIGIBILITY_CHANGED`) se lanzan sólo tras una firma válida: marque la credencial, avise al usuario y exija revisarla. Las passkeys sincronizadas suelen enviar `0` y no ofrecen esta señal.
- **Toma de la cuenta añadiendo una passkey.** Con una sesión robada, añadir una passkey da acceso persistente. Exija una autenticación reciente para añadir o quitar passkeys, avise por correo de cada alta y muestre en los ajustes las passkeys con su fecha de uso.
- **Enumeración de cuentas.** Con `allowCredentials` tras pedir el usuario, la respuesta revela si la cuenta existe y qué passkeys tiene. Use credenciales descubribles (sin `allowCredentials`) para el inicio de sesión y reserve `allowCredentials` para la reautenticación de una sesión ya iniciada. Responda igual a un usuario inexistente y a uno sin passkeys.
- **Pérdida de todas las passkeys.** Sin otra vía, el usuario pierde la cuenta; con una vía débil (un SMS, preguntas), el atacante la usa en lugar de atacar la passkey. Véase [Recuperación](#recuperación).
- **Login CSRF y sesión.** `session.create()` cambia el ID de la sesión y la ruta de verificación comprueba Origin y Fetch Metadata como cualquier mutación. La cookie de los retos es `SameSite=Strict` y host-only.
- **Contenido de la base de datos.** Las claves públicas no son secretas, pero quien pueda escribir en `webauthn_credentials` puede añadir su propia clave a otra cuenta: proteja esa tabla como la de contraseñas.

## Lista de comprobación

- [ ] RP ID estable, en minúsculas, y orígenes exactos en HTTPS; ni comodines ni `relatedOrigins` o `topOrigins` innecesarios.
- [ ] `defineWebAuthnRelyingParty` en un módulo compartido, para que un error de configuración detenga el arranque.
- [ ] Almacén de retos compartido (Redis o SQL) con varias instancias; `consume` antes de buscar la credencial.
- [ ] _User handle_ aleatorio por usuario (`createWebAuthnUserHandle`), nunca el correo ni el ID interno.
- [ ] Tabla de credenciales con el ID como clave primaria y `ON CONFLICT DO NOTHING` al insertar.
- [ ] `requireUserVerification` sin desactivar, y `requireUserHandle: true` con credenciales descubribles.
- [ ] Contador y BS guardados tras cada inicio de sesión, antes de crear la sesión; credenciales marcadas ante `WEBAUTHN_COUNTER_REGRESSION`.
- [ ] `rateLimit` en las cuatro rutas.
- [ ] Reautenticación reciente para añadir y quitar passkeys, y aviso por correo de cada cambio.
- [ ] Sin borrar la última forma de entrar; vía de recuperación tan fuerte como la passkey.
- [ ] `autocomplete="username webauthn"` en el campo de usuario y petición condicional abortada al salir de la página.
- [ ] Errores de `PasskeyError` mostrados con mensajes propios; `PASSKEY_ABORTED` ignorado en la petición condicional.
