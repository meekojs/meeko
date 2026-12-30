# Convenciones

## Código

- TypeScript, con identificadores en inglés y JSDoc público en español.
- Prettier fija tabuladores, comillas simples, sin punto y coma y un atributo por línea en las plantillas. Respeta las excepciones locales.
- ESLint usa `defineEslint` con Perfectionist y unused-imports. No apliques autofix global sobre cambios ajenos.
- Los imports relativos del código TypeScript fuente no llevan `.js`; el build añade las extensiones ESM.
- El repositorio es sólo TypeScript, también en scripts, pruebas y hooks: `scripts/typescript-only.test.ts` lista las excepciones con su motivo. En `scripts/`, `.claude/hooks/` y las carpetas `scripts/` y `tests/` de las apps, los imports relativos llevan `.ts` y sólo vale la sintaxis que Node puede borrar (sin `enum` ni `namespace`), porque Node ejecuta algunos sin compilar. Sus tipos los comprueban `bun run check:scripts` y el `check` de cada app.
- Edita los componentes `.meeko` originales y regenera los artefactos necesarios. No edites a mano `dist/`, `*.generated.ts` ni `*.compiled.ts`.
- Los paquetes públicos declaran en `sideEffects` los únicos módulos que el empaquetador conserva aunque nadie use sus exports: puntos de entrada ejecutables, `.css` y `.meeko`. Un módulo nuevo que sólo se importa por su efecto (`import './registro'`) se añade a esa lista; si no, desaparece del build de la aplicación.

## Dependencias

Cada dependencia externa se declara como `"catalog:"` en su `package.json` y su versión vive una sola vez en `workspaces.catalog` del `package.json` raíz. Bun no rechaza una versión literal ni quita del catálogo las entradas sin uso: revísalo tú.

- Para añadir o actualizar, cambia la versión en el catálogo, usa `"catalog:"` en cada consumidor y ejecuta `bun install` desde la raíz. Nunca escribas una versión literal en un `package.json`. Hay un único `bun.lock`.
- `@meekojs/ui`, `@meekojs/editor`, `@meekojs/i18n` y `@meekojs/icon` son dependencias externas como las demás: van por el catálogo. Subirlas tiene pasos propios ([releasing.md](releasing.md#traer-aquí-una-versión-nueva)).
- Excepciones: paquetes internos con `workspace:*`; `peerDependencies` con rangos explícitos, porque son el contrato con los consumidores; y variantes deliberadas en catálogos con nombre, como `catalog:typescript6` (API de TypeScript 6 para ESLint y Prettier).
- El catálogo `tooling` fija el `@meekojs/meeko` 1.16.0 de la raíz: es el núcleo que piden los plugins de ESLint y Prettier (`>=1.8 <2`), que así no dependen del `dist` del workspace.
- `overrides` lleva dos correcciones de seguridad que el paquete intermedio aún no admite: `remark-math`, de Crepe, pide KaTeX 0.16, y esta es la versión que usa Crepe; typescript-eslint 8.72, que fija `@meekojs/eslint-plugin`, pide minimatch 10, y la 8.73 pide la 11. Quítalas cuando dejen de hacer falta.
- `trustedDependencies` son los únicos paquetes que ejecutan su script de instalación.
- Dependabot no lee `bun.lock`: `.github/workflows/audit.yml` ejecuta `bun audit` cada día. `bun audit fix` sube lo que admiten los rangos.
- `@types/node` sigue el mínimo de `engines.node`; no lo subas de versión mayor por `bun outdated`.
- `parse5` va con su versión exacta: el parser de plantillas (`packages/meeko/src/compiler/parser/template.ts`) extiende su clase `Parser`, que no es API pública y puede cambiar en una versión menor. Al subirla, ejecuta `tests/self-closing.test.ts` y `tests/svg-template.test.ts`.
- En dependencias publicadas usa rangos (`^x.y.z`) salvo que la versión exacta sea necesaria: `bun pm pack` sustituye `catalog:` por ese valor en el paquete publicado.

## Desarrollo local

- Con el proxy de portless en marcha (`bun run portless proxy start`), `bun run dev` y `dev:site`, `dev:ui`, `dev:i18n` y `dev:dashboard` responden también por nombre (`https://ui.meeko.localhost`). Cada app lo declara con `dev.portless` en su `meeko.config.ts`: no hace falta envolver el script ni mantener una lista de nombres. `PORTLESS=0` lo desactiva.
- `bun run styles` escribe `.meeko/styles/main.css` de cada app sin arrancar el servidor, con el mismo contenido que `meeko dev`; `bun run --filter <app> styles` lo hace para una sola. Necesita los paquetes construidos. `meeko check` también la escribe.
- El script `check` de los paquetes y las comprobaciones de tipos de `verify:prepared` pasan por `scripts/typecheck.ts`, que comprueba los tipos con `bun check` si hay Bun 1.4.3 o posterior en el `PATH`: da los errores de `tsc --noEmit` unas cuatro veces más rápido. Cada Bun aplica las reglas del TypeScript que lleva dentro, no las del catálogo: el 1.5 de la CI, las de la 7.1, como el catálogo. Sube los dos a la vez. `MEEKO_TYPECHECK=tsc` fuerza tsc y `MEEKO_TYPECHECK=bun` exige Bun, como en el job de tipos y en el primer shard de `verify` de la CI. No sustituye a `meeko check`, que comprueba los `.meeko` de las apps, ni al tsc del build, que emite las declaraciones.
- La raíz no declara el `@meekojs/meeko` del workspace a propósito, sólo el 1.16.0 de npm del catálogo `tooling`: Turborepo metería el núcleo en la clave global y cualquier cambio suyo invalidaría la caché de todas las tareas.
- Los scripts de `package.json` se ejecutan con Bun: `bun archivo.ts` para los propios y `bun --bun <orden>` para las que instala un paquete (`meeko`, `eslint`, `prettier`), que sin `--bun` arrancarían Node por su `#!/usr/bin/env node`. Siguen en Node los E2E y la conformidad de workerd ([testing.md](testing.md#cómo-escribirlas)), y los benchmarks, que miden la salida `node`.
- Dos diferencias de Bun que hay que tener en cuenta. Lee una carpeta en el orden del disco, no por nombre como Node: ordena el resultado si ese orden se ve en la salida. Y carga `.env` por su cuenta expandiendo cada `$`, lo que estropea un hash de `meeko auth hash`: por eso cada app tiene `env = false` en su `bunfig.toml`.

## Commits y pull requests

- Conventional Commits con descripción concreta en español e imperativo: `fix(ui): corrige el foco del menú`.
- Ramas `tipo/<n>-descripcion`, con `Refs #<n>` en los commits y `Closes #<n>` en la PR.
- Una PR explica el problema, el comportamiento resultante, las pruebas ejecutadas y las incidencias relacionadas, con capturas si el cambio es visual.
