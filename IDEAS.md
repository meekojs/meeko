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

## 2026-12-09 — Migración de una app de la 1.10 a la 1.15 y su paso a producción

### Variables de entorno obligatorias que sólo fallan al usarse

- **Qué:** una forma de declarar las variables que la app necesita en producción con un esquema (por ejemplo `env` en `defineServerRuntime` o en `meeko.config.ts`) que `meeko start` valide al arrancar, con un error que diga qué variable falta o no cumple el formato, sin mostrar su valor.
- **Por qué:** una clave de cifrado de 32 bytes en base64 tenía en producción un valor de 20 caracteres. La app arrancaba y pasaba el healthcheck; sólo fallaba al activar la función que la usaba, y nadie lo vio en meses. Hoy cada app comprueba sus variables a mano y tarde.
- **Prioridad:** media.

### No hay codemod para el cambio de apariencia de UI de la 1.12

- **Qué:** un `meeko migrate ui-1.12` (o un codemod documentado) que pase `tone` a `color` (`accent` a `primary`), `variant="primary|secondary"` de `UIButton`/`UILink` a `solid`/`surface`, añada `color="neutral"` a los botones `outline` y `ghost` que no lo tienen (el color por defecto pasó a `primary`), cambie `UIEmpty variant="panel"` por `layout="panel"` y renombre `UITone`.
- **Por qué:** subir una app de unos 110 archivos `.meeko` dio 440 errores de tipos. Se resolvió con un script propio de unas 90 líneas; cada app que suba de versión lo volverá a escribir. Además, que un `outline` sin `color` pase a verse azul no lo detecta `meeko check`: sólo se ve en el navegador.
- **Prioridad:** media.

### Una petición que el cliente aborta se registra como error interno

- **Qué:** cuando el navegador cancela una petición en curso (navegación, recarga), el `AbortError` llega a `onError` de `defineServerRuntime` como un error interno. Debería tratarse como cancelación: no pasar por `onError` o llegar marcado, y no contar como `500`.
- **Por qué:** ensucia los registros y la monitorización de errores con fallos que no lo son; en desarrollo aparece con cada recarga rápida.
- **Prioridad:** baja.

### El aviso de hoja de estilos desactualizada sale justo después de regenerarla

- **Qué:** con `meekoSortClasses: "stylesheet"`, el plugin de Prettier avisa de que `.meeko/styles/main.css` es anterior a `app/styles/main.css` aunque `meeko styles .` acabe de escribirla en el mismo script (`meeko styles . && prettier --check .`). Probablemente compara fechas de modificación que no cambian cuando el contenido es el mismo.
- **Por qué:** el aviso aparece en cada `lint` y enseña a ignorarlo.
- **Prioridad:** baja.

### Las recargas de Vite al reoptimizar dependencias borran los formularios

- **Qué:** tras actualizar paquetes, la primera visita en `meeko dev` reoptimiza dependencias por partes (`@meekojs/meeko/framework`, luego `@meekojs/meeko`, luego `valibot`) y recarga la página tres veces. Falta que el módulo de Vite de Meeko declare en `optimizeDeps.include` los puntos de entrada propios y los de los paquetes que usa la app, para optimizarlos al arrancar.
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

### Los snippets de `UITabs` y `UIResizable` están mal nombrados en `ui-api.md`

- **Qué:** `docs/en/ui-api.md` escribe `<key>` como marcador del snippet; los nombres reales son `panel-<value>` (`UITabs`) y `panel-<id>` (`UIResizable`).
- **Por qué:** la referencia se genera, así que conviene corregirlo en el generador o en el JSDoc de origen.
- **Prioridad:** baja.

## 2026-12-07 — Catálogo generado del skill

### El catálogo de componentes ya no dice los valores de las variantes ni la forma de `items`

- **Qué:** `plugins/meeko/skills/meeko/references/ui-components.md` se genera y lista los nombres de las props, los modelos, los snippets y los eventos, pero no sus tipos. Antes, escrito a mano, decía por ejemplo los valores de `variant` de `UISteps` o la forma de sus `items`. Quedan 20 KB de margen para añadir el tipo de las props cuyo tipo es una unión corta de literales o un array de objetos.
- **Por qué:** sin el tipo, un agente tiene que abrir `UI<Name>Props` para saber qué valores acepta una prop.
- **Prioridad:** baja.

## 2026-12-07 — Migración de un sitio a los componentes de UI 1.16

### El Tailwind Merge de UI toma por colores los tamaños de texto del proyecto

- **Qué:** una utilidad de tamaño definida por el proyecto (por ejemplo `text-body` o `text-lead` en su `@theme`) pasada en `class` o `ui` de un componente `UI*` se fusiona como si fuera un color y elimina el color de la receta (`text-ui-muted`). Hoy hay que escribir `text-(length:--mi-token)`. Falta una opción en `ui` de `meeko.config.ts` para registrar los tamaños propios en el Tailwind Merge de UI.
- **Por qué:** el fallo es silencioso: el texto pierde el color y nada avisa, ni `meeko check` ni el lint.
- **Prioridad:** alta.

### Los enlaces de `UIFooter` y `UIItem` no admiten precarga de datos

- **Qué:** `UILinkTarget` e `internal/ItemLink` no reenvían `prefetch` (`data-meeko-prefetch="data"`), así que un enlace de `UIFooter`, `UIHeader`, `UIItem` o `UISidebar` no puede pedir la precarga de datos de su ruta.
- **Por qué:** un proyecto que la usaba en su pie propio la pierde al pasar a `UIFooter`.
- **Prioridad:** media.

