# @meekojs/i18n

Catálogos tipados, runtime y módulo de traducción de Meeko.

## Estructura

- `src/module.ts`: módulo de Meeko; genera los tipos de los catálogos y vigila sus archivos.
- `src/messages.ts`, `routing.ts`: mensajes y rutas por idioma, sin depender del navegador.
- `src/runtime.ts`, `use-i18n.ts`, `context.ts`, `plugin.ts`, `server.ts`: lo que se ejecuta en la aplicación.
- `src/app/components/`: componentes `.meeko`.

## Reglas

- El servidor y el navegador deben resolver el mismo idioma y el mismo texto: un desajuste rompe la hidratación.
- `@meekojs/meeko/i18n` conserva la implementación anterior por compatibilidad. Las funciones nuevas van aquí, no en el núcleo.
- Las claves y los parámetros son parte de los tipos públicos: un cambio ahí se prueba también en `tests/types/`.

## Pruebas

Leen `dist/` y el script `test` no construye: ejecuta antes `pnpm -F @meekojs/i18n run build` y después `node --test tests/<archivo>.test.mjs`.
