// The look of <UIDisclosure>: a native <details> whose summary drops the marker of the browser for the chevron of
// the navigation.
import type { ThemeVariants } from '../../utils/theme'

import { focusRing } from '../../theme/base/focus'
import { defineTheme } from '../../utils/theme'

/**
 * Receta de `UIDisclosure`, con los slots `base`, `summary` y `body`.
 *
 * @example
 * ```ts
 * import { disclosureTheme } from '@meekojs/ui/theme'
 *
 * const { summary } = disclosureTheme()
 * ```
 */
export const disclosureTheme = defineTheme({
	slots: {
		base: '',
		/** The summary, without the marker of the browser: the chevron of ../../theme/base/chevron.ts takes its place. */
		summary: [
			'inline-flex cursor-pointer list-none items-center gap-1 rounded-sm',
			'text-md text-ui-muted hover:text-ui-foreground [&::-webkit-details-marker]:hidden',
			'transition-[color] duration-(--ui-duration-fast) ease-[ease]',
			'motion-reduce:transition-none motion-reduce:duration-0',
			focusRing,
		],
		body: 'pt-3',
	},
})

/** Variantes de la receta de `UIDisclosure`, derivadas de `disclosureTheme`. */
export type DisclosureThemeProps = ThemeVariants<typeof disclosureTheme>
