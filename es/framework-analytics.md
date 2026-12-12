# Analítica sin cookies

Desde la 2.0, Meeko cuenta las visitas, los eventos y las opiniones de una aplicación sin cookies, sin identificadores y sin guardar la IP ni el agente de usuario. Son dos subrutas: `@meekojs/meeko/analytics` (navegador) y `@meekojs/meeko/analytics/server` (servidor, sobre PostgreSQL). Sólo se guardan totales por día; ninguna fila es una visita.

## Receta

1. **Crear las tablas al desplegar.** `migrateAnalytics(pool)` crea las tablas `meeko_analytics_*` y anota lo aplicado en `meeko_analytics_migrations`. Varias instancias pueden llamarla a la vez al arrancar; el rol necesita permiso para crear tablas.

```ts
// scripts/migrate.ts
import { migrateAnalytics } from "@meekojs/meeko/analytics/server";
import { Pool } from "pg";

const pool = new Pool({ connectionString: process.env.DATABASE_URL });
await migrateAnalytics(pool);
await pool.end();
```

2. **Crear la analítica.** `createAnalytics(db)` acepta un `Pool` de `pg` y devuelve `collect` (el handler del endpoint), `summary` y `compact`.

```ts
// server/utils/analytics.ts
import { createAnalytics } from "@meekojs/meeko/analytics/server";
import { Pool } from "pg";

const pool = new Pool({ connectionString: process.env.DATABASE_URL, max: 2 });
export const analytics = createAnalytics(pool, { events: ["image_resize"] });
```

3. **Abrir el endpoint.** `analyticsInput` es el esquema de lo que envía el navegador y `analyticsRateLimit` el límite recomendado (120 por minuto y cliente).

```ts
// server/api/analytics.post.ts
import { analyticsInput, analyticsRateLimit } from "@meekojs/meeko/analytics/server";
import { analytics } from "../utils/analytics";

export default defineApiRoute({ body: analyticsInput, status: 204, rateLimit: analyticsRateLimit, handler: analytics.collect });
```

4. **Activar el plugin del navegador.** `analyticsPlugin()` cuenta una vista por cada página que llega a mostrarse: la primera y cada navegación interna que cambia la ruta (no la query ni el fragmento). También activa `trackEvent` y `sendFeedback`.

```ts
// app/plugins/analytics.client.ts
import { analyticsPlugin } from "@meekojs/meeko/analytics";

export default analyticsPlugin();
```

Opciones: `endpoint` (por defecto `/api/analytics`), `enabled` (con `false` no se envía nada, por ejemplo `import.meta.env.PROD`) y `automated` (cuenta también los navegadores automatizados, como el de una prueba; por defecto no).

## Eventos

`trackEvent(nombre, parámetros)` cuenta un evento, como el uso de una herramienta. El nombre empieza por minúscula y tiene hasta 64 letras, números, `_`, `.`, `:` o `-`. Los parámetros son textos y booleanos, hasta 8. Se guarda el total por día de cada combinación, así que deben tener pocos valores: un número exacto puede distinguir a una persona, y por eso los números van por tramos con `valueRange`.

```ts
import { trackEvent, valueRange } from "@meekojs/meeko/analytics";

trackEvent("image_resize", { format: "webp", width: valueRange(1280, [640, 1920]) });
// width: "640-1920"
```

`valueRange(valor, límites)` devuelve `"<640"`, `"640-1920"` (incluye el 640 y no el 1920) o `">=1920"`; lanza un `RangeError` si los límites no van de menor a mayor. `trackEvent` no hace nada en el servidor ni sin el plugin, y nunca lanza. Con la opción `events` de `createAnalytics` sólo se aceptan los eventos que enumeras.

## Qué página se cuenta: la opción `page`

Por defecto una vista cuenta con el patrón de la ruta que la sirve (`/blog/[slug]`), así que ni un identificador de la URL ni una ruta inventada llegan a la base, y una ruta que ninguna página sirve no se cuenta. Para contar cada artículo, `page` recibe la ruta y devuelve con qué se cuenta, o `null` para no contarla:

```ts
export const analytics = createAnalytics(pool, {
  page: async (path) => ((await articleExists(path)) ? path : null),
});
```

Devuelve la ruta sólo si existe y es pública: cualquiera puede enviar datos inventados.

## Retención y `compact`

Los totales diarios y los comentarios se guardan `retentionDays` días (90 por defecto). Después, los totales pasan a totales por mes y los comentarios se borran; el corte va por meses enteros, así que un mes está en los días o en los meses, nunca en los dos. `maxPerDay` (2000 por defecto) limita las páginas, eventos y combinaciones distintas que se anotan en un día: pasado el tope sólo suman las que ya están. `collect` llama a `compact()` una vez al día; también puedes llamarla tú, por ejemplo desde una [tarea programada](framework-tasks.md). Las páginas y los eventos tienen topes separados, y cada total mensual guarda como mucho `maxPerDay` eventos, los más frecuentes.

Si la base falla, `collect` no lanza: avisa una vez (`log`, por defecto `console.warn`, sólo con el nombre del error) y la página sigue. Se pierde la medida, no la página.

## Pantalla de resumen

`analytics.summary({ from, to })` resume un rango de días en UTC (`YYYY-MM-DD`, ambos incluidos, hasta 400 días; si no, lanza un `RangeError`). Devuelve los totales (`views`, `events`, `helpful`, `unhelpful`), las vistas por día y por mes, las 100 páginas con más vistas con sus respuestas, los 100 eventos más frecuentes y los 100 comentarios más recientes. Es información de tu negocio: protege la ruta.

```ts
// server/api/analytics/summary.get.ts
import { analytics } from "../../utils/analytics";

export default defineApiRoute({
  auth: "required",
  handler: () => analytics.summary({ from: "2026-12-01", to: "2026-12-31" }),
});
```

Con permisos por rol, añade `authorize` además de `auth: "required"`.

## ¿Te ha sido útil?

`sendFeedback({ helpful, comment })` envía la respuesta de la página actual y devuelve `true` si el servidor la recibió (nunca lanza). El comentario tiene hasta 2000 caracteres y no se guarda si `isSensitiveText` lo toma por un dato personal o un secreto. `UIPageFeedback`, de `@meekojs/ui`, es el componente que pinta la pregunta con sí, no y un comentario opcional:

```html
<UIPageFeedback />
```

## Privacidad

- No hay cookies, almacenamiento en el navegador ni identificadores: el navegador sólo envía la ruta, el evento o la respuesta.
- No se guarda la IP, el agente de usuario ni la hora dentro del día. Cada fila es un total por día, página o evento.
- No cuentan los bots, las precargas ni los prerenderizados que quizá nadie vea (`isBotRequest`).
- Los parámetros y los comentarios que parecen un correo, un teléfono, una clave o un token no se guardan. Es una heurística: reduce el riesgo, no lo elimina.
- Avisa de la analítica en tu política de privacidad, aunque no use cookies.

## Rendimiento y errores del navegador

Aparte de esto, Meeko mide el rendimiento de la propia aplicación: véase [Monitorización](framework-server.md#latencia-y-web-vitals-por-ruta).
