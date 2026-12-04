// The look of <UIToggle>: the one of a button (../Button/theme.ts), whose pressed state is read from `aria-pressed`,
// so it needs no class of its own. A toggle is a quiet control: it starts `ghost` and `neutral`, and pressed it takes
// the accent of its surface (`pressedNeutral`), as the pressed <UIButton> does. Nothing is repeated here: the recipe
// extends the button's.
import type { ThemeVariants } from '../../utils/theme'

import { defineTheme } from '../../utils/theme'
import { buttonTheme } from '../Button/theme'

/**
 * Receta de `UIToggle`: la de `UIButton` (`variant`, `color`, `size`, `radius` e `iconOnly`) con otros valores de base.
 * Sin ellas es un botón `ghost` y `neutral`, de tamaño `md` y radio `md`; pulsado (`aria-pressed="true"`) toma el
 * acento de su superficie con un fondo suave, o un sólido más intenso con `variant: 'solid'`.
 *
 * @example
 * ```ts
 * import { toggleTheme } from '@meekojs/ui/theme'
 *
 * const classes = toggleTheme({ variant: 'outline', size: 'sm', class: 'ms-auto' })
 * ```
 */
export const toggleTheme = defineTheme({
	extend: buttonTheme,
	defaultVariants: { variant: 'ghost', color: 'neutral', size: 'md', radius: 'md', iconOnly: false },
})

/** Variantes de la receta de `UIToggle`, derivadas de `toggleTheme`. */
export type ToggleThemeProps = ThemeVariants<typeof toggleTheme>

/** Tratamiento visual de un conmutador: los de un botón. */
export type UIToggleVariant = NonNullable<ToggleThemeProps['variant']>

/** Color de un conmutador: los de un botón, `auto` incluido. */
export type UIToggleColor = NonNullable<ToggleThemeProps['color']>

/** Tamaño de un conmutador, de `xs` a `xl`. */
export type UIToggleSize = NonNullable<ToggleThemeProps['size']>

/** Radio del contorno de un conmutador, de `none` a `full`. */
export type UIToggleRadius = NonNullable<ToggleThemeProps['radius']>

/** Ancho de un conmutador: `auto` o `full`. */
export type UIToggleWidth = NonNullable<ToggleThemeProps['width']>

/** Sombra de un conmutador, de `none` a `2xl`. */
export type UIToggleElevation = NonNullable<ToggleThemeProps['elevation']>
