# Ideas y mejoras pendientes

Candidatos a mejora detectados al usar Meeko o al revisar su documentación. No es un plan con fechas: el plan está en [docs/roadmap.md](docs/roadmap.md). Cada entrada lleva la fecha en que se detectó, qué falta o qué mejorar, por qué y una prioridad sugerida (alta, media o baja). Al resolver una, bórrala.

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

## 2026-12-07 — Página de panel con periodo en la URL e iconos dinámicos

### `meeko check` no avisa de una señal de sólo lectura pasada a `model`

- **Qué:** un componente con `model` (por ejemplo `UISegmentedControl`) recibe la señal de `useSearchParam`, que no se puede escribir. `meeko check` y el build pasan, y la página responde 500 al renderizar. Falta un diagnóstico que compare el tipo de la señal con el que `model` necesita, o que `useSearchParam` devuelva una señal escribible que navegue al cambiar.
- **Por qué:** el error sólo aparece al abrir la página; enlazar un control al parámetro de la URL es un caso frecuente (filtros, periodos, pestañas) y hoy obliga a una señal intermedia con un `effect`.
- **Prioridad:** alta.

### Un icono dinámico que falta en `icon.include` se pinta vacío sin avisar

- **Qué:** `<UIIcon bind:name>` con un nombre que no está en `icon.include` de `meeko.config.ts` no dibuja nada, y ni `meeko check` ni el build ni el servidor de desarrollo lo dicen. Bastaría un aviso en desarrollo con el nombre que falta y la línea que hay que añadir.
- **Por qué:** el hueco sólo se ve mirando la interfaz; al añadir una entrada a un menú definido por datos es fácil olvidar la lista.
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
