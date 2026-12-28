# Pruebas

## Qué ejecutar

Ejecuta sólo las pruebas de lo que editaste: los archivos de prueba que tocaste o añadiste y los que cubren directamente el código modificado.

- `bun run test:changed` las elige y las ejecuta. Opciones: `--base <ref>` para una rama, `--list` para ver el plan, `--no-build`, `--timeout <s>` y `--max-transitive <n>`. Construye antes los paquetes de `packages/`, y una web sólo si alguna de sus pruebas nombra `dist/`. Nunca lanza `*.e2e.*` ni la suite completa.
- Si cambia lo que publica el núcleo (`packages/meeko/src/` sin sus textos, `bin/`, `package.json`, `tsconfig.json`, `tsconfig.build.json` o `scripts/build-package.ts`), `test:changed` ejecuta también `package:smoke` al final, que prueba el paquete en un consumidor fuera del monorepo. Tarda bastante más que las pruebas, necesita red y `--no-build` lo omite, porque empaquetar construye `dist`.
- A mano, desde la carpeta del paquete: `bun test --timeout=120000 --isolate ./tests/<archivo>.test.ts`. Sin `./`, Bun toma la ruta como un filtro; sin `--timeout`, cada prueba tiene 5 s.
- Las pruebas de PostgreSQL de `meeko-docs-content`, `meeko-dashboard` y `meeko-site` se omiten sin `DATABASE_URL`; define la de desarrollo, nunca la de producción. En CI corren en el job `postgres-integration`, con su propio PostgreSQL.
- Los E2E de `meeko-site`, `meeko-dashboard` y los de `meeko-i18n-site` que usan la base corren en el job `database-browser`. Los de la web pública necesitan documentación publicada: en una base vacía, y sólo en una vacía, la crea `packages/docs-content/tests/support/seed-site.ts`. Si una prueba nueva pide una página o un texto que no está ahí, añádelo a ese archivo.
- Las pruebas de navegador de un proyecto Meeko usan `@meekojs/meeko/testing` (`startApp`, `launchBrowser` y `withPage`, en `packages/meeko/src/testing/`) sobre la salida de `meeko build`, con `playwright-core` instalado. `MEEKO_BROWSER` cambia el motor, `MEEKO_CHROME_PATH` el ejecutable de Chromium y `MEEKO_E2E_ARTIFACTS` guarda capturas y trazas de los fallos. Los E2E de `meeko-i18n-site` que arrancan `meeko dev` sólo comparten `launchBrowser`.
- El núcleo se prueba con Bun en Windows en cada PR; con Node, y con Bun en Linux, cada noche y antes de publicar (`node-tests.yml`), porque los proyectos lo usan en los dos y las webs se sirven con Bun en Linux. Para repetir una en Node: `node --import tsx --test tests/<archivo>.test.ts`.

No ejecutes la suite completa de un paquete, `bun run test`, `bun run verify`, `bun run e2e` ni `bun run ci:local` salvo que se pida explícitamente. Si un cambio puede afectar a algo que no probaste, dilo en el resumen en vez de ejecutarlo todo.

## Cómo escribirlas

- Se escriben con `node:test` y `node:assert`, nunca con `bun:test`: las ejecuta `bun test`, y las del núcleo también Node. Las pruebas unitarias se llaman `*.test.ts`; los escenarios de navegador, `*.e2e.ts`.
- Añade regresiones de comportamiento: un error corregido lleva la prueba que lo reproduce.
- Un cambio del compilador cubre SSR, hidratación, actualizaciones y liberación de recursos cuando corresponda.
- Un proyecto Meeko con `node:test` usa `node --import @meekojs/meeko/test-loader --test <archivos>`: resuelve imports sin extensión, de directorio y los alias del proyecto, y añade los autoimports a los módulos de `app/`, `server/` y `shared/` (código en `packages/meeko/src/test-loader/`).
- Una prueba que lanza otro proceso con `process.execPath` lo lanza en el runtime que ejecuta las pruebas. Si necesita Node, usa `nodeCommand` de `packages/meeko/tests/helpers/node-command.ts`.
- `bun test` no cuenta las subpruebas de `t.test`, pero las ejecuta y su fallo hace fallar la prueba.
- Siguen en Node los E2E, porque Playwright no admite Bun, y la conformidad de workerd, porque Wrangler tampoco.
- Antes de crear un auxiliar, busca en `tests/helpers/` o `tests/support/` del paquete.
- Una prueba de `apps/` que arranca `meeko dev` o la salida de `meeko build` usa `startDevServer` o `startServer` de `scripts/test-support/dev-server.ts`: eligen un puerto libre y vuelven a empezar en otro si algo lo toma antes. No copies ese arranque.
- No hay un umbral numérico de cobertura.

## Suites amplias, sólo cuando se pidan

- `bun run test`: pruebas del núcleo.
- `bun run --filter <paquete> test`: pruebas de un paquete.
- `bun run verify`: pruebas del núcleo y de los scripts, `design:check`, `skill:check`, ejemplos y compilación.
- `bun run ci:local`: los jobs de `.github/workflows/ci.yml` y los gates de publicación (`--only package-gates`), normalmente antes de una PR. No se detiene en el primer fallo y resume al final los fallidos y los omitidos por falta de una herramienta (`pwsh`, `bun`, `deno`, Redis, PostgreSQL). Se acota con `--only checks,core-tests`, `--skip performance`, `--no-build` y `--list`.
- `bun run package:smoke` y `bun run package:workspace-smoke`: humos de los paquetes. Son scripts de Node y no necesitan `pwsh`; los `.ps1` homónimos son envoltorios por compatibilidad.

- `bun run --filter meeko-ui-site test:e2e` y `bun run --filter meeko-i18n-site test:e2e`: las webs en el navegador, con `bun run build` hecho. Los componentes de `@meekojs/ui` se prueban en su repositorio.

Los tiempos y el reparto de CI están en [ci-performance.md](ci-performance.md).
