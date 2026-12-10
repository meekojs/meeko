# Ideas y mejoras pendientes

Candidatos a mejora detectados al usar Meeko o al revisar su documentación. No es un plan con fechas: el plan está en [docs/roadmap.md](docs/roadmap.md). Cada entrada lleva la fecha en que se detectó, qué falta o qué mejorar, por qué y una prioridad sugerida (alta, media o baja). Al resolver una, bórrala.

## 2026-12-10 — Migración de una app a `@meekojs/ui` 1.16

### `UILayoutAuth` no recibe el encabezado ni el pie de la página

- **Qué:** el armazón no admite contenido de la página (título, texto de ayuda, pie con enlaces), así que cada app escribe un componente envoltorio alrededor de `UILayoutAuth` por cada pantalla. Falta una forma de pasarle esos huecos como snippets, o un patrón documentado que evite repetir el envoltorio.
- **Por qué:** el envoltorio se copia en cada pantalla de acceso y es fácil que una quede con otro ancho o alineación que las demás.
- **Prioridad:** media.

### `UILayoutDashboard` no tiene una segunda fila en la cabecera

- **Qué:** el snippet `header` no admite una fila debajo del título para pestañas o una subcabecera. Hoy hay que poner `ui.header` con `flex-wrap` y un hijo con `basis-full`. Falta un snippet nativo (`tabs` o `subheader`) que lo resuelva.
- **Por qué:** las pestañas bajo el título de un panel son habituales, y cada app las monta con clases sueltas.
- **Prioridad:** media.

### `UIField` no tiene un atajo para un campo de `useForm`

- **Qué:** dado un `field` de `useForm`, cada app escribe un envoltorio que monta `UIField`, el snippet y el control adecuado según el tipo del campo. Falta un atajo que elija el control a partir del campo.
- **Por qué:** el mismo envoltorio, con las mismas decisiones de tipo y de error, se repite en cada formulario.
- **Prioridad:** media.

### `UINumberInput` sólo acepta `number | null` como modelo

- **Qué:** un campo de `useForm` guardado como cadena no puede enlazarse a `UINumberInput` sin convertir en cada cambio. Falta un `modelAs="string"` o un adaptador que haga esa conversión.
- **Por qué:** la conversión manual se repite en cada campo numérico y tiene que gestionar a mano los valores vacíos.
- **Prioridad:** media.

### `UISidebar` obliga a convertir el icono de cada ítem

- **Qué:** el icono de un ítem, y el snippet `icon`, se tipan como `string`, así que una app que usa nombres del catálogo debe hacer un cast a `UIIconProps['name']`. Falta tiparlo como `UIIconName | string` o hacerlo genérico.
- **Por qué:** el cast oculta un nombre de icono inexistente, que con el tipo correcto avisaría el compilador.
- **Prioridad:** media.

### `UISidebar`: posible doble borde en el pie y grupos sólo para una vista

- **Qué:** (a) si el contenido del pie dibuja su propio `border-top`, puede salir una doble línea con el borde del pie; hay que comprobarlo en el navegador. (b) No hay forma de marcar un grupo como visible sólo en el cajón móvil o sólo en la barra ancha.
- **Por qué:** (a) es un fallo visual silencioso; (b) obliga a duplicar entradas o a ocultarlas con CSS.
- **Prioridad:** baja.

### `UISectionHeader` no limita el ancho de su título y descripción

- **Qué:** el título y la descripción ocupan todo el ancho de la columna. En una columna estrecha hace falta una clase propia para acotar la medida. Falta una prop de ancho máximo (`maxWidth` o similar) o un token de medida de lectura.
- **Por qué:** en columnas estrechas el texto se alarga en líneas difíciles de leer, y cada app añade su propia clase.
- **Prioridad:** baja.

### Un diagnóstico de prop en kebab-case no propone el nombre en camelCase

- **Qué:** al escribir una prop de componente en kebab-case (`main-id`), el aviso de la migración (MEEK032) no sugiere `mainId`. En el código, MEEK032 sólo cubre los atributos `aria-*` y `data-*` (`packages/meeko/src/compiler.ts`), así que conviene comprobar qué código emite el caso de las props.
- **Por qué:** el aviso obliga a buscar el nombre correcto en el catálogo.
- **Prioridad:** baja.

