# Upgrade from 1.12 to 1.15

**From:** 1.12.x, 1.13.x or 1.14.x. **To:** 1.15.0. **Who must act:** whoever reads the text a template renders, uses layers with `middleware` folders, or customizes the `@meekojs/ui` theme. `1.13` and `1.14` require no changes.

## Template whitespace

The template collapses its whitespace the way the browser renders it, so formatting no longer changes the result. `textContent` and the HTML change, rarely the appearance.

- Trim the `textContent` your code reads and update the HTML snapshots of your tests.
- Write `{' '}` where you need a space the template does not have.

`<pre>`, `<textarea>` and `&nbsp;` keep their content. See [Whitespace](component-template.md#whitespace).

## Layer middleware

`app/middleware` and `server/middleware` of each layer, which used to be ignored, run before the project's own. Review those folders and move whatever is not middleware to `app/utils` or `server/utils`.

## `@meekojs/ui` color

It only affects a custom theme or UI color utilities:

- Minimum browser: Chrome 147, Firefox 146 or Safari 26, because of `contrast-color()`.
- Replace the removed utilities (`bg-surface`, `text-text`, `border-border`…) using the table below. The optional `meeko/ui-color-tokens` rule finds them and fixes the ones with a single equivalent.
- Replace `--ui-focus-ring-color` with `--ui-focus` and `--ui-color-autofill` with `--ui-autofill`.
- A rule that redefines a token for a nested theme is written `:root, [data-theme]`.
- A custom recipe that walked `selection.compoundVariants` from `appearance()` must read `selection.variants.variant`.

### Color equivalences

| Before                                                       | Now                                                                             |
| ------------------------------------------------------------ | ------------------------------------------------------------------------------- |
| `bg-bg`                                                      | `bg-ui-surface` on a surface                                                    |
| `bg-bg-subtle`, `bg-surface`                                 | `bg-ui-panel` or the `ui-surface-neutral` class                                 |
| `bg-surface-raised`                                          | the `ui-surface-raised` class                                                   |
| `bg-control`, `bg-control-hover`, `bg-control-active`        | `bg-ui-control`, `bg-ui-control-hover`, `bg-ui-control-active`                  |
| `border-border`                                              | `border-ui-border`                                                              |
| `border-border-strong`, `border-control-border`              | `border-ui-border-strong`                                                       |
| `text-text`                                                  | `text-ui-foreground`                                                            |
| `text-text-soft`                                             | `text-ui-muted` (text) or `text-ui-subtle` (icons and decoration)               |
| `outline-ring`, `border-ring`, `ring-ring`                   | `outline-ui-focus`, `border-ui-focus` (the halo: `ring-ui-focus/25`)            |
| `bg-autofill`                                                | `bg-ui-autofill`                                                                |
| `bg-primary-soft`, `bg-primary-soft-hover`                   | `bg-ui-accent-soft`, `bg-ui-accent-soft-hover`                                  |
| `text-primary-text`                                          | `text-ui-accent-text`                                                           |
| `border-primary-border`                                      | `border-ui-accent-border`                                                       |
| `bg-primary-hover`, `bg-primary-active`                      | `bg-primary-10`, or `bg-ui-accent-hover` as an accent                           |
| `bg-info-soft`, `text-info-text`, `border-info-border` (and `success`, `warning`, `danger`) | `bg-info-3`, `text-info-11`, `border-info-7`, or `tone-info bg-tone-3 text-tone-11` |

The semantic scales (`primary-9`, `danger-11`…), `primary`, `primary-contrast`, `info`, `success`, `warning`, `danger`, `overlay`, `overlay-solid` and the code palette (`code-*`) stay.

### From the Radix scales

If your code paints with a raw scale (`slate-12`, `teal-11`, `red-11`), switch to the tokens that read the surface the element sits on, so the color stays legible inside a colored card or in the dark theme:

| Radix scale                                      | UI token                                                 |
| ------------------------------------------------ | -------------------------------------------------------- |
| `slate-12` (text)                                | `text-ui-foreground`                                     |
| `slate-11` (secondary text)                      | `text-ui-muted`                                          |
| `slate-6` (border)                               | `border-ui-border`                                       |
| `slate-1` (background)                           | `bg-ui-surface`                                          |
| `slate-2` (calm fill)                            | `bg-ui-panel`                                            |
| `slate-3` (background under the pointer)         | `bg-ui-hover`                                            |
| `teal-11` (accent text)                          | `text-ui-accent-text`                                    |
| `red-11` (error text)                            | `tone-danger text-tone-11`                               |

The new tokens are explained in the contextual color section of the [UI reference](ui-api.md#contextual-color) and in [Meeko UI](ui.md).
