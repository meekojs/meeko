// The look of <UIPageFeedback>: the question and its two answers in one row that wraps, and the comment under them. It
// paints no surface: it reads the one of the page it ends.
import type { ThemeVariants } from '../../utils/theme'

import { defineTheme } from '../../utils/theme'

/**
 * Receta de `UIPageFeedback`, con los slots `base`, `question` (la fila de la pregunta), `title` y `answers`.
 *
 * @example
 * ```ts
 * import { pageFeedbackTheme } from '@meekojs/ui/theme'
 *
 * const { base } = pageFeedbackTheme()
 * ```
 */
export const pageFeedbackTheme = defineTheme({
	slots: {
		base: 'grid gap-3 font-sans text-md leading-normal text-ui-foreground',
		question: 'flex flex-wrap items-center gap-x-5 gap-y-3',
		title: 'm-0 text-lg leading-snug font-semibold',
		answers: 'flex gap-2',
	},
})

/** Variantes de la receta de `UIPageFeedback`, derivadas de `pageFeedbackTheme`. */
export type PageFeedbackThemeProps = ThemeVariants<typeof pageFeedbackTheme>
