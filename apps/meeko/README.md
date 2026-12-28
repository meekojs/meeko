# Sitio de documentación de Meeko

El texto de las guías y de la referencia vive en la base de datos: se edita en el dashboard o lo escribe el agente de mantenimiento, y no hay Markdown de la web en el repositorio. La estructura (el catálogo de guías, la taxonomía de la referencia) y los hechos (JSDoc y tipos del código) sí viven en el código. El script `docs:sync` los une en un snapshot de PostgreSQL. El servidor público usa únicamente ese snapshot para la portada, guías, referencia, búsqueda, `llms.txt` y sitemap; no lee Markdown al atender peticiones.

## Desarrollo

La web consume `@meekojs/ui` 5 y `meeko-docs` como módulos y **no tiene diseño propio**: colores, tamaños y fuentes salen de las variables de UI, y sólo sus imágenes y efectos son suyos ([DESIGN.md](DESIGN.md)). `app/layouts/docs.meeko` y `app/layouts/default.meeko` pintan `SiteShell`, el adaptador del snapshot sobre `<DocsShell>`; las páginas del snapshot le pasan sus datos con `layoutProps`, y el Shell sigue montado al navegar entre ellas. Véase la [guía de UI](https://meekojs.com/docs/ui).

Se necesita Bun 1.5, Node.js 24 y una base PostgreSQL **dedicada al sitio**. La URL de conexión va en `apps/meeko/.env`, ignorado por Git:

```dotenv
DATABASE_URL=postgresql://USUARIO:CLAVE@HOST:5432/BASE_DE_DATOS
```

Desde la raíz del repositorio:

`bun run dev` inicia los cuatro sitios en paralelo. Este sitio escucha en `http://127.0.0.1:4173`; para iniciarlo solo usa `bun run dev:site`.

```powershell
bun install
bun run build
bun run --filter meeko-site db:migrate
bun run --filter meeko-site docs:import
bun run --filter meeko-site docs:sync
bun run --filter meeko-site check
bun run --filter meeko-site test
bun run --filter meeko-site dev
```

El render y el acceso a datos viven en el paquete privado [`meeko-docs-content`](../../packages/docs-content/README.md); el site solo lee el snapshot activo con `meeko-docs-content/snapshots`. Los scripts cargan el paquete con Vite y toman `DATABASE_URL` de `apps/meeko/.env` si el entorno no la define:

- `db:migrate` aplica las migraciones pendientes del paquete (`packages/docs-content/migrations/`) en una transacción y las registra en `docs_schema_migrations`. Repetirlo no aplica nada.
- `docs:import` guarda como fuentes base lo que sigue siendo del repositorio: el changelog del paquete y las páginas de `apps/ui` y `apps/i18n`. Es idempotente y nunca crea, modifica ni retira las guías, la referencia y las traducciones (los documentos de la base) ni toca revisiones.
- `docs:seed-skill` guarda en la base el `SKILL.md` del skill de agentes (`plugins/meeko/skills/meeko`) si aún no está, y nunca actualiza uno existente. `skill:export` (`bun run skill:build` desde la raíz) hace el camino inverso: escribe en esa carpeta el `SKILL.md` que la base muestra ahora, sin las guías (`--check` solo compara, `--out <carpeta>` cambia el destino).
- `docs:sync` genera todas las páginas leyendo el Markdown de la base (la revisión publicada desde el dashboard o, si no hay, el texto base) y el resto —JSDoc, taxonomía, código— de los archivos locales, y activa el nuevo snapshot en una transacción; si falla, la versión anterior sigue visible. La base conserva los últimos snapshots y el que estaba activo para una posible reversión.
- `docs:translation-origins` guarda, para cada traducción desactualizada, la versión del original de la que salió cuando la base no la tiene (una traducción adoptada de Git se hizo sobre una versión anterior a la adopción), leída del historial de Git; así `translation_diff` y el dashboard muestran sólo lo que cambió desde entonces. Necesita un checkout con el historial completo, porque las imágenes no lo llevan; es idempotente.

Nunca publiques un snapshot parcial ni edites las filas a mano. Después de cambiar un documento (en el dashboard) o el JSDoc, ejecuta `docs:sync` para publicarlos en el sitio.

## Idiomas

El sitio está en español, sin prefijo (las URL de siempre), y en inglés bajo `/en/…`, con `@meekojs/i18n` (`i18n` en `meeko.config.ts`). El módulo genera las rutas `/en/…` desde las mismas páginas, pone `<html lang>`, `hreflang`, `x-default` y `og:locale`, y nunca redirige por idioma: `LocaleSuggestion` sólo ofrece la otra versión, una vez montada la página, y «Seguir en…» lo recuerda en la cookie `meeko-locale`, compartida con los subdominios de `meekojs.com` (en `localhost`, sólo en ese host). El selector de idioma de la cabecera (`UILocaleSwitcher`, del Shell) enlaza la misma página en cada idioma.

- **Interfaz.** Cada texto de las páginas, layouts y componentes está en `app/locales/<idioma>/` (`common` en todas las rutas; `docs` en la documentación; `home` en la portada), con las mismas claves en los dos idiomas. Las frases con un `<code>`, un `<kbd>` o un enlace se escriben enteras, con la etiqueta en el mensaje, y se pintan con `<I18nT>`. El namespace `shell` (`global`) es el de los componentes compartidos de `meeko-docs`, como «¿Te sirvió?». El namespace `suggestion` (`multilingual`) se carga en los dos idiomas, porque la sugerencia se escribe en el idioma que ofrece.
- **Documentación.** Cada página lee el snapshot en el idioma de su URL (`usePageI18n()` en su `<script server>` y `readPage(path, locale)` de `server/content/db.ts`). El snapshot tiene las dos versiones de cada página: una sin traducir trae el texto español y `i18n.fallback`, y `SiteShell` se lo pasa a `<DocsShell>`, que muestra el aviso «sin traducir» con el enlace a la versión española y marca el artículo con `lang="es"`; una traducción desactualizada muestra un aviso de advertencia.
- **Moderación, búsqueda y métricas por idioma.** Las reglas y los avisos de cada idioma se suman a los globales (`/_meeko-docs/moderation/site/en` para el banner inglés); la búsqueda recibe `locale=en`; las vistas y el feedback de `/en/…` cuentan en inglés (`localized`) y las búsquedas llevan su `locale`.
- **Archivos de texto.** `/sitemap.xml`, escrito con `sitemapXml` de Meeko, lista las dos versiones de cada página con sus alternativas `xhtml:link` (`es`, `en`, `x-default`); `/en/llms.txt` y `/en/llms-full.txt` son la versión inglesa.

`bun run test:e2e` incluye `tests/i18n.e2e.ts`: HTML inglés sin textos de interfaz en español, `hreflang`, selector, enlaces que conservan `/en`, aviso de las páginas sin traducir, sitemap y sugerencia.

## Moderación y avisos

El dashboard (`apps/dashboard`, pantalla «Moderación») oculta o destaca páginas y publica avisos sin publicar un snapshot. El site los lee de la misma base (`docs_moderation`, `docs_announcements`) con `meeko-docs-content/moderation`, con una caché de 30 s por proceso:

- **Oculta.** La página responde 404 (`readPage` de `server/content/db.ts` devuelve `null`) y sale de la barra lateral, de las tarjetas de `/docs`, de los índices de la referencia, del anterior/siguiente, de la búsqueda, de `/sitemap.xml`, de `/llms.txt` y de `/llms-full.txt`. El HTML de las guías no se reescribe: un enlace a ella desde otra guía lleva a su 404.
- **Destacada.** Una insignia «Destacado» en la barra lateral, en `/docs` y en el índice de la referencia.
- **Avisos.** `app/plugins/moderation.server.ts` los lee, `app/components/SiteShell.meeko` los guarda en un estado y `DocsAnnouncements` los pinta en SSR bajo la cabecera (`role="status"`, o `alert` en una incidencia). Cerrar uno lo guarda en la cookie `meeko-docs-notices`, que el servidor lee: un aviso cerrado no vuelve a pintarse ni parpadea.
- **Sin base o con la base caída.** La moderación queda vacía, con un solo log `[docs-moderation]`; las páginas dependen igualmente del snapshot de la base.

El site no usa la caché de páginas de Meeko (`definePage({ cache })`): cada página se renderiza por petición, así que una regla nueva se aplica, como mucho, a los 30 s. `/sitemap.xml`, `/llms.txt` y `/llms-full.txt` llevan `public, no-cache` y un `ETag` débil: un navegador o una CDN pueden guardarlos, pero los revalidan en cada uso (`304` si no cambiaron), así que no suman frescura a los 30 s del lector. El banner de avisos vuelve a pedir los avisos tras cada navegación en el navegador (`/_meeko-docs/moderation/site`, `server/middleware/20-moderation.ts`, sin caché), así que una sesión larga ve los que empiezan, terminan o cambian sin recargar.

`bun run --filter meeko-site test:e2e` arranca `meeko dev` contra un esquema temporal, con una copia del snapshot activo de la base dev (solo lectura de sus tablas), una regla `hide`, una `feature` y dos avisos, y comprueba todo lo anterior en Chrome. Borra el esquema al terminar.

## Métricas y «¿Te sirvió?»

El site cuenta vistas y búsquedas y recoge el «¿Te sirvió?» de cada página de documentación en la misma base (`docs_page_views`, `docs_searches` y `docs_feedback`); el dashboard las muestra en su pantalla «Métricas». Escribe con `meeko-docs-content/metrics`, un módulo que solo carga `pg`.

- **Vistas.** `app/plugins/metrics.ts` (de `meeko-docs`) envía un beacon (`navigator.sendBeacon`) a `POST /api/docs/views` por cada página que llega a mostrarse: la primera carga y cada navegación del cliente que cambia la ruta (no el hash ni la query). Un prefetch nunca confirma su ruta y una página prerenderizada por el navegador espera a mostrarse; el servidor descarta además los bots evidentes (agente vacío, de crawler o de cliente HTTP), las cabeceras `Sec-Purpose`/`Purpose: prefetch` y las rutas que el snapshot no tiene o que están ocultas. Cada vista suma uno a la fila de la página y el día UTC: no se guarda una fila por visita. Se eligió el beacon frente a contar en el servidor porque solo cuenta lo que se ve, cubre la navegación del cliente (que el servidor solo vería como `index.meeko.json`, igual que un prefetch) y deja fuera a los crawlers sin JavaScript.
- **Rutas.** Una vista o una respuesta se anota con la ruta que lee el router (`metricPath`): `/docs/%66ramework` o `/docs//framework/` cuentan como `/docs/framework`, y solo si el snapshot activo tiene esa página.
- **Búsquedas.** El diálogo de búsqueda pide resultados con `GET /api/docs/search` mientras se escribe, sin guardar nada; cuando la consulta se asienta (1,2 s sin escribir), se abre un resultado o se cierra el diálogo, envía una vez `POST /api/docs/search`, que guarda la consulta normalizada (recortada, en minúsculas, con los espacios unidos y como mucho 120 caracteres) con el número de resultados que encuentra el propio servidor. Así quedan las búsquedas sin resultados y nunca sus prefijos.
- **«¿Te sirvió?».** Al final de cada guía y página de referencia (`SiteShell`), el componente `Docs/Feedback.meeko` de `meeko-docs`: «Sí» o «No» y un comentario opcional de hasta 2000 caracteres. Con JavaScript se envía como JSON; sin él es un `<form method="post">` a `POST /api/docs/feedback` que vuelve a la página con `303` y el agradecimiento pintado (la cookie de un solo uso `meeko-form` de Meeko, `HttpOnly` y de 60 s, solo lleva ese resultado).
- **Seguridad.** Las tres rutas son `defineApiRoute` con Valibot: Meeko exige el `Origin` del site en toda mutación (1.8), también en el formulario sin JavaScript (los navegadores lo envían), y aplica `rateLimit` por cliente: 120 vistas y 30 búsquedas por minuto y 10 respuestas cada 10 minutos. Los contadores viven en la memoria de cada instancia (`MemorySessionStore`) y Meeko solo guarda un resumen SHA-256 de la ruta y la IP; con varias instancias, cada una cuenta aparte.
- **Privacidad.** Sin cookies de seguimiento, IP, agente de usuario ni identificadores en la base: solo la ruta, el día o el instante, la consulta normalizada, la respuesta y el comentario. Una consulta que parece un dato personal o un secreto pegado por error (un email, un teléfono o un número de tarjeta, una URL con credenciales o con un token en su query, un `Bearer`/`Basic`, una clave de API, un JWT, una clave privada o cualquier cadena larga de alta entropía) no se guarda: el servidor la descarta antes de truncarla, de buscar con ella y de escribirla, sin dejarla en ningún log, y el navegador ni siquiera la envía. El comentario de «¿Te sirvió?» sí se guarda tal como lo escribe el lector, que lo envía a propósito; el dashboard permite borrarlo.
- **Sin base o con la base caída.** No se guarda nada, el endpoint responde igual (`204`, o el agradecimiento) y el servidor registra una sola línea `[docs-metrics]`, sin la URL. Sin `DATABASE_URL` el widget no se muestra.
- **Desactivarlas.** `DOCS_METRICS=off` (también `0`, `false` o `no`): el plugin no envía beacons, el widget desaparece y los endpoints no escriben.

`tests/metrics.e2e.ts` (dentro de `bun run --filter meeko-site test:e2e`) arranca `meeko dev` contra un esquema temporal con una copia del snapshot activo y comprueba en Chrome la vista al cargar y al navegar (no al cambiar el hash), una búsqueda sin resultados guardada una sola vez, el «¿Te sirvió?» con y sin JavaScript, la falta de cookies, y los `403` sin `Origin` o con uno ajeno; borra el esquema al terminar.

## Build y publicación

```powershell
bun run build --filter=meeko-site
bun run --filter meeko-site docs:sync
bun run --filter meeko-site start
```

El build genera `.meeko/output/bun`; `start` sirve las rutas SSR y los assets. El proceso necesita `DATABASE_URL` y una base ya migrada y sincronizada. En producción, configura la URL en el gestor de secretos del servicio, inicia Bun detrás del proxy HTTPS y comprueba `/docs`, `/docs/reference`, `/api/docs/search?q=signal` y `/sitemap.xml` antes de dirigir tráfico. El antiguo despliegue de archivos `dist-static/` no sirve esta versión.

El snapshot se construye con `scripts/sync-docs.ts` y `publishDocumentation` de `meeko-docs-content`: las guías y la referencia escrita vienen de la base de datos; la referencia combina esas páginas con la taxonomía (`packages/docs-content/src/content/reference-taxonomy.json`) y las declaraciones TypeScript/JSDoc públicas. Una revisión publicada sustituye al texto base del documento. Los tipos y las firmas se generan desde el código del paquete, no se duplican en PostgreSQL como una segunda fuente editable.

La búsqueda (`app/utils/search.ts`) es la paleta de `<DocsSearch>` (`Ctrl K` o `⌘K`): agrupa los resultados en «Guías» y «Referencia», con las secciones de cada guía, y consulta el texto del mismo snapshot activo. Los fragmentos que devuelve son texto plano y el cliente los escapa antes de mostrarlos. `/llms.txt`, `/llms-full.txt`, `/sitemap.xml` y `/robots.txt` también salen del servidor. `bun run test` comprueba la taxonomía contra el código; las reglas de las páginas escritas (símbolos, secciones, ejemplos que compilan) las revisa el informe de salud del dashboard y la compuerta del agente, porque las páginas están en la base.

## Servidor MCP

`POST /api/mcp` (`server/api/mcp.post.ts`, con `defineMcpServer`) deja que un agente consulte la documentación publicada desde cualquier proyecto. Es público y de solo lectura: no ve borradores ni páginas ocultas por moderación. Se añade a Claude Code una vez:

```bash
claude mcp add --scope user --transport http meeko-docs https://meekojs.com/api/mcp
```

- `search_docs` busca en las páginas del snapshot activo y en las secciones de las guías para agentes. Pone primero la página del símbolo que nombra la consulta y el componente de `ui-components`. Si ninguna página tiene todas las palabras en el idioma pedido, prueba el otro; con menos de tres, añade las que tienen un nombre parecido o solo algunas palabras, y `note` lo dice. Cada búsqueda se cuenta en `docs_searches` con las páginas que tenían todas las palabras, con el mismo filtro de datos personales que las de la web.
- `read_doc` lee como Markdown cualquier página que devuelve la búsqueda (el texto de `/llms-full.txt`, que las incluye todas), y `read_guide`, una guía para agentes: los documentos `skill` publicados en la base y `ui-components`, el catálogo generado que se incluye al construir la web.
- Un documento largo llega por partes (`offset`) o por secciones (`section`; en `ui-components`, también el nombre de un componente).
- Con `version`, la respuesta avisa si el proyecto usa otra versión de Meeko.
- Los límites son los de `defineMcpServer` (120 peticiones por minuto y dirección; rechaza las que traen `Origin`) y un cuerpo de 16 KiB.
- Cada entrada lleva su JSON Schema al lado en `server/content/mcp.ts`; una prueba comprueba que declaran los mismos campos.

## Dominio y redirección de `www`

La web se publica en `https://meekojs.com`; las demás, en `https://ui.meekojs.com` (`apps/ui`), `https://i18n.meekojs.com` (`apps/i18n`) y, cuando tenga login, `https://dashboard.meekojs.com` (`apps/dashboard`). Las URL canónicas y `og:url` salen de `site` en `meeko.config.ts`; el sitemap, `robots.txt` y los enlaces absolutos de `llms.txt`, de `siteOrigin` en `meeko-docs-content`. Cambiar de dominio exige tocar los dos y volver a ejecutar `docs:sync`.

En producción, el servicio define:

```dotenv
MEEKO_PUBLIC_ORIGIN=https://meekojs.com     # el origen tras el proxy HTTPS; los POST de métricas comparan Origin con él
SITE_CANONICAL_ORIGIN=https://meekojs.com   # activa la redirección de www
```

Con `SITE_CANONICAL_ORIGIN`, `server/middleware/00-canonical-host.ts` responde `301` a `https://meekojs.com` con la misma ruta y query cuando la petición llega a `www.meekojs.com`, antes que cualquier otro middleware. Sin la variable, como en local, no actúa; un valor que no sea un origen `http:` o `https:` sin ruta detiene el arranque. El host es el de la cabecera `Host`, no el de `request.url`, que Meeko rehace sobre `MEEKO_PUBLIC_ORIGIN`. `X-Forwarded-Host` solo cuenta con `MEEKO_TRUST_PROXY`, y entonces se lee su entrada como Meeko lee `X-Forwarded-For`: la del proxy de confianza más externo. Lo comprueba `tests/canonical-host.test.ts`.

Meeko sirve los archivos de `public/` (fuentes e imágenes de marca) antes del middleware, así que siguen respondiendo en `www`. Para redirigir todo sin que la petición llegue al servidor, la alternativa es una regla de Cloudflare en la zona `meekojs.com` (**Rules → Redirect Rules → Single Redirect**), con el registro `www` proxied:

- **Cuándo:** `http.host eq "www.meekojs.com"`.
- **Destino:** dinámico, `concat("https://meekojs.com", http.request.uri.path)`, código `301` y **Preserve query string** activado.

Con la regla activa, el middleware queda como respaldo y puede seguir configurado.
