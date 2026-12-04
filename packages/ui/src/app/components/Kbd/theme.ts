// The look of <UIKbd>: a keycap, the same as the <kbd> of the trigger of UICommandPalette (a panel of the surface
// it is on, with its border and the muted text), in two sizes. A combination is an outer <kbd> without a box that
// holds one keycap per key and the separator between them. It reads the context and declares nothing, so it fits
// in a sentence, a button or a tooltip.
import type { ThemeVariants } from '../../utils/theme'

import { defineTheme } from '../../utils/theme'

/** The box of one key. */
const keycap = [
	'meeko-ui-component inline-block rounded-xs border-(length:--ui-border-width) border-solid border-ui-border bg-ui-panel',
	'min-w-(--ui-kbd-min-width) px-1 py-0 text-center align-baseline font-mono leading-normal font-medium whitespace-nowrap text-ui-muted',
]

/**
 * Receta de `UIKbd`: `size` (`sm` o `md`, por defecto) y `combo`, con los slots `base`, `key` y `separator`. Una
 * tecla suelta pinta la caja en `base`; una combinación deja `base` sin caja y pinta cada tecla con `key`.
 *
 * @example
 * ```ts
 * import { kbdTheme } from '@meekojs/ui/theme'
 *
 * const { base } = kbdTheme({ size: 'sm' })
 * ```
 */
export const kbdTheme = defineTheme({
	slots: {
		base: '',
		/** One key of a combination. */
		key: keycap,
		/** The visual separator between two keys of a combination, hidden from assistive technology. */
		separator: 'font-sans font-regular text-ui-subtle select-none',
	},
	variants: {
		size: {
			sm: { base: 'text-xs leading-normal', key: 'text-xs leading-normal', separator: 'text-xs leading-normal' },
			md: { base: 'text-sm leading-normal', key: 'text-sm leading-normal', separator: 'text-sm leading-normal' },
		},
		combo: {
			true: { base: 'inline-flex items-baseline gap-1 border-0 bg-transparent p-0 align-baseline' },
			false: { base: keycap },
		},
	},
	defaultVariants: { size: 'md', combo: false },
})

/** Variantes de la receta de `UIKbd`, derivadas de `kbdTheme`. */
export type KbdThemeProps = ThemeVariants<typeof kbdTheme>

/** Tamaño de una tecla: `sm` o `md`. */
export type UIKbdSize = NonNullable<KbdThemeProps['size']>
