// The look of <UIFormErrors>: a danger <UIAlert> whose content is a list of links, in the text of the alert.
import type { ThemeVariants } from '../../utils/theme'

import { focusRing } from '../../theme/base/focus'
import { defineTheme } from '../../utils/theme'

/**
 * Receta de `UIFormErrors`, con los slots `base` (el `<UIAlert>`), `list` y `link`. No tiene variantes.
 *
 * @since 2.1.0
 * @example
 * ```ts
 * import { formErrorsTheme } from '@meekojs/ui/theme'
 *
 * const { list, link } = formErrorsTheme()
 * ```
 */
export const formErrorsTheme = defineTheme({
	slots: {
		base: '',
		list: 'm-0 mt-1 grid list-disc gap-1 ps-5',
		link: ['rounded-xs text-inherit underline underline-offset-(--ui-underline-offset) hover:decoration-2', focusRing],
	},
})

/** Variantes de la receta de `UIFormErrors`, derivadas de `formErrorsTheme`: ninguna. */
export type FormErrorsThemeProps = ThemeVariants<typeof formErrorsTheme>
