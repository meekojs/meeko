# Pruebas

## Qué ejecutar

Ejecuta sólo las pruebas de lo que editaste: los archivos de prueba que tocaste o añadiste y los que cubren directamente el código modificado.

- `bun run test:changed` las elige y las ejecuta. Opciones: `--base <ref>` para una rama, `--list` para ver el plan, `--no-build`, `--timeout <s>` y `--max-transitive <n>`. Nunca lanza `*.e2e.*` ni la suite completa.
- A mano, desde el paquete: `node --import tsx --test tests/<archivo>.test.ts`.

No ejecutes la suite completa de un paquete, `bun run test`, `bun run verify`, `bun run e2e` ni `bun run ci:local` salvo que se pida explícitamente. Si un cambio puede afectar a algo que no probaste, dilo en el resumen en vez de ejecutarlo todo.

## Cómo escribirlas

- Predomina `node:test`, con `tsx` para TypeScript. Las pruebas unitarias se llaman `*.test.ts` o `*.test.mjs`; los escenarios de navegador, `*.e2e.ts` o `*.e2e.mjs`.
- Añade regresiones de comportamiento: un error corregido lleva la prueba que lo reproduce.
- Un cambio del compilador cubre SSR, hidratación, actualizaciones y liberación de recursos cuando corresponda.
- Un proyecto Meeko con `node:test` usa `node --import @meekojs/meeko/test-loader --test <archivos>`: resuelve imports sin extensión, de directorio y los alias del proyecto (código en `packages/meeko/src/test-loader/`).
- Antes de crear un auxiliar, busca en `tests/helpers/` o `tests/support/` del paquete.
- No hay un umbral numérico de cobertura.

## Suites amplias, sólo cuando se pidan

- `bun run test`: pruebas del núcleo.
- `bun run --filter <paquete> test`: pruebas de un paquete.
- `bun run verify`: pruebas del núcleo y de los scripts, `design:check`, `skill:check`, ejemplos y compilación.
- `bun run ci:local`: los jobs de `.github/workflows/ci.yml` y los gates de publicación (`--only package-gates`), normalmente antes de una PR. No se detiene en el primer fallo y resume al final los fallidos y los omitidos por falta de una herramienta (`pwsh`, `bun`, `deno`, Redis). Se acota con `--only checks,core-tests`, `--skip performance`, `--no-build` y `--list`.
- `bun run package:smoke` y `bun run package:workspace-smoke`: humos de los paquetes. Son scripts de Node y no necesitan `pwsh`; los `.ps1` homónimos son envoltorios por compatibilidad.

- `bun run --filter meeko-ui-site test:e2e` y `bun run --filter meeko-i18n-site test:e2e`: las webs en el navegador, con `bun run build` hecho. Los componentes de `@meekojs/ui` se prueban en su repositorio.

Los tiempos y el reparto de CI están en [ci-performance.md](ci-performance.md).
