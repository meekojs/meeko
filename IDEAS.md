# Ideas y mejoras pendientes

Candidatos a mejora detectados al usar Meeko o al revisar su documentación. No es un plan con fechas: el plan está en [docs/roadmap.md](docs/roadmap.md). Cada entrada lleva la fecha en que se detectó, qué falta o qué mejorar, por qué y una prioridad sugerida (alta, media o baja). Al resolver una, bórrala.

## 2026-12-10 — Entrega y CI en GitHub Actions

### Las imágenes de la entrega se construyen sin caché entre ejecuciones

- **Qué:** `deploy/build-images.sh` usa sólo la caché de capas del runner, que desaparece con él: cada entrega repite la instalación y el build del workspace (unos 166 s los cinco targets en frío). Falta medir una caché de capas en GHCR (`--cache-to type=registry`), escrita sólo desde `main` y leída también en las PR.
- **Por qué:** es el paso más largo de la entrega junto con los gates. Hay que medirlo antes de añadirlo: el almacén de pnpm del `Dockerfile` es un montaje de caché que no se exporta.
- **Prioridad:** baja.

### Las imágenes publicadas no llevan atestación de procedencia

- **Qué:** el servidor comprueba que el digest de cada imagen es el que anunció el workflow, pero las imágenes de GHCR no llevan una atestación firmada (`actions/attest-build-provenance`) como la que ya tienen los paquetes de npm.
- **Por qué:** permitiría verificar en el servidor, o desde fuera, que una imagen salió de `deliver.yml` sobre `main` sin fiarse del canal SSH.
- **Prioridad:** baja.

### `modal-hmr.e2e.mjs` falla de forma intermitente en CI

- **Qué:** «hot-replacing UIApp with a modal open keeps the modal and a single host» falló una vez en `UI browser E2E` con «UIApp was loaded as a Meeko module» y pasó al relanzar, sin cambios de código. Sin confirmar: la prueba lee las entradas de `performance` y el búfer de recursos puede haberse llenado.
- **Por qué:** un fallo falso en un check que cierra `test` obliga a relanzar y resta confianza al resto de la suite.
- **Prioridad:** media.

## 2026-12-10 — Traslado de ESLint, Prettier, VS Code y DevTools a sus propios repositorios

### La gramática TextMate de `.meeko` está duplicada

- **Qué:** que el núcleo sea dueño de `meeko.tmLanguage.json` y lo publique (por ejemplo, `@meekojs/meeko/grammar`), y que la extensión de VS Code y el resaltado de `packages/docs-content` lo tomen de ahí.
- **Por qué:** tras el traslado, la extensión lleva su copia y `packages/docs-content/src/content/meeko.tmLanguage.json` otra; un cambio de sintaxis puede llegar a una y no a la otra.
- **Prioridad:** media.

### La extensión lee la versión del núcleo por una ruta relativa a `dist/`

- **Qué:** exportar la versión del paquete (una constante `version` en una subruta, o `./package.json` en `exports`).
- **Por qué:** el build de la extensión de VS Code la necesita para `__MEEKO_BUNDLED_VERSION__` y hoy la lee de `../package.json` junto a `dist/index.js`, que se rompe si cambia la estructura de `dist`.
- **Prioridad:** baja.

### `tsdown.config.ts` de la raíz ya no lo usa ningún paquete

- **Qué:** retirar `tsdown.config.ts`, la dependencia `tsdown` de la raíz y sus entradas en `turbo.json`, `ci.yml` y `permissions`.
- **Por qué:** sólo lo usaban `@meekojs/eslint-plugin` y `@meekojs/prettier-plugin`, que ahora viven en sus repositorios con su propia copia.
- **Prioridad:** baja.

### No hay humo de los paquetes de ESLint y Prettier contra el núcleo empaquetado

- **Qué:** que el CI de `meekojs/eslint-plugin` y `meekojs/prettier-plugin` instale el `.tgz` del núcleo de la rama principal (o un `next` publicado) y ejecute sus pruebas, además de contra la versión publicada.
- **Por qué:** `package-workspace-smoke.mjs` comprobaba el plugin de ESLint contra el núcleo empaquetado; tras el traslado, un cambio en `@meekojs/meeko/eslint` o `/prettier` sólo se detecta al publicar.
- **Prioridad:** media.

## 2026-12-09 — Fiabilidad de `ci:local`

### Las pruebas de `scripts/` sólo corren en Windows en CI

- **Qué:** `test:scripts` se ejecuta dentro de `verify`, que en `ci.yml` sólo usa `windows-latest`. El job `test-support` de Ubuntu ejecuta ya `scripts/ci-local.test.mjs`, pero el resto de `scripts/*.test.*` no corre en Linux salvo en local.
- **Por qué:** los scripts del repositorio se usan sobre todo en Linux y sus fallos propios de ese sistema (detección de herramientas, rutas, permisos) no los ve ningún gate. Falta medir cuánto añade `test:scripts` entero a ese job (70–86 s en Windows) antes de moverlo.
- **Prioridad:** baja.

## 2026-12-10 — Despliegue continuo de una app en un servidor propio

### Plantilla de despliegue: `Dockerfile` y workflow de CI

- **Qué:** un `meeko init --deploy docker` (o una receta en la documentación de despliegue) que genere el `Dockerfile` de producción y un workflow de CI. El `Dockerfile` llevaría `meeko build` y `meeko start`, etapas separadas para dependencias de producción, usuario `node`, `MEEKO_HOST`/`MEEKO_PORT`, un `HEALTHCHECK` contra una ruta de salud y la versión del commit en una variable. El workflow pasaría `meeko check`, lint y pruebas, y construiría la imagen etiquetada con el SHA. Que avise de lo que suele olvidarse: copiar a la imagen las carpetas que se leen en tiempo de ejecución (las migraciones) y usar `127.0.0.1` en el healthcheck en vez de `localhost`.
- **Por qué:** el mismo `Dockerfile` de unas 50 líneas y el mismo flujo de CI se han copiado y adaptado a mano entre varias apps, con diferencias que sólo se notan al desplegar. Una plantilla probada ahorraría ese trabajo y los fallos del primer despliegue.
- **Prioridad:** media.

## 2026-12-10 — Migración de una app a `@meekojs/ui` 1.16

### `UIField` no tiene un atajo para un campo de `useForm`