### El menú de pantallas estrechas de `UIHeader` no atrapa el foco ni tiene botón de cerrar

- **Qué:** el menú es un desplegable bajo la barra: no es modal, no retiene el foco, no tiene título ni botón de cerrar. Falta una opción para abrirlo como panel (`UIDrawer`), como hace `UISidebar`.
- **Por qué:** con muchos enlaces o una acción principal dentro, el usuario de teclado puede salir del menú sin cerrarlo.
- **Prioridad:** media.

### La versión de `@meekojs/ui` sigue en 1.15.0 con componentes marcados `@since 1.16.0`

- **Qué:** `packages/ui/package.json` dice 1.15.0 y el CHANGELOG tiene la sección «1.16.0 — sin publicar» con diez componentes nuevos.
- **Por qué:** un proyecto enlazado no puede distinguir por la versión si su copia de UI ya los tiene.
- **Prioridad:** baja.

## 2026-12-07 — Página de panel con periodo en la URL e iconos dinámicos

### `meeko check` no avisa de una señal de sólo lectura pasada a `model`

- **Qué:** un componente con `model` (por ejemplo `UISegmentedControl`) recibe la señal de `useSearchParam`, que no se puede escribir. `meeko check` y el build pasan, y la página responde 500 al renderizar. Falta un diagnóstico que compare el tipo de la señal con el que `model` necesita, o que `useSearchParam` devuelva una señal escribible que navegue al cambiar.
- **Por qué:** el error sólo aparece al abrir la página; enlazar un control al parámetro de la URL es un caso frecuente (filtros, periodos, pestañas) y hoy obliga a una señal intermedia con un `effect`.
- **Prioridad:** alta.

### Un icono dinámico que falta en `icon.include` se pinta vacío sin avisar

- **Qué:** `<UIIcon bind:name>` con un nombre que no está en `icon.include` de `meeko.config.ts` no dibuja nada, y ni `meeko check` ni el build ni el servidor de desarrollo lo dicen. Bastaría un aviso en desarrollo con el nombre que falta y la línea que hay que añadir.
- **Por qué:** el hueco sólo se ve mirando la interfaz; al añadir una entrada a un menú definido por datos es fácil olvidar la lista.
- **Prioridad:** media.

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

### `UICodeBlock` no puede partir las líneas sin volverse un registro

- **Qué:** una opción `wrap` en `UICodeBlock` (`packages/ui/src/app/components/CodeBlock/`) que parta las líneas largas (`white-space: pre-wrap`) sin cambiar nada más. Hoy sólo lo hace `mode="log"`, que además pone `role="log"` y quita el botón de copiar por defecto, así que para un texto que se lee y se copia hay que forzarlo con `:global(pre)` desde la página.
- **Por qué:** un bloque de prosa o de instrucciones (como la tarea para un agente) se sale por la derecha en móvil, y `role="log"` anuncia como región viva algo que no cambia.
- **Prioridad:** baja.

## 2026-12-07 — Sitio con PostgreSQL desplegado con Docker

### `meeko build` detecta `redis` a través de `NODE_PATH` y falla con paquetes enlazados

- **Qué:** con `@meekojs/*` enlazados (`link:../meeko/...`), el shim de pnpm del binario `meeko` pone `NODE_PATH` hacia `node_modules` del repo de Meeko, y el build encuentra allí `redis` y falla como si la app lo usara. Ejecutar el CLI con `node node_modules/@meekojs/meeko/<bin> build .` lo evita. La detección debería resolver desde la raíz de la app e ignorar `NODE_PATH`.
- **Por qué:** `pnpm build` falla en local en cualquier app enlazada que no use Redis, mientras que en Docker (instalado de npm) compila bien.
- **Prioridad:** alta.

### Publicar en npm los componentes de UI que ya usan las apps enlazadas

- **Qué:** `UINumberInput`, `UIStatusDot` y `UIHeaderItem` (y el campo `strong` de los enlaces de `UIFooter`) existen en el repo pero no en `@meekojs/ui` 1.15.0 de npm. Una app que los usaba pasaba `meeko check` en local y falló al construir la imagen de producción; hubo que sustituir `UINumberInput` por un campo numérico propio. Relacionado con «La versión de `@meekojs/ui` sigue en 1.15.0…».
- **Por qué:** desarrollo y producción compilan contra APIs distintas sin ningún aviso. Además de publicar, ayudaría que `meeko check` avisara al usar un símbolo `@since` posterior a la versión declarada en `package.json`.
- **Prioridad:** alta.

### `auth.user` en `defineServerRuntime` rompe la inferencia de `context.services`

- **Qué:** al añadir `auth.user` en `server/runtime.ts`, TypeScript deja de inferir los servicios y `usePage().context.services` pasa a `unknown`. Hay que escribir `defineServerRuntime<Env, Services>(...)` a mano y declarar `MeekoUser`.
- **Por qué:** es el caso típico de una app con login y base de datos, y el error aparece lejos de la causa.
- **Prioridad:** media.

### Una clase de Tailwind construida por interpolación en una receta no se pinta y nada avisa