### `UISteps` no marca como actual el primer paso pendiente

- **Qué:** cuando cada paso trae su propio estado y vienen fuera de orden, `UISteps` no calcula el paso actual como el primero pendiente. Además, el snippet `aside` no tipa el ítem original, así que hay que buscar el paso por índice.
- `variant="list"` ignora `status`: pinta siempre el numeral (`row.index + 1`), así que un paso `complete` se ve igual que uno pendiente; debería pintar el check en el numeral (como `numbered`) y la documentación de `list` no lo avisa. Además `ui` es global y no permite estilar por estado (p. ej. atenuar el título de los completados).
- **Por qué:** con estados desordenados el paso actual queda mal marcado, y buscar por índice es frágil si se reordenan los pasos.
- **Prioridad:** media.

### `UIProgress` sin color según un umbral

- **Qué:** un color que cambie con el valor, por ejemplo en peligro al pasar del 100 %, con `color="auto"` y umbrales configurables.
- **Por qué:** hoy la app calcula el color fuera y lo pasa por clase, y la lógica se repite en cada panel con límites.
- **Prioridad:** baja.

### `meeko/ui-color-tokens` no detecta los pasos alfa de la paleta

- **Qué:** `paletteStep` sólo reconoce `<color>-1…12` (`packages/eslint-plugin/src/rules/ui-color-tokens.ts`), así que `bg-indigo-a3` o `bg-teal-a3` no se avisan ni se corrigen y quedan sin estilo al retirar las escalas. Ampliar el patrón a `a1…a12` con su correspondencia.
- **Por qué:** al migrar una app, los pasos alfa son parte de las clases de color; la regla pasa en verde y el fallo sólo se ve en el navegador.
- **Prioridad:** media.

### No hay utilidad de fondo con alfa por tono

- **Qué:** no existe una clase como `bg-tone-a3` que dé un tono con transparencia (el equivalente a `aN` de Radix). Las migraciones acaban con `bg-tone-3` opaco y cambian el aspecto de las capas translúcidas sobre superficies que no son blancas.
- **Por qué:** el alfa se usa para superponer un fondo de estado sobre otra superficie, y el opaco rompe ese caso en modo oscuro.
- **Prioridad:** baja.

### No hay utilidades para los colores de las series de gráficos

- **Qué:** las series de `UIChart` usan `--ui-chart-1…8` a través de `--ui-chart-series`, pero no hay clases como `bg-ui-chart-1`, `fill-ui-chart-1` o `stroke-ui-chart-1`. Una leyenda o un indicador propio hay que escribirlo con `var(--ui-chart-n)` en línea.
- **Por qué:** es el único grupo de colores del sistema que no se usa como clase de Tailwind, y obliga a romper la regla de usar tokens en las plantillas.
- **Prioridad:** baja.

### `ui.tokens` no fija el neutro de página por tema

- **Qué:** `ui.tokens.surface` y `ui.tokens.text` escriben un único valor para los dos temas (`--ui-color-surface` y `--ui-color-text`), así que no se puede dar el fondo y el texto de página (`--ui-color-surface-1` y `-12`) distintos en claro y en oscuro. Una app que quiere conservar su gris (por ejemplo, slate) necesita CSS propio que sobrescriba los tokens en ambos temas. Proponer `ui.tokens.page: { light, dark }` o una forma similar.
- **Por qué:** el neutro de página es lo que más se ve en una app; sin esa opción, cada app escribe la misma sobrescritura doble y puede olvidar un tema.
- **Prioridad:** media.

### El preflight de Tailwind deja `border-color` en `currentColor`

- **Qué:** el reinicio de Tailwind pone el color de los bordes en `currentColor` en todos los elementos. La capa base de UI podría fijar `border-color: var(--ui-border)` por defecto, para que la app no tenga que redefinirlo.
- **Por qué:** sin ello, un borde sin clase de color toma el color del texto, y cada app añade la misma regla a mano.
- **Prioridad:** baja.

### Receta de «isla oscura» para una parte de la página

