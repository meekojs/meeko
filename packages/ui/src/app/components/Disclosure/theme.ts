// The look of <UIDisclosure>: a native <details> whose summary drops the marker of the browser for the chevron of
// the navigation.
import type { ThemeVariants } from '../../utils/theme'

import { disclosureFold, disclosureSummary } from '../../theme/base/disclosure'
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
		base: disclosureFold,
		/** The summary, without the marker of the browser: the chevron of ../../theme/base/chevron.ts takes its place. */
		summary: ['inline-flex', disclosureSummary, focusRing],
		body: 'pt-3',
	},
})

/** Variantes de la receta de `UIDisclosure`, derivadas de `disclosureTheme`. */
export type DisclosureThemeProps = ThemeVariants<typeof disclosureTheme>
