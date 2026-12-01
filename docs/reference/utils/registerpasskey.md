---
title: registerPasskey
group: utils
since: 1.15.0
description: Registra una passkey en el navegador a partir de las opciones JSON del servidor y devuelve la respuesta en JSON.
symbols:
  - "@meekojs/meeko/auth/client#registerPasskey"
types:
  - "@meekojs/meeko/auth/client#RegisterPasskeyOptions"
  - "@meekojs/meeko/auth/client#WebAuthnRegistrationResponseJSON"
  - "@meekojs/meeko/auth/client#PasskeyErrorCode"
related:
  - "@meekojs/meeko/auth/client#PasskeyError"
  - "@meekojs/meeko/auth/client#isPasskeySupported"
  - "@meekojs/meeko/auth/client#isPlatformAuthenticatorAvailable"
  - "@meekojs/meeko/auth#createRegistrationOptions"
  - "@meekojs/meeko/auth#verifyRegistration"
  - docs/framework-auth-passkeys.md#añadir-una-passkey-desde-los-ajustes
---

`registerPasskey(options, settings?)` crea una passkey en el navegador. Convierte las opciones JSON de `createRegistrationOptions` con `PublicKeyCredential.parseCreationOptionsFromJSON` (o con una conversión base64url propia en los navegadores que no lo tienen), llama a `navigator.credentials.create` y devuelve la respuesta en JSON con `toJSON()` (o su equivalente si falta o una extensión lo reemplazó por uno roto), lista para la ruta que llama a `verifyRegistration`.

Los fallos del navegador llegan como `PasskeyError` con un código estable. Una ceremonia pendiente de la página, como la petición condicional del formulario de inicio de sesión, se aborta antes de empezar. Se importa de `@meekojs/meeko/auth/client`, sólo en el navegador: llámela desde un handler o desde `onMounted`.

## Uso

```html
<!-- app/pages/settings/passkeys.meeko -->
<script lang="ts">
	import { PasskeyError, registerPasskey } from '@meekojs/meeko/auth/client'

	const message = signal('')

	async function addPasskey() {
		try {
			const options = await api.passkeys.registerOptions.post()
			await api.passkeys.register.post({ body: await registerPasskey(options) })
			message.value = 'Passkey añadida.'
		} catch (error) {
			if (error instanceof PasskeyError && error.code === 'PASSKEY_ALREADY_REGISTERED') message.value = 'Este dispositivo ya tiene una passkey para su cuenta.'
			else if (!(error instanceof PasskeyError && error.code === 'PASSKEY_CANCELLED')) message.value = 'No se pudo añadir la passkey.'
		}
	}
</script>

<template>
	<button
		type="button"
		on:click="addPasskey"
	>
		Añadir una passkey
	</button>
	<p role="status">{message.value}</p>
</template>
```

## Parámetros

| Parámetro         | Tipo                          | Por defecto | Descripción                                                       |
| ----------------- | ----------------------------- | ----------- | ----------------------------------------------------------------- |
| `options`         | `WebAuthnCreationOptionsJSON` | obligatorio | Las opciones que devuelve la ruta de `createRegistrationOptions`. |
| `settings.signal` | `AbortSignal`                 | ninguna     | Cancela la ceremonia; la promesa rechaza con `PASSKEY_ABORTED`.   |

## Valor devuelto

Una promesa con `WebAuthnRegistrationResponseJSON`: `id`, `rawId`, `type`, `authenticatorAttachment`, `clientExtensionResults` y `response` (`clientDataJSON`, `attestationObject`, `transports` y, si el navegador los da, `publicKeyAlgorithm`, `publicKey` y `authenticatorData`), con los binarios en base64url. Envíela tal cual como cuerpo de la ruta de verificación.

Rechaza con `PasskeyError`:

| Código                       | Causa                                                                                     |
| ---------------------------- | ----------------------------------------------------------------------------------------- |
| `PASSKEY_UNSUPPORTED`        | Sin WebAuthn o fuera de un contexto seguro.                                               |
| `PASSKEY_CANCELLED`          | `NotAllowedError`: el usuario canceló o se agotó el tiempo.                               |
| `PASSKEY_ALREADY_REGISTERED` | `InvalidStateError`: el autenticador ya tiene una passkey de `excludeCredentials`.        |
| `PASSKEY_ABORTED`            | La señal se abortó o una ceremonia nueva sustituyó a esta.                                |
| `PASSKEY_SECURITY`           | `SecurityError`: el RP ID no corresponde al origen de la página.                          |
| `PASSKEY_NOT_SUPPORTED`      | `NotSupportedError`: ningún algoritmo pedido está disponible.                             |
| `PASSKEY_CONSTRAINT`         | `ConstraintError`: el autenticador no admite la credencial descubrible o la verificación. |
| `PASSKEY_INVALID_OPTIONS`    | Las opciones no son JSON de WebAuthn válido.                                              |
| `PASSKEY_UNKNOWN`            | Cualquier otro fallo; el original queda en `cause`.                                       |

## Ejemplos

### Ofrecer la passkey sólo donde hay autenticador de plataforma

```html
<script lang="ts">
	import { isPlatformAuthenticatorAvailable, registerPasskey } from '@meekojs/meeko/auth/client'

	const offer = signal(false)
	onMounted(async () => {
		offer.value = await isPlatformAuthenticatorAvailable()
	})

	async function create() {
		await api.passkeys.register.post({ body: await registerPasskey(await api.passkeys.registerOptions.post()) })
	}
</script>

<template>
	<button
		if:when="offer.value"
		type="button"
		on:click="create"
	>
		Crear una passkey en este dispositivo
	</button>
</template>
```

## Errores comunes

### Llamarla durante el SSR

```html bad
<script lang="ts">
	import { registerPasskey } from '@meekojs/meeko/auth/client'

	const response = await registerPasskey(await api.passkeys.registerOptions.post())
</script>
```

En el servidor no hay WebAuthn: rechaza con `PasskeyError` `PASSKEY_UNSUPPORTED`. Además, una ceremonia necesita un gesto del usuario.

```html good
<script lang="ts">
	import { registerPasskey } from '@meekojs/meeko/auth/client'

	const add = async () => api.passkeys.register.post({ body: await registerPasskey(await api.passkeys.registerOptions.post()) })
</script>

<template>
	<button
		type="button"
		on:click="add"
	>
		Añadir una passkey
	</button>
</template>
```

### Mostrar un error cuando el usuario cancela

```ts bad
} catch (error) {
  message.value = "No se pudo añadir la passkey.";
}
```

`PASSKEY_CANCELLED` es lo que ocurre cuando el usuario cierra el diálogo: no es un fallo que haya que anunciar.

<!-- no-check -->

```ts good
} catch (error) {
  if (error instanceof PasskeyError && error.code === "PASSKEY_CANCELLED") return;
  message.value = "No se pudo añadir la passkey.";
}
```

## Notas

- **Sólo navegador.** `@meekojs/meeko/auth/client` no importa código de servidor y se puede importar en un componente; sus funciones sólo actúan en el navegador.
- **Ceremonia única.** El navegador admite una ceremonia a la vez: `registerPasskey` y `authenticateWithPasskey` abortan la pendiente de la página.
- **Seguridad.** La ruta de opciones debe exigir una autenticación reciente: es la que decide quién puede añadir una passkey.
- **Accesibilidad.** Muestre el resultado en una región `role="status"` y no dependa sólo del diálogo del navegador.
