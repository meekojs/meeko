# Roadmap

Plan por versión de lo que entra a continuación. El detalle de cada punto (qué falta, por qué y su prioridad) está en su incidencia de [GitHub Issues](https://github.com/meekojs/meeko/issues); aquí sólo se decide el orden.

- Cada punto es el número de una incidencia (`- #123`). Lo que va detrás es una ayuda para leer este archivo: el título, el estado (abierta, fusionada o publicada) y la prioridad salen siempre de GitHub, así que renombrar o fusionar una incidencia no cambia el plan.
- Una idea nueva se reporta como incidencia (skill `meeko-feedback`) y se añade aquí con su número cuando se planifica. Un punto sin incidencia no cuenta como hecho: `pnpm tracking:data --check` falla si cita un número que no existe, y una prueba de `scripts/` comprueba el formato de este archivo.
- La página de seguimiento (`scripts/tracking`, `pnpm tracking:data`) cuenta como hecho todo punto cuya incidencia está cerrada y distingue la fusionada de la publicada (la PR que la cerró está en una etiqueta de versión).
- Las fechas son orientativas. Lo que no aparece en ningún hito sigue sin planificar.
- Al publicar una versión, borra su hito.

## 2.11 — Errores que se entienden y despliegues sin sobresaltos

- **Fecha objetivo:** 2027-01-05
- **Meta:** que un fallo, un despliegue o una pestaña que se cierra no dejen a nadie sin respuesta ni llenen la monitorización de ruido.

- #739 Páginas de error 403 y 500 en SSR, con layout e hidratadas
- #924 La página de error, también al navegar
- #925 La página de error, también con parámetros no válidos
- #926 `modulepreload` del `+error.meeko`
- #740 `requestId` en la página de error
- #917 Una pestaña que se cierra durante un `broadcast` no es un error
- #916 `load:lazy` se recupera tras un despliegue
- #742 Autoimports de servidor en `test-loader`
- #906 HMR de `meeko dev` detrás de un proxy HTTPS
- #722 Cambiar `theme` con `meeko dev` en marcha
- #784 `MEEK154` avisa de `x = await …`, que falla en Safari
- #744 Tipo `StaticRouteId`
- #833 Tipos de Bun en los `tsconfig` generados
- #831 Avisos falsos de `addPublicFile` en CSS
- #732 Tema claro u oscuro fijado por página
- #615 Composable `useRelativeTime` que se actualiza solo
- #907 `useForm` conserva sus campos en la recarga en caliente

## 2.12 — Memoria

- **Fecha objetivo:** 2027-01-19
- **Meta:** que `meeko build` quepa en máquinas y contenedores pequeños.

- #687 Memoria de `meeko build`: falta confirmarla en el proyecto que la reportó
