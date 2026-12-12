# Tareas y enlaces de salida

Dos piezas de servidor de la 2.0 para trabajo que no es una petición: las tareas periódicas y los enlaces de salida que registran el clic.

## Tareas programadas

Un archivo de `server/tasks` con `defineTask` es una tarea. Su nombre es el del archivo.

```ts
// server/tasks/purge-sessions.ts
import { defineTask } from "@meekojs/meeko/server";

export default defineTask({
  every: "1h",
  run: async ({ services, signal }) => {
    await services.db.query("delete from sessions where expires_at < now()", { signal });
  },
});
```

- `every` va de 1 segundo a 24 días (`"30s"`, `"1h"`). `runAtStart` la ejecuta además al arrancar.
- Una tarea no se solapa consigo misma: si la ejecución anterior sigue en marcha, la siguiente espera.
- Cada instancia del servidor ejecuta sus propias tareas. Si el trabajo no admite dos ejecuciones a la vez, protégelo con un bloqueo en la base.
- `run` recibe `name`, `services` (los de `server/runtime.ts`), `platform` y un `signal` que se aborta al cerrar. El servidor espera a las tareas en marcha: deja de empezar trabajo nuevo cuando `signal.aborted`.
- `MEEKO_TASKS=0` apaga las tareas en un proceso, por ejemplo en las réplicas que sólo atienden peticiones. En Cloudflare no se ejecutan: usa un Cron Trigger.

`meeko task <nombre> [carpeta] [--build]` ejecuta una a mano, con los servicios del proyecto:

```sh
meeko task purge-sessions
meeko task purge-sessions --build
```

## Enlaces de salida

Un enlace a otra web que quieres contar. `defineOutboundRedirect` monta `/go/<slug>`, redirige al destino guardado con sus parámetros de origen y registra el clic sin datos personales. La petición nunca elige la URL: sólo el slug.

```ts
// server/middleware/go.ts
import { defineOutboundRedirect } from "@meekojs/meeko/server";
import { findLink, saveClick } from "../utils/links";

export default defineOutboundRedirect({
  links: (slug) => findLink(slug), // { url } o null
  allowedHosts: ["shop.example", "*.partner.example"],
  params: { utm_source: "mi-sitio" },
  clickParam: "subid",
  onClick: (click) => saveClick(click),
});
```

- `links` es un objeto `{ slug: url }` o `{ slug: { url, params } }`, o una función que busca el destino y devuelve `null` si no existe: el slug sigue su curso y acaba en la página 404. Con una función, `allowedHosts` es obligatorio.
- `allowedHosts` limita los hosts de salida: exactos (`shop.example`) o sus subdominios (`*.partner.example`). `path` cambia `/go`.
- `params` se añade a todo destino que no los tenga ya, y `clickParam` añade al destino el identificador del clic, para que el socio lo devuelva en su informe.
- `onClick` recibe el `OutboundClick` (`id`, `slug`, `host`, `at` y `source`, la etiqueta de `?from=`, que escribe el visitante y puede ser falsa). Se espera como mucho un segundo y su fallo no impide la redirección. Cualquiera puede pedir esas URL muchas veces: agrega o limita lo que guardas.

La petición sólo elige el slug, nunca la URL: no hay redirección abierta. La respuesta no se guarda en cachés ni se indexa.

En la plantilla, `outboundLink` de `@meekojs/meeko/framework` da el `href` y el `rel` del enlace:

```ts
import { outboundLink } from "@meekojs/meeko/framework";

outboundLink({ url: "https://shop.example/desk", slug: "desk" }, { from: "home" });
// { href: "/go/desk?from=home", rel: "sponsored nofollow noopener" }
```
