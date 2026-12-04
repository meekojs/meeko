---
title: RedisOneTimeTokenStore
group: server
since: 1.15.0
description: Store persistente de tokens de un solo uso en Redis, con caducidad de Redis, canje atómico en Lua y un índice por sujeto que no guarda el sujeto en claro.
symbols:
  - "@meekojs/meeko/auth#RedisOneTimeTokenStore"
types:
  - "@meekojs/meeko/auth#RedisOneTimeTokenStoreOptions"
  - "@meekojs/meeko/server#RedisSessionClient"
related:
  - "@meekojs/meeko/auth#OneTimeTokens"
  - "@meekojs/meeko/auth#SqlOneTimeTokenStore"
  - "@meekojs/meeko/server#RedisSessionStore"
  - docs/framework-auth-accounts.md#redis
---

`RedisOneTimeTokenStore` guarda cada token de [`OneTimeTokens`](/docs/reference/onetimetokens) en Redis con su caducidad (`PX`) y un índice por sujeto para revocar y acotar los pendientes. Emitir, canjear y revocar son scripts Lua atómicos, así que de dos canjes simultáneos en cualquier instancia sólo uno gana.

Acepta el mismo cliente que `RedisSessionStore`: `get`, `set` con `PX`, `del` y `eval`. node-redis 4 o posterior lo cumple tal cual, y también el adaptador de la API REST de Upstash.

## Uso

<!-- no-check -->

```ts
// server/runtime.ts
import { createClient } from "redis";
import { OneTimeTokens, RedisOneTimeTokenStore } from "@meekojs/meeko/auth";
import { defineServerRuntime, RedisSessionStore, SessionManager } from "@meekojs/meeko/server";

export default defineServerRuntime(async ({ env, production, prerendering }) => {
  const redis = createClient({ url: env.MEEKO_REDIS_URL });
  await redis.connect();
  const live = production && !prerendering;
  const tokens = new OneTimeTokens({ store: new RedisOneTimeTokenStore(redis, { prefix: "app:prod:" }), production: live });
  return {
    sessions: new SessionManager({ store: new RedisSessionStore(redis, { prefix: "app:prod:session:" }), production: live }),
    services: { auth: { tokens } },
    close: async () => { await redis.quit(); },
  };
});
```

## Parámetros

`new RedisOneTimeTokenStore(client, options)`:

| Parámetro        | Tipo                 | Por defecto | Descripción                                                                                                                                                                             |
| ---------------- | -------------------- | ----------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `client`         | `RedisSessionClient` | obligatorio | Un cliente conectado; el store usa `get` y `eval`. No lo cierra nunca.                                                                                                                  |
| `options.prefix` | `string`             | obligatorio | Prefijo de todas las claves, único por aplicación y entorno: no vacío, sin espacios y terminado en `:`. Puede ser el de las sesiones: las claves de los tokens van bajo `<prefix>ott:`. |

## Valor devuelto

Un `OneTimeTokenStore` persistente (`persistent: true`). Las claves que escribe:

| Clave                                      | Contenido                                                                                                                                |
| ------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------- |
| `<prefix>ott:token:<resumen>`              | El registro en JSON (propósito, sujeto, datos, creación y caducidad), con `PX` igual a su duración. `<resumen>` es el SHA-256 del token. |
| `<prefix>ott:subject:<SHA-256 del sujeto>` | Conjunto ordenado de `<resumen> <propósito>` por creación, con la duración del token más largo del sujeto.                               |

Los scripts se llaman `meeko:ott:insert`, `meeko:ott:consume` y `meeko:ott:revoke` en su primera línea, para reconocerlos en `MONITOR` o `SLOWLOG`.

## Ejemplos

### Redis Cluster

<!-- no-check -->

```ts
new RedisOneTimeTokenStore(cluster, { prefix: "{app}:prod:" });
```

Los scripts borran tokens del índice que no declaran en `KEYS`. Con una _hash tag_ en el prefijo, todas las claves viven en el mismo slot.

### Upstash en Cloudflare Workers

<!-- no-check -->

```ts
import { OneTimeTokens, RedisOneTimeTokenStore } from "@meekojs/meeko/auth";

const tokens = new OneTimeTokens({ store: new RedisOneTimeTokenStore(upstashClient(env.UPSTASH_REDIS_REST_URL, env.UPSTASH_REDIS_REST_TOKEN), { prefix: "app:prod:" }), production: true });
```

`upstashClient` es el adaptador de [`RedisSessionStore`](/docs/reference/redissessionstore#upstash-por-su-api-rest-en-cloudflare-workers).

## Errores comunes

### Un prefijo sin `:` final

```ts bad
new RedisOneTimeTokenStore(redis, { prefix: "app-ott" });
```

`TypeError: One-time token Redis prefix must be nonempty, contain no whitespace, and end with ':'`.

<!-- no-check -->

```ts good
new RedisOneTimeTokenStore(redis, { prefix: "app:prod:" });
```

### Borrar los tokens por prefijo cuando se comparte con las sesiones

```text bad
SCAN app:prod:* y DEL, para vaciar sólo los tokens
```

Con el mismo prefijo que `RedisSessionStore`, el patrón también alcanza las sesiones. Las claves de los tokens nunca chocan con las de las sesiones (los índices de un mismo usuario son `<prefix>subject:…` en las sesiones y `<prefix>ott:subject:…` en los tokens), pero un borrado por prefijo debe acotar el espacio de nombres:

```text good
SCAN app:prod:ott:* y DEL
```

## Notas

- **Fail closed.** Si Redis falla, la operación rechaza y la ruta responde `500`; un registro alterado rechaza con `Corrupt one-time token record`.
- **Sujeto.** Debe ser Unicode bien formado: `issue` rechaza con `TypeError` un sujeto con un _surrogate_ suelto, cuyo escape JSON el decodificador de Lua no acepta y que dejaría el token imposible de canjear.
- **Privacidad.** Los nombres de las claves sólo llevan resúmenes SHA-256: ni el token ni el sujeto (que puede ser un correo) aparecen en `KEYS` ni en `SCAN`.
- **Pendientes.** Al emitir, el script quita del índice los tokens que ya no existen y descarta los más antiguos del mismo sujeto y propósito por encima de `maxPendingPerSubject`. Canjear no toca el índice: la siguiente emisión o revocación lo limpia, y su `PX` lo borra al caducar el último token.
- **Pruebas.** `tests/auth-redis.integration.ts` ejecuta los scripts contra un Redis real con `MEEKO_REDIS_URL`.