- **Qué:** dado un `field` de `useForm`, cada app escribe un envoltorio que monta `UIField`, el snippet y el control adecuado según el tipo del campo. Falta un atajo que elija el control a partir del campo.
- **Por qué:** el mismo envoltorio, con las mismas decisiones de tipo y de error, se repite en cada formulario.
- **Prioridad:** media.

### `UISidebar` no avisa de un nombre de icono inexistente

- **Qué:** desde 1.18 el icono de un ítem se tipa como `UIIconName | (string & {})`: el editor autocompleta los nombres del catálogo, pero cualquier cadena sigue siendo válida, así que un nombre mal escrito no da error y una variable `string` aún necesita un cast en la app. Haría falta un genérico (o un tipo de nombres estricto opcional) para que el compilador lo rechace.
- **Por qué:** el error sólo se ve como un icono vacío en el navegador.
- **Prioridad:** baja.

### `UISidebar`: posible doble borde en el pie

- **Qué:** si el contenido del pie dibuja su propio `border-top`, puede salir una doble línea con el borde del pie; hay que comprobarlo en el navegador.
- **Por qué:** es un fallo visual silencioso.
- **Prioridad:** baja.

## 2026-12-10 — Pruebas de una app en una carpeta `tests/` en la raíz

### `meeko init` y la documentación no recomiendan `tests/` ni su referencia en `tsconfig.json`

- **Qué:** `meeko check` ya revisa `tests/` con `.meeko/tsconfig.tests.json` cuando la carpeta existe. Falta que la documentación recomiende `tests/` con la misma estructura que el código (`tests/shared/schemas/floor-plan.test.ts` para `shared/schemas/floor-plan.ts`) y que el editor use el proyecto: la referencia en `tsconfig.json` no va en la plantilla de `meeko init` porque apunta a un archivo que no existe hasta crear `tests/`.
- **Por qué:** sin la referencia, el editor trata las pruebas como un proyecto inferido, sin los aliases.
- **Prioridad:** baja.

## 2026-12-10 — Cambio de la tipografía de UI a Geist

### Las fuentes de UI pesan el doble que con un subconjunto latino

- **Qué:** servir Geist y Geist Mono en subconjuntos por `unicode-range` (latino y latino extendido, como hacía Inter con el de Fontsource) generados desde los archivos oficiales, en lugar del archivo variable completo.
- **Por qué:** los WOFF2 oficiales de Vercel ocupan unos 70 KB cada uno con todos sus alfabetos; el subconjunto latino ronda los 29 KB (Geist) y 23 KB (Geist Mono). Geist va en `preload` en cada página, así que son unos 40 KB más en la ruta crítica de la primera visita.
- **Prioridad:** media.

## 2026-12-09 — Migración de una app de la 1.10 a la 1.15 y su paso a producción

### Las recargas de Vite al reoptimizar dependencias de la app borran los formularios

- **Qué:** los puntos de entrada de Meeko (`@meekojs/meeko`, `/framework`, `/internal` y los componentes propios) ya se optimizan al arrancar `meeko dev`. Quedan los paquetes de terceros que importan las páginas (por ejemplo `valibot`): la primera visita tras actualizar paquetes los reoptimiza y recarga la página. Falta una forma de que Meeko los conozca, por ejemplo leyendo los imports de los `.meeko` y de `shared/` al arrancar para rellenar `optimizeDeps.include`.
- **Por qué:** lo escrito en un formulario (un login, por ejemplo) se pierde con cada recarga, y parece un fallo de la app.

## 2026-12-08 — Tiempos de CI

Medido en tres ejecuciones de `ci.yml` del 7 y 8 de diciembre (una en `main` y dos PR). El check `test` tardó entre 23 y 32 minutos y lo cerró siempre un shard de `ui-browser`; `core-tests` terminó a los 17–21 minutos y `verify` a los 14.

### Las dos cachés de build no aciertan dentro de una ejecución

- **Qué:** la caché exacta de `.github/actions/build-workspace` (`workspace-v2`) falló en los 21 jobs revisados: todos arrancan a la vez, ninguno la encuentra y cada uno ejecuta `pnpm build:packages` (27–43 s); al guardar, todos menos uno reciben «Unable to reserve cache». La caché de Turborepo de `setup-workspace` se restaura, pero pesa 3 MB y da «0 cached, 9 total» en todos; falta confirmar si la guarda un job que no construye.
- **Por qué:** son unos 6 minutos de runner por ejecución y medio minuto en cada job. Un job previo que construya y publique los paquetes sólo compensa si su coste (setup más build, unos 2 minutos) no retrasa el check; hay que medirlo antes.
- **Prioridad:** baja.

### Cada shard de `verify` repite las pruebas de `scripts/`

- **Qué:** `verify:prepared` ejecuta en los tres shards `test:scripts` entero (169 pruebas, 70–86 s) y las comprobaciones finales de ejemplos, Vite, piloto y DevTools (24–31 s); sólo `test:prepared` del núcleo se reparte con `MEEKO_TEST_SHARD`.
- **Por qué:** son unos 5 minutos de runner duplicados por ejecución. Hoy no retrasa el check; bastaría con ejecutar esa parte en un solo shard.
- **Prioridad:** baja.

### Los tres shards de `ui-browser` construyen los dos sitios

- **Qué:** cada shard ejecuta `pnpm -F meeko-ui-site run build` (52–87 s) y el de i18n (11–19 s), sin pasar por Turborepo. Sólo 10 de los 56 archivos de prueba leen la salida del sitio de UI y uno la de i18n; el resto monta su propia app temporal.
- **Por qué:** entre 3:40 y 4:40 de runner por ejecución y algo más de un minuto en el shard que cierra el check. Compartir los builds desde un job previo retrasaría el check; la alternativa es que `scripts/ui-browser-shards.mjs` agrupe en un shard los archivos que leen un sitio y sólo ese lo construya.
- **Prioridad:** media.

### Los pesos de los shards de `ui-browser` se actualizan a mano

- **Qué:** `scripts/ui-browser-weights.json` sale de los registros de dos ejecuciones, asignando cada prueba a su archivo por el nombre. Falta un modo del script que lea el resultado del reporter de Node de una ejecución y reescriba los pesos.
- **Por qué:** el mismo archivo tardó 206 s en un runner y 321 s en otro, y la suite cambia cada semana: sin una forma barata de refrescarlos, el reparto se irá desequilibrando.
- **Prioridad:** baja.

