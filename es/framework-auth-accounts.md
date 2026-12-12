# Cuentas: tokens de un solo uso, TOTP, códigos de recuperación y guarda de inicio de sesión

Esta guía amplía [Autenticación y sesiones](framework-auth.md). Desde `1.15`, `@meekojs/meeko/auth` reúne las piezas que una aplicación con cuentas de usuario necesita además de la sesión y la contraseña:

| Pieza                                                                                          | Para qué                                                                                  |
| ---------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------- |
| [`OneTimeTokens`](#tokens-de-un-solo-uso)                                                      | Restablecer la contraseña, enlaces mágicos, verificación de correo e invitaciones.        |
| [`generateTotpSecret`, `totpUri`, `verifyTotp`](#totp)                                         | Segundo factor con una aplicación de autenticación (RFC 6238).                            |
| [`generateRecoveryCodes`, `verifyRecoveryCode`](#códigos-de-recuperación)                      | El segundo factor de quien perdió el teléfono.                                            |
| [`LoginGuard`](#guarda-de-inicio-de-sesión)                                                    | Límite de intentos por cuenta y cliente, y fallos que tardan lo mismo falle lo que falle. |
| [`MemoryOneTimeTokenStore`, `RedisOneTimeTokenStore`, `SqlOneTimeTokenStore`](#almacenamiento) | Dónde viven los tokens.                                                                   |

Como `@meekojs/meeko/server`, la subruta es portable: sólo usa Web APIs y Web Crypto, así que funciona en Node, Bun, Deno y Cloudflare Workers. No guarda cuentas ni envía correos: la aplicación tiene su tabla de usuarios y su proveedor de correo, y Meeko se ocupa de la parte delicada (aleatoriedad, resúmenes, atomicidad, comparaciones en tiempo constante, límites y tiempos).

## Preparación

Los ejemplos de esta guía comparten un `server/runtime.ts`, un tipo de sesión y unos schemas. La sesión distingue la sesión **parcial** de un inicio de sesión que espera el segundo factor (`stage: "mfa"`) de la **completa** (`stage: "full"`):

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

Los enlaces de los correos se construyen con el origen público configurado, nunca con la cabecera `Host` ni con `X-Forwarded-Host`: quien envía una petición con otro `Host` recibiría en el correo de la víctima un enlace a su propio dominio, con el token dentro (_password reset poisoning_):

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

Defina `MEEKO_PUBLIC_ORIGIN` también en el `.env` de desarrollo. `findUserByEmail`, `findUser`, `setPassword`, `sendMail` y las demás funciones de `server/utils` de los ejemplos son de la aplicación.

## Tokens de un solo uso

`OneTimeTokens` emite tokens aleatorios ligados a un **propósito** (`password-reset`, `magic-link`, `email-verification`, `invitation`…) y a un **sujeto** (normalmente el ID del usuario), con datos JSON opcionales y caducidad:

```ts
const { token, expiresAt } = await tokens.issue({ purpose: 'password-reset', subject: user.id, ttlMs: 30 * 60 * 1000 })
const grant = await tokens.consume(token, { purpose: 'password-reset' }) // { subject, data, expiresAt } o undefined
```

| Método                                       | Qué hace                                                                                                                                                           |
| -------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `issue({ purpose, subject, data?, ttlMs? })` | Emite un token y guarda su resumen. Devuelve `{ token, expiresAt }`; el token no vuelve a estar disponible.                                                        |
| `consume(token, { purpose, subject? })`      | Si el token vale para ese propósito (y ese sujeto, si se indica), lo borra en una operación atómica y devuelve `{ subject, data, expiresAt }`. Si no, `undefined`. |
| `peek(token, { purpose, subject? })`         | Lo mismo sin gastarlo: sirve para que la página del enlace avise ya de que caducó. No autoriza nada.                                                               |
| `revokeSubject(subject, purpose?)`           | Borra los tokens pendientes del sujeto (sólo los de ese propósito si se indica) y devuelve cuántos.                                                                |

- **Formato.** Cada token son 32 bytes del generador criptográfico (256 bits) en base64url sin relleno: 43 caracteres que caben en una URL sin codificar. Un texto con otra forma devuelve `undefined` sin consultar el store.
- **Sólo el resumen.** El store guarda el SHA-256 del token, nunca el token: quien lea la tabla o un volcado de Redis no puede canjear nada. Con 256 bits aleatorios, invertir el resumen es inviable, así que no hace falta un resumen lento ni una sal.
- **Un solo uso.** `consume` es una única operación atómica en los tres stores: un script Lua en Redis, un `DELETE … RETURNING` en SQL y una operación sin esperas en memoria. De dos canjes simultáneos, en la misma instancia o en otras, sólo uno gana.
- **Sin oráculo.** Un token desconocido, caducado, ya usado, de otro propósito o de otro sujeto devuelve lo mismo, `undefined`. El de otro propósito o sujeto no se gasta: no sirve para quemar el token de otro flujo.
- **Límites.** El propósito tiene de 1 a 64 caracteres entre letras ASCII, dígitos y `.`, `_`, `:` y `-`, y empieza por una letra o un dígito (`"-reset"` o `".x"` lanzan `TypeError`); el sujeto, de 1 a 256 caracteres; `data`, un objeto JSON simple de como mucho 4096 bytes (un `Date`, `undefined`, `NaN` o un objeto con prototipo propio son `TypeError`); `ttlMs`, un entero positivo de como mucho 30 días (1 hora por defecto). Cada sujeto tiene como mucho `maxPendingPerSubject` tokens pendientes por propósito (10 por defecto, hasta 100): al emitir otro, el más antiguo deja de valer, así que pedir enlaces sin parar no llena el store.
- **Fail closed.** Un fallo del store rechaza la promesa (la ruta responde `500`); nunca se concede nada sin comprobarlo. Un registro alterado (datos que ya no son JSON, campos de otro tipo) también rechaza, con `Corrupt one-time token record`. Ningún mensaje incluye el token, el resumen ni el sujeto.
- **Producción.** `new OneTimeTokens({ store, production: true })` exige `store.persistent === true` y lanza `Persistent one-time token storage is required in production` con `MemoryOneTimeTokenStore`.

### Modelo de amenazas

| Amenaza                                                          | Defensa                                                                                                                                                          |
| ---------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Adivinar un token                                                | 256 bits aleatorios: inviable, aun sin límite de intentos. El `rateLimit` de la ruta frena además el ruido.                                                      |
| Filtración de la base de datos o de Redis                        | Sólo se guarda el SHA-256 del token.                                                                                                                             |
| Reutilizar un enlace (historial, un reenvío, un proxy)           | `consume` lo borra en la misma operación; el segundo canje devuelve `undefined`.                                                                                 |
| Dos pestañas o dos instancias que canjean a la vez               | Operación atómica: sólo una gana.                                                                                                                                |
| Escáneres de correo que abren los enlaces                        | El `GET` sólo muestra la página; el token se canjea en el `POST` (véase [Por qué no se canjea en el GET](#por-qué-no-se-canjea-en-el-get)).                      |
| Enlaces antiguos tras cambiar la contraseña o pedir otro enlace  | `revokeSubject`.                                                                                                                                                 |
| Enumerar cuentas con «pedir enlace»                              | La ruta responde igual y en el mismo tiempo exista o no la cuenta: el trabajo va en `waitUntil` (véase el flujo).                                                |
| El token en la URL se filtra por `Referer`                       | La página del enlace responde con `Referrer-Policy: same-origin` y no carga recursos de terceros.                                                                |
| Enlaces con el dominio del atacante (_password reset poisoning_) | Los enlaces se construyen con `MEEKO_PUBLIC_ORIGIN`, nunca con `Host`.                                                                                           |
| _Login CSRF_ con un enlace mágico                                | El canje es un `POST` con la comprobación de `Origin` de toda mutación (véase [Origin en mutaciones anónimas](framework-auth.md#origin-en-mutaciones-anónimas)). |

### Restablecer la contraseña

Son cuatro pasos: el usuario pide el enlace, recibe un correo, abre la página del enlace (`GET`) y envía la contraseña nueva (`POST`), que es lo que canjea el token.

**1. Pedir el enlace.** La respuesta es la misma exista o no la cuenta, y llega antes de buscarla: la búsqueda, el token y el correo van en `waitUntil`, así que el tiempo de respuesta tampoco delata la cuenta. Un fallo ahí llega a `onError`.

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

**2. El correo** lleva `https://example.com/reset-password?token=…`. No escriba el token en los registros de la aplicación ni en los del proveedor de correo.

**3. La página del enlace** (`GET`) no canjea nada: comprueba el token con `peek`, sólo para decir ya si el enlace caducó, y muestra el formulario con el token en un campo oculto. `Referrer-Policy: same-origin` evita que la URL con el token llegue a otro sitio en `Referer` y conserva el `Origin` que el `POST` del formulario necesita (con `no-referrer`, el navegador lo enviaría como `null` y el formulario nativo respondería `403`). `cache-control: no-store` evita que un proxy o el navegador guarden la página.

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

**4. Canjear** en el `POST`. El schema valida la contraseña antes del handler, así que una contraseña que no cumple la política no gasta el token. Tras guardarla, `tokens.revokeSubject` invalida los demás enlaces de la cuenta (otro restablecimiento, un enlace mágico) y `sessions.revokeSubject` cierra todas las sesiones abiertas de la cuenta:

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

Un campo cuyo nombre contiene `token` o `password` nunca vuelve en la cookie del formulario nativo, aunque lo liste `form.echo`. Para que `sessions.revokeSubject` las encuentre, las sesiones completas se crean con `{ subject: user.id }` (véase [Sesiones de un usuario](framework-auth.md#sesiones-de-un-usuario)); la sesión parcial del segundo factor no lleva `subject`, así que no aparece en `listSessions()` ni cuenta para el límite, y caduca en minutos. Si el usuario cambia la contraseña con la sesión abierta, use `context.session.revokeOthers()`, que además rota la actual.

### Por qué no se canjea en el GET

Un enlace de un correo no siempre lo abre una persona. Los filtros de seguridad del correo (Microsoft Defender Safe Links, Proofpoint, Mimecast, el antivirus del equipo) y las vistas previas de las aplicaciones de mensajería piden la URL antes que el usuario, para analizarla. Si el `GET` canjeara el token, el escáner lo gastaría y el usuario encontraría «enlace caducado»; con un enlace mágico, peor: el escáner iniciaría la sesión en su propio navegador. Además, `GET` debe ser seguro e idempotente (HTTP lo promete, y los navegadores lo precargan y lo repiten), y no lleva `Origin`, así que otra web podría provocarlo. Por eso el `GET` sólo pinta un formulario y el canje es un `POST` del propio usuario, con la comprobación de `Origin` de toda mutación.

### Enlace mágico

El mismo esquema con otro propósito y menos duración. Pedir el enlace es como en el restablecimiento, con `purpose: 'magic-link'`, `ttlMs: 15 * 60 * 1000` y la página `/auth/magic`. La página muestra un botón que envía un formulario con el token, y el `POST` crea la sesión:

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

`session.create` da a la sesión un ID y un token CSRF nuevos, y `origin: "required"` (el valor por defecto desde `1.8`) impide que otra web canjee un enlace del atacante en el navegador de la víctima (_login CSRF_).

### Verificación de correo

Al registrar la cuenta o cambiar el correo, emita un token con el correo que se verifica en `data`. Al canjear, compruebe que sigue siendo el de la cuenta: un enlace antiguo no verifica un correo que ya cambió.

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

Con una sesión abierta, `consume(token, { purpose, subject: context.session.current.data.user })` exige además que el enlace sea de esa cuenta; el de otra no se gasta. Una invitación es igual, con `subject` el equipo o la organización y `data: { email, role }`.

## TOTP

TOTP (RFC 6238) es el código de 6 dígitos que cambia cada 30 segundos en Google Authenticator, 1Password, Authy o Aegis. Meeko implementa HOTP (RFC 4226) con el HMAC de Web Crypto y lo comprueba contra los vectores del apéndice B de RFC 6238.

| Función                                   | Qué hace                                                                                                                                                                                                                        |
| ----------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `generateTotpSecret()`                    | 20 bytes aleatorios (160 bits, lo que recomienda RFC 4226) en base32 de RFC 4648 sin relleno: 32 caracteres.                                                                                                                    |
| `totpUri({ secret, issuer, account, … })` | El URI `otpauth://totp/Emisor:cuenta?secret=…&issuer=Emisor` del código QR. Emisor y cuenta van con `encodeURIComponent` y no pueden contener `:`. `algorithm`, `digits` y `period` sólo aparecen si no son los de por defecto. |
| `verifyTotp(code, secret, options?)`      | `{ step, drift }` si el código vale, o `undefined`.                                                                                                                                                                             |
| `generateTotp(secret, options?)`          | El código de un instante, como lo calcula la aplicación del usuario; para pruebas y herramientas.                                                                                                                               |

Por defecto, `SHA1`, 6 dígitos y pasos de 30 segundos: lo que entienden todas las aplicaciones. `algorithm: "SHA256"` o `"SHA512"`, `digits: 7 | 8` y `period` (de 15 a 300 segundos) existen para dispositivos que los usan, pero varias aplicaciones populares los ignoran y generan códigos que no coinciden: no los cambie salvo que sepa qué aplicación usarán sus usuarios. El secreto, en base32 (se ignoran mayúsculas, espacios, guiones y el relleno `=`) o como `Uint8Array`, debe tener de 16 a 128 bytes; uno no válido lanza `TypeError` o `RangeError`, porque es un fallo de configuración, no un código incorrecto.

`verifyTotp`:

- acepta los pasos de `±window` alrededor del actual (`window: 1` por defecto, de 0 a 10) para tolerar la deriva del reloj del teléfono, y devuelve `drift`, la diferencia con el paso actual;
- calcula y compara en tiempo constante **todos** los pasos de la ventana, sin detenerse en el que coincide;
- admite espacios (`123 456`); con otra longitud o algo que no sea un dígito, devuelve `undefined`;
- con `lastUsedStep`, rechaza un código de ese paso o de uno anterior, aunque sea correcto: así el mismo código no sirve dos veces (protección contra la repetición).

### Modelo de amenazas

| Amenaza                                                                                            | Defensa                                                                                                                                  |
| -------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------- |
| Adivinar el código (1 entre un millón; tres pasos válidos)                                         | `LoginGuard` con `maxAttempts` por cuenta desde todas las IP (véase [Segundo factor](#segundo-factor-con-otra-guarda)).                  |
| Repetir un código visto (por encima del hombro, un _phishing_ en tiempo real que lo reenvía tarde) | `lastUsedStep` y una escritura condicional que sólo avanza el paso.                                                                      |
| Dos peticiones con el mismo código a la vez                                                        | La escritura condicional: sólo una avanza `totp_last_step`.                                                                              |
| Robo de la base de datos                                                                           | El secreto genera códigos válidos: cífrelo en reposo (AES-GCM de Web Crypto con una clave fuera de la base de datos).                    |
| Activar TOTP con un secreto que el usuario no tiene                                                | El secreto queda pendiente hasta confirmarlo con un primer código.                                                                       |
| Sesión robada antes del segundo factor                                                             | La sesión parcial dura minutos y `auth: "required"` no la acepta; tras el segundo factor, `session.create` cambia el ID y el token CSRF. |
| _Phishing_ en tiempo real (un proxy que reenvía contraseña y código)                               | TOTP no lo evita. Para eso, passkeys (WebAuthn), ligadas al origen.                                                                      |

### Alta: un secreto pendiente confirmado con un primer código

El secreto no se activa hasta que el usuario demuestra que su aplicación genera códigos con él. Si abandona a mitad, la cuenta sigue sin TOTP.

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

Guardar `match.step` como `totp_last_step` al activar impide reutilizar el código de la confirmación para iniciar sesión. Para desactivar TOTP o regenerar los códigos de recuperación, pida antes la contraseña o un código: una sesión robada no debe poder quitar el segundo factor.

### Inicio de sesión en dos pasos

El primer paso comprueba la contraseña con [`LoginGuard`](#guarda-de-inicio-de-sesión). Si la cuenta tiene TOTP, crea una sesión **parcial** de 5 minutos, `{ user, stage: "mfa" }`, que `isAuthenticated` no acepta:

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

El segundo paso sólo acepta la sesión parcial. `mfa` es otra guarda, con sus propios contadores y `maxAttempts`. La escritura condicional de `advanceTotpStep` es la que impide la repetición entre peticiones simultáneas: sólo una de ellas avanza el paso. Al terminar, `session.create` sustituye la sesión parcial por la completa de forma atómica, con ID y token CSRF nuevos y la misma familia:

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

Las páginas comprueban la sesión completa, no sólo que haya sesión:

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

## Códigos de recuperación

Son el segundo factor de quien perdió el teléfono. `generateRecoveryCodes()` devuelve `{ codes, digests }`: `codes`, 10 códigos como `7k2m-q9xd-4hpt-z1ca` que se muestran una vez, y `digests`, el SHA-256 de cada uno, que es lo que se guarda. `verifyRecoveryCode(code, digests)` devuelve el índice del código que coincide, para borrarlo, o `undefined`.

- **Formato.** El alfabeto base32 de Crockford en minúsculas, sin `i`, `l`, `o` ni `u`, en grupos de 4 caracteres; 4 grupos por defecto (80 bits por código) y entre 3 (60 bits) y 8 con `groups`. `count` va de 1 a 50.
- **Normalización.** Al comprobar se ignoran mayúsculas, espacios y guiones, y `o` se lee como `0` e `i` o `l` como `1`, que es como la gente los copia de un papel. Un texto de más de 64 caracteres, o que no queda en el alfabeto, devuelve `undefined`.
- **Comparación.** Contra todos los resúmenes, en tiempo constante y sin detenerse en el primero. Como mucho 100 resúmenes; más es `RangeError`.

**Por qué basta un resumen rápido.** Las contraseñas se guardan con scrypt porque las eligen personas: un diccionario y una GPU prueban miles de millones de candidatas por segundo contra un SHA-256 filtrado, y un coste por cálculo de 128 MiB es lo que lo impide. Un código de recuperación no lo elige nadie: tiene 80 bits del generador criptográfico. Recorrer la mitad de 2^80 resúmenes a 10^10 por segundo y GPU llevaría más de un millón de años, así que un resumen lento no añade nada y sí costaría 128 MiB y una fracción de segundo por cada uno de los 10 códigos de cada intento. Con `groups: 3` (60 bits), encontrar uno de los 10 códigos de una cuenta en una tabla filtrada baja a unos meses de una sola GPU: úselo sólo si la tabla está tan protegida como los secretos TOTP. El resumen lleva un prefijo de dominio fijo (`meeko:recovery-code:v1:`) para que no coincida con el SHA-256 del mismo texto en otro sistema.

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

Avise al usuario por correo cada vez que se use un código, y ofrézcale regenerarlos cuando queden pocos (regenerar sustituye todos los resúmenes en una transacción).

## Guarda de inicio de sesión

`LoginGuard` generaliza el inicio de sesión del dashboard de Meeko. `attempt(context, identifier, verify)`:

1. normaliza el identificador con `normalizeLoginIdentifier` (NFKC, minúsculas independientes del idioma y sin espacios a los lados: `Ada@Example.com`, ` ada@example.com` y `ａｄａ@example.com` son la misma cuenta);
2. cuenta el intento y decide con los contadores de la tabla;
3. llama a `verify(identificador)`, que comprueba las credenciales y devuelve la cuenta o `undefined`, `null` o `false`, **salvo que el par identificador + cliente o `maxAttempts` ya esté bloqueado**: el `429` ya le dice al cliente que no puede entrar, así que no se gasta un hash caro en el atacante. Fuera de ese caso, `verify` se llama siempre y los contadores nunca acortan la comprobación:

| Contador                                                            | Qué cuenta                  | Por encima del límite                                                                                                                                                         |
| ------------------------------------------------------------------- | --------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Identificador + cliente (`limit`, 5)                                | Cada intento, correcto o no | `429 RATE_LIMITED` para ese cliente y ese identificador hasta la ventana siguiente, también con la contraseña correcta, con `Retry-After` y `details.retryAfter` en segundos. |
| Identificador, todas las IP (`failureLimit`, por defecto `limit`)   | Sólo los fallos             | Cada fallo espera más: 1 s, 2 s, 4 s… hasta `maxDelayMs` (15 s). Nunca bloquea: la contraseña correcta desde otro cliente entra.                                              |
| Identificador, todas las IP (`maxAttempts`, sin límite por defecto) | Cada intento                | `429` para todos. Sólo para el segundo factor.                                                                                                                                |

4. Si las credenciales son correctas y nada bloquea, devuelve lo que devolvió `verify`. Si no, lanza `ApiError("INVALID_CREDENTIALS", 401)` o `ApiError("RATE_LIMITED", 429)` cuando haya pasado **como mínimo** `minimumFailureMs` (1000 ms) más la espera extra desde el comienzo del intento; un `429` dura lo mismo aunque se haya ahorrado `verify`.

El cliente es `context.clientAddress` (la IPv6, por su red /64), con la misma política de proxies que `rateLimit` (véase [IP del cliente tras un proxy](framework-auth.md#ip-del-cliente-tras-un-proxy)); sin ella, todos los clientes comparten el contador. Los contadores usan `SessionManager.rateLimit`, así que viven donde los de `rateLimit`: en Redis, en SQL o en memoria, compartidos entre instancias, y se guardan como un SHA-256 del espacio de nombres, el identificador y la IP, nunca en claro. La ventana es fija, de 15 minutos por defecto (`window`).

### Modelo de amenazas

| Amenaza                                                       | Defensa                                                                                                                                                                          |
| ------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Fuerza bruta desde una IP                                     | El `rateLimit` de la ruta (todas las cuentas) y el contador identificador + cliente.                                                                                             |
| Fuerza bruta distribuida contra una cuenta                    | El contador de fallos por identificador frena cada intento; la contraseña lenta (scrypt) y el límite por IP hacen el resto. Para el segundo factor, `maxAttempts` corta.         |
| Bloquear al usuario legítimo (denegación de servicio)         | Sólo se bloquea el par identificador + cliente del atacante; desde otra IP, la contraseña correcta entra.                                                                        |
| Enumerar cuentas por la respuesta                             | Usuario inexistente y contraseña incorrecta dan el mismo `401 INVALID_CREDENTIALS`, sin `details`, y cuentan igual.                                                              |
| Enumerar cuentas por el tiempo                                | Todo fallo dura como mínimo `minimumFailureMs`; `verify` compara con un hash ficticio cuando la cuenta no existe.                                                                |
| Identificadores con otra forma (mayúsculas, anchura completa) | `normalizeLoginIdentifier`, también al registrar la cuenta.                                                                                                                      |
| Gastar CPU del servidor con hashes de contraseña              | Con el par bloqueado no se llama a `verify`; un identificador de más de 1024 caracteres no se normaliza.                                                                         |
| Store de contadores caído                                     | El error se relanza tras la misma espera (_fail closed_, `500`): nunca se concede acceso sin contar.                                                                             |
| _Credential stuffing_ (muchas cuentas, pocas veces cada una)  | El `rateLimit` de la ruta por IP; la guarda no lo resuelve sola. Considere un CAPTCHA o una prueba de trabajo por encima de cierto volumen y avisos de inicios de sesión nuevos. |

### Uso

La comparación con un hash ficticio es lo que iguala el tiempo de un usuario que no existe: sin ella, la respuesta llegaría antes que con una contraseña incorrecta (scrypt tarda una fracción de segundo), y el mínimo de 1 s sólo lo tapa mientras el servidor no esté tan cargado que scrypt tarde más. Calcule el hash ficticio una vez por proceso, con `hashPassword` y los parámetros actuales, como en el [inicio de sesión en dos pasos](#inicio-de-sesión-en-dos-pasos). Combine la guarda con el `rateLimit` de la ruta, que limita todos los intentos de cada IP antes de leer el cuerpo:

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

`context` es el `RequestContext` de la ruta: la guarda lee `clientAddress` y escribe `Retry-After` en `responseHeaders`, que llega a la respuesta de error. Un error de `verify` (la base de datos caída) o del contador se relanza tras la misma espera, sin contar el intento como fallo (sí cuenta como intento del par identificador + cliente, que se cuenta antes de `verify`). Un identificador vacío o de más de `maxIdentifierLength` caracteres (256) falla sin llamar a `verify`, y uno recibido de más del cuádruple (1024) ni siquiera se normaliza, para que un texto enorme no cueste una normalización NFKC.

Mientras un fallo espera, la petición sigue abierta hasta `minimumFailureMs + maxDelayMs` (16 s con los valores por defecto). El `rateLimit` de la ruta acota cuántas puede abrir cada IP; detrás de un proxy, compruebe que su tiempo de espera es mayor.

### Segundo factor con otra guarda

El código de 6 dígitos tiene un millón de valores y tres de ellos valen en cada momento (`window: 1`): una red de miles de IP lo adivinaría a pesar de la espera exponencial, que frena cada petición pero no las que llegan en paralelo. Por eso el segundo factor usa otra guarda, con su `namespace`, y `maxAttempts`:

```ts
new LoginGuard({ counter: sessions, namespace: 'mfa', limit: 5, maxAttempts: 10, window: '1h' })
```

Con 10 intentos por hora y cuenta, la probabilidad de acertar es de 3 entre 100 000 por hora. El bloqueo afecta también al usuario legítimo, pero sólo a quien ya superó la contraseña: si ocurre, la contraseña está comprometida, y conviene avisar al usuario por correo y pedirle que la cambie. El identificador es el ID de la cuenta, no el correo; `verify` puede ignorar el que recibe (normalizado en minúsculas) y usar el de la sesión parcial.

## Almacenamiento

| Store                     | Persistente | Atomicidad de `consume`            | Uso                                           |
| ------------------------- | ----------- | ---------------------------------- | --------------------------------------------- |
| `MemoryOneTimeTokenStore` | No          | Dentro del proceso                 | Desarrollo y pruebas; producción lo rechaza.  |
| `RedisOneTimeTokenStore`  | Sí          | Script Lua                         | Con Redis, el mismo cliente que las sesiones. |
| `SqlOneTimeTokenStore`    | Sí          | Una sentencia `DELETE … RETURNING` | PostgreSQL, SQLite, D1…                       |

### Memoria

`new MemoryOneTimeTokenStore({ maxEntries })` guarda como mucho `maxEntries` tokens (10 000 por defecto); por encima, descarta los más antiguos, y al emitir borra los caducados. Los tokens se pierden al reiniciar y cada instancia tiene los suyos.

### Redis

`new RedisOneTimeTokenStore(client, { prefix })` acepta el mismo cliente que `RedisSessionStore` (`get`, `set` con `PX`, `del` y `eval`: node-redis 4 o posterior, o el adaptador de Upstash de [Redis mediante la API REST de Upstash](framework-deployment.md#redis-mediante-la-api-rest-de-upstash)). El prefijo debe ser único por aplicación y entorno, no vacío, sin espacios y terminado en `:`. Puede ser el mismo que el de las sesiones o el de los retos de WebAuthn: todas las claves de los tokens van bajo `<prefix>ott:`, las de los retos bajo `<prefix>webauthn:` y las de las sesiones nunca empiezan por ninguno de los dos, así que un mismo usuario puede tener sesiones y tokens sin que sus índices choquen.

| Clave                                      | Contenido                                                                                                                                                  |
| ------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `<prefix>ott:token:<resumen>`              | El registro en JSON (propósito, sujeto, datos, creación y caducidad), con `PX` igual a su duración.                                                        |
| `<prefix>ott:subject:<SHA-256 del sujeto>` | Un conjunto ordenado de `<resumen> <propósito>` por fecha de creación, con la duración del token más largo. El sujeto nunca aparece en un nombre de clave. |

El sujeto debe ser Unicode bien formado, sin _surrogates_ sueltos: el decodificador JSON de Lua rechaza su escape y el token no podría canjearse nunca, así que `issue` lo rechaza con `TypeError`.

Emitir (`meeko:ott:insert`), canjear (`meeko:ott:consume`) y revocar (`meeko:ott:revoke`) son scripts Lua atómicos. Canjear lee, comprueba el propósito y el sujeto y borra en el mismo script; emitir quita del índice los tokens que ya no existen y descarta los más antiguos del mismo propósito por encima del límite. Los scripts borran tokens del índice que no declaran en `KEYS`, como `revokeFamily` de las sesiones: en Redis Cluster, incluya una _hash tag_ en el prefijo (`{app}:prod:`) para que todas las claves vivan en el mismo slot. `tests/auth-redis.integration.ts` ejecuta los scripts contra un Redis real con `MEEKO_REDIS_URL=redis://127.0.0.1:6379 pnpm exec tsx --test tests/auth-redis.integration.ts`.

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

El `DELETE … RETURNING` de `consume` es atómico: con dos canjes simultáneos, el segundo espera al bloqueo de la fila y, cuando el primero confirma, ya no la encuentra. Un canje con otro propósito o sujeto no toca la fila. `bigint` llega de `node-postgres` como texto: `SqlOneTimeTokenStore` lo convierte con `Number()`. Con dos emisiones simultáneas para el mismo sujeto, el recorte puede dejar un token de más hasta la siguiente emisión; el límite sigue acotado. Ejecute `await store.deleteExpired()` periódicamente (cron, `pg_cron` o una tarea de la aplicación): `consume` no borra las filas caducadas.

### SQLite

El mismo esquema con `TEXT` e `INTEGER` (SQLite 3.35 o posterior, por `RETURNING`), y parámetros numerados:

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

`tests/auth-one-time-tokens.test.ts` ejecuta estas sentencias con `node:sqlite`, también con canjes simultáneos desde dos stores sobre la misma base de datos. En Cloudflare D1, las mismas sentencias con `env.DB.prepare(…).bind(…)`; el `insert` y su recorte van en un `env.DB.batch([…])`, que D1 ejecuta en una transacción.

### Las cuentas

TOTP y los códigos de recuperación viven en las tablas de la aplicación. Un esquema de PostgreSQL de ejemplo:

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

## Lista de comprobación de seguridad

- [ ] Producción usa `RedisOneTimeTokenStore` o `SqlOneTimeTokenStore` con `production: true`; `MemoryOneTimeTokenStore` sólo en desarrollo y pruebas.
- [ ] Cada prefijo de Redis es único por aplicación y entorno, y distinto del de las sesiones.
- [ ] Los enlaces se construyen con `MEEKO_PUBLIC_ORIGIN`, nunca con `Host` ni `X-Forwarded-Host`.
- [ ] El `GET` del enlace nunca canjea: muestra un formulario, y el `POST` canjea.
- [ ] Las páginas de enlace responden con `Referrer-Policy: same-origin` (nunca `no-referrer` si usan formularios nativos) y `cache-control: no-store`, sin recursos de terceros.
- [ ] Pedir un enlace responde igual y en el mismo tiempo exista o no la cuenta, con `rateLimit`; el trabajo va en `waitUntil`.
- [ ] Un enlace nuevo y un cambio de contraseña llaman a `tokens.revokeSubject`; un restablecimiento, a `sessions.revokeSubject`, y un cambio con sesión abierta, a `session.revokeOthers()`.
- [ ] Las sesiones completas se crean con `{ subject }`; la parcial del segundo factor, sin él y con `ttlMs` de minutos.
- [ ] Ni los tokens, ni los secretos TOTP, ni los URI `otpauth://`, ni los códigos de recuperación aparecen en registros, errores, analítica o `form.echo`.
- [ ] Los secretos TOTP se cifran en reposo con una clave fuera de la base de datos.
- [ ] El alta de TOTP confirma un primer código antes de activar el secreto y guarda su `step`.
- [ ] `totp_last_step` y el borrado de los códigos de recuperación usan escrituras condicionales.
- [ ] La sesión parcial dura minutos, `isAuthenticated` y las páginas exigen `stage: "full"`, y el segundo factor termina con `session.create`.
- [ ] El inicio de sesión usa `LoginGuard` con un hash ficticio para las cuentas que no existen, y el `rateLimit` de la ruta.
- [ ] El segundo factor usa otra guarda (`namespace: "mfa"`) con `maxAttempts`.
- [ ] Los identificadores se normalizan con `normalizeLoginIdentifier` también al registrar la cuenta.
- [ ] `MEEKO_TRUST_PROXY` está bien configurado, o todos los clientes comparten los contadores de la guarda.
- [ ] Desactivar TOTP o regenerar los códigos pide la contraseña o un código, y se avisa al usuario por correo.
- [ ] Se ejecuta `deleteExpired` periódicamente con `SqlOneTimeTokenStore`.