- **Fecha:** 2026-12-07.
- **Qué:** una receta de `theme.ts` que compone una clase con una plantilla (`` `${state}:bg-ui-surface` ``) llega al HTML, pero Tailwind lee el código fuente y no genera su CSS. Falta una regla de `@meekojs/eslint-plugin` (repositorio `meekojs/eslint-plugin`) que rechace las plantillas con interpolación dentro de las cadenas de clases de `defineTheme` y de los `class` de un `.meeko`.
- **Por qué:** las pruebas de recetas comprueban los nombres de clase y pasan; el fallo sólo se ve en el navegador. Compartir el aspecto de un estado entre componentes con selectores distintos (`has-checked`, `[&[aria-current]]`) invita a escribirlo así.
- **Prioridad:** media.

### `UISegmentedControl` no tiene `radius`

- **Fecha:** 2026-12-07.
- **Qué:** el radio de la pista sólo se cambia con una clase en `ui.options`; los segmentos lo heredan. Una variante `radius` (`none`…`full`, como `UIButton` y `UIToggleGroup`) y su valor en `ui.defaults.segmentedControl` lo harían sin clases, también en `UIRadioGroup layout="segmented"` y `UINavigationTabs layout="segmented"`.
- **Por qué:** el resto de controles ya eligen su radio con una prop; una aplicación con botones `radius="full"` tiene que acordarse de la clase en cada control segmentado.
- **Prioridad:** baja.

### `definePage({ load })` tipa `context` como `unknown`

- **Qué:** dentro de `load`, `context` no tiene tipo, así que para leer `services` hay que usar `getRequestContext()` de `@meekojs/meeko/server`.
- **Por qué:** obliga a un rodeo no documentado para lo más común que hace un loader.
- **Prioridad:** media.

### Stores de auth sobre SQL plano

- **Qué:** stores de sesiones, límites de intentos y tokens de un solo uso sobre un cliente SQL mínimo (`query(text, params)`), con su migración de ejemplo, para apps con PostgreSQL y sin Redis ni Prisma. Hay una implementación probada en una app (unas 200 líneas) lista para generalizar.
- **Por qué:** hoy cada app con PostgreSQL los reescribe; encaja con la regla de servicios de datos compartidos sin Redis por proyecto.
- **Prioridad:** media.

### Enlaces de salida con seguimiento y lista permitida

- **Qué:** un helper para rutas `/go/<slug>` que solo redirige a destinos guardados (sin open redirect), añade un id de clic y parámetros de origen, y registra el clic sin IP ni user agent; más la función pura que decide si un enlace sale directo o por el redirector con `rel="sponsored nofollow noopener"`.
- **Por qué:** es genérico para cualquier sitio con enlaces de afiliado o campañas, y fácil de hacer mal (redirecciones abiertas, datos personales).
- **Prioridad:** baja.

## 2026-12-07 — CI, tareas periódicas y formularios con transformaciones

### `useForm` envía el valor ya validado y el servidor lo valida otra vez

- **Qué:** con `schema` y `action`, `useForm` publica la salida del esquema, y la ruta vuelve a pasarla por el mismo esquema. Un `v.transform(Number)` sobre un campo de texto hace que el cliente valide bien y el servidor responda `400` («Expected string but received 12.5»). Hoy hay que dejar el campo como texto y convertirlo en el handler. Falta decidir si el cliente envía la entrada en vez de la salida, avisar con un diagnóstico cuando el esquema transforma, o documentarlo en `forms.md`.
- **Por qué:** importes y fechas son los campos que más se transforman, y el error sólo aparece al enviar desde el navegador; las pruebas del esquema pasan.
- **Prioridad:** alta.

### Tareas periódicas en el servidor

- **Qué:** una forma nativa de declarar tareas periódicas (`server/tasks/*.ts` o `defineTask({ every, run })`) que el runtime arranque y pare con el servidor, que no corra durante el prerender y que se pueda lanzar a mano desde la CLI. Hoy una app la monta con `setInterval` y `unref()` en `server/runtime.ts` y se acuerda de pararla en `close`.
- **Por qué:** retención de datos, limpieza de sesiones y sincronizaciones son comunes en casi todas las apps con base de datos.
- **Prioridad:** media.

### El ESLint de npm necesita TypeScript 6 en la raíz de la app

- **Qué:** con `@meekojs/eslint-plugin` 1.15.0 instalado de npm, `eslint-plugin-unused-imports` hace que typescript-eslint tome el `typescript` de la raíz de la app; si la app declara TypeScript 7, ESLint se para con «typescript-eslint does not support TS 7.0». Con el plugin enlazado no pasa, porque resuelve desde el repositorio de Meeko. La salida actual es declarar en la raíz `typescript: npm:@typescript/typescript6@6.0.2`, como hace Meeko. Falta documentarlo en la plantilla y en `tooling.md`, o que el plugin aporte también `@typescript-eslint/eslint-plugin` como dependencia propia de `unused-imports`.
- **Por qué:** una app que compila y pasa el lint en local falla en CI en cuanto instala Meeko de npm.
- **Prioridad:** media.

## 2026-12-07 — Plantillas de pantalla completa en UI

### Reparto entre `UIPage` y la familia `UILayout*`

- **Qué:** desde 1.16 existen `UILayoutDashboard`, `UILayoutLanding`, `UILayoutBlog`, `UILayoutChat` y `UILayoutAuth`, además de `UILayoutDefault`. `UIPage` conserva su prop `layout="docs" | "dashboard" | "landing"`, que cubre parte de lo mismo. Falta decidir si `UIPage` queda como la estructura interior de una página de documentación (y se retiran sus layouts `dashboard` y `landing`), o si se absorbe en un `UILayoutDocs`.
- **Por qué:** dos formas de montar un panel o una landing confunden a quien llega y a los agentes que leen el skill.
- **Prioridad:** media.