## 2026-12-08 — Prueba de carga del servidor de producción

Medido con el build Node de `tests/fixtures/fullstack-consumer`, un proceso, 64 conexiones keep-alive en local (Node 24, WSL2). Se repite con `pnpm -F @meekojs/meeko run benchmark:http` (por defecto: calentamiento de 5 s, tres corridas de 10 s y pausa de 30 s por escenario; `--rate <req/s>` fija el caudal, y `--consumer` y `--entry` miden un build preparado aparte, por ejemplo una entrada parcheada para un A/B). Escribe `.meeko/performance/http.json` con la versión de Node y los parámetros.

### El benchmark HTTP no tiene presupuesto ni corre en CI

- **Qué:** `benchmark:http` mide req/s, latencia p50 y p95, errores y RSS y heap antes, durante y después de la carga en `GET /api/users`, `GET /users` y `GET /status.txt`, pero es manual: `benchmark:budget` sigue sin una métrica `http.requests` con su presupuesto.
- **Por qué:** una regresión en el camino de la petición (contexto, sesión, middleware, serialización) no la detecta ningún gate. Antes de fijar un presupuesto hay que ver su ruido en el runner: en local las corridas de un mismo arranque varían entre un 1 y un 9 %, y la línea base entre arranques, hasta un 25 % según la carga de la máquina (antes de guardar los módulos en `load`: API de 14.800 a 19.500 req/s, `/users` de 3.800 a 4.350, estático de 16.500 a 18.600).
- **Prioridad:** media.

### Los builds de Bun, Deno y Workers siguen importando el módulo de cada ruta en cada petición

- **Qué:** el build Node guarda ya la promesa de cada módulo que carga `load` (`moduleLoaderSource` en `packages/meeko/src/framework/app-manifest.ts`, con `cacheModules`), lo que en el fixture subió la API de 19.300 a 25.100 req/s (+30 %) y `/users` de 4.330 a 5.720 (+32 %) a igual concurrencia, sin subir el pico de RSS a igual caudal. Los otros destinos (`config.build.ssr` distinto de la entrada de Node en `packages/meeko/src/vite.ts`) conservan el `load` que llama a `import()` cada vez: 2 llamadas por petición a una API y 7 por una página con layout.
- **Por qué:** en Node cada `import()` de un módulo ya cargado costaba unos 7 µs en el cargador ESM. Falta medir si Bun, Deno y workerd pagan algo parecido antes de activarles la caché; el benchmark HTTP sólo arranca el servidor Node.
- **Prioridad:** baja.

### El camino de la petición cuesta unas diez veces más que `node:http`

- **Qué:** una ruta API que devuelve un JSON fijo da unas 25.000 req/s (19.000 antes de que `load` guardara los módulos) frente a 160.000–190.000 de un `node:http` desnudo en la misma máquina. El perfil es plano: `Request`/`Response`/`Headers` de undici (11–14 %), `AbortSignal` combinados, `AsyncContextFrame`, y la creación del contexto y la sesión. Un archivo de `public/` de 13 bytes da 16.500–18.600 req/s sin pasar por `load`: abre un descriptor y un stream por petición, y su RSS sube a 250–270 MB con menos de 40 MB de heap.
- **Por qué:** evitar objetos web por petición donde no hacen falta y servir los estáticos pequeños sin un stream por petición subiría el techo sin cambiar la API pública.
- **Prioridad:** baja.

### Una página SSR con `load` rinde cuatro veces menos que una ruta API

- **Qué:** `/users` del fixture (un `load` que llama a `api.users.get()` y un `head`) da unas 5.700 req/s (4.300 antes de que `load` guardara los módulos) cuando el render aislado del componente tarda 0,02 ms. La llamada interna a la API era entre el 26 y el 29 % de la petición antes de ese cambio: 60–66 µs, lo mismo que una petición HTTP completa a esa ruta, porque aunque no sale por red construye su `Request`, deriva el contexto con `deriveContext`, serializa y vuelve a analizar el JSON. En un prototipo sin ella y con los módulos guardados, `/users` llegó a 7.000 req/s. El resto se reparte entre `assertSerializable` y `serializeJson`, `withHeadLevel` y `resolveHead`.
- **Por qué:** es el caso común de una página con datos. El siguiente paso es que la llamada local invoque el handler sin pasar por `Request`/`Response` ni por JSON.
- **Prioridad:** media.

### El servidor de producción usa un solo núcleo

- **Qué:** `meeko start` sirve con un proceso y un hilo, y el núcleo no tiene modo multiproceso (`node:cluster`, `reusePort` o workers). Falta una opción como `server.workers` que arranque un proceso por núcleo, con el aviso ya existente sobre `LocalSocketPubSub` y las sesiones en memoria.
- **Por qué:** en una máquina de 16 núcleos el techo queda en lo que da uno. En la misma prueba, un framework de Rust sobre Tokio (Laravel Rust 0.3) dio unas 290.000 req/s en una ruta API usando todos los núcleos, frente a 17.500 de Meeko; limitado a un núcleo dio unas 180.000 en la API y 40.000 en una página HTML con datos, frente a 3.900.
- **Prioridad:** media.

### El pico de memoria bajo carga depende del heap de V8, no del camino SSR

