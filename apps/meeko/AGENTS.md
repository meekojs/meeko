# meeko-site

Web y documentación del framework (puerto 4173). Sirve el snapshot activo de PostgreSQL. El detalle está en [README.md](README.md).

## Reglas

- El texto de las guías y de la referencia no está aquí: se edita en el dashboard y se publica con `docs:sync`. No crees Markdown de la web en el repositorio.
- Sin diseño propio, salvo las imágenes y los efectos que enumera [DESIGN.md](DESIGN.md).
- Cada texto de interfaz está en `app/locales/es` y `app/locales/en`, con las mismas claves.
- El servidor sólo lee con `meeko-docs-content/snapshots` y, para el MCP, `meeko-docs-content/agent-docs`. Una página oculta por moderación responde 404 y desaparece también de la búsqueda, del sitemap, de `llms.txt` y del MCP.
- `DATABASE_URL` va en `apps/meeko/.env` (véase `.env.example`) y apunta a la base de desarrollo.

## Comandos

- `bun run dev:site`: desarrollo. `bun run --filter meeko-site check`: tipos y contratos.
- `db:migrate`, `docs:import`, `docs:sync` y `docs:seed-skill`: escriben en la base de `DATABASE_URL`; comprueba cuál es antes de ejecutarlos.
- `bun test --timeout=120000 --isolate ./tests/<archivo>.test.mjs`, desde esta carpeta: una prueba.
