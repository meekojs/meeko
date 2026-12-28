# meeko-docs

Base documental privada que comparten las webs y la vista previa del dashboard: Shell, componentes `Docs*`, métricas y moderación. El detalle está en [README.md](README.md).

## Reglas

- No tiene diseño propio: `src/app/styles/docs.css` sólo dispone, con las variables de `@meekojs/ui`. Un aspecto que falte va en `@meekojs/ui` (repositorio `meekojs/ui`).
- `DocsShell` recibe todo resuelto en `view`: no lee la base de datos, la moderación ni las rutas. `DocsSiteShell` es el adaptador de las webs de páginas `.meeko` (UI e i18n).
- Los componentes no llevan textos propios: usan el catálogo `shell` de `locales/es` y `locales/en`, con las mismas claves en los dos idiomas y siempre con el prefijo `shell.`.
- Lo que sólo sirve a una web va en esa app, no aquí.

## Pruebas

`bun test --timeout=120000 --isolate ./tests/<archivo>.test.ts`, desde esta carpeta. Un cambio aquí afecta a varias apps: compruébalo al menos en UI e i18n y di qué E2E quedan sin ejecutar.
