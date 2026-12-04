// The look of <UIButtonGroup>: a row (or a column) of controls that look like one piece. The group paints nothing of its
// own: it joins its children with rules on them (theme/base/group.ts), so a <UIButton>, a <UIIconButton>, a
// <UICopyButton>, the trigger of a <UIMenu> or a <UIPopover> and a <UIInput> take part without knowing they are in one.
import type { ThemeVariants } from '../../utils/theme'

import { dividedHorizontal, dividedVertical, groupHorizontal, groupVertical } from '../../theme/base/group'
import { defineTheme } from '../../utils/theme'

/**
 * Receta de `UIButtonGroup`: `orientation` (`horizontal` o `vertical`) y `divided`. Los hijos quedan pegados, con un
 * solo borde entre dos, el radio sólo en los extremos del grupo y el foco o el puntero de uno por encima de sus
 * vecinos; un campo (`UIInput`) ocupa el ancho que dejan los botones. El contenido flotante de un menú o de un
 * tooltip, que es hermano de su disparador, no cuenta como hijo. Con `divided`, una línea del color del texto al
 * 25 % separa los hijos que no tienen borde propio (`solid`, `soft`, `subtle`, `ghost`).
 *
 * @example
 * ```ts
 * import { buttonGroupTheme } from '@meekojs/ui/theme'
 *
 * const classes = buttonGroupTheme({ orientation: 'vertical', divided: true, class: 'w-40' })
 * ```
 */
export const buttonGroupTheme = defineTheme({
	base: 'isolate flex w-fit max-w-full items-stretch',
	variants: {
		orientation: {
			horizontal: groupHorizontal,
			vertical: groupVertical,
		},
		divided: {
			true: '',
			false: '',
		},
	},
	compoundVariants: [
		{ orientation: 'horizontal', divided: true, class: dividedHorizontal },
		{ orientation: 'vertical', divided: true, class: dividedVertical },
	],
	defaultVariants: { orientation: 'horizontal', divided: false },
})

/** Variantes de la receta de `UIButtonGroup`, derivadas de `buttonGroupTheme`. */
export type ButtonGroupThemeProps = ThemeVariants<typeof buttonGroupTheme>