### El router no devuelve arriba el scroll de un contenedor

- **Qué:** al navegar, el router llama a `window.scrollTo` (`packages/meeko/src/app/runtime/router.ts`) y la memoria de scroll guarda sólo la posición de la ventana. Con `<UILayoutDashboard scroll="main">`, donde quien se desplaza es `<main>`, la página nueva se queda en la posición de la anterior y «atrás» no la restaura. Falta una forma de declarar el contenedor que se desplaza (un atributo como `data-meeko-scroll`, o una opción del router) para que el salto arriba y la memoria lo usen.
- **Por qué:** los armazones a la altura de la ventana (panel con tabla, chat) son justo los que necesitan un `<main>` con scroll propio.
- **Prioridad:** media.

### `UILayoutDashboard` siempre pinta un `<main>`

- **Qué:** una prop (`mainAs`, o `as` para el contenedor) que permita pintar un `<div>` en lugar de `<main>` cuando el armazón se enseña dentro de otra página, como en la demostración de la web de UI, que hoy anida dos landmarks `main`.
- **Por qué:** dos `main` en un documento confunden a los lectores de pantalla; sólo afecta a demos y vistas previas.
- **Prioridad:** baja.

### Composable `useScrolled`

- **Qué:** `useScrolled(target?, options?)` devuelve una señal booleana que dice si la página (o un contenedor) se ha desplazado, con un centinela y un `IntersectionObserver` que se libera al desmontar. `UILayoutLanding` lo implementa hoy dentro del componente para `data-scrolled`.
- **Por qué:** sirve igual para una cabecera con sombra al desplazar, un botón de volver arriba o una barra de acciones; candidato a `@meekojs/utils` o a los composables de UI.
- **Prioridad:** baja.

### La zona `header` de `UILayoutDefault` puede anular el `sticky` de `UIHeader`

- **Qué:** `UILayoutDefault` envuelve el snippet `header` en un `div` de su misma altura, y un elemento `sticky` no puede salir de su padre: falta comprobar en el navegador si `<UIHeader>` (sticky por defecto) se queda arriba dentro de esa zona. Si no, la zona debe ser la que se pega, como en `UILayoutLanding`.
- **Por qué:** es la combinación que enseña la documentación de `UILayoutDefault`. Sin verificar.
- **Prioridad:** media.

### El auxiliar de pruebas de UI sólo autoimporta `useId`

- **Qué:** `packages/ui/tests/helpers/group-render.mjs` no resuelve otros autoimports (`onMounted`, `useElementRef`…): un componente que los use sin importarlos falla al renderizar en las pruebas, aunque funcione en una app.
- **Por qué:** obliga a importar a mano en el componente lo que el framework autoimporta, sólo para que la prueba pase.
- **Prioridad:** baja.

### Mejoras de `UISection`

- **Qué:**
  - Que `UILayoutLanding` con `overlay` exponga el alto de la cabecera a su `<main>` y la primera `UISection` lo sume sola, sin `offsetHeader`.
  - `headingId` (o `title`) que ponga el `aria-labelledby` de la banda sin escribirlo a mano.
  - Una variante `inverse` (texto sobre el color de primer plano) y tokens públicos para los pasos de `padding`, compartidos con `UIPage` y `UISectionHeader`.
- **Por qué:** quitan los últimos ajustes manuales que quedan al montar una landing.
- **Prioridad:** baja.

### Aviso cuando una clase usa `var(--spacing)`

- **Qué:** el tema de UI declara `--spacing` en línea, así que la variable no existe en el navegador: una clase arbitraria como `[--x:calc(var(--spacing)*12)]` compila, pasa las pruebas de SSR y vale 0 al pintarse. Falta una regla de `@meekojs/eslint-plugin` (repositorio `meekojs/eslint-plugin`; o una comprobación de `meeko check`) que la señale y proponga `var(--ui-space-1)`.
- **Por qué:** ocurrió al escribir `UISection` y sólo se vio en el navegador.
- **Prioridad:** media.

### Margen lateral calculado para columnas con scroll propio

- **Qué:** `UILayoutChat` centra los mensajes con un relleno `max(margen, (100% - ancho) / 2)` en vez de un contenedor, para que la barra de desplazamiento quede en el borde. El mismo patrón serviría como variante de `UIContainer` (o como utilidad del tema) para cualquier columna que se desplaza por su cuenta.
- **Por qué:** evita repetir el cálculo y sus ocho pasos de ancho en cada armazón.
- **Prioridad:** baja.

### Mejoras detectadas al escribir `UILayoutBlog`, `UILayoutAuth` y `UIComposer`

- **Qué:**
  - `UITextarea` con `autoGrow` y `maxRows`, sobre `field-sizing: content` y el ajuste de altura que hoy vive en `packages/ui/src/app/utils/composer.ts` (`composerFitHeight`).
  - Saber dentro de un componente si el padre escucha un evento (`emit.hasListener('submit')` o similar): `UIComposer` no puede distinguir un envío nativo de uno con manejador y decide por la presencia de `action`.
  - Un paso `xs` (unos 26 rem) en `--ui-container-*`: `UILayoutAuth` declara su propio ancho porque el menor contenedor mide 40 rem.
  - Que `UISectionHeader` herede la alineación de su contenedor, para no pasar `align` a `UILayoutAuth` y al encabezado.
  - `UIPostMeta` (fecha, autor, tiempo de lectura) para el `heading` de `UILayoutBlog`, y un modo que convierta su `aside` en índice plegable bajo `desktop`.
  - Un envoltorio de documentación que acote al recuadro de la demo un armazón pensado para la ventana (`min-h-dvh`, `h-dvh`, `fixed`), en vez de adaptarlo a mano en cada página.