- **Qué:** un bloque con `data-theme="dark"` y `bg-ui-surface text-ui-foreground` se repite en cada parte que necesita el tema oscuro dentro de una página clara. Una utilidad, un componente o una variante de `theme.ts` lo resolvería en una sola línea.
- **Por qué:** es un patrón habitual (bandas, pies, bloques destacados) y hoy cada app copia las dos clases y el atributo.
- **Prioridad:** baja.

### Guía de migración de los pasos de paleta a utilidades `ui-*`

- **Qué:** una guía con tabla de equivalencias para migrar desde las escalas de Radix: `slate-12` → `ui-foreground`, `slate-11` → `ui-muted`, `slate-6` → `ui-border`, `slate-1` → `ui-surface`, `slate-2` → `ui-panel`, `slate-3` (hover) → `ui-hover`, `teal-11` → `ui-accent-text` y `red-11` → `text-tone-11` con el tono `danger`. Enlazarla desde la documentación de `ui.tokens` y desde la regla `meeko/ui-color-tokens`.
- **Por qué:** cada app reconstruye la tabla a mano y comete errores de paso (un texto con el tono de otro); la regla avisa de los nombres antiguos, pero no dice a qué token ir.
- **Prioridad:** media.

### `meeko dev` arranca aunque otro `dev` sirva el mismo proyecto

- **Qué:** si ya hay un `meeko dev` sirviendo el proyecto, el segundo avisa pero arranca igual, y ambos reescriben `.meeko/`. Debería negarse por defecto, o usar un directorio por proceso, y permitirlo sólo con un flag explícito.
- **Por qué:** dos procesos escribiendo `.meeko/` a la vez dan errores de tipos o de estilos que no se reproducen con un solo proceso.
- **Prioridad:** media.

## 2026-12-10 — Pruebas de una app en una carpeta `tests/` en la raíz

### `meeko check` no revisa los tipos de `tests/`

- **Qué:** que los `tsconfig` generados en `.meeko/` incluyan `tests/**/*.ts` (por ejemplo un `tsconfig.tests.json` referenciado desde el raíz, con los tipos de `server`, `shared` y `app`), y que `meeko init` y la documentación recomienden `tests/` con la misma estructura que el código (`tests/shared/schemas/floor-plan.test.ts` para `shared/schemas/floor-plan.ts`).
- **Por qué:** al mover las pruebas de una app de junto al código a `tests/`, `meeko check` siguió pasando aunque ya no revisaba ninguna prueba: los `include` sólo cubren `app/`, `server/` y `shared/`. Un error de tipos en una prueba deja de detectarse en silencio, y `.meeko/` es generado, así que la app no puede arreglarlo ahí.
- **Prioridad:** media.

### No hay alias `#server/*` ni `#app/*` para importar desde las pruebas

- **Qué:** que Meeko declare (o `meeko init` añada a `imports` de `package.json`) `#server/*` y `#app/*`, como ya hace con `#shared/*`, y que los resuelvan tanto Vite como `node --test`.
- **Por qué:** desde `tests/` los imports quedan como `../../../../server/core/inventory/movimientos`, largos y frágiles si se mueve un archivo. `#shared/*` ya demuestra el patrón.
- **Prioridad:** baja.

## 2026-12-10 — Cambio de la tipografía de UI a Geist

### Las fuentes de UI pesan el doble que con un subconjunto latino

- **Qué:** servir Geist y Geist Mono en subconjuntos por `unicode-range` (latino y latino extendido, como hacía Inter con el de Fontsource) generados desde los archivos oficiales, en lugar del archivo variable completo.
- **Por qué:** los WOFF2 oficiales de Vercel ocupan unos 70 KB cada uno con todos sus alfabetos; el subconjunto latino ronda los 29 KB (Geist) y 23 KB (Geist Mono). Geist va en `preload` en cada página, así que son unos 40 KB más en la ruta crítica de la primera visita.
- **Prioridad:** media.

### `ui.tokens` no tiene opción para la fuente monoespaciada

- **Qué:** una clave `ui.tokens.fontMono` (que escriba `--ui-font-mono`), como `font` escribe `--ui-font-sans`.
- **Por qué:** hoy cambiar la mono obliga a declarar `--ui-font-mono` a mano en la hoja de la app; con Geist Mono por defecto es más probable que una app quiera otra.
- **Prioridad:** baja.

### DevTools sigue nombrando Inter

