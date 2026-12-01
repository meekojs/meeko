---
title: MemoryOneTimeTokenStore
group: server
since: 1.15.0
description: Store de tokens de un solo uso en la memoria del proceso, para desarrollo y pruebas; OneTimeTokens lo rechaza en producción.
symbols:
  - "@meekojs/meeko/auth#MemoryOneTimeTokenStore"
types:
  - "@meekojs/meeko/auth#MemoryOneTimeTokenStoreOptions"
related:
  - "@meekojs/meeko/auth#OneTimeTokens"
  - "@meekojs/meeko/auth#RedisOneTimeTokenStore"
  - "@meekojs/meeko/auth#SqlOneTimeTokenStore"
  - docs/framework-auth-accounts.md#memoria
---

`MemoryOneTimeTokenStore` guarda los tokens de [`OneTimeTokens`](/docs/reference/onetimetokens) en un `Map` del proceso. Sirve para desarrollo y pruebas: los tokens se pierden al reiniciar y cada instancia tiene los suyos, así que no es persistente (`persistent: false`) y `new OneTimeTokens({ store, production: true })` lo rechaza.

Sus operaciones no esperan entre la lectura y el borrado, así que `consume` es atómico dentro del proceso: de dos canjes simultáneos sólo uno gana.

## Uso

```ts
import { MemoryOneTimeTokenStore, OneTimeTokens } from "@meekojs/meeko/auth";

const tokens = new OneTimeTokens({ store: new MemoryOneTimeTokenStore() });
const { token } = await tokens.issue({ purpose: "magic-link", subject: "user_42" });
const grant = await tokens.consume(token, { purpose: "magic-link" }); // { subject: "user_42", … }
```

## Opciones

`new MemoryOneTimeTokenStore(options?)`:

| Opción       | Tipo     | Por defecto | Descripción                                                             |
| ------------ | -------- | ----------- | ----------------------------------------------------------------------- |
| `maxEntries` | `number` | `10000`     | Tokens guardados como mucho; por encima, se descartan los más antiguos. |

## Valor devuelto

Un `OneTimeTokenStore` con `persistent: false`. `close()` vacía el store.

## Ejemplos

### Pruebas con un reloj propio

```ts
import { MemoryOneTimeTokenStore, OneTimeTokens } from "@meekojs/meeko/auth";

let now = Date.UTC(2026, 0, 1);
const tokens = new OneTimeTokens({ store: new MemoryOneTimeTokenStore(), now: () => now, ttlMs: 60_000 });
const { token } = await tokens.issue({ purpose: "magic-link", subject: "user_42" });
now += 60_000;
await tokens.consume(token, { purpose: "magic-link" }); // undefined: caducó
```

### Memoria en desarrollo, Redis en producción

<!-- no-check -->

```ts
const store = redis ? new RedisOneTimeTokenStore(redis, { prefix: "app:prod:ott:" }) : new MemoryOneTimeTokenStore();
const tokens = new OneTimeTokens({ store, production: production && !prerendering });
```

## Errores comunes

### Usarlo en producción

```ts bad
new OneTimeTokens({ store: new MemoryOneTimeTokenStore(), production: true });
```

`Error: Persistent one-time token storage is required in production`.

<!-- no-check -->

```ts good
new OneTimeTokens({ store: new SqlOneTimeTokenStore(driver), production: true });
```

### Un límite que no es un entero positivo

```ts bad
new MemoryOneTimeTokenStore({ maxEntries: 0 });
```

`RangeError: MemoryOneTimeTokenStore maxEntries must be a positive integer`.

```ts good
import { MemoryOneTimeTokenStore } from "@meekojs/meeko/auth";

new MemoryOneTimeTokenStore({ maxEntries: 1000 });
```

## Notas

- **Límites.** Al emitir, borra los tokens caducados y, por encima de `maxPendingPerSubject`, los más antiguos del mismo sujeto y propósito; por encima de `maxEntries`, los más antiguos de todos.
- **Instancias.** Cada proceso o aislado tiene su propio store: un enlace emitido en una instancia no se canjea en otra.