- **Por qué:** son los ajustes manuales y huecos de prueba que quedaron al cerrar la familia de plantillas.
- **Prioridad:** baja, salvo `autoGrow`, media.

## 2026-12-07 — Auditoría de los componentes de `@meekojs/ui`

Lo que queda de la auditoría tras sus dos tandas de arreglos.

### Nombres desiguales en la API de los componentes

- **Qué:** al cerrar, `UIModal` emite `dismiss(reason)`, `UIDrawer` `close` y `UITooltip` y `UIMenu` nada; el retardo es `delay` en `Tooltip` y `Popover` y `openDelay` en `HoverCard`; el nombre accesible es `ariaLabel` en `Button`, `Toggle`, `SegmentedControl`, `Link` y `Container` y `label` en el resto; las clases del disparador son `triggerClass` o `ui.trigger` según el componente; el elemento activo es `current`, `active`, `value` o `page`. Unificarlo pide alias con aviso de obsolescencia, no un cambio directo, y decidir antes qué nombre gana en cada caso.
- **Por qué:** hay que consultar el catálogo para cada componente en vez de deducir la API de uno ya conocido.
- **Prioridad:** media.

### `size` en los controles que aún no lo tienen

- **Qué:** `UICheckbox`, `UISwitch`, `UISlider` y `UIDateRange` no aceptan `size`. `Input`, `NumberInput`, `Textarea`, `Select`, `Combobox` y `DatePicker` ya comparten `size`, `variant`, `color` y `radius`.
- **Por qué:** un formulario `sm` mezcla campos compactos con casillas e interruptores del tamaño normal.
- **Prioridad:** baja.

### `hideLabel` de `UICheckbox` deja el texto en el DOM

- **Qué:** con `hideLabel` la etiqueta sigue en la celda como texto oculto, así que `textContent`, copiar una tabla y Ctrl+F la recogen. Por eso las casillas de cada fila de `UIDataTable` siguen siendo un `<input>` con `aria-label` y no un `UICheckbox`. Una variante que escriba `aria-label` en vez del texto permitiría sustituirlas.
- **Por qué:** es la última casilla escrita a mano de la librería.
- **Prioridad:** baja.

### Aviso de «pestaña nueva» en el resto de enlaces

- **Qué:** `ItemLink` avisa a los lectores de pantalla de un `target="_blank"` sólo donde se activa (`announceNewTab`): `Header`, `Footer`, `Sidebar`, `NavigationTabs` y `NavigationTree`. Quedan sin aviso `Breadcrumb`, `Item`, `Attachment` y `LocaleSwitcher`; activarlo por defecto cambia el texto que leen sus pruebas.
- **Por qué:** el mismo enlace se anuncia distinto según el componente que lo pinta.
- **Prioridad:** baja.

### Lo táctil está probado sólo con emulación

- **Qué:** la pulsación larga de `UIContextMenu`, el tooltip retenido de `UIChart`, las zonas seguras (`env(safe-area-inset-*)`) y el foco inicial de un modal con `pointer: coarse` se probaron en Chromium con emulación táctil; WebKit de Playwright no mantiene un toque. Falta comprobarlos en un iPhone y en un Android reales. `UICommandPalette` y `--ui-command-offset` (12vh) no llevan zonas seguras todavía.
- **Por qué:** son justo los comportamientos que más difieren entre un emulador y un dispositivo.
- **Prioridad:** media.

## 2026-12-08 — Pendientes del sistema de documentación

Quedaron al cerrar el plan que llevó la documentación a PostgreSQL y activó su agente de mantenimiento (`packages/docs-content`).

### Tope de entrada de una ejecución del agente

- **Qué:** `maxRunInputTokens` cuenta la caché leída por su tamaño. La prueba real en desarrollo (2026-12-07, `claude-opus-5-5`) leyó unos 4 M de tokens de caché en 38 peticiones, justo el tope, y dejó trabajo para la siguiente ejecución. Contar la caché por su precio, no por su tamaño, daría más margen con el mismo gasto.
- **Por qué:** una ejecución cortada por el tope no mueve la base de comparación, así que la siguiente repite la revisión entera.
- **Prioridad:** alta.

### Un documento nuevo que no pasa la compuerta se pierde

- **Qué:** la compuerta lo marca `rejected` y no lo guarda, pero el agente cree que queda como borrador. Guardarlo como borrador o decírselo en `check_proposals`.
- **Por qué:** el trabajo de escribirlo se repite en la siguiente ejecución y nadie puede revisarlo en el dashboard.
- **Prioridad:** media.

### `translation_diff` no encuentra el original de una traducción adoptada

- **Qué:** una traducción que llegó de Git no tiene la revisión del original del que salió, así que el agente compara los textos enteros. Las guías grandes en inglés (`framework-api`, `ui-api`, `framework-configuration`) siguen desactualizadas.
- **Por qué:** comparar dos guías largas completas consume casi todo el tope de una ejecución.
- **Prioridad:** media.

### Comprobar por script los bloques de código de las traducciones

