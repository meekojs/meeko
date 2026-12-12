# Componentes integrados

Meeko trae etiquetas propias que no se importan, como `<MeekoLink>`, `<MeekoOutlet />` y `<MeekoTeleport>`; cada una está en su referencia.

## Componentes retirados en la 2.0

`<MeekoPopover>`, `<MeekoSelect>` y `<MeekoThemeToggle>` se retiraron en la `2.0`. Usarlas es el error `MEEK121`, que nombra su sustituto de `@meekojs/ui`, con las mismas props, snippets y marcado `data-meeko-*`:

| Retirado               | Sustituto                                                                              |
| ---------------------- | -------------------------------------------------------------------------------------- |
| `<MeekoPopover>`       | `<UIPopover>`                                                                          |
| `<MeekoSelect>`        | `<UICombobox>` (buscar o elegir varias opciones) o `<UISelect>` (un `<select>` nativo) |
| `<MeekoThemeToggle>`   | `<UIThemeToggle>`                                                                      |

Un componente del proyecto con uno de esos nombres se usa sin aviso. Desaparecen también sus tipos (`MeekoPopoverProps`, `MeekoSelectProps`, `MeekoThemeToggleProps`, `Popover*` y `Select*`) y la opción `theme` de `compile()`. El sistema de temas, `useTheme()` y `useThemeToggle()` siguen en el núcleo. Los pasos están en [Actualizar a 2.0](migration-2.0.md) y en [Migración a 1.8](migration-1.8.md).
