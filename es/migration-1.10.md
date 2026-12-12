# Actualizar de 1.9 a 1.10 y 1.11

**Origen:** 1.9.x. **Destino:** 1.10.x o 1.11.0. **Quién actúa:** quien selecciona desde su CSS o sus pruebas las clases `.meeko-ui-*` o los atributos `data-*` de estilo de `@meekojs/ui`. `1.11` no rompe nada respecto de `1.10`.

## Clases y atributos retirados

Los componentes de UI se pintan con Tailwind 4 y la hoja llega ya compilada: tu aplicación no necesita Tailwind. Desaparecen las clases `.meeko-ui-*` de los componentes, los atributos `data-*` que sólo daban estilo (`data-variant`, `data-size`, `data-tone`…) y las variables `--table-border`, `--table-background` y `--table-hover`. Se conservan `data-meeko-*`, todo el ARIA, `.meeko-ui-prose` y `.meeko-ui-sr-only`.

1. Busca `meeko-ui-` en tus hojas y pruebas.
2. Pasa cada regla a `class` (la raíz) o a `ui` (cada parte): `<UICard bind:ui="{ header: 'my-header' }">`. Las partes están en [Clases por slot](ui-api.md#clases-por-slot).
3. En las pruebas, selecciona por rol y nombre accesible.

## Reglas globales que ahora ganan

Una regla sin capa sobre un elemento, como `a { color: … }` o `button { … }`, gana a los componentes. Si un enlace o un botón de UI cambia de aspecto, limita esa regla a tu contenido.

## Otros cambios visibles

- `UIPopover mode="hint"` tiene aspecto de tooltip.
- `UICommandPalette` marca la fila activa con `aria-selected`, no con `data-active`, y escribe el extracto con `<small>`.
- `MeekoSelect`, `MeekoPopover` y `MeekoThemeToggle` ya no reciben estilo de UI: usa `UISelect` o `UICombobox`, `UIPopover` y `UIThemeToggle`. En la 2.0 se retiran: véase [Actualizar a 2.0](migration-2.0.md).

## Siguiente paso

Si sigues en la 1.12 o más, pasa a [Actualizar a 1.15](migration-1.15.md).
