# @meekojs/utils

Utilidades y constantes genéricas, sin dependencias de ejecución. Privado; se consume como TypeScript (`exports` apunta a `src/`), sin build.

## Reglas

- Sólo entra lo que no depende del negocio de un proyecto. Antes de añadir una función, busca si ya existe aquí o en el núcleo.
- `src/helpers/` funciona en cualquier entorno. Lo que use módulos de Node va en `src/server/` y se exporta por `./server`.
- Cada archivo nuevo de `helpers/` necesita su entrada en `exports` de `package.json`.
- JSDoc público en español, con un ejemplo, y una prueba por comportamiento.
- `src/server/ssrf.ts` es código de seguridad: un cambio ahí se prueba con direcciones privadas, locales y de metadatos, en IPv4 e IPv6.

## Pruebas

`node --import tsx --test tests/<archivo>.test.ts`. `pnpm check` de la raíz no incluye este paquete: usa `pnpm -F @meekojs/utils check`.
