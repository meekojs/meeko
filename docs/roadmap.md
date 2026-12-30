# Roadmap

Plan por versión de lo que entra a continuación. El detalle de cada punto (qué falta, por qué y su prioridad) está en su incidencia de [GitHub Issues](https://github.com/meekojs/meeko/issues); aquí sólo se decide el orden.

- Cada punto es el número de una incidencia (`- #123`). Lo que va detrás es una ayuda para leer este archivo: el título, el estado (abierta, fusionada o publicada) y la prioridad salen siempre de GitHub, así que renombrar o fusionar una incidencia no cambia el plan.
- Una idea nueva se reporta como incidencia (skill `meeko-feedback`) y se añade aquí con su número cuando se planifica. Un punto sin incidencia no cuenta como hecho: `pnpm tracking:data --check` falla si cita un número que no existe, y una prueba de `scripts/` comprueba el formato de este archivo.
- La página de seguimiento (`scripts/tracking`, `pnpm tracking:data`) cuenta como hecho todo punto cuya incidencia está cerrada y distingue la fusionada de la publicada (la PR que la cerró está en una etiqueta de versión).
- Las fechas son orientativas. Lo que no aparece en ningún hito sigue sin planificar.
- Al publicar una versión, borra su hito.

## 2.19 — Hidratación

- **Meta:** que un dato distinto o que cambia no deje la página sin responder ni borre lo que la persona tenía a medias.

- #1313 Un texto distinto al hidratar deja la página sin responder
- #1308 Un componente con `await` rehace su DOM al cambiar una prop; la decisión está en #1070
