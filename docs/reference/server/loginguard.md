---
title: LoginGuard
group: server
since: 1.15.0
description: Guarda de inicio de sesión con límites por cuenta y cliente, espera exponencial sin bloquear al usuario legítimo y fallos que tardan lo mismo falle lo que falle.
symbols:
  - "@meekojs/meeko/auth#LoginGuard"
  - "@meekojs/meeko/auth#normalizeLoginIdentifier"
types:
  - "@meekojs/meeko/auth#LoginGuardOptions"
  - "@meekojs/meeko/auth#LoginGuardCounter"
  - "@meekojs/meeko/auth#LoginAttemptContext"
  - "@meekojs/meeko/auth#LoginVerifier"
related:
  - "@meekojs/meeko/password#verifyPassword"
  - "@meekojs/meeko/password#hashPassword"
  - "@meekojs/meeko/server#SessionManager"
  - "@meekojs/meeko/auth#verifyTotp"
  - docs/framework-auth-accounts.md#guarda-de-inicio-de-sesión
  - docs/framework-auth.md#límite-de-peticiones-ratelimit
---

`LoginGuard` decide un intento de inicio de sesión con cualquier `SessionManager` y `context.clientAddress`. `attempt(context, identifier, verify)` normaliza el identificador, cuenta el intento y llama a `verify` salvo que ese cliente ya esté bloqueado para ese identificador (el `429` ya lo dice, así que no se gasta un hash en el atacante; fuera de ese caso los contadores nunca acortan la comprobación de la contraseña):

- **por identificador y cliente**, cada intento: por encima de `limit`, ese cliente recibe `429 RATE_LIMITED` con `Retry-After` para ese identificador, también con la contraseña correcta;
- **por identificador desde cualquier IP**, sólo los fallos: por encima de `failureLimit`, cada fallo espera más (1 s, 2 s, 4 s… hasta `maxDelayMs`), pero la contraseña correcta desde otro cliente sigue entrando;
- con `maxAttempts`, **por identificador desde cualquier IP**, cada intento: por encima, `429` para todos. Es para el segundo factor.

Un usuario que no existe, una contraseña incorrecta y un `429` tardan lo mismo: como mínimo `minimumFailureMs` más la espera extra. Una cuenta que no existe recibe el mismo `401 INVALID_CREDENTIALS`.

## Uso

<!-- no-check -->

```ts
// server/api/auth/login.post.ts
import { hashPassword, verifyPassword } from "@meekojs/meeko/password";
import { defineApiRoute } from "@meekojs/meeko/server";
import { loginInput, loginResult } from "../../../shared/schemas/auth.js";
import { findUserByEmail } from "../../utils/users.js";

const dummyHash = hashPassword(crypto.randomUUID()); // una vez por proceso

export default defineApiRoute({
  body: loginInput,
  response: loginResult,
  rateLimit: { limit: 20, window: "15m" }, // por IP, todas las cuentas
  handler: async ({ body, context }) => {
    // context.services.auth.login = new LoginGuard({ counter: sessions }) en server/runtime.ts
    const user = await context.services.auth.login.attempt(context, body.email, async (email) => {
      const found = await findUserByEmail(email);
      const valid = await verifyPassword(body.password, found?.passwordHash ?? (await dummyHash));
      return valid && found ? found : undefined;
    });
    await context.session.create({ user: user.id, stage: "full" });
    return { next: "home" as const };
  },
});
```

## Opciones

`new LoginGuard(options)`:

| Opción                | Tipo                | Por defecto       | Descripción                                                                                                            |
| --------------------- | ------------------- | ----------------- | ---------------------------------------------------------------------------------------------------------------------- |
| `counter`             | `LoginGuardCounter` | obligatorio       | Dónde se cuenta: el `SessionManager` (o un `SessionStore` con `rateLimit`).                                            |
| `limit`               | `number`            | `5`               | Intentos por identificador y cliente en cada ventana.                                                                  |
| `failureLimit`        | `number`            | `limit`           | Fallos por identificador desde cualquier IP antes de la espera extra.                                                  |
| `maxAttempts`         | `number`            | sin límite        | Intentos por identificador desde cualquier IP antes de `429` para todos. Sólo para el segundo factor.                  |
| `window`              | `number \| string`  | `"15m"`           | Ventana fija de los contadores: milisegundos o `"30s"`, `"15m"`, `"1h"`…                                               |
| `minimumFailureMs`    | `number`            | `1000`            | Duración mínima de un fallo.                                                                                           |
| `maxDelayMs`          | `number`            | `15000`           | Espera extra máxima de un fallo.                                                                                       |
| `namespace`           | `string`            | `"login"`         | Separa los contadores de dos guardas, como `"mfa"`.                                                                    |
| `maxIdentifierLength` | `number`            | `256`             | Un identificador normalizado más largo falla sin llamar a `verify`; uno recibido de más del cuádruple ni se normaliza. |
| `now`                 | `() => number`      | `performance.now` | Reloj monótono, para pruebas.                                                                                          |

