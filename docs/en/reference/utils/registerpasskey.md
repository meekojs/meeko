---
title: registerPasskey
group: utils
since: 1.15.0
description: Registers a passkey in the browser from the server's JSON options and returns the response as JSON.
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
source-hash: edbc4ab30eb0210e5b248903ec9bcb39f8fe9541bb6331cd611af64f219147b6
---

`registerPasskey(options, settings?)` creates a passkey in the browser. It converts the JSON options from `createRegistrationOptions` with `PublicKeyCredential.parseCreationOptionsFromJSON` (or with its own base64url conversion in browsers that lack it), calls `navigator.credentials.create` and returns the response as JSON with `toJSON()` (or its equivalent if it is missing or an extension replaced it with a broken one), ready for the route that calls `verifyRegistration`.

Browser failures arrive as `PasskeyError` with a stable code. A pending ceremony on the page, such as the sign-in form's conditional request, is aborted before starting. It is imported from `@meekojs/meeko/auth/client`, in the browser only: call it from a handler or from `onMounted`.

## Usage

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

## Parameters

| Parameter         | Type                          | Default  | Description                                                       |
| ----------------- | ----------------------------- | -------- | ----------------------------------------------------------------- |
| `options`         | `WebAuthnCreationOptionsJSON` | required | The options returned by the `createRegistrationOptions` route.    |
| `settings.signal` | `AbortSignal`                 | none     | Cancels the ceremony; the promise rejects with `PASSKEY_ABORTED`. |

## Return value

A promise of `WebAuthnRegistrationResponseJSON`: `id`, `rawId`, `type`, `authenticatorAttachment`, `clientExtensionResults` and `response` (`clientDataJSON`, `attestationObject`, `transports` and, if the browser provides them, `publicKeyAlgorithm`, `publicKey` and `authenticatorData`), with binaries in base64url. Send it as is as the verification route's body.

It rejects with `PasskeyError`:

| Code                         | Cause                                                                                              |
| ---------------------------- | -------------------------------------------------------------------------------------------------- |
| `PASSKEY_UNSUPPORTED`        | No WebAuthn or outside a secure context.                                                           |
| `PASSKEY_CANCELLED`          | `NotAllowedError`: the user cancelled or it timed out.                                             |
| `PASSKEY_ALREADY_REGISTERED` | `InvalidStateError`: the authenticator already has a passkey from `excludeCredentials`.            |
| `PASSKEY_ABORTED`            | The signal aborted or a new ceremony replaced this one.                                            |
| `PASSKEY_SECURITY`           | `SecurityError`: the RP ID does not match the page's origin.                                       |
| `PASSKEY_NOT_SUPPORTED`      | `NotSupportedError`: none of the requested algorithms is available.                                |
| `PASSKEY_CONSTRAINT`         | `ConstraintError`: the authenticator does not support the discoverable credential or verification. |
| `PASSKEY_INVALID_OPTIONS`    | The options are not valid WebAuthn JSON.                                                           |
| `PASSKEY_UNKNOWN`            | Any other failure; the original stays in `cause`.                                                  |

## Examples

### Offering the passkey only where there is a platform authenticator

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

## Common mistakes

### Calling it during SSR

```html bad
<script lang="ts">
	import { registerPasskey } from '@meekojs/meeko/auth/client'

	const response = await registerPasskey(await api.passkeys.registerOptions.post())
</script>
```

On the server there is no WebAuthn: it rejects with `PasskeyError` `PASSKEY_UNSUPPORTED`. Also, a ceremony needs a user gesture.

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

### Showing an error when the user cancels

```ts bad
} catch (error) {
  message.value = "No se pudo añadir la passkey.";
}
```

`PASSKEY_CANCELLED` is what happens when the user closes the dialog: it is not a failure to announce.

<!-- no-check -->

```ts good
} catch (error) {
  if (error instanceof PasskeyError && error.code === "PASSKEY_CANCELLED") return;
  message.value = "No se pudo añadir la passkey.";
}
```

## Notes

- **Browser only.** `@meekojs/meeko/auth/client` imports no server code and can be imported in a component; its functions only act in the browser.
- **Single ceremony.** The browser allows one ceremony at a time: `registerPasskey` and `authenticateWithPasskey` abort the page's pending one.
- **Security.** The options route must require a recent authentication: it is what decides who can add a passkey.
- **Accessibility.** Show the result in a `role="status"` region and do not rely only on the browser's dialog.