- **Qué:** que el panel de `packages/devtools/panel.css` y la UI de `packages/meeko/src/devtools-ui/index.ts` usen Geist (o la pila de `--ui-font-sans`) en lugar de `'Inter Variable', Inter`.
- **Por qué:** no cargan las fuentes de UI y dependen de que Inter esté instalada; tras el cambio de UI a Geist, el panel y los sitios se ven con tipografías distintas.
- **Prioridad:** baja.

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
- **Prioridad:** baja.

## 2026-12-08 — Prueba de carga del servidor de producción

Medido con el build Node de `tests/fixtures/fullstack-consumer`, un proceso, 64 conexiones keep-alive en local (Node 24, WSL2).

### No hay benchmark de peticiones por segundo

- **Qué:** `benchmark:budget` mide compilación, render SSR aislado, bundle, hidratación y LSP, pero no el servidor HTTP. Falta una métrica `http.requests` (página SSR con `load`, ruta API y estático) con su presupuesto, sobre el build de producción de un fixture.
- **Por qué:** una regresión en el camino de la petición (contexto, sesión, middleware, serialización) no la detecta ningún gate. La medición manual dio unas 17.600 req/s en una ruta API, 15.200 en una página prerenderizada y 4.250 en una página SSR con `load`.
- **Prioridad:** media.

### El camino de la petición cuesta unas diez veces más que `node:http`

- **Qué:** una ruta API que devuelve un JSON fijo da unas 17.600 req/s frente a 190.000 de un `node:http` desnudo en la misma máquina. El perfil es plano: `Request`/`Response` de undici, `AbortSignal` combinados, `AsyncContextFrame`, creación del contexto y la sesión, y funciones del cargador ESM (`resolveSync`, `#getOrCreateModuleJobAfterResolve`) que aparecen bajo carga estable, lo que apunta a un `import()` del chunk de la ruta en cada petición (hipótesis sin confirmar).
- **Por qué:** guardar el módulo ya resuelto de cada ruta y evitar objetos web por petición donde no hacen falta subiría el techo sin cambiar la API pública.
- **Prioridad:** baja.

### Una página SSR con `load` rinde cuatro veces menos que una ruta API

- **Qué:** `/users` del fixture (un `load` que llama a `api.users.get()` y un `head`) da unas 4.250 req/s cuando el render aislado del componente tarda 0,02 ms. El tiempo se reparte entre `deriveContext`, `assertSerializable` y `serializeJson`, `withHeadLevel` y `resolveHead`, y la petición interna a la API, que construye su propio `Request` y analiza el JSON.
- **Por qué:** es el caso común de una página con datos; conviene perfilarlo con calma antes de optimizar y ver cuánto cuesta la llamada interna frente a invocar el handler directamente.
- **Prioridad:** media.

### El servidor de producción usa un solo núcleo

- **Qué:** `meeko start` sirve con un proceso y un hilo, y el núcleo no tiene modo multiproceso (`node:cluster`, `reusePort` o workers). Falta una opción como `server.workers` que arranque un proceso por núcleo, con el aviso ya existente sobre `LocalSocketPubSub` y las sesiones en memoria.
- **Por qué:** en una máquina de 16 núcleos el techo queda en lo que da uno. En la misma prueba, un framework de Rust sobre Tokio (Laravel Rust 0.3) dio unas 290.000 req/s en una ruta API usando todos los núcleos, frente a 17.500 de Meeko; limitado a un núcleo dio unas 180.000 en la API y 40.000 en una página HTML con datos, frente a 3.900.
- **Prioridad:** media.

### El proceso llega a 500–600 MB bajo carga

- **Qué:** con el heap por defecto de Node, el servidor del fixture pasa de 140 MB en reposo a entre 490 y 595 MB tras unos cientos de miles de peticiones, sin base de datos ni sesiones. Falta medir si es memoria retenida (cachés por petición, contextos) o basura que el recolector aún no ha reclamado, con `--max-old-space-size` bajo y una instantánea del heap.
- **Por qué:** en un contenedor de 512 MB puede acabar en un reinicio por memoria. El mismo trabajo en Laravel Rust se mantuvo entre 34 y 94 MB.
- **Prioridad:** media.

## 2026-12-07 — Revisión del skill para la 1.15

