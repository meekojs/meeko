# Plan de desarrollo

**Revisión: 5 de noviembre de 2026.** npm publica `@meekojs/meeko@1.9.0` y este checkout declara `1.8.0`. Las propuestas de abajo proceden del plan escrito tras 1.0; antes de planificarlas, contrástalas con el [CHANGELOG](../packages/meeko/CHANGELOG.md) y el código de la versión objetivo. No tienen fecha comprometida.

Este plan conserva propuestas de la serie 1.x y el historial de la primera versión estable. La [política de estabilidad](stability.md) rige los cambios compatibles; el [CHANGELOG](../packages/meeko/CHANGELOG.md) registra lo entregado.

## Después de 1.0

Todas estas ampliaciones son aditivas. Pueden llegar en un minor sin romper aplicaciones existentes.

- **Montaje completo de vistas.** La [comparativa con Vue](benchmarks.md#escenarios-ampliados-árbol-lista-y-navegación) muestra que montar una vista nueva al navegar sigue más lento que en Vue. Desde la próxima versión el compilador emite un esqueleto por bloque que el runtime clona en lugar de renderizar y analizar HTML, y las filas de un solo elemento no llevan marcadores: el montaje cuesta [cerca de la mitad](benchmarks.md#montaje-de-vistas-registro-del-7-de-diciembre-de-2026). Lo que queda es el coste por fila del modelo reactivo (una raíz, una señal y un efecto por fila). Es trabajo de rendimiento: no cambia la API.
- **Extensiones en las tiendas.** Falta dar de alta las cuentas y secretos que necesitan los workflows ya preparados ([releasing.md](releasing.md#publicación-en-las-tiendas-de-extensiones)).

## En preparación para 1.15

- **Enviar el HTML antes del loader:** `earlyHead` en las páginas `render: "stream"` ([Datos de ruta](routing-data-reference.md)).
- **Páginas `render: "client"` en el adaptador `static`**, con las reglas de reescritura de las rutas dinámicas ([Despliegue](framework-deployment.md)).
- **Hidratación de listas** más rápida y con menos memoria ([benchmarks](benchmarks.md)).
- **Middleware de layers** por convención de carpetas ([middleware](routing-middleware-reference.md)).
- **Contenido en `<component is>`** tipado con `Component<Props, Snippets>`. El contenido entre las etiquetas ya existía desde `1.5`; faltaba poder tiparlo en una prop.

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
