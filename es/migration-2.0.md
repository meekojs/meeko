# Actualizar a 2.0

La 2.0 retira todo lo que la serie 1.x marcó como obsoleto y convierte en errores los avisos que lo anunciaban. Esta guía recorre la migración desde la 1.18 en el orden que evita sorpresas. La lista completa de cambios está en el registro de cambios de cada paquete, y las garantías de compatibilidad, en [Estabilidad](stability.md).

## Antes de subir de versión

Con la 1.18 todavía instalada, ejecuta `meeko check` y corrige sus avisos: `MEEK107`, `MEEK109`, `MEEK121`, `MEEK122`, `MEEK126`, `MEEK128`, `MEEK129`, `MEEK130` y `MEEK134`. Todos tienen sustituto en la 1.18, así que puedes desplegar ese cambio antes de subir.

Si vienes de una versión anterior a la 1.18, pasa antes por [Actualizar a 1.15](migration-1.15.md) y [Actualizar a 1.10](migration-1.10.md).

## Lo que `meeko check` no detecta

| Antes                                                              | Ahora                                                   |
| ------------------------------------------------------------------ | ------------------------------------------------------- |
| Variables `HOST` y `PUBLIC_ORIGIN`                                 | `MEEKO_HOST` y `MEEKO_PUBLIC_ORIGIN` (`PORT` no cambia) |
| `api.users.byId.get({ params: { id } })`                           | `api.users({ id }).get()`                               |
| `useSocket(url, contrato, opciones)` de `@meekojs/meeko/framework` | `useSocketClient`, con la misma firma                   |
| Carpeta con `app/pages` en `modules`                               | La misma ruta en `layers`                               |
| `delay` en `UIPopover`, `UITooltip` y `UINavigationMenu`           | `openDelay`                                             |
| Evento `dismiss` de `UIModal`                                      | `close`                                                 |
| `meekoSortClasses` y `meekoClassFunctions` de Prettier             | `prettier-plugin-tailwindcss`                           |

Si tu despliegue sólo define `PUBLIC_ORIGIN`, cámbiala antes de subir: sin origen público, detrás de un proxy TLS se rechazan las escrituras.

## Subir las versiones

Sube a la vez `@meekojs/meeko`, `@meekojs/ui`, `@meekojs/i18n` e `@meekojs/icon` a `^2.0.0`: cada uno exige un núcleo `>=2 <3`. Un módulo propio o de terceros que declare `compatibility: { meeko: '<2' }` también debe ampliarlo.

## Lo que se retira

| Retirado                                                 | Sustituto                                                                        |
| -------------------------------------------------------- | -------------------------------------------------------------------------------- |
| `<MeekoPopover>`, `<MeekoSelect>`, `<MeekoThemeToggle>`  | `<UIPopover>`, `<UICombobox>`, `<UIThemeToggle>` de `@meekojs/ui` (`MEEK121`)    |
| `modules: [módulo, opciones]` o un módulo importado      | El nombre del paquete o la ruta; las opciones, en su `meta.configKey` (`MEEK126`) |
| `<CarpetaIndex>` para `Carpeta/Index.meeko`              | `<Carpeta>` (desaparece `MEEK134`)                                               |
| `api.users.byId`                                         | `api.users({ id })`                                                              |
| `useSocket(url, contrato, opciones)`                     | `useSocketClient`                                                                |
| `HOST` y `PUBLIC_ORIGIN`                                 | `MEEKO_HOST` y `MEEKO_PUBLIC_ORIGIN`                                             |
| `html` y `bind:srcdoc` con un `string` sin marcar        | Un `TrustedHtml` (`MEEK107`); los literales siguen valiendo                      |
| `definePage` e imports de servidor en un componente      | Moverlos a una página o a `server/` (`MEEK109`)                                  |
| Un valor de atributo que el estándar no admite           | Corregirlo (`MEEK122`); `check.attributeValues: "warn"` conserva el aviso        |
| Usos incorrectos de `onCleanup`                          | Corregirlos (`MEEK128`, `MEEK129`, `MEEK130`)                                    |
| `meekoSortClasses` y `meekoClassFunctions`               | `prettier-plugin-tailwindcss`                                                    |

La opción `theme` de `compile()` y los tipos `MeekoPopoverProps`, `MeekoSelectProps`, `MeekoThemeToggleProps`, `Popover*` y `Select*` también desaparecen. El sistema de temas, `useTheme()` y `useThemeToggle()` siguen en el núcleo.

### Prettier

Quita `meekoSortClasses` y `meekoClassFunctions` (Prettier avisa de que no las conoce y las ignora), instala `prettier-plugin-tailwindcss`, añádelo a `plugins` con `tailwindStylesheet: "./app/styles/main.css"` y pasa los nombres de `meekoClassFunctions` a `tailwindFunctions`. El plugin ordena ahora también la plantilla de un `.meeko`, en la CLI y en el editor. `meeko styles` ya no hace falta antes de `prettier --check`.

## Valores por defecto que cambian