- **Qué:** el pico de RSS medido antes (350–380 MB en la API, 507–750 MB en `/users`) es heap de V8 que el recolector deja crecer porque la máquina de prueba tiene 16 GB: hasta 128 MB de generación joven más la basura de la vieja (270–430 MB con el heap por defecto de 4.288 MB). La memoria externa no pasa de 6 MB y el resto del RSS (unos 100 MB) es fijo. Con el servidor en un cgroup v2 de 512 MiB (`systemd-run --user --scope -p MemoryMax=512M -p MemorySwapMax=0`, generador de carga fuera), Node fija solo el heap en 259 MB y la generación joven en 2 MB: `/users` sirve 2.000 y 3.000 req/s sin errores con un pico del grupo de 86–93 MiB, y a 64 conexiones da 4.260 req/s con 96 MiB, sin que el límite llegue a actuar (`memory.events` a cero). El coste es de rendimiento: sin límite da 5.590 req/s (−24 %), y a 3.000 req/s el p95 pasa de 1,2 a 2,0 ms. `--max-semi-space-size=16` recupera la mitad (4.810 req/s, p95 de 1,2 ms, pico de 133 MiB) y `32` apenas añade (4.900 req/s, 159 MiB). Bajar `--max-old-space-size` a 128 o 256 no cambia el pico bajo el límite; sin límite, 256 lo deja en 256 MB de RSS. Una corrida por variante: falta repetirlas para tener el ruido. El caso aislado de 100 MB de heap tras un GC forzado sigue sin reproducirse.
- **Por qué:** las cifras de memoria de `benchmark:http` dependen de la RAM del anfitrión y de su `--heap-limit` de 8.192 MB, así que no predicen lo que ocupa un contenedor. Falta que el benchmark pueda lanzar el servidor bajo un límite de cgroup y anotar el pico del grupo (`memory.peak`, `memory.events`), que deje de fijar el heap por defecto, y documentar en la guía de despliegue que un contenedor con límite de memoria conviene arrancarlo con `--max-semi-space-size`. Sin verificar: Docker con swap permitido, un límite distinto de 512 MiB y una app con base de datos y sesiones.
- **Prioridad:** baja.

## 2026-12-07 — Revisión del skill para la 1.15

Detectadas al contrastar la documentación con el código fuente.

### Errata en el ejemplo de `form.redirect`

- **Qué:** `docs/framework-api.md` y `docs/en/framework-api.md` muestran `` `/graciasíid=${saved.id}` `` en el comentario del ejemplo de `form`. Debe ser `` `/gracias?id=${saved.id}` ``.
- **Por qué:** es el ejemplo que se copia para la redirección tras un envío nativo.
- **Prioridad:** baja.

### `FormAction` no se autoimporta y la documentación no lo dice

- **Qué:** los tipos `Form`, `FormField`, `FieldArray` y `FieldRow` se autoimportan en el código de la app, pero `FormAction` no está en `packages/meeko/src/autoimports/registry.ts` y hay que importarlo de `@meekojs/meeko/framework`.
- **Por qué:** es incoherente con el resto de tipos de formularios. Falta decidir si se añade al registro o se documenta la excepción.
- **Prioridad:** baja.

### La documentación de auth omite o deja ambiguos tres detalles

- **Qué:**
  - `framework-auth-composable.md` lista los campos de `SessionInfo` sin `signedInAt`, que sí existe (`packages/meeko/src/server/runtime/sessions.ts`).
  - No queda claro que `requireUser()` sólo funciona en el nivel superior de `<script server>` y en el middleware de rutas de servidor, que en API y RPC lanza `MEEK073`, y que omite `?next` cuando la página actual ya es la de inicio de sesión.
  - El `purpose` de un token de un solo uso debe empezar por letra o dígito; la documentación sólo enumera los caracteres permitidos.
- **Por qué:** son los puntos donde es fácil escribir código que compila y falla en ejecución.
- **Prioridad:** media.

### Faltan dos códigos en la tabla de estabilidad

- **Qué:** `MEEK_CONFIG` y `MEEK_UNUSED_CLASS` están definidos en el servidor de lenguaje (`packages/meeko/src/language-server/diagnostics.ts`) y no aparecen en `docs/stability.md`.
- **Por qué:** la tabla se presenta como la lista completa de diagnósticos.
- **Prioridad:** baja.

### El cambio de color contextual de UI no figura como incompatible

- **Qué:** el CHANGELOG de `@meekojs/ui` 1.15 lo marca como incompatible para quien personaliza el tema, pero la tabla de excepciones de `docs/stability.md` sólo recoge los espacios en blanco de la plantilla y el middleware de los layers.
- **Por qué:** quien actualice un tema propio no lo verá en la lista de cambios que requieren acción.
- **Prioridad:** media.

### No hay guía de migración de la 1.9 a la 1.11 ni de la 1.13 a la 1.15

- **Qué:** existen `migration-1.0.md` a `migration-1.8.md` y `migration-1.12.md`. La 1.15 trae un cambio incompatible (espacios en blanco) cuya migración sólo está en el CHANGELOG.
- **Por qué:** los proyectos que se migran a Meeko y saltan varias versiones no tienen un sitio único que consultar.
- **Prioridad:** media.

## 2026-12-07 — Página de panel con periodo en la URL e iconos dinámicos

### `meeko check` no avisa de una señal de sólo lectura pasada a `model`

- **Qué:** un componente con `model` (por ejemplo `UISegmentedControl`) recibió una señal que no se podía escribir y la página respondió 500 al renderizar, aunque `meeko check` y el build pasaban. `useSearchParam` ya devuelve una señal escribible (`Signal<T>`), así que hay que reproducir el caso para saber de dónde venía la señal; sigue faltando un diagnóstico que compare la señal pasada a `model` (por ejemplo un `computed`) con la `Signal<T>` que necesita.
- **Por qué:** el error sólo aparece al abrir la página; enlazar un control a una señal derivada es un caso frecuente (filtros, periodos, pestañas).
- **Prioridad:** alta.

## 2026-12-07 — Monitorización de errores en el dashboard

### Estadísticas de rendimiento junto a los errores

- **Qué:** la fase siguiente a la de errores: que `@meekojs/meeko` envíe también la latencia de las peticiones del servidor (percentiles por ruta) y las Web Vitals del navegador (LCP, INP, CLS) al mismo endpoint de monitorización, agregadas antes de enviarse, y que el dashboard las muestre por proyecto y ruta.
- **Por qué:** los errores dicen qué falla, pero no qué va lento; con el reporter, la clave por proyecto y el canal del navegador ya hechos, sólo falta el agregado y la pantalla.
- **Prioridad:** media.

### Servidores MCP nativos con `defineMcpServer`