Detectadas al contrastar la documentación con el código fuente.

### Los formularios nativos aceptan un nivel menos que los tipos

- **Qué:** `Paths` (`packages/meeko/src/app/composables/useForm.ts`) admite rutas de hasta cinco segmentos, pero `maxFormDepth` (`packages/meeko/src/server/forms/index.ts`) es `4`. Un campo como `sections.0.entries.2.name`, el que produce `row.array`, compila y funciona con JavaScript, y sin él el envío nativo responde `400 INVALID_FORM`.
- **Por qué:** rompe la promesa de que un formulario tipado funciona sin JavaScript, y ni la documentación ni el CHANGELOG lo avisan. Falta decidir si se sube el límite del servidor, se baja el de los tipos o se añade un diagnóstico.
- **Prioridad:** alta.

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
- **Qué:** una receta de `theme.ts` que compone una clase con una plantilla (`` `${state}:bg-ui-surface` ``) llega al HTML, pero Tailwind lee el código fuente y no genera su CSS. Falta una regla de `@meekojs/eslint-plugin` que rechace las plantillas con interpolación dentro de las cadenas de clases de `defineTheme` y de los `class` de un `.meeko`.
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

- **Qué:** el tema de UI declara `--spacing` en línea, así que la variable no existe en el navegador: una clase arbitraria como `[--x:calc(var(--spacing)*12)]` compila, pasa las pruebas de SSR y vale 0 al pintarse. Falta una regla de `@meekojs/eslint-plugin` (o una comprobación de `meeko check`) que la señale y proponga `var(--ui-space-1)`.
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
  - Un paso intermedio de 72 rem (`max-w-6xl`), o un ancho numérico: entre los pasos actuales, una app tuvo que sobrescribir `--ui-container-max-width` porque el más cercano es `xl` (80 rem).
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
- **Por qué:** tras revisar borradores conviene poder relanzarlo sin entrar en Woodpecker.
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

### `UIButton` (y `UILink`) con `to` de una unión de rutas u opcional

- **Qué:** `bind:to` con un valor tipado como unión de rutas estáticas (`'/tools/a' | '/tools/b'`) falla la comprobación de tipos (TS2345: se infiere una sola ruta), mientras que `MeekoLink` lo acepta.
- **Por qué:** obliga a imitar el estilo de botón sobre `MeekoLink` a mano cuando el destino depende de los datos (una categoría que elige su herramienta).
- **Qué (también):** `to` y `href` se tipan como cadenas no opcionales, así que cuando el destino es opcional hay que escribir `?? ''`. Bastaría aceptar `undefined` y no pintar el enlace.
- **Prioridad:** media (la unión de rutas); baja (el `?? ''`).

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

## 2026-12-09 — Componentes de `@meekojs/ui` con props enlazadas

### `UIButton` no actualiza `color` ni `variant` cuando cambia su valor enlazado

- **Qué:** con `bind:color="paused ? 'primary' : 'danger'"` y `bind:variant="paused ? 'solid' : 'outline'"`, el botón se queda con el color y la variante del primer render cuando los datos de la página se refrescan tras una invalidación. El texto hijo y `bind:name` de `UIIcon` sí cambian. Hay que revisar si las clases de variante se calculan una vez con el valor inicial de las props (`props.color` leído fuera de un `computed`) y añadir una prueba de render que cambie esas props.
- **Por qué:** en una app, un interruptor «Pausar / Reanudar» mostraba el botón de reanudar en azul sólido aunque ya estaba en «Pausar». Se evitó con dos botones condicionales (`if` / `else`), lo que duplica el marcado y es fácil de olvidar en otros componentes con variantes.
- **Prioridad:** alta (fallo visual silencioso; puede afectar a otros `UI*` con variantes enlazadas).

## 2026-12-10 — `useModal` y diálogos anidados

### Un `UIModal` declarativo dentro de un modal abierto con `useModal().open` hereda su instancia

