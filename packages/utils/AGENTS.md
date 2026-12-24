# @meekojs/utils

Utilidades y constantes genéricas. Privado; se consume como TypeScript (`exports` apunta a `src/`), sin build. Su única dependencia de ejecución es el núcleo, en `./server` y `./helpers/relative-time` (reexporta `formatRelativeTime`, que vive en el núcleo).

## Reglas

- Sólo entra lo que no depende del negocio de un proyecto. Antes de añadir una función, busca si ya existe aquí o en el núcleo.
- `src/helpers/` funciona en cualquier entorno. Lo que use módulos de Node va en `src/server/` y se exporta por `./server`.
- Cada archivo nuevo de `helpers/` necesita su entrada en `exports` de `package.json`.
- JSDoc público en español, con un ejemplo, y una prueba por comportamiento.
- `src/server/ssrf.ts` es código de seguridad: un cambio ahí se prueba con direcciones privadas, locales y de metadatos, en IPv4 e IPv6. `isPublicAddress` es la del núcleo (`@meekojs/meeko/server`, la misma que usa `safeFetch`): un rango nuevo se añade en `packages/meeko/src/server/safe-fetch/address.ts` y en su tabla de `tests/safe-fetch.test.ts`, no aquí.

## Pruebas

`bun test --timeout=120000 --isolate ./tests/<archivo>.test.ts`; `tests/ssrf.test.ts` y `tests/relative-time.test.ts` necesitan antes `bun run --filter @meekojs/meeko build`. `bun run check` de la raíz no incluye este paquete: usa `bun run --filter @meekojs/utils check`.
