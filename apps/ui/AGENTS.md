# meeko-ui-site

Documentación de `@meekojs/ui` (puerto 4174). El detalle está en [README.md](README.md) y [DESIGN.md](DESIGN.md).

## Reglas

- Sin diseño propio: colores, tamaños y controles salen de `packages/ui`. Si falta algo, se añade allí.
- Una página de componente tiene su archivo en `app/pages/components/`, su entrada en `app/utils/navigation.ts`, sus textos en `app/locales/es` y `app/locales/en`, y sus ejemplos en `app/utils/examples/`. Copia la estructura de una página vecina.
- `navigation.ts` conserva `title`, `label` y `description` en español como literales: `meeko-docs-content` los lee de la sintaxis.
- Las tablas de props salen del JSDoc de `packages/ui`: corrige allí la descripción y su traducción en `translations/props/<Componente>.json`. `app/utils/ui-props.generated.ts` no se edita.
- Los ejemplos usan datos locales; no sugieren persistencia ni peticiones que no existen.
- La web funciona sin `DATABASE_URL`: la moderación y las métricas son opcionales y nunca provocan un 500.

## Comandos

`pnpm dev:ui` y `pnpm -F meeko-ui-site check`. Revisa los cambios visuales en claro, oscuro y móvil. Las pruebas de navegador de sus páginas están en `packages/ui/tests/*.e2e.mjs` y en `tests/`.