- **Qué:** una comprobación de la compuerta y de la salud que exija que los bloques de código de cada traducción sean idénticos a los de su original.
- **Por qué:** el agente encontró varias traducciones con cadenas y comentarios traducidos dentro del código; es una regla mecánica que no debería gastar tokens.
- **Prioridad:** media.

### Las reglas del skill no se aplican al publicar desde el dashboard

- **Qué:** `skillProblems` sólo se ejecuta en la compuerta del agente y en `skill:check`. Llevarlo a la publicación de un documento `skill` desde el dashboard.
- **Por qué:** una edición a mano puede publicar un archivo del skill que luego hace fallar `skill:check` al exportarlo.
- **Prioridad:** media.

### Los E2E del dashboard y del sitio se adaptaron sin ejecutarlos

- **Qué:** las suites `*.e2e.ts` de `apps/dashboard` y `apps/meeko` se actualizaron para el nuevo origen de la documentación y para la página «Agente», pero no se han ejecutado desde entonces.
- **Por qué:** pueden estar rotas sin que ningún gate lo diga.
- **Prioridad:** media.

### Lanzar el agente desde el dashboard de producción

- **Qué:** la página «Agente» puede lanzar una ejecución si el entorno del dashboard tiene `ANTHROPIC_API_KEY`; en producción no la tiene y sólo corre el cron.
- **Por qué:** tras revisar borradores conviene poder relanzarlo sin entrar en el servidor.
- **Prioridad:** baja.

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

### `redactPersonalData` y `magnitudeBucket` en `@meekojs/utils`

- **Qué:** `redactPersonalData(text: string): string` sustituye correos (también «nombre [at] dominio»), URLs con credenciales o con query, secuencias de 9 o más dígitos y palabras con aspecto de clave por `[removed]`; `magnitudeBucket(value: number): string` devuelve el orden de magnitud (`25_000` → `'10k-100k'`). Ejemplo: `redactPersonalData('Escríbeme a ana@example.com') // 'Escríbeme a [removed]'`. La documentación tiene una versión que detecta en lugar de sustituir (`sensitivePatterns` en `docs-content/src/metrics/shared.ts`).
- **Por qué:** todo texto libre que se guarda o se manda a una IA necesita este filtro, y reportar números por tramos evita guardar lo que el usuario escribió.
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

### `MEEK075` podría sugerir usar directamente el export del servidor

- **Qué:** cuando una página declara en `<script>` el mismo nombre que exporta `<script server>` (`const view = props.data.view`), el mensaje podría decir que el export ya está en el ámbito y basta con borrar la declaración.
- **Por qué:** el patrón `defineProps<{ data }>()` de otras páginas lleva a escribir esa línea; el mensaje actual solo propone renombrar.
- **Prioridad:** baja.

## 2026-12-08 — Enlaces con ruta variable y escala de acento en Tailwind

### `UIButton` (y `UILink`) con `to` de una unión de rutas

- **Qué:** `bind:to` con un valor tipado como unión de rutas estáticas (`'/tools/a' | '/tools/b'`) falla la comprobación de tipos (TS2345: se infiere una sola ruta), mientras que `MeekoLink` lo acepta.
- **Por qué:** obliga a imitar el estilo de botón sobre `MeekoLink` a mano cuando el destino depende de los datos (una categoría que elige su herramienta).
- **Prioridad:** media.

### La escala `--ui-accent-1…12` no existe como colores de Tailwind

- **Qué:** solo hay nombres semánticos (`ui-accent-text`, `ui-accent-soft`, `ui-accent-border`); clases como `bg-ui-accent-2` o `hover:border-ui-accent-8` no generan CSS y fallan en silencio. Opciones: exponer la escala (`--color-ui-accent-N`) o un diagnóstico de `meeko check`/ESLint para clases `ui-accent-<n>` inexistentes.
- **Por qué:** es fácil escribirlas por analogía con `tone-N` y el error solo se ve en el navegador.
- **Prioridad:** media.

## 2026-12-08 — Panel de gastos con varias monedas y gráficos

### `UIChart` escribe el código de la moneda y sus ejes se pisan

- **Qué:** `UIChart` formatea `valueFormat` con el idioma de la app (`es`), así que `{ style: 'currency', currency: 'BOB' }` sale como `250 BOB` en lugar de `Bs 250` (lo que da `es-BO`). Además, los ticks del eje de valores no se descartan cuando no caben: en un gráfico de barras horizontal de unos 330 px, `200 BOB` y `250 BOB` se montan. Falta una opción `locale` (o `valueLocale`) y que el eje oculte los ticks que chocan.
- **Por qué:** obliga a quitar la moneda del eje y explicarla en el texto. Pasa con cualquier moneda cuyo símbolo depende de la región y en cualquier gráfico estrecho, como los de un panel en el móvil.
- **Prioridad:** media.

### Formatear un día `YYYY-MM-DD` sin que la zona horaria lo mueva

- **Qué:** candidata para `@meekojs/utils`: `formatDay(day: string, options?: Intl.DateTimeFormatOptions & { locale?: string }): string`, que lee el día en UTC y lo formatea con `timeZone: 'UTC'`. Ejemplo: `formatDay('2026-12-08', { day: 'numeric', month: 'short' })` → `8 dic`. Junto a ella, `todayIn(timeZone)` → `'2026-12-08'` para el día actual en una zona.
- **Por qué:** una columna de sólo fecha (`@db.Date` en Prisma) llega como medianoche UTC, y formatearla con la zona del sitio (`America/La_Paz`, UTC−4) la muestra un día antes. Es un error fácil y se repite en cada proyecto con fechas sin hora.
- **Prioridad:** media.

