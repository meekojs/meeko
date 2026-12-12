# Built-in components

Meeko ships its own tags that are not imported, such as `<MeekoLink>`, `<MeekoOutlet />` and `<MeekoTeleport>`; each one is in its reference.

## Components removed in 2.0

`<MeekoPopover>`, `<MeekoSelect>` and `<MeekoThemeToggle>` were removed in `2.0`. Using them is the `MEEK121` error, which names its `@meekojs/ui` replacement, with the same props, snippets and `data-meeko-*` markup:

| Removed                | Replacement                                                                      |
| ---------------------- | -------------------------------------------------------------------------------- |
| `<MeekoPopover>`       | `<UIPopover>`                                                                    |
| `<MeekoSelect>`        | `<UICombobox>` (search or multiple options) or `<UISelect>` (a native `<select>`) |
| `<MeekoThemeToggle>`   | `<UIThemeToggle>`                                                                |

A project component with one of those names is used without a warning. Their types (`MeekoPopoverProps`, `MeekoSelectProps`, `MeekoThemeToggleProps`, `Popover*` and `Select*`) and the `theme` option of `compile()` are gone too. The theme system, `useTheme()` and `useThemeToggle()` stay in the core. The steps are in [Upgrade to 2.0](migration-2.0.md) and [Migration to 1.8](migration-1.8.md).