- **Qué:** una forma nativa de declarar un servidor MCP en una app (`server/mcp/*.ts` o `defineMcpServer({ tools })`), con herramientas validadas por Standard Schema (como `defineRpc`), autenticación por token comparado en tiempo constante, rechazo de peticiones con `Origin` y límite por cliente. Hoy el dashboard lo monta a mano con `@modelcontextprotocol/sdk` y Zod sobre `defineApiRoute`.
- **Por qué:** el SDK sólo acepta Zod, mientras el resto de Meeko valida con Valibot, y cada app repetiría el token, el `Origin` y los `405` de `GET` y `DELETE`.
- **Ampliación (2026-12-08):** que incluya, opcional, el servidor OAuth 2.1 que piden Claude y ChatGPT para un conector remoto: metadatos RFC 9728 y RFC 8414 (con `authorization_response_iss_parameter_supported`), registro dinámico RFC 7591, PKCE S256, página de consentimiento sobre la sesión de `useAuth`, tokens firmados por tipo, renovación de un solo uso con revocación de la familia si se reutiliza, revocación RFC 7009 y lista de hosts de `redirect_uri` (`claude.ai`, `claude.com`, `chatgpt.com`, loopback). La app solo aportaría un `canUseMcp(user)` y sus herramientas. Hoy hay unas 2.000 líneas de esto escritas a mano en una app y una segunda app las va a necesitar.
- **Ampliación (2026-12-08, 2):** que el `inputSchema` de cada herramienta salga de su Standard Schema con la misma opción `toJsonSchema` que ya acepta `openapi` (`packages/meeko/src/server/api/openapi.ts`). La app escribió a mano un conversor de Valibot a JSON Schema de unas 115 líneas solo para eso. El servidor MCP, el OAuth y ese conversor se están copiando ahora a la segunda app.
- **Ampliación (2026-12-08, 3):** la segunda app ya lo tiene escrito con otra base: códigos, tokens y clientes en tablas SQL (solo hashes SHA-256), un permiso por usuario que se vuelve a comprobar en cada petición, herramientas con nivel de acceso (`admin` / `member`) filtradas en `tools/list` y unas 1.000 líneas entre servidor, OAuth y rutas. Con dos copias distintas, el módulo debería aceptar un almacén (memoria o SQL) y un `canUseMcp(user)` en vez de fijar uno.
- **Prioridad:** media (antes baja).

## 2026-12-07 — Sitio con PostgreSQL desplegado con Docker

### Publicar en npm los componentes de UI que ya usan las apps enlazadas

- **Qué:** `UINumberInput`, `UIStatusDot` y `UIHeaderItem` (y el campo `strong` de los enlaces de `UIFooter`) existen en el repo pero no en `@meekojs/ui` 1.15.0 de npm. Una app que los usaba pasaba `meeko check` en local y falló al construir la imagen de producción; hubo que sustituir `UINumberInput` por un campo numérico propio. Relacionado con «La versión de `@meekojs/ui` sigue en 1.15.0…».
- **Por qué:** desarrollo y producción compilan contra APIs distintas sin ningún aviso. Además de publicar, ayudaría que `meeko check` avisara al usar un símbolo `@since` posterior a la versión declarada en `package.json`.
- **Prioridad:** alta.

### `auth.user` antes de `services` en `defineServerRuntime` rompe la inferencia de `context.services`

- **Qué:** si `auth.user` usa parámetros (`({ session }) => …`) y va escrito antes de `services` en el objeto, TypeScript fija `Services` como `unknown` al inferir de izquierda a derecha; con `services` primero funciona. Ni `NoInfer` ni dividir los genéricos lo evitan. Desde 2026-12-10 hay una prueba (`services-types.test.ts`) y una nota en el JSDoc; falta un arreglo que no dependa del orden: un diagnóstico, o separar `services` de `auth` en la API.
- **Por qué:** el error aparece lejos (en cada `context.services` de las rutas) y la causa, el orden de dos claves, no se adivina.
- **Prioridad:** media.

### Una clase de Tailwind construida por interpolación en una receta no se pinta y nada avisa

- **Fecha:** 2026-12-07.
- **Qué:** una receta de `theme.ts` que compone una clase con una plantilla (`` `${state}:bg-ui-surface` ``) llega al HTML, pero Tailwind lee el código fuente y no genera su CSS. Falta una regla de `@meekojs/eslint-plugin` (repositorio `meekojs/eslint-plugin`) que rechace las plantillas con interpolación dentro de las cadenas de clases de `defineTheme` y de los `class` de un `.meeko`.
- **Por qué:** las pruebas de recetas comprueban los nombres de clase y pasan; el fallo sólo se ve en el navegador. Compartir el aspecto de un estado entre componentes con selectores distintos (`has-checked`, `[&[aria-current]]`) invita a escribirlo así.
- **Prioridad:** media.

### Enlaces de salida con seguimiento y lista permitida

- **Qué:** un helper para rutas `/go/<slug>` que solo redirige a destinos guardados (sin open redirect), añade un id de clic y parámetros de origen, y registra el clic sin IP ni user agent; más la función pura que decide si un enlace sale directo o por el redirector con `rel="sponsored nofollow noopener"`.
- **Por qué:** es genérico para cualquier sitio con enlaces de afiliado o campañas, y fácil de hacer mal (redirecciones abiertas, datos personales).
- **Prioridad:** baja.

## 2026-12-07 — CI, tareas periódicas y formularios con transformaciones

### Tareas periódicas en el servidor

- **Qué:** una forma nativa de declarar tareas periódicas (`server/tasks/*.ts` o `defineTask({ every, run })`) que el runtime arranque y pare con el servidor, que no corra durante el prerender y que se pueda lanzar a mano desde la CLI. Hoy una app la monta con `setInterval` y `unref()` en `server/runtime.ts` y se acuerda de pararla en `close`.
- **Por qué:** retención de datos, limpieza de sesiones y sincronizaciones son comunes en casi todas las apps con base de datos.
- **Prioridad:** media.

### El ESLint de npm necesita TypeScript 6 en la raíz de la app

- **Qué:** con `@meekojs/eslint-plugin` 1.15.0 instalado de npm, `eslint-plugin-unused-imports` hace que typescript-eslint tome el `typescript` de la raíz de la app; si la app declara TypeScript 7, ESLint se para con «typescript-eslint does not support TS 7.0». Con el plugin enlazado no pasa, porque resuelve desde el repositorio de Meeko. La salida actual es declarar en la raíz `typescript: npm:@typescript/typescript6@6.0.2`, como hace Meeko. Falta documentarlo en la plantilla y en `tooling.md`, o que el plugin aporte también `@typescript-eslint/eslint-plugin` como dependencia propia de `unused-imports`.
- **Por qué:** una app que compila y pasa el lint en local falla en CI en cuanto instala Meeko de npm.
- **Prioridad:** media.

