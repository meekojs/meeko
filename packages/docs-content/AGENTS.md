# meeko-docs-content

Datos y render de la documentación. La fuente del texto es PostgreSQL, no el repositorio. El modelo completo está en [README.md](README.md).

## Estructura

- `migrations/`: esquema, en archivos `NNN_nombre.sql`.
- `src/db/`: acceso a datos. `src/content/`: catálogo, referencia y render. `src/sources/`: lectura del código y de las webs.
- `src/agent/`: agente de mantenimiento. `src/moderation/`, `src/metrics/`, `src/monitoring/`: lo que leen y escriben las apps.

## Reglas

- Una migración aplicada no se modifica: se registra con su checksum. Cambia el esquema con una migración nueva, con el número siguiente.
- No edites las filas a mano ni publiques un snapshot parcial: usa `publishDocumentation` o los scripts `docs:*` de `apps/meeko`.
- Los módulos `*/shared` también los carga el navegador: sin `pg` ni módulos de Node.
- `meeko-docs-content/snapshots` y `meeko-docs-content/agent-docs` son lo que carga el servidor del site: no metas el render en su grafo de imports.
- Todas las consultas van parametrizadas y aceptan un `Database`. Un script llama a `closePool()` al terminar.
- Los textos del catálogo y la taxonomía (`src/content/*.json`) sí son código y se editan aquí.

## Pruebas

`bun test --timeout=120000 --isolate ./tests/<archivo>.test.ts`, desde esta carpeta. Las que usan la base necesitan `DATABASE_URL` y trabajan en un esquema temporal (`tests/support/database.ts`). Usa siempre la base de desarrollo, nunca la de producción. `core-postgres.test.ts` prueba aquí, contra un PostgreSQL real, `@meekojs/meeko/postgres` y `createSqlDrivers`, y `core-analytics.test.ts`, `@meekojs/meeko/analytics/server`, porque el núcleo no depende de `pg`. `bun run check` de la raíz no incluye este paquete: usa `bun run --filter meeko-docs-content check`.
