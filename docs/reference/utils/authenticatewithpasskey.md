---
title: authenticateWithPasskey
group: utils
since: 1.15.0
description: Inicia sesión con una passkey en el navegador, en un diálogo o en el autocompletado del campo de usuario (interfaz condicional).
symbols:
  - "@meekojs/meeko/auth/client#authenticateWithPasskey"
types:
  - "@meekojs/meeko/auth/client#AuthenticateWithPasskeyOptions"
  - "@meekojs/meeko/auth/client#WebAuthnAuthenticationResponseJSON"
related:
  - "@meekojs/meeko/auth/client#isConditionalMediationAvailable"
  - "@meekojs/meeko/auth/client#isPasskeySupported"
  - "@meekojs/meeko/auth/client#PasskeyError"
  - "@meekojs/meeko/auth/client#signalUnknownCredential"
  - "@meekojs/meeko/auth#createAuthenticationOptions"
  - "@meekojs/meeko/auth#verifyAuthentication"
  - docs/framework-auth-passkeys.md#inicio-de-sesión-con-interfaz-condicional
---

`authenticateWithPasskey(options, settings?)` inicia sesión con una passkey. Convierte las opciones JSON de `createAuthenticationOptions` con `PublicKeyCredential.parseRequestOptionsFromJSON` (o con una conversión propia), llama a `navigator.credentials.get` y devuelve la respuesta en JSON, lista para la ruta que llama a `verifyAuthentication`.

Con `conditional: true` usa la interfaz condicional (`mediation: "conditional"`): el navegador ofrece las passkeys en el autocompletado de un campo con `autocomplete="username webauthn"` y la promesa queda pendiente hasta que el usuario elige una. Cualquier ceremonia nueva de la página aborta la pendiente, que rechaza con `PASSKEY_ABORTED`. Se importa de `@meekojs/meeko/auth/client`, sólo en el navegador.

## Uso

```html
<!-- app/pages/login.meeko -->
<script lang="ts">
	import { authenticateWithPasskey, isConditionalMediationAvailable, PasskeyError } from '@meekojs/meeko/auth/client'

	const message = signal('')

	async function signIn(conditional: boolean, abort?: AbortSignal) {
		try {
			const response = await authenticateWithPasskey(await api.passkeys.loginOptions.post(), { conditional, signal: abort })
			await api.passkeys.login.post({ body: response })
			await navigate('/dashboard')
		} catch (error) {
			if (error instanceof PasskeyError && (error.code === 'PASSKEY_ABORTED' || error.code === 'PASSKEY_CANCELLED')) return
			message.value = 'No se pudo iniciar sesión con esa passkey.'
		}
	}

	onMounted(() => {
		const controller = new AbortController()
		void isConditionalMediationAvailable().then((available) => (available ? signIn(true, controller.signal) : undefined))
		return () => controller.abort()
	})
</script>

<template>
	<input
		name="email"
		type="email"
		autocomplete="username webauthn"
	/>
	<button
		type="button"
		on:click="() => signIn(false)"
	>
		Iniciar sesión con passkey
	</button>
	<p role="alert">{message.value}</p>
</template>
```

## Parámetros

| Parámetro              | Tipo                         | Por defecto | Descripción                                                                           |
| ---------------------- | ---------------------------- | ----------- | ------------------------------------------------------------------------------------- |
| `options`              | `WebAuthnRequestOptionsJSON` | obligatorio | Las opciones que devuelve la ruta de `createAuthenticationOptions`.                   |
| `settings.conditional` | `boolean`                    | `false`     | Interfaz condicional. Rechaza con `PASSKEY_UNSUPPORTED` si el navegador no la admite. |
| `settings.signal`      | `AbortSignal`                | ninguna     | Cancela la ceremonia; la promesa rechaza con `PASSKEY_ABORTED`.                       |

## Valor devuelto

Una promesa con `WebAuthnAuthenticationResponseJSON`: `id`, `rawId`, `type`, `authenticatorAttachment`, `clientExtensionResults` y `response` (`clientDataJSON`, `authenticatorData`, `signature` y `userHandle` si la credencial es descubrible), con los binarios en base64url.

Rechaza con `PasskeyError`, con los códigos de `registerPasskey`. `PASSKEY_CANCELLED` (`NotAllowedError`) agrupa a propósito «cancelado», «tiempo agotado» y «ninguna passkey»: los navegadores no los distinguen para no revelar qué credenciales existen. Un `InvalidStateError` da `PASSKEY_UNKNOWN`.

## Ejemplos

### Reautenticar antes de un cambio delicado

<!-- no-check -->

```ts
import { authenticateWithPasskey } from "@meekojs/meeko/auth/client";

async function confirmIdentity() {
  const options = await api.account.reauthOptions.post(); // allowCredentials del usuario, userVerification: "required"
  await api.account.reauth.post({ body: await authenticateWithPasskey(options) });
}
```

## Errores comunes

### El campo sin `webauthn` en `autocomplete`

```html bad
<input
	name="email"
	type="email"
	autocomplete="username"
/>
```

La petición condicional queda pendiente, pero el navegador no ofrece las passkeys en ese campo.

```html good
<input
	name="email"
	type="email"
	autocomplete="username webauthn"
/>
```

### Tratar `PASSKEY_ABORTED` como un fallo

```ts bad
} catch (error) {
  message.value = "No se pudo iniciar sesión.";
}
```

Al pulsar «Iniciar sesión con passkey», la petición condicional se aborta para dejar paso al diálogo y rechaza con `PASSKEY_ABORTED`: el mensaje aparecería mientras el usuario usa el diálogo.

<!-- no-check -->

```ts good
} catch (error) {
  if (error instanceof PasskeyError && (error.code === "PASSKEY_ABORTED" || error.code === "PASSKEY_CANCELLED")) return;
  message.value = "No se pudo iniciar sesión.";
}
```

## Notas

- **Ceremonia única.** Una llamada nueva aborta la pendiente; la limpieza de `onMounted` debe abortar la condicional al salir de la página.
- **Caducidad.** Una petición condicional puede quedar pendiente más que el `ttlMs` de los retos (5 minutos por defecto): el servidor respondería `WEBAUTHN_CHALLENGE_NOT_FOUND`. Vuelva a empezarla con opciones nuevas.
- **Credencial desconocida.** Si el servidor no conoce el ID de la respuesta, `signalUnknownCredential({ rpId, credentialId })` pide al gestor de passkeys que deje de ofrecerla.
- **SSR.** `isConditionalMediationAvailable` y `authenticateWithPasskey` sólo actúan en el navegador; llámelas en `onMounted` o en un handler.