- **Qué:** `optionalModalInstance()` usa `inject`, así que cualquier `UIModal` descendiente de un componente abierto con `useModal().open(...)` (por ejemplo, la confirmación «¿Archivar?» de una tarjeta reutilizada dentro del modal) recibe la instancia del padre: se abre solo al montarse (`if (instance) open.value = true`) y al descartarlo llama a `instance.dismiss()`, que cierra el modal padre. El host debería proveer la instancia solo al `UIModal` raíz del componente abierto (por ejemplo, volviendo a proveer `undefined` dentro de cada `UIModal`), y hace falta una prueba con un `UIModal model="x"` anidado.
- **Por qué:** en una app, un modal de configuración que reutiliza tarjetas con confirmaciones propias tuvo que montarse de forma declarativa en el layout, con estado compartido a mano (`useState`), en lugar de abrirse con `useModal().open`.
- **Prioridad:** alta (fallo silencioso al componer componentes con diálogos).

### Abrir un modal en una sección desde la URL

- **Qué:** una opción para enlazar un modal a un parámetro de la URL (`?ajustes=facturacion`): abrirlo al cargar, quitar el parámetro y, opcionalmente, cerrarlo con «Atrás».
- **Por qué:** los enlaces externos (retorno de un pago, enlaces de auditoría) necesitan abrir un modal concreto; hoy se escribe a mano con `onMounted` + `history.replaceState`.
- **Prioridad:** baja.

### Componente `UIAccountSwitcher`: selector de cuenta u organización con búsqueda

- **Fecha:** 2026-12-10
- **Qué:** un componente para el lateral de un dashboard que muestra la cuenta activa (avatar, nombre, subtítulo) y abre un popover con la lista de cuentas, la marca de la actual, un buscador que aparece a partir de N elementos, estados de carga/error/sin resultados y una acción final («Crear…»). Carga diferida de la lista al abrir (`loadOnOpen`) y evento `choose(item)`.
- **Por qué:** en una app multi-restaurante hubo que montarlo a mano sobre `UIPopover` con `anchor`, `UIInput`, `UISpinner` y `UISeparator`; es un patrón común en apps multi-tenant (Cloudflare, Vercel, Linear).
- **Prioridad:** media.

### Helper para los metadatos de la petición al abrir una sesión

- **Fecha:** 2026-12-10
- **Qué:** exponer en `RequestContext` algo como `context.client` (`{ address, userAgent }`, recortados a longitudes seguras) para guardarlo junto a la sesión o en auditoría.
- **Por qué:** cada ruta de login, registro o cambio de sesión repite `context.clientAddress ?? undefined` y `context.request.headers.get('user-agent') ?? undefined`.
- **Prioridad:** baja.

### Entrada opcional en RPC sin datos

- **Fecha:** 2026-12-10
- **Qué:** permitir omitir `input` en `defineRpc` (o aceptar `v.object({})` como opcional en el cliente), para llamar `rpc.auth.me()` y `useRpcQuery('auth.me')` sin `{}`. Igual con `output`: un `noOutput` incorporado que devuelva `null`.
- **Por qué:** al migrar una API de ~200 rutas a RPC, decenas de lecturas sin parámetros obligan a declarar `input: v.object({})` y a pasar `{}` en cada llamada.
- **Prioridad:** media.

### Helper para entrada «id + cambios» y diagnóstico de tipos de `input`

- **Fecha:** 2026-12-10
- **Qué:** un helper tipo `withId(schema)` que una `{ id: string }` con el schema del cuerpo (también cuando el cuerpo es un `pipe` o una unión, que hoy obliga a `v.intersect`), y un diagnóstico más claro cuando `input` no expone tipos concretos.
- **Por qué:** cada `update`/`remove` que antes tenía `params` + `body` repite la misma unión de schemas, y el error actual no dice qué schema falla.
- **Prioridad:** media.

### Clase base para errores de dominio

- **Fecha:** 2026-12-10
- **Qué:** exportar una `DomainError extends ApiError` con `(code, status, message, field?)` que rellene `issues` con el mensaje en el campo indicado, para que la lógica de negocio lance errores visibles para el cliente sin `try/catch` en cada handler.
- **Por qué:** `ApiError` no envía `message` al cliente salvo como issue; una app tuvo que escribir su propia base y migrar ocho clases de error a ella.
- **Prioridad:** media.

### Grupos de claves de invalidación compartidos

