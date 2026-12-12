# Upgrade from 1.9 to 1.10 and 1.11

**From:** 1.9.x. **To:** 1.10.x or 1.11.0. **Who must act:** whoever selects the `.meeko-ui-*` classes or the styling `data-*` attributes of `@meekojs/ui` from their CSS or tests. `1.11` breaks nothing relative to `1.10`.

## Removed classes and attributes

UI components are styled with Tailwind 4 and the stylesheet arrives already compiled: your application does not need Tailwind. The `.meeko-ui-*` classes of components are gone, together with the `data-*` attributes that only provided styling (`data-variant`, `data-size`, `data-tone`…) and the variables `--table-border`, `--table-background` and `--table-hover`. `data-meeko-*`, all ARIA, `.meeko-ui-prose` and `.meeko-ui-sr-only` stay.

1. Search for `meeko-ui-` in your stylesheets and tests.
2. Move each rule to `class` (the root) or to `ui` (each part): `<UICard bind:ui="{ header: 'my-header' }">`. The parts are listed in [Classes per slot](ui-api.md#classes-per-slot).
3. In tests, select by role and accessible name.

## Global rules that now win

An unlayered rule on an element, such as `a { color: … }` or `button { … }`, beats the components. If a UI link or button changes appearance, scope that rule to your own content.

## Other visible changes

- `UIPopover mode="hint"` looks like a tooltip.
- `UICommandPalette` marks the active row with `aria-selected`, not `data-active`, and writes the excerpt with `<small>`.
- `MeekoSelect`, `MeekoPopover` and `MeekoThemeToggle` no longer receive UI styling: use `UISelect` or `UICombobox`, `UIPopover` and `UIThemeToggle`. They are removed in 2.0: see [Upgrade to 2.0](migration-2.0.md).

## Next step

If you are on 1.12 or later, continue with [Upgrade to 1.15](migration-1.15.md).
