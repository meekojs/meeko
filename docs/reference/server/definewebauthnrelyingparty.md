---
title: defineWebAuthnRelyingParty
group: server
since: 1.15.0
description: Valida y congela el RP ID, el nombre y los orígenes exactos de las passkeys, y detiene el arranque ante un error de configuración.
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
---

`defineWebAuthnRelyingParty(options)` declara la parte confiante (_relying party_) de WebAuthn: el RP ID al que quedan ligadas las passkeys, el nombre que ve el usuario y los orígenes exactos donde se completan las ceremonias. Valida todo al llamarla y devuelve un objeto congelado que reciben `createRegistrationOptions`, `createAuthenticationOptions`, `verifyRegistration` y `verifyAuthentication`.

Se importa de `@meekojs/meeko/auth`, sólo en el servidor. Declárela en un módulo compartido (`server/lib/passkeys.ts`): un error de configuración detiene el arranque en lugar de fallar en la primera ceremonia.

## Uso

```ts
// server/lib/passkeys.ts
import { defineWebAuthnRelyingParty } from "@meekojs/meeko/auth";

export const relyingParty = defineWebAuthnRelyingParty({
  id: "example.com",
  name: "Example",
  origins: ["https://example.com", "https://admin.example.com"],
});
```

## Opciones

| Opción           | Tipo       | Por defecto | Descripción                                                                                                                                                  |
| ---------------- | ---------- | ----------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `id`             | `string`   | obligatorio | RP ID: un dominio en minúsculas y ASCII, sin esquema, puerto ni punto final, o `localhost`. No puede ser una IP ni un TLD suelto.                            |
| `name`           | `string`   | obligatorio | Nombre visible, de 1 a 256 caracteres.                                                                                                                       |
| `origins`        | `string[]` | obligatorio | Orígenes exactos (sin ruta ni barra final) en `id` o un subdominio suyo; `https:`, salvo `http://localhost`. Admite `android:apk-key-hash:…`.                |
| `relatedOrigins` | `string[]` | `[]`        | Orígenes `https:` de otros dominios registrables (_related origin requests_). El navegador sólo los acepta si `https://<id>/.well-known/webauthn` los lista. |
| `topOrigins`     | `string[]` | `[]`        | Páginas que pueden incrustar la ceremonia en un `iframe` de otro origen (`crossOrigin: true`).                                                               |

## Valor devuelto

Un `WebAuthnRelyingParty` congelado con los mismos campos, sin duplicados y con `relatedOrigins` y `topOrigins` siempre presentes. Llamarla con ese objeto lo devuelve tal cual.

## Ejemplos

### Desarrollo y producción con variables de entorno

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

### Un dominio por país con las mismas passkeys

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

`https://example.com/.well-known/webauthn` debe servir `{"origins":["https://example.de","https://example.fr"]}`.

## Errores comunes

### Un origen con barra final

```ts bad
defineWebAuthnRelyingParty({ id: "example.com", name: "Example", origins: ["https://example.com/"] });
```

`TypeError: WebAuthn origins must be exact origins such as https://example.com, without a path or trailing slash: https://example.com/`. El navegador escribe el origen sin barra en `clientDataJSON` y la comparación es exacta.

```ts good
import { defineWebAuthnRelyingParty } from "@meekojs/meeko/auth";

defineWebAuthnRelyingParty({ id: "example.com", name: "Example", origins: ["https://example.com"] });
```

### Un origen fuera del RP ID

```ts bad
defineWebAuthnRelyingParty({ id: "app.example.com", name: "Example", origins: ["https://example.com"] });
```

`TypeError: WebAuthn origin https://example.com is not on the RP ID app.example.com or one of its subdomains`. El RP ID debe ser el host de cada origen o un sufijo suyo; para cubrir el dominio y sus subdominios, use el dominio:

```ts good
import { defineWebAuthnRelyingParty } from "@meekojs/meeko/auth";

defineWebAuthnRelyingParty({ id: "example.com", name: "Example", origins: ["https://example.com", "https://app.example.com"] });
```

## Notas

- **Seguridad.** La comprobación exacta del origen y del RP ID es la base de la resistencia al _phishing_. No añada orígenes que no sirvan la aplicación, ni `relatedOrigins` o `topOrigins` que no necesite.
- **RP ID estable.** Las passkeys quedan ligadas al RP ID: cambiarlo deja inservibles todas las registradas.
- **Validación perezosa.** Las demás funciones aceptan también el objeto de opciones sin pasar por aquí y lo validan la primera vez que lo reciben.
