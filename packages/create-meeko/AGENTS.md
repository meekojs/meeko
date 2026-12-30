# create-meeko

La orden `npm create meeko` (`pnpm create meeko`, `bun create meeko`, `yarn create meeko`): crea una aplicación full-stack de Meeko. El uso está en [README.md](README.md).

## Estructura

- `src/cli.ts`: argumentos y los siguientes pasos según el gestor (`npm_config_user_agent`).
- `src/questions.ts`: lo que pregunta en un terminal interactivo cuando las opciones no lo dicen.
- `src/index.ts`: el bin; pasa a `run` la versión del paquete.
- `scripts/build.ts`: empaqueta todo con esbuild en `dist/index.js`.

## Reglas

- La plantilla no vive aquí: es la de `meeko init-framework`, en `packages/meeko/src/framework/starter.ts` (los archivos del proyecto), `starter-app.ts` (los de `app/`, con y sin UI e i18n), `starter-messages.ts` (sus textos), `init.ts` y `deploy-docker.ts`, que el build incrusta; lo que cambia con cada gestor de paquetes está en `packages/meeko/src/package-managers.ts`. Un cambio de la plantilla se hace allí y se prueba en el núcleo; aquí sólo cambia lo propio de esta orden.
- Sin dependencias en ejecución: `dist/index.js` sólo importa módulos `node:*`. Lo que se añada al núcleo e importe esta orden tiene que poder empaquetarse (nada de leer archivos junto a `import.meta.url`).
- Su versión es la de `@meekojs/meeko`, y el proyecto generado fija el núcleo en esa versión: se publican juntos.
- Las versiones de `@meekojs/ui` e `i18n` del proyecto son `starterPackages` (`starter.ts`): al subirlas en el catálogo, súbelas también (una prueba del núcleo lo comprueba). Una combinación nueva de opciones entra en las pruebas de `packages/meeko/tests/framework-init.test.ts`, que la comprueban y la prueban.

## Pruebas

`bun run --filter create-meeko test` construye y ejecuta `tests/`: `cli.test.ts` copia el paquete a una carpeta temporal sin `node_modules` y lo lanza como lo haría npm; `questions.test.ts` responde a las preguntas sin terminal real.
