# Actualizar de 1.12 a 1.15

**Origen:** 1.12.x, 1.13.x o 1.14.x. **Destino:** 1.15.0. **Quién actúa:** quien lee el texto que pinta una plantilla, usa layers con carpetas `middleware` o personaliza el tema de `@meekojs/ui`. `1.13` y `1.14` no exigen cambios.

## Espacios en blanco de la plantilla

La plantilla condensa sus espacios como los pinta el navegador, así que el formato ya no cambia el resultado. Cambian `textContent` y el HTML, casi nunca el aspecto.

- Recorta el `textContent` que lea tu código y actualiza las instantáneas de HTML de las pruebas.
- Escribe `{' '}` donde necesites un espacio que la plantilla no tiene.

`<pre>`, `<textarea>` y `&nbsp;` conservan su contenido. Véase [Espacios en blanco](component-template.md#espacios-en-blanco).

## Middleware de los layers

`app/middleware` y `server/middleware` de cada layer, que antes se ignoraban, se ejecutan antes que los del proyecto. Revisa esas carpetas y mueve lo que no sea middleware a `app/utils` o `server/utils`.

## Color de `@meekojs/ui`

Sólo afecta a un tema propio o a las utilidades de color de UI:

- Navegador mínimo: Chrome 147, Firefox 146 o Safari 26, por `contrast-color()`.
- Cambia las utilidades retiradas (`bg-surface`, `text-text`, `border-border`…) con la tabla de abajo. La regla optativa `meeko/ui-color-tokens` las encuentra y corrige las que tienen un único equivalente.
- Sustituye `--ui-focus-ring-color` por `--ui-focus` y `--ui-color-autofill` por `--ui-autofill`.
- Una regla que redefina un token para un tema anidado se escribe `:root, [data-theme]`.
- Una receta propia que recorría `selection.compoundVariants` de `appearance()` debe leer `selection.variants.variant`.

### Equivalencias de color

| Antes                                                        | Ahora                                                                           |
| ------------------------------------------------------------ | ------------------------------------------------------------------------------- |
| `bg-bg`                                                      | `bg-ui-surface` en una superficie                                               |
| `bg-bg-subtle`, `bg-surface`                                 | `bg-ui-panel` o la clase `ui-surface-neutral`                                   |
| `bg-surface-raised`                                          | la clase `ui-surface-raised`                                                    |
| `bg-control`, `bg-control-hover`, `bg-control-active`        | `bg-ui-control`, `bg-ui-control-hover`, `bg-ui-control-active`                  |
| `border-border`                                              | `border-ui-border`                                                              |
| `border-border-strong`, `border-control-border`              | `border-ui-border-strong`                                                       |
| `text-text`                                                  | `text-ui-foreground`                                                            |
| `text-text-soft`                                             | `text-ui-muted` (texto) o `text-ui-subtle` (iconos y decoración)                |
| `outline-ring`, `border-ring`, `ring-ring`                   | `outline-ui-focus`, `border-ui-focus` (el halo: `ring-ui-focus/25`)             |
| `bg-autofill`                                                | `bg-ui-autofill`                                                                |
| `bg-primary-soft`, `bg-primary-soft-hover`                   | `bg-ui-accent-soft`, `bg-ui-accent-soft-hover`                                  |
| `text-primary-text`                                          | `text-ui-accent-text`                                                           |
| `border-primary-border`                                      | `border-ui-accent-border`                                                       |
| `bg-primary-hover`, `bg-primary-active`                      | `bg-primary-10`, o `bg-ui-accent-hover` como acento                             |
| `bg-info-soft`, `text-info-text`, `border-info-border` (y `success`, `warning`, `danger`) | `bg-info-3`, `text-info-11`, `border-info-7`, o `tone-info bg-tone-3 text-tone-11` |

Las escalas semánticas (`primary-9`, `danger-11`…), `primary`, `primary-contrast`, `info`, `success`, `warning`, `danger`, `overlay`, `overlay-solid` y la paleta del código (`code-*`) se mantienen.

### Desde las escalas de Radix

Si tu código pinta con una escala cruda (`slate-12`, `teal-11`, `red-11`), cambia a los tokens que leen la superficie en la que está el elemento, de modo que el color siga siendo legible dentro de una card de color o en el tema oscuro:

| Escala de Radix                                  | Token de UI                                              |
| ------------------------------------------------ | -------------------------------------------------------- |
| `slate-12` (texto)                               | `text-ui-foreground`                                     |
| `slate-11` (texto secundario)                    | `text-ui-muted`                                          |
| `slate-6` (borde)                                | `border-ui-border`                                       |
| `slate-1` (fondo)                                | `bg-ui-surface`                                          |
| `slate-2` (relleno tranquilo)                    | `bg-ui-panel`                                            |
| `slate-3` (fondo con el puntero encima)          | `bg-ui-hover`                                            |
| `teal-11` (texto de acento)                      | `text-ui-accent-text`                                    |
| `red-11` (texto de error)                        | `tone-danger text-tone-11`                               |

Los tokens nuevos se explican en la sección de color contextual de la [referencia de UI](ui-api.md#color-contextual) y en [Meeko UI](ui.md).