## 2026-12-07 — Plantillas de pantalla completa en UI

### El router no devuelve arriba el scroll de un contenedor

- **Qué:** al navegar, el router llama a `window.scrollTo` (`packages/meeko/src/app/runtime/router.ts`) y la memoria de scroll guarda sólo la posición de la ventana. Con `<UILayoutDashboard scroll="main">`, donde quien se desplaza es `<main>`, la página nueva se queda en la posición de la anterior y «atrás» no la restaura. Falta una forma de declarar el contenedor que se desplaza (un atributo como `data-meeko-scroll`, o una opción del router) para que el salto arriba y la memoria lo usen.
- **Por qué:** los armazones a la altura de la ventana (panel con tabla, chat) son justo los que necesitan un `<main>` con scroll propio.
- **Prioridad:** media.

### La zona `header` de `UILayoutDefault` puede anular el `sticky` de `UIHeader`

- **Qué:** `UILayoutDefault` envuelve el snippet `header` en un `div` de su misma altura, y un elemento `sticky` no puede salir de su padre: falta comprobar en el navegador si `<UIHeader>` (sticky por defecto) se queda arriba dentro de esa zona. Si no, la zona debe ser la que se pega, como en `UILayoutLanding`.
- **Por qué:** es la combinación que enseña la documentación de `UILayoutDefault`. Sin verificar.
- **Prioridad:** media.

### Mejoras de `UISection`

- **Qué:**
  - Que `UILayoutLanding` con `overlay` exponga el alto de la cabecera a su `<main>` y la primera `UISection` lo sume sola, sin `offsetHeader`.
  - Tokens públicos para los pasos de `padding`, compartidos con `UIPage` y `UISectionHeader` (`headingId` y `variant="inverse"` existen desde 1.18).
- **Por qué:** quitan los últimos ajustes manuales que quedan al montar una landing.
- **Prioridad:** baja.

### Aviso cuando una clase usa `var(--spacing)`

- **Qué:** el tema de UI declara `--spacing` en línea, así que la variable no existe en el navegador: una clase arbitraria como `[--x:calc(var(--spacing)*12)]` compila, pasa las pruebas de SSR y vale 0 al pintarse. Falta una regla de `@meekojs/eslint-plugin` (repositorio `meekojs/eslint-plugin`; o una comprobación de `meeko check`) que la señale y proponga `var(--ui-space-1)`.
- **Por qué:** ocurrió al escribir `UISection` y sólo se vio en el navegador.
- **Prioridad:** media.

### Mejoras detectadas al escribir `UILayoutBlog`, `UILayoutAuth` y `UIComposer`

- **Qué:**
  - `maxRows` en `UITextarea` (`autoGrow` existe desde 1.18).
  - Saber dentro de un componente si el padre escucha un evento (`emit.hasListener('submit')` o similar): `UIComposer` no puede distinguir un envío nativo de uno con manejador y decide por la presencia de `action`.
  - Que `UISectionHeader` herede la alineación de su contenedor, para no pasar `align` a `UILayoutAuth` y al encabezado.
  - `UIPostMeta` (fecha, autor, tiempo de lectura) para el `heading` de `UILayoutBlog`, y un modo que convierta su `aside` en índice plegable bajo `desktop`.
  - Un envoltorio de documentación que acote al recuadro de la demo un armazón pensado para la ventana (`min-h-dvh`, `h-dvh`, `fixed`), en vez de adaptarlo a mano en cada página.
- **Por qué:** son los ajustes manuales y huecos de prueba que quedaron al cerrar la familia de plantillas.
- **Prioridad:** baja.

## 2026-12-07 — Auditoría de los componentes de `@meekojs/ui`

Lo que queda de la auditoría tras sus dos tandas de arreglos.

### Nombres desiguales en la API de los componentes

- **Qué:** desde 1.18 el cierre es `close` y el retardo `openDelay` en todos los componentes, con los nombres antiguos como alias obsoletos. Falta decidir qué nombre gana en el resto: el nombre accesible es `ariaLabel` en `Button`, `Toggle`, `SegmentedControl`, `Link` y `Container` y `label` en el resto; las clases del disparador son `triggerClass` o `ui.trigger` según el componente; el elemento activo es `current`, `active`, `value` o `page`. Unificarlo pide alias con aviso de obsolescencia, no un cambio directo.
- **Por qué:** hay que consultar el catálogo para cada componente en vez de deducir la API de uno ya conocido.
- **Prioridad:** media.

### Lo táctil está probado sólo con emulación

- **Qué:** la pulsación larga de `UIContextMenu`, el tooltip retenido de `UIChart`, las zonas seguras (`env(safe-area-inset-*)`) y el foco inicial de un modal con `pointer: coarse` se probaron en Chromium con emulación táctil; WebKit de Playwright no mantiene un toque. Falta comprobarlos en un iPhone y en un Android reales. `UICommandPalette` y `--ui-command-offset` (12vh) no llevan zonas seguras todavía.
- **Por qué:** son justo los comportamientos que más difieren entre un emulador y un dispositivo.
- **Prioridad:** media.

## 2026-12-08 — Pendientes del sistema de documentación

Quedaron al cerrar el plan que llevó la documentación a PostgreSQL y activó su agente de mantenimiento (`packages/docs-content`).

### Un documento nuevo que no pasa la compuerta se pierde

- **Qué:** la compuerta lo marca `rejected` y no lo guarda. Desde 2026-12-10 `check_proposals` y el prompt se lo dicen al agente; falta la opción completa: guardarlo como borrador revisable en el dashboard (toca el esquema y la moderación).
- **Por qué:** el trabajo de escribirlo se repite en la siguiente ejecución y nadie puede revisarlo en el dashboard.
- **Prioridad:** media.

### Los E2E del dashboard y del sitio se adaptaron sin ejecutarlos

- **Qué:** las suites `*.e2e.mjs` de `apps/dashboard` y `apps/meeko` se actualizaron para el nuevo origen de la documentación y para la página «Agente», pero no se han ejecutado desde entonces.
- **Por qué:** pueden estar rotas sin que ningún gate lo diga.
- **Prioridad:** media.

## 2026-12-08 — Preparación del release 1.16.0

