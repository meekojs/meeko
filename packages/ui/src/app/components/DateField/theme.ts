// The look of <UIDateField>: a box painted as a text field by `inputTheme` (../Input/theme.ts: `variant`, `color`, `size`
// and `radius`), with the segments of the date in a row. The box is a `role="group"`, not an <input>, so the focus ring,
// the border of the focus, the disabled and the read-only states that a field takes from its pseudo-classes are written
// here from the focus of a segment and from `data-disabled` and `data-readonly`. A segment with the focus is the solid
// accent of the context, as the chosen day of <UICalendar>; an empty one shows its placeholder (`dd`, `mm`, `aaaa`).
import type { ThemeVariants } from '../../utils/theme'

import { defineTheme } from '../../utils/theme'

/**
 * Receta de `UIDateField`, con los slots `base` (la caja que reúne el campo y su mensaje), `field` (el grupo con el
 * aspecto de `inputTheme`), `segment` (el día, el mes y el año), `literal` (el texto entre ellos, `/` en español) y
 * `error` (el mensaje de una fecha incompleta o fuera de `min` y `max`). No tiene variantes: el aspecto del campo
 * (`variant`, `color`, `size` y `radius`) es el de `inputTheme`.
 *
 * @example
 * ```ts
 * import { dateFieldTheme } from '@meekojs/ui/theme'
 *
 * const { field, segment } = dateFieldTheme()
 * ```
 */
export const dateFieldTheme = defineTheme({
	slots: {
		base: 'block w-full min-w-0',
		field: [
			'relative flex cursor-text flex-wrap items-center [font-variant-numeric:tabular-nums]',
			// The ring and the border of the focus of a field, while one of its segments has it.
			'has-[[data-segment]:focus]:outline-(length:--ui-focus-ring-width) has-[[data-segment]:focus]:outline-ui-focus has-[[data-segment]:focus]:outline-solid',
			'has-[[data-segment]:focus]:outline-offset-(--ui-focus-ring-offset) has-[[data-segment]:focus]:ring-(length:--ui-focus-halo-spread) has-[[data-segment]:focus]:ring-ui-focus/25',
			'has-[[data-segment]:focus]:not-aria-[invalid=true]:border-ui-focus',
			'data-disabled:cursor-not-allowed data-disabled:opacity-(--ui-opacity-disabled)',
			'data-readonly:cursor-default data-readonly:bg-ui-panel data-readonly:hover:bg-ui-panel',
		],
		segment: [
			'-my-px inline-block rounded-sm px-0.5 py-px text-center whitespace-nowrap caret-transparent outline-none',
			'selection:bg-transparent data-placeholder:text-ui-placeholder',
			'focus:bg-ui-accent focus:text-ui-accent-foreground',
		],
		literal: 'whitespace-pre text-ui-muted',
		error: 'tone-danger mx-0 mt-1.5 mb-0 text-sm/[inherit] text-tone-11',
	},
})

/** Variantes de la receta de `UIDateField`, derivadas de `dateFieldTheme`: ninguna. */
export type DateFieldThemeProps = ThemeVariants<typeof dateFieldTheme>
