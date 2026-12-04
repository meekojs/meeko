// The look of <UIQuestionnaire>: a <form> whose questions are stacked on the page without JavaScript, and that the script
// turns into a wizard that shows one at a time. The controls are the ones of the package (radios, checkboxes, input,
// textarea, field), so what is painted here is only the frame: the progress, the heading of each question with its help,
// the buttons and the summary.
import type { ThemeVariants } from '../../utils/theme'

import { defineTheme } from '../../utils/theme'

/**
 * Receta de `UIQuestionnaire`, con los slots `base` (el `<form>`), `progress` (el bloque del progreso), `status`
 * (el texto «Pregunta 2 de 5», que se anuncia al cambiar), `bar` (el `<progress>` nativo), `question` (cada pregunta),
 * `title` (su encabezado, que recibe el foco), `optional` (la marca «Opcional»), `description`, `options` (la lista de
 * casillas de una pregunta múltiple), `error`, `actions` (la fila de botones), `end` (los que avanzan), `summary` (el resumen final),
 * `summaryList`, `summaryItem`, `summaryTerm` y `summaryAnswer`. No tiene variantes; el espacio entre las partes es
 * `--ui-questionnaire-gap`.
 *
 * @example
 * ```ts
 * import { questionnaireTheme } from '@meekojs/ui/theme'
 *
 * const { base, title } = questionnaireTheme()
 * ```
 */
export const questionnaireTheme = defineTheme({
	slots: {
		base: 'grid min-w-0 gap-(--ui-questionnaire-gap) font-sans text-ui-foreground',
		progress: 'grid gap-2',
		status: 'm-0 text-sm/[inherit] font-medium text-ui-muted',
		bar: 'block w-full',
		/** A question, a block with its heading, its help and its control; the one that is not the current one is `hidden` once the script runs. */
		question: 'm-0 grid min-w-0 content-start gap-3 p-0 [border:0] [&[hidden]]:hidden',
		/** The heading of a question: it takes the focus when the question appears, so it needs no ring of its own. */
		title: 'm-0 text-lg/snug font-semibold outline-none',
		optional: 'ms-2 text-sm/[inherit] font-normal text-ui-muted',
		description: 'm-0 text-sm/[inherit] text-ui-muted',
		/** The <fieldset> of the checkboxes of a multiple question. */
		options: 'm-0 grid min-w-0 gap-2 p-0 [border:0]',
		error: 'tone-danger m-0 text-sm/[inherit] text-tone-11',
		actions: 'flex flex-wrap items-center justify-between gap-3',
		/** The buttons that go forward: skip and next or submit, at the end of the row whatever is before them. */
		end: 'ms-auto flex flex-wrap items-center gap-2',
		summary: 'grid min-w-0 gap-3',
		summaryList: 'm-0 grid gap-0 p-0',
		summaryItem: 'flex flex-wrap items-start justify-between gap-x-4 gap-y-1 border-b-(length:--ui-border-width) border-solid border-ui-border py-3 first:pt-0 last:border-b-0',
		summaryTerm: 'm-0 min-w-0 flex-1 basis-48 text-sm/[inherit] font-medium text-ui-muted',
		summaryAnswer: 'm-0 min-w-0 flex-1 basis-48 text-ui-foreground [overflow-wrap:anywhere]',
	},
})

/** Variantes de la receta de `UIQuestionnaire`, derivadas de `questionnaireTheme`: ninguna. */
export type QuestionnaireThemeProps = ThemeVariants<typeof questionnaireTheme>