### Subir la versión que declara el skill sin pasar por el dashboard

- **Qué:** una orden (`pnpm skill:bump <versión>` o un paso de `skill:build`) que actualice en la base la `mayor.menor` que declaran `SKILL.md` y las referencias, como una revisión más, y exporte después.
- **Por qué:** al subir el núcleo, `skill:check` falla en los nueve archivos escritos a mano hasta que alguien cambia la versión a mano en la base de producción y exporta. Es un paso manual en cada minor y bloquea `verify` y los gates de publicación.
- **Prioridad:** media.

### Los changelogs y `AGENTS.md` enlazan archivos de `docs/` que ya no existen

- **Qué:** los `CHANGELOG.md` de `@meekojs/meeko` y `@meekojs/ui` enlazan `../../docs/*.md` (`benchmarks.md`, `ui-api.md`, `stability.md`, `migration-1.8.md`…), y `AGENTS.md` y la cabecera de `IDEAS.md` remiten a `docs/roadmap.md`. Esos archivos se borraron al llevar la documentación a la base. Falta sustituirlos por las URL de `meekojs.com/docs` y decidir dónde vive el plan con fechas.
- **Por qué:** el changelog se publica en npm con enlaces rotos, y las instrucciones de los agentes apuntan a un archivo inexistente.
- **Prioridad:** baja.

### Comprobar que una entrada nueva no cae en una sección ya publicada del changelog

- **Qué:** una comprobación (en `verify` o en el job `test`) que falle si un commit añade líneas bajo una sección `## x.y.z — fecha` cuya etiqueta `vx.y.z` ya existe.
- **Por qué:** nueve entradas de `@meekojs/ui` posteriores a `v1.15.0` se escribieron bajo `## 1.15.0` y hubo que moverlas a mano al preparar la 1.16.0; sin revisarlo, la versión nueva se habría publicado sin anunciar sus armazones de página.
- **Prioridad:** media.

### `ci:local` da un fallo falso en WSL por las capturas visuales

- **Qué:** en `pnpm ci:local`, `packages/ui/tests/color-visual.e2e.mjs` compara con capturas tomadas en el runner de CI, así que en WSL difieren (un píxel de alto y hasta un 35 % de los píxeles) aunque el código sea el mismo que pasa en CI. Falta que las capturas visuales sólo se comparen en el entorno donde se generaron, o que `ci:local` las marque como omitidas.
- **Por qué:** al verificar un release en local hay que investigar un fallo que no dice nada del código.
- **Prioridad:** baja.

## 2026-12-07 — Analítica propia sin cookies en una app

### Paquete de analítica propia sin cookies

- **Qué:** generalizar las métricas de la documentación (`packages/docs-content/src/metrics`) en un módulo reutilizable (`@meekojs/analytics` o dentro de `@meekojs/meeko`): un plugin de cliente que envía la vista de cada página (también en navegación interna, con `app.route`), un `useToolAnalytics`/`trackEvent` para eventos con parámetros por tramos, un componente «¿Te ha sido útil?», un endpoint anónimo con esquema y `rateLimit`, tablas SQL con retención a totales mensuales y una pantalla de resumen. Sin cookies, almacenamiento ni identificadores, así que no necesita banner.
- **Por qué:** una app ya lo ha escrito a mano repitiendo lo que hace la documentación (normalizar rutas, detectar bots, filtrar datos personales); la siguiente lo copiaría otra vez.
- **Prioridad:** media.

### El cliente no puede saber si hay sesión: la meta `meeko-csrf-token` existe también sin ella

- **Qué:** documentar que la meta del token CSRF se emite también para visitantes anónimos, u ofrecer en plugins de cliente un indicador de sesión (`app.session.active` o `useAuth()` utilizable desde `definePlugin`).
- **Por qué:** es tentador usar la meta para no contar las visitas de los administradores, y falla en silencio; hubo que moverlo al servidor (`context.session.current` en el endpoint).
- **Prioridad:** baja.

## 2026-12-08 — Páginas de contenido bilingües generadas desde datos

### Colecciones de contenido tipadas por idioma

- **Qué:** un `defineCollection` (en `@meekojs/meeko` o un módulo `@meekojs/content`) para contenido escrito en archivos TypeScript o Markdown, con un esquema, un texto por idioma de i18n y una ruta dinámica que obtiene sola `sitemapEntries` (con `lastmod`), el `notFound()` del slug desconocido y la lista para el índice. Ejemplo: `defineCollection({ dir: 'shared/content/guides', schema: guideSchema, locales: ['en', 'es'], route: '/guides/[slug]' })`.
- **Por qué:** en un sitio con guías hubo que escribir a mano el índice de archivos, la búsqueda por slug, las entradas del sitemap, la comprobación de que existen los dos idiomas y las pruebas de longitud de título y descripción. Es el mismo patrón en cualquier blog o documentación bilingüe.
- **Prioridad:** media.

## 2026-12-08 — Panel de gastos con varias monedas y gráficos

### `UIChart` escribe el código de la moneda y sus ejes se pisan

- **Qué:** `UIChart` formatea `valueFormat` con el idioma de la app (`es`), así que `{ style: 'currency', currency: 'BOB' }` sale como `250 BOB` en lugar de `Bs 250` (lo que da `es-BO`). Además, los ticks del eje de valores no se descartan cuando no caben: en un gráfico de barras horizontal de unos 330 px, `200 BOB` y `250 BOB` se montan. Falta una opción `locale` (o `valueLocale`) y que el eje oculte los ticks que chocan.
- **Por qué:** obliga a quitar la moneda del eje y explicarla en el texto. Pasa con cualquier moneda cuyo símbolo depende de la región y en cualquier gráfico estrecho, como los de un panel en el móvil.
- **Prioridad:** media.

### Claves de API por cliente guardadas en la base de datos

- **Qué:** `parseApiKeys`, `apiClientFor` y `apiKeyAuth` (desde `1.18`) leen las claves de una variable de entorno. Falta la variante con base de datos: una tabla con una fila por cliente (marca, permisos, `lastUsedAt` y `revokedAt`) que guarda la clave sólo como SHA-256 y la busca por ese hash, y claves generadas con un prefijo reconocible (por ejemplo `dok_` + 32 bytes en base64url). Un `ApiKeyStore` con versión en memoria y en SQL, que `apiKeyAuth` acepte en lugar de la lista, cubriría los dos casos.
- **Por qué:** una segunda app guarda así las claves de sus socios para revocarlas o rotarlas sin desplegar de nuevo y para saber cuándo se usó cada una. Con la lista de la variable de entorno eso obliga a reiniciar la app.
- **Prioridad:** media.

