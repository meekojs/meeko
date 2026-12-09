# Página de seguimiento

Línea de tiempo de los commits de Meeko por versión y por área, con los pendientes de `IDEAS.md` por prioridad. Se publica como artifact privado de Claude.

- `extract.mjs` lee el historial de git, las etiquetas `v*`, `IDEAS.md` y `docs/roadmap.md` y escribe `data.json`.
- Un punto de `docs/roadmap.md` cuenta como hecho cuando su título ya no está en `IDEAS.md`. El script lista esos puntos al terminar: si alguno sólo cambió de título, corrígelo en el roadmap.
- `page.html` es la página: carga `data.json` de su misma carpeta.

Los datos son una foto del momento en que se generan. Para actualizarlos:

```bash
pnpm tracking:data <carpeta de salida>
```

Después se publica `page.html` junto con el `data.json` generado. Git no registra cuánto duró cada tarea, así que la página muestra cada commit en su hora, sin duraciones.
