# Plan del sistema de documentación

La base de datos (PostgreSQL) es la única fuente de la documentación. Un agente con la API de Claude la mantiene: detecta lo que el código dejó atrás, escribe revisiones y traducciones, y publica solo lo que pasa las comprobaciones. No hay chat para lectores. Este archivo se borra cuando la fase 6 esté en `main`.

## Decisiones

- El texto vive en `docs_sources` y `docs_revisions`; el sitio lee snapshots renderizados.
- La estructura (catálogo de guías, taxonomía de la referencia) y los hechos del código (JSDoc, tipos, props de UI) viven en el código y se leen al renderizar.
- El agente escribe revisiones con `author_kind = 'agent'`. Publica solo si pasan las comprobaciones; lo demás queda como borrador para revisar en el dashboard.
- El agente nunca borra una página: lo propone en el resumen de su ejecución.
- El repositorio deja de contener `docs/**`, los scripts de importación y las pruebas que leían esos archivos.

## Fases

1. **Hecha.** La base es la fuente del render (`origin`, `docs:adopt`).
2. **Hecha.** Seguridad antes del agente: lista blanca de HTML, `author_kind`.
3. **Hecha.** Props de UI al renderizar; taxonomía en el paquete; «pendiente» derivado.
4. **Hecha.** El agente: ejecuciones en `docs_agent_runs`, herramientas de sólo lectura, compuerta de publicación, documentos y traducciones creados en la base, `docs:agent` y página «Agente» en el dashboard.
5. **Hecha.** Limpieza del repositorio: sin `docs/**` del sitio, sin importación de la documentación desde Git; los `@see` apuntan a `meekojs.com`.
6. **Hecha.** El skill vive en la base (`kind = 'skill'`), el agente propone sus cambios como borradores y `pnpm skill:build` lo exporta.

## Pendiente fuera del código

- Decidir el tope de entrada de una ejecución: la prueba real en desarrollo (2026-12-07, `claude-opus-5-5`) leyó unos 4 M de tokens de caché en 38 peticiones, justo el tope (`maxRunInputTokens`), y dejó trabajo para la siguiente. Contar la caché por su precio, no por su tamaño, daría más margen con el mismo gasto.
- Un documento nuevo que no pasa la compuerta no se guarda (`rejected`) y el agente cree que queda como borrador: guardarlo como borrador o decírselo en `check_proposals`.
- `translation_diff` no encuentra el original del que salió una traducción adoptada desde Git, así que el agente compara los textos enteros; las guías grandes en inglés (framework-api, ui-api, framework-configuration) siguen desactualizadas.
- Comprobar por script que los bloques de código de cada traducción son idénticos a los del original: el agente encontró varias con cadenas y comentarios traducidos.
- Confirmar que la copia diaria cubre la base `meekojs` antes del primer release: no hay otra copia del texto.
- Crear el secreto `meekojs_anthropic_api_key` y añadir el paso `docs-agent` y su cron al pipeline (`docs/deploy-meekojs.md`, paso 5).
- Ejecutar los E2E del dashboard y del sitio, que se adaptaron sin ejecutarlos.
- Llevar las reglas del skill (`skillProblems`) a la publicación desde el dashboard: hoy sólo las aplica la compuerta del agente y `skill:check`.
