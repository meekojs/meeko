import type { AnalyticsFeedback } from '@meekojs/meeko/analytics'

import type { UIThemeProps } from '../../types/theme'
import type { pageFeedbackTheme } from './theme'

/**
 * Props de `<UIPageFeedback>`: «¿Te ha sido útil?» al final de una página, con sí, no y un comentario opcional. Sin
 * `send` envía la respuesta con `sendFeedback` de `@meekojs/meeko/analytics`, que necesita su plugin. Los textos son los
 * mensajes de UI (`pageFeedback`). `ui` añade clases a sus slots: `base`, `question`, `title` y `answers`.
 *
 * @since 2.0.0
 * @example
 * ```html
 * <UIPageFeedback />
 * <UIPageFeedback title="¿Resolvió tu duda?" bind:comment="false" />
 * ```
 */
export type UIPageFeedbackProps = UIThemeProps<
	typeof pageFeedbackTheme,
	{
		/** La pregunta. */
		readonly title?: string
		/** Ofrece escribir un comentario, `true` por defecto. */
		readonly comment?: boolean
		/** Envía la respuesta y dice si se recibió, en lugar de `sendFeedback`. Si devuelve `false` o falla, se ofrece reintentar. */
		readonly send?: (feedback: AnalyticsFeedback) => boolean | Promise<boolean>
		/** Clases adicionales del elemento raíz; equivale a `ui.base`. */
		readonly class?: string
	}
>
