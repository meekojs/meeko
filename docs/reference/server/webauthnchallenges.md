---
title: WebAuthnChallenges
group: server
since: 1.15.0
description: Retos de WebAuthn de un solo uso, guardados en un almacén con take atómico y ligados al navegador con una cookie __Host-.
symbols:
  - "@meekojs/meeko/auth#WebAuthnChallenges"
types:
  - "@meekojs/meeko/auth#WebAuthnChallengesOptions"
  - "@meekojs/meeko/auth#WebAuthnChallengeStore"
  - "@meekojs/meeko/auth#ConsumedWebAuthnChallenge"
related:
  - "@meekojs/meeko/auth#MemoryWebAuthnChallengeStore"
  - "@meekojs/meeko/auth#RedisWebAuthnChallengeStore"
  - "@meekojs/meeko/auth#createRegistrationOptions"
  - "@meekojs/meeko/auth#createAuthenticationOptions"
  - docs/framework-auth-passkeys.md#retos-de-un-solo-uso
---

`WebAuthnChallenges` guarda el reto de cada ceremonia de WebAuthn y lo consume una sola vez:

- `save(context, ceremony, challenge, { userHandle? })` guarda en el almacén, con la clave SHA-256 del reto, la ceremonia (`"registration"` o `"authentication"`), la caducidad y el resumen de una cookie aleatoria `__Host-meeko.webauthn` (`HttpOnly`, `Secure`, `SameSite=Strict`, `Path=/`, sin `Domain`) que liga el reto al navegador. La cookie no contiene el reto y se reutiliza entre ceremonias.
- `consume(context, ceremony, response)` lee el reto del `clientDataJSON` de la respuesta, lo saca del almacén con una operación atómica **antes** de verificar nada y comprueba ceremonia, caducidad y cookie.

Un reto se gasta aunque la verificación falle, y una segunda petición con la misma respuesta, en cualquier instancia que comparta el almacén, rechaza con `WEBAUTHN_CHALLENGE_NOT_FOUND`. Se importa de `@meekojs/meeko/auth`, sólo en el servidor.

## Uso

```ts
// server/lib/passkeys.ts
import { MemoryWebAuthnChallengeStore, WebAuthnChallenges } from "@meekojs/meeko/auth";

export const challenges = new WebAuthnChallenges({ store: new MemoryWebAuthnChallengeStore() });
```

<!-- no-check -->

```ts
// En la ruta de opciones:
await challenges.save(context, "authentication", options.challenge);
// En la ruta de verificación:
const { challenge } = await challenges.consume(context, "authentication", body);
```

## Opciones

| Opción       | Tipo                     | Por defecto               | Descripción                                                                       |
| ------------ | ------------------------ | ------------------------- | --------------------------------------------------------------------------------- |
| `store`      | `WebAuthnChallengeStore` | obligatorio               | Dónde viven los retos pendientes: `set(key, value, ttlMs)` y `take(key)` atómico. |
| `ttlMs`      | `number`                 | `300000`                  | Vida de un reto, entre 10 segundos y 1 hora.                                      |
| `cookieName` | `string`                 | `"__Host-meeko.webauthn"` | Nombre de la cookie; debe empezar por `__Host-`.                                  |

## Valor devuelto

`save` resuelve sin valor y escribe la cookie con `context.cookies`. `consume` resuelve `{ challenge, userHandle? }`: el reto para `expectedChallenge` y el _user handle_ que se guardó con él. `consume` rechaza con `WebAuthnError`:

- `WEBAUTHN_CHALLENGE_NOT_FOUND` (`400`) si el reto no existe, caducó, ya se usó, es de otra ceremonia o se emitió a otro navegador;
- `WEBAUTHN_INVALID_RESPONSE` o `WEBAUTHN_INVALID_CLIENT_DATA` (`400`) si la respuesta no trae un `clientDataJSON` legible.

## Ejemplos

### Redis con varias instancias

<!-- no-check -->

```ts
// server/lib/passkeys.ts
import { createClient } from "redis";
import { RedisWebAuthnChallengeStore, WebAuthnChallenges } from "@meekojs/meeko/auth";

const redis = createClient({ url: process.env.MEEKO_REDIS_URL });
await redis.connect();
export const challenges = new WebAuthnChallenges({ store: new RedisWebAuthnChallengeStore(redis, { prefix: "example:prod:" }) });
```

### Un almacén SQL

```ts
import type { WebAuthnChallengeStore } from "@meekojs/meeko/auth";

interface Pool {
  query(sql: string, values: unknown[]): Promise<{ rows: Array<{ value: string }> }>;
}

export function sqlChallengeStore(pool: Pool): WebAuthnChallengeStore {
  return {
    async set(key, value, ttlMs) {
      await pool.query("INSERT INTO webauthn_challenges (key, value, expires_at) VALUES ($1, $2, $3)", [key, value, Date.now() + ttlMs]);
    },
    async take(key) {
      const { rows } = await pool.query("DELETE FROM webauthn_challenges WHERE key = $1 AND expires_at > $2 RETURNING value", [key, Date.now()]);
      return rows[0]?.value;
    },
  };
}
```

`DELETE … RETURNING` lee y borra en una sola sentencia: dos peticiones con el mismo reto nunca lo ven las dos.

## Errores comunes

### Un `take` que lee y después borra

```ts bad
async take(key) {
  const value = await redis.get(key);
  await redis.del(key);
  return value ?? undefined;
}
```

Dos peticiones simultáneas con la misma respuesta leen las dos antes de borrar: el reto se usa dos veces.

<!-- no-check -->

```ts good
const store = new RedisWebAuthnChallengeStore(redis, { prefix: "example:prod:" }); // GET y DEL en un script Lua
```

### Una cookie sin el prefijo `__Host-`

```ts bad
new WebAuthnChallenges({ store, cookieName: "webauthn" });
```

`TypeError: The WebAuthn challenge cookie name must start with __Host-`. El prefijo obliga al navegador a aceptar la cookie sólo con `Secure`, `Path=/` y sin `Domain`, así que un subdominio no puede fijarla.

<!-- no-check -->

```ts good
new WebAuthnChallenges({ store, cookieName: "__Host-app.passkey" });
```

## Notas

- **Por qué un almacén.** Un reto guardado sólo en una cookie, aunque vaya firmado, se puede reenviar con la misma respuesta mientras no caduque. El almacén con `take` atómico hace imposible la reutilización; la cookie sólo liga el reto al navegador.
- **Por qué no la sesión.** El inicio de sesión ocurre sin sesión de Meeko, y sus datos no se modifican sin crear otra.
- **Varias pestañas.** Cada reto tiene su entrada: la petición condicional de una pestaña y el diálogo de otra conviven.
- **Desarrollo.** La cookie es `Secure`: Chrome y Firefox la aceptan en `http://localhost`; Safari necesita HTTPS.
- **`MemoryWebAuthnChallengeStore`.** Sólo para una instancia; guarda como mucho 10 000 retos (`maxEntries`) y, al llenarse, olvida los más antiguos. Limite la ruta de opciones con `rateLimit`.
