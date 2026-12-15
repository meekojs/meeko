// The look of <UIField>: a label, the control the app renders, and its description, error, hint and counter. It has two
// rows, the label and the rest. Inside a <UIFieldGroup> they are those of the group (subgrid), so the fields of a line
// share the height of their labels and their controls start together; the shorter label sits next to its control.
import type { ThemeVariants } from '../../utils/theme'

import { defineTheme } from '../../utils/theme'

/** A line of help under the control, in muted text. */
export const fieldHelp = 'm-0 text-sm/[inherit] text-ui-muted'

/** The message of a field with an error, which the controls that paint their own share. */
export const fieldError = 'tone-danger m-0 text-sm/[inherit] text-tone-11'

/**
 * Receta de `UIField`, con los slots `base`, `label`, `content` (el control y sus mensajes), `description`, `error`,
 * `meta` (la fila de la ayuda y el contador), `hint` y `counter`, y la variante `width` (el ancho del control, no el
 * de la etiqueta ni el de la ayuda): `full` (por defecto), `md`, `sm`, `xs` o `auto`, que estrecha los controles de un
 * dato corto (número, fecha, hora) y deja los demás enteros.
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
		// meeko-ui-field-beside: those of a horizontal one, with the label beside the control, level with its text.
		base: ['grid grid-cols-1 content-start gap-1.5 font-sans text-ui-foreground', '[.meeko-ui-field-rows>&]:grid-rows-subgrid', 'sm:[.meeko-ui-field-beside>&]:grid-cols-[minmax(0,1fr)_minmax(0,2fr)] sm:[.meeko-ui-field-beside>&]:gap-x-8'],
		label: ['text-sm/[inherit] font-medium', '[.meeko-ui-field-rows>*>&]:self-end', 'sm:[.meeko-ui-field-beside>*>&]:pt-[calc((var(--ui-control-height-md)-1lh)/2)]'],
		content: 'grid min-w-0 grid-cols-1 content-start gap-1.5',
		description: fieldHelp,
		error: fieldError,
		// The hint and the counter share a row, one at each end; a counter without a hint stays at the start.
		meta: 'flex justify-between gap-3',
		hint: fieldHelp,
		counter: [fieldHelp, 'flex-none tabular-nums'],
	},
	variants: {
		// Tailwind reads each class whole from the source, so they are written out. A control is any child of `content`
		// but the messages: the description and the error (`<p>`) and the row of the hint and the counter.
		width: {
			auto: { content: '[&>:is(input[type=number],input[type=date],input[type=time],input[type=month],input[type=week],input[type=datetime-local],:has(input[type=number]),:has([data-meeko-date-field]))]:max-w-(--ui-field-width-sm)' },
			xs: { content: '[&>:not(p,[data-meeko-field-meta])]:max-w-(--ui-field-width-xs)' },
			sm: { content: '[&>:not(p,[data-meeko-field-meta])]:max-w-(--ui-field-width-sm)' },
			md: { content: '[&>:not(p,[data-meeko-field-meta])]:max-w-(--ui-field-width-md)' },
			full: {},
		},
	},
	defaultVariants: { width: 'full' },
})

/** Variantes de la receta de `UIField`, derivadas de `fieldTheme`: `width`. */
export type FieldThemeProps = ThemeVariants<typeof fieldTheme>

/** El ancho del control de un campo: `auto` (según el dato), `xs`, `sm`, `md` o `full` (el de su contenedor). */
export type UIFieldWidth = NonNullable<FieldThemeProps['width']>
