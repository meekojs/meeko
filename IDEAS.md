# Ideas y mejoras pendientes

Candidatos a mejora detectados al usar Meeko o al revisar su documentación. No es un plan con fechas: el plan está en [docs/roadmap.md](docs/roadmap.md). Cada entrada lleva la fecha en que se detectó, qué falta o qué mejorar, por qué y una prioridad sugerida (alta, media o baja). Al resolver una, bórrala.

## 2026-12-07 — Revisión del skill para la 1.15

Detectadas al contrastar la documentación con el código fuente.

### Los formularios nativos aceptan un nivel menos que los tipos

- **Qué:** `Paths` (`packages/meeko/src/app/composables/useForm.ts`) admite rutas de hasta cinco segmentos, pero `maxFormDepth` (`packages/meeko/src/server/forms/index.ts`) es `4`. Un campo como `sections.0.entries.2.name`, el que produce `row.array`, compila y funciona con JavaScript, y sin él el envío nativo responde `400 INVALID_FORM`.
- **Por qué:** rompe la promesa de que un formulario tipado funciona sin JavaScript, y ni la documentación ni el CHANGELOG lo avisan. Falta decidir si se sube el límite del servidor, se baja el de los tipos o se añade un diagnóstico.
- **Prioridad:** alta.

### Errata en el ejemplo de `form.redirect`

- **Qué:** `docs/framework-api.md` y `docs/en/framework-api.md` muestran `` `/graciasíid=${saved.id}` `` en el comentario del ejemplo de `form`. Debe ser `` `/gracias?id=${saved.id}` ``.
- **Por qué:** es el ejemplo que se copia para la redirección tras un envío nativo.
- **Prioridad:** baja.

### `FormAction` no se autoimporta y la documentación no lo dice

- **Qué:** los tipos `Form`, `FormField`, `FieldArray` y `FieldRow` se autoimportan en el código de la app, pero `FormAction` no está en `packages/meeko/src/autoimports/registry.ts` y hay que importarlo de `@meekojs/meeko/framework`.
- **Por qué:** es incoherente con el resto de tipos de formularios. Falta decidir si se añade al registro o se documenta la excepción.
- **Prioridad:** baja.

### La documentación de auth omite o deja ambiguos tres detalles

- **Qué:**
  - `framework-auth-composable.md` lista los campos de `SessionInfo` sin `signedInAt`, que sí existe (`packages/meeko/src/server/runtime/sessions.ts`).
  - No queda claro que `requireUser()` sólo funciona en el nivel superior de `<script server>` y en el middleware de rutas de servidor, que en API y RPC lanza `MEEK073`, y que omite `?next` cuando la página actual ya es la de inicio de sesión.
  - El `purpose` de un token de un solo uso debe empezar por letra o dígito; la documentación sólo enumera los caracteres permitidos.
- **Por qué:** son los puntos donde es fácil escribir código que compila y falla en ejecución.
- **Prioridad:** media.

### Faltan dos códigos en la tabla de estabilidad

- **Qué:** `MEEK_CONFIG` y `MEEK_UNUSED_CLASS` están definidos en el servidor de lenguaje (`packages/meeko/src/language-server/diagnostics.ts`) y no aparecen en `docs/stability.md`.
- **Por qué:** la tabla se presenta como la lista completa de diagnósticos.
- **Prioridad:** baja.

### El cambio de color contextual de UI no figura como incompatible

- **Qué:** el CHANGELOG de `@meekojs/ui` 1.15 lo marca como incompatible para quien personaliza el tema, pero la tabla de excepciones de `docs/stability.md` sólo recoge los espacios en blanco de la plantilla y el middleware de los layers.
- **Por qué:** quien actualice un tema propio no lo verá en la lista de cambios que requieren acción.
- **Prioridad:** media.

### No hay guía de migración de la 1.9 a la 1.11 ni de la 1.13 a la 1.15

- **Qué:** existen `migration-1.0.md` a `migration-1.8.md` y `migration-1.12.md`. La 1.15 trae un cambio incompatible (espacios en blanco) cuya migración sólo está en el CHANGELOG.
- **Por qué:** los proyectos que se migran a Meeko y saltan varias versiones no tienen un sitio único que consultar.
- **Prioridad:** media.

### Los snippets de `UITabs` y `UIResizable` están mal nombrados en `ui-api.md`

- **Qué:** `docs/en/ui-api.md` escribe `<key>` como marcador del snippet; los nombres reales son `panel-<value>` (`UITabs`) y `panel-<id>` (`UIResizable`).
- **Por qué:** la referencia se genera, así que conviene corregirlo en el generador o en el JSDoc de origen.
- **Prioridad:** baja.

## 2026-12-07 — Mantenimiento del skill

### Generar el catálogo de componentes del skill

- **Qué:** el catálogo de `@meekojs/ui` en `plugins/meeko/skills/meeko/references/tooling.md` se escribe a mano. Se quedó diez componentes atrás en pocas horas. Se puede generar desde los `types.ts` y el JSDoc, como ya se hace con `ui-api.md`, y comprobarlo en `pnpm verify`.
- **Por qué:** el skill es lo que hace que un agente use un componente nativo en vez de escribir uno o añadir una dependencia externa.
- **Prioridad:** media.

### Actualizar el skill como paso de la publicación

- **Qué:** añadir a `docs/releasing.md` el paso de poner al día `plugins/meeko` (referencias y `version` de `plugin.json`) con cada minor.
- **Por qué:** el skill llegó a la 1.15 una versión por detrás.
- **Prioridad:** baja.