### Una sola comparación en tiempo constante

- **Qué:** una utilidad compartida (por ejemplo `timingSafeEqual` en `@meekojs/meeko/server` o en `@meekojs/utils`) en lugar de las copias de `auth/oauth/encoding.ts` (cadenas) y `auth/webauthn/bytes.ts` (bytes), que `server/api-keys.ts` ya reutiliza desde `auth/webauthn`. Y usarla en la comprobación del token CSRF de `SessionManager.assertMutationAllowed`, que hoy compara con `!==`.
- **Por qué:** dos implementaciones de lo mismo pueden separarse, y una comparación de un secreto con `!==` puede revelar por el tiempo cuántos caracteres coinciden. En el CSRF el riesgo es bajo (el token es de una sesión y la red mete ruido), pero es el mismo patrón que se evita en las claves de API.
- **Prioridad:** baja.

## 2026-12-08 — Rutas de API para clientes sin sesión

### `UITable` que no ensancha su contenedor en móvil

- **Qué:** que la raíz de `UITable` (o la de `UIPageHeader` y las secciones) no aporte su ancho mínimo al contenedor, por ejemplo con `min-width: 0` o `contain: inline-size` en su envoltorio con desplazamiento.
- **Por qué:** en una página `grid` con una tabla ancha, la columna implícita del grid crece hasta el ancho mínimo de la tabla. A 390 px el título y la descripción se cortaban, aunque el documento no tuviera desplazamiento horizontal, porque el layout lo recorta. Se arregla con `grid-cols-1` en la página, pero es fácil de olvidar y la comprobación habitual (`scrollWidth` del documento) no lo detecta.
- **Prioridad:** media.

## 2026-12-08 — Servidor MCP, pruebas con base de datos y QA en el navegador

### Auxiliar de pruebas con un esquema temporal de PostgreSQL

- **Qué:** un `temporarySchema(t, { prefix, migrations })` para `node:test` que crea un esquema con nombre único, aplica las migraciones, devuelve la URL con `search_path` y lo borra en `t.after`. Que se niegue a correr contra una URL que no sea de desarrollo.
- **Por qué:** una app lo escribió a mano para dos archivos de pruebas (CRM y OAuth) que necesitan transacciones y restricciones reales. Copiarlo en cada proyecto arriesga olvidar la limpieza o apuntar a la base equivocada.
- **Prioridad:** baja.

### Diagnóstico cuando `<script server>` usa una utilidad que depende de autoimportaciones

- **Qué:** que `meeko check` señale en la página (con un código MEEK) la llamada a una función de `server/utils` cuyo archivo usa nombres autoimportados, o que esas autoimportaciones también funcionen en ese contexto. Hoy el error sale como `TS2304` dentro del archivo de la utilidad, sin mencionar la página.
- **Por qué:** en una app, mover una llamada de una ruta de API al bloque de servidor de una página rompió `meeko check` con errores en archivos que no se habían tocado. Costó encontrar la causa; se resolvió llamando a una ruta de API o con imports explícitos.
- **Prioridad:** media.

## 2026-12-09 — Componentes de `@meekojs/ui` con props enlazadas

### `UIButton` no actualizaba `color` ni `variant` enlazados (no reproducible)

- **Qué:** no reproducible a 2026-12-10. Con `bind:color` y `bind:variant` enlazados a una señal o a las props refrescadas de la página, las clases cambian en happy-dom (SSR + hidratación, `each`, `if`, dentro de `UICard`, modo `hot`) y en Chromium con el servidor de desarrollo (`refresh()`, `invalidate()` tras `useModal().confirm`, navegación en el cliente). `button.test.mjs` lo cubre para `UIButton`, `UIIconButton`, `UICopyButton` y `UIBadge`. El aspecto que se quedaba fijo (azul sólido) es el de por defecto, así que lo más probable es que la expresión enlazada diera `undefined`. Si vuelve a pasar, guardar la expresión exacta y reproducirlo con `hydrateGroup`.
- **Por qué:** era un fallo visual silencioso; sin la expresión original no se puede cerrar del todo.
- **Prioridad:** baja.

### `bindSpread` no tiene la rama `scope.fresh` de `bindAttribute`

- **Qué:** en `packages/meeko/src/app/runtime/renderer.ts`, `bindSpread` no escribe en su primera ejecución aunque el valor haya cambiado desde el SSR, a diferencia de `bindAttribute`. No ha dado ningún fallo en las pruebas (un `bind=` dentro de un `if` montado después funciona), pero conviene igualarlos o documentar por qué no hace falta.
- **Por qué:** es la sospecha que quedó al investigar el caso de `UIButton` con props enlazadas.
- **Prioridad:** baja.

## 2026-12-10 — `useModal` y diálogos anidados

### Abrir un modal en una sección desde la URL

- **Qué:** una opción para enlazar un modal a un parámetro de la URL (`?ajustes=facturacion`): abrirlo al cargar, quitar el parámetro y, opcionalmente, cerrarlo con «Atrás».
- **Por qué:** los enlaces externos (retorno de un pago, enlaces de auditoría) necesitan abrir un modal concreto; hoy se escribe a mano con `onMounted` + `history.replaceState`.
- **Prioridad:** baja.

### Componente `UIAccountSwitcher`: selector de cuenta u organización con búsqueda

- **Fecha:** 2026-12-10
- **Qué:** un componente para el lateral de un dashboard que muestra la cuenta activa (avatar, nombre, subtítulo) y abre un popover con la lista de cuentas, la marca de la actual, un buscador que aparece a partir de N elementos, estados de carga/error/sin resultados y una acción final («Crear…»). Carga diferida de la lista al abrir (`loadOnOpen`) y evento `choose(item)`.
- **Por qué:** en una app multi-restaurante hubo que montarlo a mano sobre `UIPopover` con `anchor`, `UIInput`, `UISpinner` y `UISeparator`; es un patrón común en apps multi-tenant (Cloudflare, Vercel, Linear).
- **Prioridad:** media.
