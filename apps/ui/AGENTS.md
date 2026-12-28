# meeko-ui-site

Documentación de `@meekojs/ui` (puerto 4174). El detalle está en [README.md](README.md) y [DESIGN.md](DESIGN.md).

## Reglas

- Sin diseño propio: colores, tamaños y controles salen de `@meekojs/ui`, instalado de npm. Si falta algo, se añade en `meekojs/ui`.
- Una página de componente tiene su archivo en `app/pages/components/`, su entrada en `app/utils/navigation.ts`, y sus textos en `app/locales/es` y `app/locales/en`. Copia la estructura de una página vecina.
- Un ejemplo es un `<DocsExample>`: su código sale solo de lo que hay dentro. No lo escribas aparte. En `app/utils/examples*` sólo va el que no se puede ejecutar en la página, como un archivo de configuración.
- Una página de componente enseña todos sus casos: estados, tamaños, dentro de un formulario, sobre cada superficie.
- Una pantalla entera (`app/pages/demo/<familia>/`) es el código que alguien copia: textos con `t` del catálogo de su familia, enlaces con `<MeekoLink>`, `navigate` o `localePath`, validación con `valibot`, y `definePage({ headers: { frameAncestors: 'self' } })` en su `<script server>`. Cada archivo que necesita sale con un `<DocsFile>` en `app/pages/screens/<familia>.meeko`.
- Una ruta que se retira se añade a `server/middleware/10-retired-pages.ts`, con la que la sustituye.
- `navigation.ts` conserva `title`, `label` y `description` en español como literales: `meeko-docs-content` los lee de la sintaxis.
- Las tablas de props salen del JSDoc de `@meekojs/ui`: la descripción se corrige en su repositorio y llega con su versión siguiente; su traducción, en `translations/props/<Componente>.json`. `app/utils/ui-props.generated.ts` no se edita.
- Los ejemplos usan datos locales; no sugieren persistencia ni peticiones que no existen.
- La web funciona sin `DATABASE_URL`: la moderación y las métricas son opcionales y nunca provocan un 500.

## Comandos

`bun run dev:ui` y `bun run --filter meeko-ui-site check`. Revisa los cambios visuales en claro, oscuro y móvil. `tests/*.e2e.ts` prueba esta web en el navegador; el comportamiento de un componente se prueba en `meekojs/ui`.
