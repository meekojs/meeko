# Roadmap

Plan por versión de lo que entra a continuación. El detalle de cada punto (qué falta, por qué y su prioridad) está en su incidencia de [GitHub Issues](https://github.com/meekojs/meeko/issues); aquí sólo se decide el orden.

- Cada punto es el número de una incidencia (`- #123`). Lo que va detrás es una ayuda para leer este archivo: el título, el estado (abierta, fusionada o publicada) y la prioridad salen siempre de GitHub, así que renombrar o fusionar una incidencia no cambia el plan.
- Una idea nueva se reporta como incidencia (skill `meeko-feedback`) y se añade aquí con su número cuando se planifica. Un punto sin incidencia no cuenta como hecho: `pnpm tracking:data --check` falla si cita un número que no existe, y una prueba de `scripts/` comprueba el formato de este archivo.
- La página de seguimiento (`scripts/tracking`, `pnpm tracking:data`) cuenta como hecho todo punto cuya incidencia está cerrada y distingue la fusionada de la publicada (la PR que la cerró está en una etiqueta de versión).
- Las fechas son orientativas. Lo que no aparece en ningún hito sigue sin planificar.
- Al publicar una versión, borra su hito.

## 1.18 — Bloqueos de las apps y publicación de UI

- **Fecha objetivo:** 2026-12-15
- **Meta:** que las apps dejen de depender de paquetes enlazados y de rodeos, y cerrar lo que las versiones anteriores dejaron a medias en la documentación.

- #125 Tailwind Merge de UI trata como color los tamaños de texto del proyecto (`text-body`) y borra el color
- #131 `meeko build` detecta `redis` por `NODE_PATH` y falla con paquetes `@meekojs/*` enlazados
- #138 `useForm` con `action` envía la salida transformada y el servidor la revalida (400)
- #127 El menú estrecho de `UIHeader` no atrapa el foco ni tiene botón de cerrar (opción `UIDrawer`)
- #121 Listar el cambio de color contextual de UI 1.15 como incompatible en `stability`
- #122 Faltan guías de migración de la 1.9 a la 1.11 y de la 1.13 a la 1.15

## 1.19 — Tipos y diagnósticos contra los fallos silenciosos

- **Fecha objetivo:** 2026-12-29
- **Meta:** que un error de uso se vea al escribirlo o en `meeko check`, y no como una página que se pinta mal sin avisar.

- #135 `definePage({ load })` tipa `context` como `unknown` y obliga a usar `getRequestContext()`
- #218 `defineServerRuntime`: `auth.user` antes de `services` rompe `context.services`
- #167 `UIButton` y `UILink`: `to` con unión de rutas u opcional falla la comprobación de tipos
- #133 Regla ESLint contra clases de Tailwind con interpolación en `defineTheme` y `class`
- #147 Aviso cuando una clase usa `var(--spacing)` (proponer `var(--ui-space-1)`)
- #183 Marcador de hidratación terminada (`data-meeko-hydrated`) para pruebas en el navegador

## 1.20 — Rendimiento y piezas de servidor

- **Fecha objetivo:** 2027-01-12
- **Meta:** medir el servidor HTTP con un presupuesto, subir su techo y dar a las apps las piezas de servidor que hoy copian entre sí.

- #112 Añadir benchmark de peticiones por segundo del servidor de producción a `benchmark:budget`
- #114 La llamada interna de `load` a la API pasa por `Request`/JSON y limita las páginas SSR con datos
- #116 Medir si el servidor retiene memoria bajo carga (500-600 MB tras cientos de miles de peticiones)
- #180 Exportar `boundedText` y `boundedJson` para leer el cuerpo con límite de bytes
- #173 Protección SSRF en `@meekojs/utils`: `isPublicAddress` y `publicUrlProblem`
- #174 Claves de API por cliente para rutas servidor a servidor (`apiKeyAuth`, `ApiKeyStore`)
- #175 `authorize` de `defineApiRoute`: devolver el sujeto al handler y permitir 401
- #179 Cabeceras de seguridad y CSP por página con `definePage` (también en `meeko dev`)
- #139 Tareas periódicas nativas en el servidor (`defineTask({ every, run })`) con CLI