`attempt(context, identifier, verify)`: `context` es el `RequestContext` de la ruta (usa `clientAddress` y `responseHeaders`); `verify` recibe el identificador normalizado y devuelve la cuenta, o `undefined`, `null` o `false`.

## Valor devuelto

`attempt` resuelve con lo que devolvió `verify` si las credenciales son correctas y nada bloquea. Si no, rechaza, tras la duración mínima, con:

| Error                                  | Cuándo                                                                                                                                             |
| -------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------- |
| `ApiError("INVALID_CREDENTIALS", 401)` | Credenciales incorrectas o cuenta inexistente, sin `details`.                                                                                      |
| `ApiError("RATE_LIMITED", 429)`        | El cliente superó `limit` para ese identificador, o el identificador superó `maxAttempts`. Lleva `Retry-After` y `details.retryAfter` en segundos. |
| El error de `verify` o del contador    | Se relanza tal cual (_fail closed_, `500`), sin contar el intento como fallo (sí como intento del par identificador + cliente).                    |

`normalizeLoginIdentifier(text)` devuelve el texto en NFKC, en minúsculas independientes del idioma y sin espacios a los lados.

## Ejemplos

### El segundo factor, con otra guarda

<!-- no-check -->

```ts
// server/runtime.ts (fragmento)
const mfa = new LoginGuard({ counter: sessions, namespace: "mfa", limit: 5, maxAttempts: 10, window: "1h" });
```

<!-- no-check -->

```ts
// server/api/auth/mfa.post.ts (fragmento)
await context.services.auth.mfa.attempt(context, userId, async () => {
  const match = await verifyTotp(body.code, totp.secret, { lastUsedStep: totp.lastStep ?? undefined });
  return match !== undefined && (await advanceTotpStep(userId, match.step));
});
```

Sin `maxAttempts`, una red de miles de IP adivinaría el código de 6 dígitos a pesar de la espera, que frena cada petición pero no las que llegan en paralelo.

### Normalizar al registrar la cuenta

```ts
import { normalizeLoginIdentifier } from "@meekojs/meeko/auth";

normalizeLoginIdentifier("  Ada@Example.COM "); // "ada@example.com"
normalizeLoginIdentifier("ａｄａ@example.com"); // "ada@example.com"
```

Guarde el correo normalizado (o una columna normalizada con índice único), para que la búsqueda de `verify` lo encuentre.

## Errores comunes

### Salir antes si el usuario no existe

<!-- no-check -->

```ts bad
const user = await guard.attempt(context, body.email, async (email) => {
  const found = await findUserByEmail(email);
  if (!found) return undefined;
  return (await verifyPassword(body.password, found.passwordHash)) ? found : undefined;
});
```

No hay error, pero un usuario inexistente responde sin calcular scrypt: con el servidor cargado, la diferencia asoma por encima del mínimo y delata qué cuentas existen.

<!-- no-check -->

```ts good
const user = await guard.attempt(context, body.email, async (email) => {
  const found = await findUserByEmail(email);
  const valid = await verifyPassword(body.password, found?.passwordHash ?? (await dummyHash));
  return valid && found ? found : undefined;
});
```

### Construirla sin contador

```ts bad
new LoginGuard({ limit: 5 });
```

`TypeError: LoginGuard needs a counter with rateLimit, such as the SessionManager`. `context` no expone el gestor: créela en `server/runtime.ts` y pásela en `services`.

<!-- no-check -->

```ts good
new LoginGuard({ counter: sessions, limit: 5 });
```

### `maxAttempts` en el inicio de sesión con contraseña

<!-- no-check -->

```ts bad
new LoginGuard({ counter: sessions, maxAttempts: 10 });
```

No hay error, pero cualquiera bloquea cualquier cuenta enviando 10 contraseñas falsas desde donde sea. Con la contraseña, el contador de fallos sólo frena.

<!-- no-check -->

```ts good
new LoginGuard({ counter: sessions });
```

## Notas

- **IP del cliente.** `context.clientAddress`, con la política de `MEEKO_TRUST_PROXY`; las IPv6 cuentan por su red /64. Sin IP, todos los clientes comparten el contador.
- **Almacenamiento.** Los contadores van a `SessionManager.rateLimit`: Redis, SQL o memoria, compartidos entre instancias, con claves SHA-256 del espacio de nombres, el identificador y la IP, nunca en claro.
- **Fail closed.** Un contador caído rechaza el intento tras la misma espera.
- **Peticiones abiertas.** Un fallo mantiene la petición abierta hasta `minimumFailureMs + maxDelayMs`; el `rateLimit` de la ruta acota cuántas abre cada IP.
- **Portabilidad.** Web APIs y Web Crypto: Node, Bun, Deno y Workers.
