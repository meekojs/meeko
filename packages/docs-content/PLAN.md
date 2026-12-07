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
4. **El agente.** Ejecuciones registradas en la base, herramientas de lectura del código y de la documentación, compuerta de publicación, creación de documentos y traducciones en la base, script `docs:agent` y página en el dashboard. Se lanza al fusionar en `main` y de forma periódica.
5. **Limpieza del repositorio.** Borrar `docs/**`, la importación desde Git de la documentación y sus pruebas; reescribir los `@see` y los diagnósticos que enlazan a `docs/` en GitHub para que apunten al sitio; `health` deja de leer `docs/` del disco.
6. **Skill.** `plugins/meeko/skills/meeko` se genera desde la base en cada versión; `skill:check` se adapta.

## Pendiente fuera del código

- Ejecutar la adopción en producción antes de desplegar la fase 5 (la migración la hace sola si se despliega en orden).
- Confirmar que la copia diaria cubre la base `meekojs`: a partir de la fase 5 no hay otra copia del texto.
- Clave de la API de Claude en el entorno de producción y el disparador periódico en el servidor.
