// The look of <UIField>: a label, the control the app renders, and its description, error, hint and counter. It has two
// rows, the label and the rest. Inside a <UIFieldGroup> they are those of the group (subgrid), so the fields of a line
// share the height of their labels and their controls start together; the shorter label sits next to its control.
import type { ThemeVariants } from '../../utils/theme'

import { defineTheme } from '../../utils/theme'

/** A line of help under the control, in muted text. */
const help = 'm-0 text-sm/[inherit] text-ui-muted'

/**
 * Receta de `UIField`, con los slots `base`, `label`, `content` (el control y sus mensajes), `description`, `error`,
 * `meta` (la fila de la ayuda y el contador), `hint` y `counter`. No tiene variantes.
 *
 * @example
 * ```ts
 * import { fieldTheme } from '@meekojs/ui/theme'
 *
 * const { label, error } = fieldTheme()
 * ```
 */
export const fieldTheme = defineTheme({
	slots: {
		// content-start: stretched by a grid row taller than the field, label and control stay together at the top.
		// meeko-ui-field-rows: the fields of a <UIFieldGroup>, a grid that gives two rows to each child.
		base: ['grid grid-cols-1 content-start gap-1.5 font-sans text-ui-foreground', '[.meeko-ui-field-rows>&]:grid-rows-subgrid'],
		label: 'text-sm/[inherit] font-medium [.meeko-ui-field-rows>*>&]:self-end',
		content: 'grid min-w-0 grid-cols-1 content-start gap-1.5',
		description: help,
		error: 'tone-danger m-0 text-sm/[inherit] text-tone-11',
		// The hint and the counter share a row, one at each end; a counter without a hint stays at the start.
		meta: 'flex justify-between gap-3',
		hint: help,
		counter: [help, 'flex-none tabular-nums'],
	},
})

/** Variantes de la receta de `UIField`, derivadas de `fieldTheme`: ninguna. */
export type FieldThemeProps = ThemeVariants<typeof fieldTheme>
