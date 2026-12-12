# @meekojs/icon

Iconos de Iconify y SVG propios con `<UIIcon>`, resueltos y tipados al compilar.

## Estructura

- `src/module.ts` y `options.ts`: módulo de Meeko y sus opciones.
- `src/collections.ts`, `transform.ts`, `declarations.ts`: lectura de colecciones, sustitución al compilar y tipos generados.
- `src/sanitize.ts`: saneado de los SVG propios.
- `src/app/`: componente, registro y estilos.

## Reglas

- Los iconos se resuelven en el build: nada de peticiones a Iconify en ejecución.
- Las colecciones (`@iconify-json/<colección>`) son dependencias del proyecto que las usa, no de este paquete.
- Todo SVG propio pasa por `sanitize.ts`. Un cambio ahí necesita una prueba con un SVG hostil en `tests/sanitize.test.mjs`.
- Si se distribuye material de terceros, actualiza `THIRD_PARTY_NOTICES.md`.

## Pruebas

Leen `dist/`: ejecuta antes `pnpm -F @meekojs/icon run build` y después `node --test tests/<archivo>.test.mjs`. `tests/ui-site.e2e.mjs` usa la web de UI.