- **`css.scopeAttribute` es `"matched"`.** Sólo reciben el atributo de `<style scoped>` los elementos que algún selector puede seleccionar, así que el HTML pesa menos. Una clase que el script añade con la API del DOM (`classList`, `setAttribute`) a un elemento sin `ref:` ni `on:` puede quedarse sin estilos: usa `bind:class` o `ref:`, o vuelve a lo anterior con `css: { scopeAttribute: "all" }`. Ningún diagnóstico lo detecta: revisa las pantallas con `<style scoped>` que hagan eso.
- **Un borde sin clase de color usa `--ui-border`** en lugar de `currentColor`. Si lo querías así, escribe `border-current`.
- **El hueco entre las ramas de `if`, `else-if` y `else` ya no se pinta.** Si dependías de ese espacio, escribe `{' '}`.
- **`useForm` con `action` y sin `submit` compara su esquema con el `body` de la ruta.** Si no encajan, es un error de tipos: iguala los esquemas o escribe `submit`.
- **`sqlAuthSchema` añade `meeko_api_keys`, `meeko_mcp_clients` y `meeko_mcp_grants`.** Sólo hacen falta si usas las claves de API o `mcpOAuthServer`; si las usas, aplica la migración.
- **Al cerrar la página se abortan sus llamadas locales a `api` y `rpc` durante el SSR.** Lo que deba terminar igualmente va en `waitUntil`.
- **Prettier pega a la comilla la función con cuerpo de `on:*`.** Formatear el proyecto puede tocar esas líneas.

## Interfaz de `@meekojs/ui`

Los cambios de `@meekojs/ui` 2.0 que rompen código:

- **`UIPage` es la raíz de cada página y pinta el único `<main>`; los layouts dejan de pintarlo.** En cada página que va dentro de un `UILayout*`, envuelve el contenido en `<UIPage>`. Sin ella, el documento se queda sin `<main>`.

  ```meeko
  <UIPage>
    <UIContainer>
      <h1>Panel</h1>
    </UIContainer>
  </UIPage>
  ```

- `<UIPage>` y `<UIPage layout="docs">` pasan a `<UILayoutDocs>` con una `<UIPage>` dentro. `layout="dashboard"` y `layout="landing"` desaparecen: usa `UILayoutDashboard` y `UILayoutDefault`.
- `mainLang` desaparece de los layouts: usa `<UIPage lang="en">`. `mainAs="div"` de `UILayoutDashboard` pasa a `<UIPage as="div">`. Si cambias `mainId`, pon el mismo valor en el `id` de la `UIPage`.
- `UILayoutBlog` pierde `as`, el snippet `heading`, `headingSpan` y sus tipos: el título y el `<article>` van dentro de la página, con `UIBlogArticle` o `UIPageHeader`.
- **`UILayoutDefault` es la web normal y `UILayoutLanding`, una página de venta sin navegación.** `<UILayoutLanding>` con cabecera pasa a `<UILayoutDefault>`, con los mismos `sticky`, `overlay` y snippets; en `ui.defaults`, `layoutLanding` pasa a `layoutDefault`. Si la cabecera debe irse con la página, pon `bind:sticky="false"`.
- En `ui` y `ui.defaults`, el slot `main` de los layouts es ahora la zona que rodea a la página, un `<div>`. Las claves de `ui.defaults.page` de la estructura en columnas pasan a `ui.defaults.layoutDocs`.
- `@meekojs/ui/theme` cambia `pageColumnsTheme` por `layoutDocsColumnsTheme`; `UIPageLayout` desaparece y el de `UIPageHeader` es `UIPageHeaderLayout`.
- `delay` de `UIPopover`, `UITooltip` y `UINavigationMenu` pasa a `openDelay`, y el evento `dismiss` de `UIModal`, a `close`.

`UILayoutDashboard scroll="main"` vuelve arriba al cambiar de página sin que cambies nada: la zona que se desplaza lleva `data-meeko-scroll` y el router la trata como a la ventana (la sube al navegar y le devuelve su posición con atrás, adelante y al recargar). Si construyes tu propio armazón con una zona que se desplaza, pon ese atributo en ella; cuenta el primero del documento.

## Después de migrar

1. Ejecuta `meeko check` con la 2.0.
2. Revisa las pantallas con `<style scoped>` cuyo script añade clases con `classList` o `setAttribute`.
3. Si usas `@meekojs/ui`, revisa que cada página tiene su `<UIPage>`.

## Qué hay de nuevo

Servidor MCP y claves de API ([Servidor MCP y claves de API](framework-mcp.md)), notificaciones push y PWA ([Notificaciones push y PWA](framework-push.md)), tareas y enlaces de salida ([Tareas y enlaces de salida](framework-tasks.md)), migraciones de PostgreSQL y colecciones ([PostgreSQL y colecciones](framework-data.md)), `writableComputed`, `optional: true` en `useApi` y `useRpcQuery`, `app.auth()` en los plugins, `server.workers` en Bun y Deno, y los diagnósticos `MEEK153` y `MEEK154`.
