# Ideas y mejoras pendientes

Candidatos a mejora detectados al usar Meeko o al revisar su documentación. No es un plan con fechas: el plan está en [docs/roadmap.md](docs/roadmap.md). Cada entrada lleva la fecha en que se detectó, qué falta o qué mejorar, por qué y una prioridad sugerida (alta, media o baja). Al resolver una, bórrala.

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
- **Prioridad:** baja.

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
