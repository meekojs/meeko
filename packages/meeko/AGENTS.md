# @meekojs/meeko

Núcleo: compilador, runtime SSR e hidratación, framework, CLI y servidor de lenguaje. Todos los demás paquetes y apps dependen de él.

## Capas

`tests/architecture-boundaries.test.ts` falla si una capa de `src/` importa otra que no le corresponde o si hay un ciclo de imports en ejecución:

| Capa         | Puede importar, además de sí misma            |
| ------------ | --------------------------------------------- |
| `core`       | Nada.                                         |
| `shared`     | `core`                                        |
| `app`        | `core`, `shared`                              |
| `server`     | `core`, `shared`, `app`                       |
| `compiler`   | `core`, `shared` y sólo `app/definitions`     |
| `formatters` | `core`, `shared`, `app`, `compiler`           |
| `modules`    | `core`, `shared`, `app`, `server`, `compiler` |

El resto de carpetas (`framework`, `auth`, `language-server`, `autoimports`, `builtins`) no tiene esa restricción, pero sí la de no crear ciclos.

## Reglas

- La salida de servidor y la de navegador comparten semántica. Un cambio del compilador se prueba con el HTML inicial, la hidratación, una actualización posterior y la liberación de recursos.
- `src/builtins/*.compiled.ts` se genera desde los `.meeko` de `src/app/components`: edita el original y ejecuta `bun run --filter @meekojs/meeko builtins`.
- La API pública son las subrutas de `exports`. Sigue SemVer: lo obsoleto se mantiene hasta la siguiente versión major. Una subruta nueva necesita su descripción (y `audience: 'tool'` si es de herramientas) en `knownSubpaths` de `packages/docs-content/src/content/api-groups.ts`, que alimenta la referencia pública y `catalog.json`; después ejecuta `bun run skill:catalog`.
- `/eslint`, `/prettier`, `/vscode`, `/devtools`, `/grammar` y `/package.json` son el contrato de herramientas que viven en otros repositorios: romperlas no se ve en las pruebas de aquí.
- Un código `MEEK` nuevo debe aparecer en el skill: véase [docs/agent-skill.md](../../docs/agent-skill.md).
- El núcleo no añade dependencias de ejecución hacia los paquetes opcionales.

## Comandos

- `bun run --filter @meekojs/meeko check`: tipos de `src/`. Los de las pruebas, que la CI también comprueba: `bun run example:compile` y `bun ../../scripts/typecheck.ts -p tsconfig.test.json`, desde esta carpeta.
- `bun test --timeout=120000 --isolate ./tests/<archivo>.test.ts`, desde esta carpeta: una prueba. Las que usan `dist/` necesitan antes `bun run --filter @meekojs/meeko build`.
- Auxiliares de prueba: `tests/helpers/`. Pruebas por runtime (Node, Bun, Deno, workerd): `tests/conformance/`.
- Rendimiento de una ruta crítica: `benchmark:measure` y `benchmark:compare`, antes y después.
- Rendimiento o memoria del servidor: `benchmark:http`, con `--build base=… --build control=… --build change=.` y varias `--rounds`. Un cambio que no supera la diferencia entre `base` y `control` es ruido; en una máquina ocupada, compara el tiempo de CPU por petición.
