# Contribuir a Meeko

## Convenciones

- Escribe código, identificadores, nombres de archivos y errores técnicos en inglés.
- Escribe JSDoc de las API públicas y la documentación para usuarios en español.
- Usa mensajes de commit en español, en modo imperativo y con una intención concreta. Ejemplos: `Agrega posiciones al parser de componentes` y `Corrige la hidratación de listas con claves`.
- Separa cambios funcionales, documentación y ajustes de formato cuando tengan objetivos independientes.

## Estructura

El repositorio es un workspace de Bun con un único lockfile: el paquete `@meekojs/meeko` en `packages/meeko`, `create-meeko` en `packages/create-meeko` y los sitios en `apps/*`. `@meekojs/ui`, `@meekojs/i18n` y `@meekojs/icon` viven en sus repositorios (`meekojs/ui`, `meekojs/i18n` y `meekojs/icon`) y los sitios usan sus versiones publicadas; un cambio de un componente se propone allí, y las incidencias de todos se registran aquí. El plugin de ESLint, el de Prettier y las extensiones de VS Code y de Chrome DevTools viven en sus repositorios (`meekojs/eslint-plugin`, `meekojs/prettier-plugin`, `meekojs/vscode` y `meekojs/devtools`); este workspace usa las versiones publicadas de los plugins para su lint y su formato. El logo (`assets/brand/`) es del repositorio; la documentación del sitio vive en una base de datos y se edita en el dashboard (`apps/dashboard`), y `docs/` sólo guarda documentos operativos. Instala siempre desde la raíz.

## Verificación local

```powershell
bun install
bun run lint
bun run verify
bun run example:bundle
```

`bun run lint` ejecuta ESLint sobre todo el workspace con la configuración de `eslint.config.ts` (las reglas recomendadas de ESLint y typescript-eslint, sin información de tipos) y debe terminar sin errores; los avisos señalan deuda conocida. `bun run lint:fix` aplica las correcciones automáticas. Los componentes `.meeko` no pasan por ESLint: los validan el compilador y `meeko check`.

Mientras desarrollas, `bun run test:changed` ejecuta sólo las pruebas asociadas a los archivos que has editado (`--list` muestra el plan, `--base <ref>` compara con una rama); nunca lanza la suite completa ni los E2E. El CI de cada PR ejecuta `ci.yml`, que sólo corre los jobs cuyas rutas cambiaron (todos, en `push` a `main`); `bun run ci:local` los ejecuta en local. Los humos de paquete (`bun run package:smoke`, `bun run package:workspace-smoke`) son scripts de Node y no necesitan PowerShell. Véase [Contribuir a Meeko](https://meekojs.com/docs/contributing) y [Tiempos de CI y publicación](docs/ci-performance.md).

Las órdenes de la raíz reenvían al paquete (`bun run --filter @meekojs/meeko <orden>`); para otra pieza usa su filtro, por ejemplo `bun run --filter meeko-docs test`. `verify` comprueba el código fuente y el ejemplo con TypeScript 7, ejecuta las pruebas y genera el componente de ejemplo. Una prueba de compilador debe demostrar también la salida SSR, la hidratación y un diagnóstico relevante cuando corresponda.

## Cambios al formato `.meeko`

Documenta cada nueva construcción en la [guía de arquitectura](https://meekojs.com/docs/architecture), que se edita en el dashboard de documentación: su texto vive en la base, no en el repositorio. La salida de servidor y la de navegador deben compartir semántica. Agrega un caso que pruebe HTML inicial, coincidencia de hidratación, actualización posterior y liberación de recursos.

Los archivos generados (`dist`, `*.generated.ts`, `*.bundle.js`) se mantienen fuera de Git. El código fuente de `.meeko` es la referencia para editar componentes.
