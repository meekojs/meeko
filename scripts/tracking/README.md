# Página de seguimiento

Línea de tiempo de los commits de Meeko por versión y por área, con las incidencias abiertas por prioridad y el plan por versión. Se publica como artifact privado de Claude.

- `extract.ts` lee el historial de git, las etiquetas `v*`, las incidencias de GitHub y `docs/roadmap.md` y escribe `data.json`.
- Cada punto de `docs/roadmap.md` es el número de una incidencia (`- #123`). El título, el estado y la prioridad salen de GitHub: renombrar o fusionar una incidencia no cambia el plan, y un número que no existe es un error, no un punto hecho.
- La página distingue **abierta**, **fusionada** (incidencia cerrada cuya PR aún no está en ninguna etiqueta `v*`) y **publicada** (la PR está en una etiqueta; se muestra la versión). Una incidencia cerrada como «no planificada», `duplicate`, `wontfix` o `invalid` se muestra como descartada.
- `page.html` es la página: carga `data.json` de su misma carpeta.

Los datos son una foto del momento en que se generan. Para actualizarlos:

```bash
bun run tracking:data <carpeta de salida>                    # lee las incidencias con `gh` (basta el permiso `repo`)
bun run tracking:data <carpeta de salida> --issues datos.json  # o de un JSON exportado
bun run tracking:data --check                                # sólo comprueba que el roadmap cite incidencias que existen
```

El JSON exportado es la salida de `gh issue list -R meekojs/meeko --state all --limit 2000 --json number,title,state,stateReason,labels,createdAt,closedAt,closedByPullRequestsReferences`, o la de `meeko-feedback board --json` (de la que sólo se leen las incidencias de `meekojs/meeko`, y que no distingue fusionada de publicada por la PR: usa el estado «Released» del tablero).

Después se publica `page.html` junto con el `data.json` generado. Git no registra cuánto duró cada tarea, así que la página muestra cada commit en su hora, sin duraciones.
