# Plan de desarrollo

**Revisión: 7 de diciembre de 2026.** npm publica `@meekojs/meeko@1.15.0` (`latest`, 4 de diciembre) y este checkout declara la misma versión. Las propuestas pendientes no tienen fecha comprometida; antes de planificarlas, contrástalas con el [CHANGELOG](../packages/meeko/CHANGELOG.md) y el código de la versión objetivo.

Este plan conserva las propuestas abiertas de la serie 1.x y el historial de la primera versión estable. La [política de estabilidad](stability.md) rige los cambios compatibles; el [CHANGELOG](../packages/meeko/CHANGELOG.md) registra lo entregado en cada versión.

## Pendiente

Las dos propuestas son aditivas: pueden llegar en un minor sin romper aplicaciones existentes.

- **Montaje completo de vistas al navegar.** Montar una vista nueva sigue siendo más lento que en Vue. En `1.15` el montaje sin `history.pushState` bajó de 0,158 a 0,078 ms por paso y la hidratación de una lista de 1.000 filas, de 2,29 a 0,97 ms, pero Vue marca 0,020 y 0,88 ms en la misma prueba ([benchmarks](benchmarks.md#hidratación-de-listas-registro-local-del-30-de-noviembre-de-2026)). Desde la próxima versión el compilador emite un esqueleto por bloque que el runtime clona en lugar de renderizar y analizar HTML, y las filas de un solo elemento no llevan marcadores: el montaje cuesta [cerca de la mitad](benchmarks.md#montaje-de-vistas-registro-del-7-de-diciembre-de-2026). Lo que queda es el coste por fila del modelo reactivo (una raíz, una señal y un efecto por fila). Es trabajo de rendimiento: no cambia la API.
- **Extensiones en las tiendas.** Los workflows de Visual Studio Marketplace, Open VSX y Chrome Web Store están preparados, pero se omiten mientras falten las cuentas y los secretos que necesitan ([releasing.md](releasing.md#publicación-en-las-tiendas-de-extensiones)).

## Entregado en 1.15

Lo que este plan tenía en preparación salió en `1.15.0`:

- **`earlyHead`** envía el inicio del documento antes del loader en las páginas `render: "stream"` ([Datos de ruta](routing-data-reference.md)).
- **Páginas `render: "client"` en el adaptador `static`**, con las reglas de reescritura de las rutas dinámicas ([Despliegue](framework-deployment.md)).
- **Hidratación de listas** más rápida y con menos memoria ([benchmarks](benchmarks.md)).
- **Middleware de layers** por convención de carpetas ([middleware](routing-middleware-reference.md)).
- **Contenido en `<component is>`** tipado con `Component<Props, Snippets>`.

La misma versión añadió además `@meekojs/meeko/auth` (tokens de un solo uso, TOTP, OAuth 2 y OpenID Connect, passkeys), las sesiones por usuario, `useAuth()`, rutas anidadas y arrays en los formularios, `defineLayout` y el panel de formularios en las DevTools. El [CHANGELOG](../packages/meeko/CHANGELOG.md#1150--2026-12-04) recoge la lista completa y los dos cambios incompatibles aprobados como excepción.

## Entregado en 1.0

- **Motor de componentes**:
  - parser con AST propio y diagnósticos ubicados en el `.meeko`;
  - atributos, condiciones, listas con claves y componentes anidados;
  - `<style scoped>` con `:global(...)`;
  - SSR, hidratación con transferencia de estado y señales;
  - plugin de Vite con HMR.

  La raíz del paquete sólo expone la API pública documentada.

- **Editor.** El servidor de lenguaje (`meeko lsp --stdio`, `meeko-language-server`) ofrece los mismos diagnósticos que `meeko check`, además de completado, navegación, renombrado entre archivos, formato y acciones rápidas. La extensión de VS Code 1.0.0 es su cliente, y [editors.md](editors.md) documenta Neovim, Helix, Zed, JetBrains y Sublime Text.
- **DevTools.** El protocolo 1 lo comparten el panel integrado y la extensión de Chrome 1.0.0. Permite editar señales y muestra en la línea de tiempo dónde se lee y se escribe cada una ([devtools.md](devtools.md)).
- **Framework full-stack**:
  - rutas por archivos, layouts, middleware y autoimports;
  - API, RPC y Socket tipados con Standard Schema;
  - estado por petición, sellado tras el render.
- **Modos de render.** `"ssr"`, `"stream"` (streaming SSR con `defer`), `"prerender"` y `"client"`, con navegación transaccional entre ellos.
- **Servidor portable.** `@meekojs/meeko/server` sólo usa Web APIs. Lo acompañan los adaptadores Node, Bun, Deno y Cloudflare Workers, una salida de build autónoma por adaptador y una suite de conformidad común que se ejecuta en CI.
- **Sesiones y Socket distribuidos.** La revocación aborta las peticiones en curso y cierra los sockets de la familia. Los broadcasts se distribuyen con Redis o Durable Objects, con colas acotadas por peer.
- **Publicación.** El paquete se publica en npm con procedencia (OIDC), y las prereleases van al dist-tag `next`. Hay workflows para Visual Studio Marketplace, Open VSX y Chrome Web Store.

## Etapas anteriores

Las versiones `0.0.1` a `0.1.0` construyeron este alcance por etapas:

1. parser y diagnósticos;
2. plantillas completas;
3. SSR e hidratación robustos;
4. tipado y editor;
5. integración con Vite y comparativas;
6. DevTools;
7. framework full-stack.

El [CHANGELOG](../packages/meeko/CHANGELOG.md) y las secciones por versión de [releasing.md](releasing.md) registran qué incluyó cada una y cómo se verificó.
