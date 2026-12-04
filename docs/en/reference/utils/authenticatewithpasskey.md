---
title: authenticateWithPasskey
group: utils
since: 1.15.0
description: Signs in with a passkey in the browser, in a dialog or in the username field's autofill (conditional UI).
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
source-hash: 94ab94e091a265ff70a78a08ad7857b4c01508e2739de3085550b04fbec5a5bf
---

`authenticateWithPasskey(options, settings?)` signs in with a passkey. It converts the JSON options from `createAuthenticationOptions` with `PublicKeyCredential.parseRequestOptionsFromJSON` (or with its own conversion), calls `navigator.credentials.get` and returns the response as JSON, ready for the route that calls `verifyAuthentication`.

With `conditional: true` it uses the conditional UI (`mediation: "conditional"`): the browser offers passkeys in the autofill of a field with `autocomplete="username webauthn"` and the promise stays pending until the user picks one. Any new ceremony on the page aborts the pending one, which rejects with `PASSKEY_ABORTED`. It is imported from `@meekojs/meeko/auth/client`, in the browser only.

## Usage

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

## Parameters

| Parameter              | Type                         | Default  | Description                                                                               |
| ---------------------- | ---------------------------- | -------- | ----------------------------------------------------------------------------------------- |
| `options`              | `WebAuthnRequestOptionsJSON` | required | The options returned by the `createAuthenticationOptions` route.                          |
| `settings.conditional` | `boolean`                    | `false`  | Conditional UI. It rejects with `PASSKEY_UNSUPPORTED` if the browser does not support it. |
| `settings.signal`      | `AbortSignal`                | none     | Cancels the ceremony; the promise rejects with `PASSKEY_ABORTED`.                         |

## Return value

A promise of `WebAuthnAuthenticationResponseJSON`: `id`, `rawId`, `type`, `authenticatorAttachment`, `clientExtensionResults` and `response` (`clientDataJSON`, `authenticatorData`, `signature` and `userHandle` if the credential is discoverable), with binaries in base64url.

It rejects with `PasskeyError`, with the codes of `registerPasskey`. `PASSKEY_CANCELLED` (`NotAllowedError`) deliberately groups «cancelled», «timed out» and «no passkey»: browsers do not distinguish them so as not to reveal which credentials exist. An `InvalidStateError` gives `PASSKEY_UNKNOWN`.

## Examples

### Reauthenticating before a sensitive change

<!-- no-check -->

```ts
import { authenticateWithPasskey } from "@meekojs/meeko/auth/client";

async function confirmIdentity() {
  const options = await api.account.reauthOptions.post(); // allowCredentials del usuario, userVerification: "required"
  await api.account.reauth.post({ body: await authenticateWithPasskey(options) });
}
```

## Common mistakes

### The field without `webauthn` in `autocomplete`

```html bad
<input
	name="email"
	type="email"
	autocomplete="username"
/>
```

The conditional request stays pending, but the browser does not offer passkeys in that field.

```html good
<input
	name="email"
	type="email"
	autocomplete="username webauthn"
/>
```

### Treating `PASSKEY_ABORTED` as a failure

```ts bad
} catch (error) {
  message.value = "No se pudo iniciar sesión.";
}
```

When the «Sign in with a passkey» button is pressed, the conditional request is aborted to make way for the dialog and rejects with `PASSKEY_ABORTED`: the message would appear while the user is using the dialog.

<!-- no-check -->

```ts good
} catch (error) {
  if (error instanceof PasskeyError && (error.code === "PASSKEY_ABORTED" || error.code === "PASSKEY_CANCELLED")) return;
  message.value = "No se pudo iniciar sesión.";
}
```

## Notes

- **Single ceremony.** A new call aborts the pending one; the `onMounted` cleanup must abort the conditional one when leaving the page.
- **Expiration.** A conditional request can stay pending longer than the challenges' `ttlMs` (5 minutes by default): the server would answer `WEBAUTHN_CHALLENGE_NOT_FOUND`. Start it again with new options.
- **Unknown credential.** If the server does not know the response's ID, `signalUnknownCredential({ rpId, credentialId })` asks the passkey manager to stop offering it.
- **SSR.** `isConditionalMediationAvailable` and `authenticateWithPasskey` only act in the browser; call them in `onMounted` or in a handler.