- **Fecha:** 2026-12-10
- **Qué:** poder declarar grupos con nombre (`defineInvalidation('stock', ['inventory.supplies', 'inventory.report', …])`) y usarlos en `invalidates`, con comprobación de que cada clave corresponde a una lectura existente.
- **Por qué:** varias escrituras (producir, revertir, compras, conteos) invalidan el mismo conjunto de lecturas; hoy se comparte con una constante a mano y una clave mal escrita falla en silencio.
- **Prioridad:** baja.

### Opción «crear» en `UICombobox`

- **Fecha:** 2026-12-10
- **Qué:** un modo `creatable` en `UICombobox` que, cuando lo escrito no coincide con ninguna opción, ofrezca «Crear «texto»» y emita `create(text)` (o guarde el texto en el campo), compatible con `useForm`.
- **Por qué:** elegir una persona de una lista o añadir una nueva en el mismo campo es un patrón habitual; hoy hay que meter una opción centinela («+ Persona nueva») en un `UISelect` y mostrar aparte un campo de texto.
- **Prioridad:** media.

### `MeekoUser` aumentado no llega a los `.ts` de `app/`

- **Fecha:** 2026-12-10
- **Qué:** la aumentación de `MeekoUser` en `server/types/*.d.ts` se ve en los `.meeko`, pero en un composable de `app/composables/*.ts` `useAuth().user.value` queda como `unknown` (o `{}`) para `meeko check`. Incluir esas declaraciones en el programa de tipos de la app, o generar el tipo de `MeekoUser` en `.meeko/types`.
- **Por qué:** obliga a estrechar a mano (`typeof user === 'object' && 'brand' in user`) un dato que el servidor ya tipa.
- **Prioridad:** media.

### Orden de clases de Tailwind inestable en el plugin de Prettier

- **Fecha:** 2026-12-10
- **Qué:** en un `bind:class` con `text-sm` y `font-[inherit]`, `prettier --check` del plugin de Meeko 1.16 dio por buenos órdenes distintos según la ejecución (antes y después de `meeko build`). Hacer que el orden no dependa de estado generado o de caché.
- **Por qué:** el linter falla o pasa sin cambios en el archivo, y en CI puede romper un despliegue sin motivo.
- **Prioridad:** media.

### Clases de color de estado inexistentes (`text-ui-danger`, `bg-ui-success-3`) fallan en silencio

- **Fecha:** 2026-12-10
- **Qué:** amplía «La escala `--ui-accent-1…12` no existe como colores de Tailwind»: tampoco existen `ui-danger`, `ui-success-N` ni `ui-warning-N`; lo correcto es `tone-success bg-tone-3 text-tone-11`. Un diagnóstico de `meeko check`/ESLint para clases `ui-<color>` que no generan CSS, o alias `ui-danger`/`ui-success` como colores semánticos.
- **Por qué:** en una app había textos de error con `text-ui-danger` que se veían en negro en varias pantallas sin que nada avisara.
- **Prioridad:** media.

### Aviso cuando un `ApiError` 5xx lleva `issues`

- **Fecha:** 2026-12-10
- **Qué:** el servidor descarta `issues` y `details` de las respuestas 5xx (bien), pero sin avisar. Un aviso en desarrollo (o en `meeko check` si es estático) cuando se crea un `ApiError` con estado ≥ 500 e `issues`, y documentarlo junto a `ApiError`.
- **Por qué:** se escribe un mensaje en español para el usuario en un 502/503 y el cliente acaba mostrando el genérico; solo se descubre probándolo en el navegador.
- **Prioridad:** media.

### `imageShrinkToJpeg` en `@meekojs/utils` (cliente)

- **Fecha:** 2026-12-10
- **Qué:** utilidad de navegador para reducir una foto antes de subirla: `imageShrinkToJpeg(file: File, maxSide: number, maxChars: number): Promise<{ data: string; mediaType: 'image/jpeg' }>` (canvas, bajando la calidad hasta que el base64 cabe). Uso: `const image = await imageShrinkToJpeg(file, 1600, 950_000); await api.x.post({ body: { image } })`.
- **Por qué:** el límite de 1 MiB del cuerpo JSON obliga a reducir las fotos del móvil antes de enviarlas a una API (recibos, avatares, adjuntos para un modelo); hoy cada proyecto lo escribe a mano.
- **Prioridad:** baja.
