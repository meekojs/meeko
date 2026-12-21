# Roadmap

Plan por versión de lo que entra a continuación. El detalle de cada punto (qué falta, por qué y su prioridad) está en su incidencia de [GitHub Issues](https://github.com/meekojs/meeko/issues); aquí sólo se decide el orden.

- Cada punto es el número de una incidencia (`- #123`). Lo que va detrás es una ayuda para leer este archivo: el título, el estado (abierta, fusionada o publicada) y la prioridad salen siempre de GitHub, así que renombrar o fusionar una incidencia no cambia el plan.
- Una idea nueva se reporta como incidencia (skill `meeko-feedback`) y se añade aquí con su número cuando se planifica. Un punto sin incidencia no cuenta como hecho: `pnpm tracking:data --check` falla si cita un número que no existe, y una prueba de `scripts/` comprueba el formato de este archivo.
- La página de seguimiento (`scripts/tracking`, `pnpm tracking:data`) cuenta como hecho todo punto cuya incidencia está cerrada y distingue la fusionada de la publicada (la PR que la cerró está en una etiqueta de versión).
- Las fechas son orientativas. Lo que no aparece en ningún hito sigue sin planificar.
- Al publicar una versión, borra su hito.

## 2.6 — Diagnósticos, pruebas y herramientas de publicación

- **Fecha objetivo:** 2026-12-23
- **Meta:** avisar de los fallos silenciosos que quedan, dar a los proyectos costuras públicas para probar y quitar las pruebas inestables y las herramientas que frenan la publicación.

- #693 `createAccounts` acepta un almacén no persistente en producción
- #681 `meeko check --max-warnings <n>` para usar los avisos como puerta
- #680 `UIPageHeader` desborda con títulos largos
- #695 `definePage(...)` sin `export const route` se ignora sin avisar
- #679 `UITabs` no lleva a la vista la pestaña seleccionada
- #678 No hay una costura pública para simular el envío de Web Push en pruebas
- #620 El e2e de documentación cuenta los componentes con un número escrito a mano
- #629 E2E inestable de `UIDataTable` al ocultar la columna ordenada
- #663 `mf release` choca con el límite secundario de GraphQL
- #590 Documentar que un layer instalado ve los autoimports y alias del proyecto