### Utilidades de dinero en céntimos y de meses

- **Qué:** candidatas para `@meekojs/utils`, genéricas y probadas en un proyecto:
  - `splitAmount(totalCents: number, weights: number[]): number[]`, que reparte un importe entero por pesos con el método del mayor resto, para que la suma cuadre siempre. Ejemplo: `splitAmount(1000, [1, 1, 1])` → `[334, 333, 333]`.
  - `shiftMonth(month: string, delta: number): string` y `monthRange(month: string): { from: string; to: string }` sobre meses `YYYY-MM`. Ejemplo: `shiftMonth('2026-12', 1)` → `'2027-01'`.
  - `toCents(value: number): number` y `fromCents(cents: number): number`, que redondean bien (`toCents(0.1 + 0.2)` → `30`).
- **Por qué:** cualquier app con importes o informes mensuales las escribe a mano, y el reparto con redondeo suele hacerse mal (céntimos que se pierden o sobran).
- **Prioridad:** baja.

### La radio de `UISegmentedControl` queda fuera de la ventana y las pruebas no pueden marcarla

- **Qué:** en las pruebas de extremo a extremo, `getByRole('radio', { name }).check()` de Playwright falla con «Element is outside of the viewport», porque la radio oculta está fuera de la pantalla. Hay que pulsar la `<label>` que la contiene. Si la radio ocupara la propia opción con `opacity: 0` y `position: absolute; inset: 0`, seguiría accesible y se podría marcar directamente.
- **Por qué:** es la forma natural de probar el control por su rol, y la que recomienda Playwright. Hoy cada proyecto necesita un auxiliar propio.
- **Prioridad:** baja.

## 2026-12-08 — Piezas de servidor que una app comparte con otra

### Protección SSRF para URLs que da un tercero

- **Qué:** en `@meekojs/utils` (parte de servidor):
  - `isPublicAddress(ip: string): boolean`: la IP es de Internet, ni privada, ni local, ni reservada, en IPv4 e IPv6. Equivale a `ipaddress.ip_address(ip).is_global` de Python.
  - `publicUrlProblem(url: string, options?: { lookup?: (host: string) => Promise<readonly string[]>; protocols?: readonly string[] }): Promise<null | string>`: devuelve el motivo para no llamar a esa URL, o `null`. Exige HTTPS, ninguna credencial en la URL y que todas las IP resueltas sean públicas. `lookup` se puede sustituir en las pruebas.
  - Ejemplo: `const problem = await publicUrlProblem(body.callbackUrl); if (problem) throw new ApiError('INVALID_CALLBACK', 422, problem)`.
- **Por qué:** toda URL que llega de fuera (un `callback_url` de un socio, una página que propone un agente de IA, un webhook configurable) puede apuntar a la red interna. Una app ya lo tiene escrito a mano, con sus listas de redes reservadas. Otra app lo está copiando para comprobar las páginas que cita un agente. Equivocarse en una red es un fallo de seguridad.
- **Prioridad:** media.

### Claves de API por cliente para rutas de servidor a servidor

- **Qué:**
  - `parseApiKeys(raw: string, variable: string): readonly ApiClient[]` lee `nombre:clave,nombre:clave` de una variable de entorno. Exige claves de al menos 32 caracteres visibles y sin repetir, y sus errores nunca incluyen la clave.
  - `apiClientFor(clients: readonly ApiClient[], headers: Headers): string | null` devuelve el cliente de la petición. Acepta `X-API-Key` o `Authorization: Bearer` y compara el SHA-256 en tiempo constante, recorriendo todas las claves.
  - Encajaría como `authorize` reutilizable de `defineApiRoute`, por ejemplo `authorize: apiKeyAuth(clients)`, que deja el cliente en el contexto.
  - Ejemplo: `const client = apiClientFor(config.clients, request.headers); if (!client) throw new ApiError('UNAUTHORIZED', 401)`.
- **Variante con base de datos (2026-12-08):** la segunda app guarda las claves en una tabla (una fila por cliente con marca, permisos, `lastUsedAt` y `revokedAt`), solo como SHA-256, y las busca por ese hash. Las genera con prefijo reconocible (`dok_` + 32 bytes en base64url). Un `ApiKeyStore` con versión en memoria y en SQL cubriría los dos casos.
- **Por qué:** una misma app tiene dos APIs para socios con este patrón, y una segunda app necesita otra para que la primera le envíe datos. Meeko cubre sesiones y OAuth, pero no claves de servidor a servidor. Cada copia a mano arriesga una comparación que no sea en tiempo constante.
- **Prioridad:** media.

## 2026-12-08 — Rutas de API para clientes sin sesión

### `authorize` que entrega el sujeto al handler

- **Qué:** que `authorize` pueda devolver un objeto además de `true`/`false` (o que exista `authenticate(context)`), y que el handler lo reciba, por ejemplo en `locals` o en `auth`. Que pueda lanzar o devolver un `401` distinto del `403` por defecto.
- **Por qué:** una ruta con clave de API tuvo que lanzar `ApiError` desde `authorize` para distinguir `401` de `403`, y guardar el cliente en un `WeakMap` por contexto para leerlo en el handler. `locals` llega tarde porque corre después de validar la entrada, así que una petición sin clave recibe antes un `400` con los errores del esquema.
- **Prioridad:** media.

### Límite de peticiones propio con `Retry-After`

