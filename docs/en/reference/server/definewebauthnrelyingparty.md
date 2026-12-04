---
title: defineWebAuthnRelyingParty
group: server
since: 1.15.0
description: Validates and freezes the RP ID, the name and the exact origins of passkeys, and stops startup on a configuration error.
symbols:
  - "@meekojs/meeko/auth#defineWebAuthnRelyingParty"
types:
  - "@meekojs/meeko/auth#WebAuthnRelyingPartyOptions"
  - "@meekojs/meeko/auth#WebAuthnRelyingParty"
related:
  - "@meekojs/meeko/auth#createRegistrationOptions"
  - "@meekojs/meeko/auth#verifyRegistration"
  - "@meekojs/meeko/auth#verifyAuthentication"
  - docs/framework-auth-passkeys.md#1-configuración-compartida
source-hash: 6dc05ad55e7917de2eb7feaa91d4540cac7cb17f125c511f709b7edb784f6f48
---

`defineWebAuthnRelyingParty(options)` declares WebAuthn's relying party: the RP ID passkeys are bound to, the name the user sees and the exact origins where ceremonies complete. It validates everything when called and returns a frozen object that `createRegistrationOptions`, `createAuthenticationOptions`, `verifyRegistration` and `verifyAuthentication` receive.

It is imported from `@meekojs/meeko/auth`, on the server only. Declare it in a shared module (`server/lib/passkeys.ts`): a configuration error stops startup instead of failing on the first ceremony.

## Usage

```ts
// server/lib/passkeys.ts
import { defineWebAuthnRelyingParty } from "@meekojs/meeko/auth";

export const relyingParty = defineWebAuthnRelyingParty({
  id: "example.com",
  name: "Example",
  origins: ["https://example.com", "https://admin.example.com"],
});
```

## Options

| Option           | Type       | Default  | Description                                                                                                                                                 |
| ---------------- | ---------- | -------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `id`             | `string`   | required | RP ID: a lowercase ASCII domain, without scheme, port or trailing dot, or `localhost`. It cannot be an IP or a bare TLD.                                    |
| `name`           | `string`   | required | Display name, 1 to 256 characters.                                                                                                                          |
| `origins`        | `string[]` | required | Exact origins (no path or trailing slash) on `id` or one of its subdomains; `https:`, except `http://localhost`. It accepts `android:apk-key-hash:…`.       |
| `relatedOrigins` | `string[]` | `[]`     | `https:` origins of other registrable domains (_related origin requests_). The browser only accepts them if `https://<id>/.well-known/webauthn` lists them. |
| `topOrigins`     | `string[]` | `[]`     | Pages that can embed the ceremony in an `iframe` of another origin (`crossOrigin: true`).                                                                   |

## Return value

A frozen `WebAuthnRelyingParty` with the same fields, without duplicates and with `relatedOrigins` and `topOrigins` always present. Calling it with that object returns it as is.

## Examples

### Development and production with environment variables

<!-- no-check -->

```ts
// server/lib/passkeys.ts
import { defineWebAuthnRelyingParty } from "@meekojs/meeko/auth";

export const relyingParty = defineWebAuthnRelyingParty({
  id: process.env.PASSKEY_RP_ID ?? "localhost",
  name: "Example",
  origins: (process.env.PASSKEY_ORIGINS ?? "http://localhost:4173").split(","),
});
```

### One domain per country with the same passkeys

```ts
// server/lib/passkeys.ts
import { defineWebAuthnRelyingParty } from "@meekojs/meeko/auth";

export const relyingParty = defineWebAuthnRelyingParty({
  id: "example.com",
  name: "Example",
  origins: ["https://example.com"],
  relatedOrigins: ["https://example.de", "https://example.fr"],
});
```

`https://example.com/.well-known/webauthn` must serve `{"origins":["https://example.de","https://example.fr"]}`.

## Common mistakes

### An origin with a trailing slash

```ts bad
defineWebAuthnRelyingParty({ id: "example.com", name: "Example", origins: ["https://example.com/"] });
```

`TypeError: WebAuthn origins must be exact origins such as https://example.com, without a path or trailing slash: https://example.com/`. The browser writes the origin without a slash in `clientDataJSON` and the comparison is exact.

```ts good
import { defineWebAuthnRelyingParty } from "@meekojs/meeko/auth";

defineWebAuthnRelyingParty({ id: "example.com", name: "Example", origins: ["https://example.com"] });
```

### An origin outside the RP ID

```ts bad
defineWebAuthnRelyingParty({ id: "app.example.com", name: "Example", origins: ["https://example.com"] });
```

`TypeError: WebAuthn origin https://example.com is not on the RP ID app.example.com or one of its subdomains`. The RP ID must be each origin's host or a suffix of it; to cover the domain and its subdomains, use the domain:

```ts good
import { defineWebAuthnRelyingParty } from "@meekojs/meeko/auth";

defineWebAuthnRelyingParty({ id: "example.com", name: "Example", origins: ["https://example.com", "https://app.example.com"] });
```

## Notes

- **Security.** The exact check of the origin and the RP ID is the basis of _phishing_ resistance. Do not add origins that do not serve the application, or `relatedOrigins` or `topOrigins` you do not need.
- **Stable RP ID.** Passkeys are bound to the RP ID: changing it renders all registered ones useless.
- **Lazy validation.** The other functions also accept the options object without going through here and validate it the first time they receive it.
