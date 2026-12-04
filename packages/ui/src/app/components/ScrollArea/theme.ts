// The look of <UIScrollArea>: a box that scrolls with the thin native scrollbar, painted with the tokens, and that does
// not pass the scroll on to the page when it reaches an end. No scrollbar made of elements: the browser draws it, so it
// keeps its keyboard, its touch and its screen reader behavior.
import type { ThemeVariants } from '../../utils/theme'

import { focusRing } from '../../theme/base/focus'
import { defineTheme } from '../../utils/theme'

/**
 * Receta de `UIScrollArea`: `orientation` (`vertical`, `horizontal` o `both`) y `maxHeight` (`sm`, `md`, `lg`, `xl` o
 * `none`, las alturas de `--ui-scroll-area-max-height-*`), con el slot `base`. Sin ellas es `vertical` y sin altura
 * máxima: la caja desplaza lo que su alto, de la clase o de su contenedor, no deja ver. La barra es fina y de
 * `--ui-scroll-area-thumb` (por defecto, el borde fuerte del contexto) sobre `--ui-scroll-area-track` (ninguno).
 *
 * @example
 * ```ts
 * import { scrollAreaTheme } from '@meekojs/ui/theme'
 *
 * const base = scrollAreaTheme({ orientation: 'both', maxHeight: 'lg' })
 * ```
 */
export const scrollAreaTheme = defineTheme({
	base: [
		'max-w-full min-w-0 overscroll-contain [scrollbar-width:thin]',
		'[scrollbar-color:var(--ui-scroll-area-thumb,var(--ui-border-strong))_var(--ui-scroll-area-track,transparent)]',
		focusRing,
	],
	variants: {
		orientation: {
			vertical: 'overflow-x-hidden overflow-y-auto',
			horizontal: 'overflow-x-auto overflow-y-hidden',
			both: 'overflow-auto',
		},
		maxHeight: {
			none: '',
			sm: 'max-h-(--ui-scroll-area-max-height-sm)',
			md: 'max-h-(--ui-scroll-area-max-height-md)',
			lg: 'max-h-(--ui-scroll-area-max-height-lg)',
			xl: 'max-h-(--ui-scroll-area-max-height-xl)',
		},
	},
	defaultVariants: { orientation: 'vertical', maxHeight: 'none' },
})

/** Variantes de la receta de `UIScrollArea`, derivadas de `scrollAreaTheme`. */
export type ScrollAreaThemeProps = ThemeVariants<typeof scrollAreaTheme>