- **Qué:** exportar un `enforceRateLimit(context, key, { limit, window })` público que lance el mismo `429` que la opción `rateLimit`, con su cabecera `Retry-After`.
- **Por qué:** una ruta necesita dos límites: por dirección, con la opción `rateLimit`, y por cliente, después de identificarlo. El segundo se hizo con `sessions.rateLimit()` y un `ApiError('RATE_LIMITED', 429)` a mano, sin `Retry-After`. `RateLimitedError` no se exporta.
- **Prioridad:** baja.

### `UITable` que no ensancha su contenedor en móvil

- **Qué:** que la raíz de `UITable` (o la de `UIPageHeader` y las secciones) no aporte su ancho mínimo al contenedor, por ejemplo con `min-width: 0` o `contain: inline-size` en su envoltorio con desplazamiento.
- **Por qué:** en una página `grid` con una tabla ancha, la columna implícita del grid crece hasta el ancho mínimo de la tabla. A 390 px el título y la descripción se cortaban, aunque el documento no tuviera desplazamiento horizontal, porque el layout lo recorta. Se arregla con `grid-cols-1` en la página, pero es fácil de olvidar y la comprobación habitual (`scrollWidth` del documento) no lo detecta.
- **Prioridad:** media.

### `mailtoLink` en `@meekojs/utils`

- **Qué:** `mailtoLink(to: string, options?: { body?: string; cc?: string; subject?: string }): string`, que codifica cada parte. Ejemplo: `mailtoLink('ana@empresa.com', { subject: 'Tu consulta' })`.
- **Por qué:** una app la tiene con un nombre de su dominio (`diagnosticMailto`) y la reutiliza en otra pantalla; los paneles de contacto la necesitan siempre.
- **Prioridad:** baja.

### Cabeceras de seguridad y CSP por página

- **Qué:** que una página pueda declarar sus cabeceras de seguridad, por ejemplo `definePage({ frameAncestors: 'none' })` o `definePage({ contentSecurityPolicy: { 'frame-ancestors': ["'none'"] } })`, y que se apliquen también en `meeko dev`. Hoy `server.headers` por patrón solo vale en producción y no admite `Content-Security-Policy`, `server.contentSecurityPolicy` es global, y `context.responseHeaders` rechaza `content-security-policy`. Para que una sola página no se pueda enmarcar solo queda `X-Frame-Options` a mano desde `getRequestContext()`.
- **Por qué:** una pantalla de consentimiento OAuth o de pago tiene que impedir el clickjacking sin imponer `frame-ancestors 'none'` a toda la app, que puede enmarcar sus propias páginas (vistas previas, visores). Y lo que solo se aplica en producción no se puede comprobar en desarrollo.
- **Prioridad:** media.

## 2026-12-08 — Servidor MCP, pruebas con base de datos y QA en el navegador

### Leer el cuerpo con un límite de bytes, como API pública

- **Qué:** exportar `boundedText(request, limit)` (hoy interno en `packages/meeko/src/server/runtime/theme-endpoint.ts`) desde `@meekojs/meeko/server` o `@meekojs/utils`, con una variante `boundedJson`. Ejemplo: `const text = await boundedText(request, 64 * 1024); if (text === undefined) return new Response(null, { status: 413 })`.
- **Por qué:** un endpoint de OAuth (formularios `x-www-form-urlencoded`), uno JSON-RPC y un webhook que verifica la firma sobre el texto crudo no pueden usar `body` de `defineApiRoute` y leen el cuerpo a mano. Una app escribió su propio `readBodyText` con límite; sin límite, `request.text()` acepta cualquier tamaño.
- **Prioridad:** media.

### Auxiliar de pruebas con un esquema temporal de PostgreSQL

- **Qué:** un `temporarySchema(t, { prefix, migrations })` para `node:test` que crea un esquema con nombre único, aplica las migraciones, devuelve la URL con `search_path` y lo borra en `t.after`. Que se niegue a correr contra una URL que no sea de desarrollo.
- **Por qué:** una app lo escribió a mano para dos archivos de pruebas (CRM y OAuth) que necesitan transacciones y restricciones reales. Copiarlo en cada proyecto arriesga olvidar la limpieza o apuntar a la base equivocada.
- **Prioridad:** baja.

### Diagnóstico cuando `<script server>` usa una utilidad que depende de autoimportaciones

- **Qué:** que `meeko check` señale en la página (con un código MEEK) la llamada a una función de `server/utils` cuyo archivo usa nombres autoimportados, o que esas autoimportaciones también funcionen en ese contexto. Hoy el error sale como `TS2304` dentro del archivo de la utilidad, sin mencionar la página.
- **Por qué:** en una app, mover una llamada de una ruta de API al bloque de servidor de una página rompió `meeko check` con errores en archivos que no se habían tocado. Costó encontrar la causa; se resolvió llamando a una ruta de API o con imports explícitos.
- **Prioridad:** media.

### Marcador de hidratación terminada para las pruebas en el navegador

- **Qué:** un atributo en `<html>` (por ejemplo `data-meeko-hydrated`) o un evento `meeko:hydrated` cuando la página ya es interactiva, documentado para Playwright: `await page.waitForSelector('html[data-meeko-hydrated]')`.
- **Por qué:** en las pruebas de QA de una app, los clics antes de hidratar se perdían en silencio (formularios que se enviaban sin JavaScript o botones sin efecto). La única espera fiable fue `networkidle`, que es lenta y frágil.
- **Prioridad:** media.
