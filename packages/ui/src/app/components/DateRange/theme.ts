// The look of <UIDateRange>: a <fieldset> without a frame, the two dates as <UIDateField>s with their labels, a button at
// the end of the last one that opens a popover with the shortcuts and a <UICalendar> of the range, and the message of an
// invalid range. The component paints the shortcuts with `buttonTheme` (../Button/theme.ts: an outline, neutral button
// of size `sm`, whose pressed state is the soft accent read from `aria-pressed`), the fields with `inputTheme` through
// <UIDateField> and the button with `inputRevealTheme` (../Input/theme.ts); the `preset`, `input` and `trigger` slots only
// carry the classes of the consumer.
import type { ThemeVariants } from '../../utils/theme'

import { defineTheme } from '../../utils/theme'
import { calendarPopoverHeight } from '../Calendar/theme'

/**
 * Receta de `UIDateRange`, con los slots `base` (el `<fieldset>`), `legend`, `fields` (la fila de las dos fechas),
 * `field`, `fieldLabel`, `input` (el campo de cada `UIDateField`), `trigger` (el botón que abre el calendario), `popover`,
 * `panel` (los atajos junto al calendario), `presets` (la lista de atajos), `preset` y `error`, y la variante `size` (de
 * `xs` a `xl`; `md` por defecto), que escala el texto de la leyenda y de las etiquetas; el componente da el mismo tamaño a las fechas y uno menos a
 * los atajos. Los atajos tienen el aspecto de `buttonTheme({ variant: 'outline', color: 'neutral' })`, con el acento suave cuando están pulsados (`aria-pressed`);
 * las dos fechas se reparten la fila y bajan una bajo otra si no caben, y en el popover los atajos van en columna junto
 * al calendario, o en fila sobre él en una pantalla estrecha.
 *
 * @example
 * ```ts
 * import { dateRangeTheme } from '@meekojs/ui/theme'
 *
 * const { base, fields } = dateRangeTheme()
 * ```
 */
export const dateRangeTheme = defineTheme({
	slots: {
		base: 'm-0 grid min-w-0 gap-3 [border:0] p-0 font-sans text-ui-foreground',
		legend: 'mb-2 p-0 text-sm/[inherit] font-medium',
		fields: 'flex flex-wrap items-start gap-3',
		field: 'grid min-w-0 flex-[1_1_10rem] gap-1.5',
		fieldLabel: 'text-sm/[inherit] font-medium',
		input: '',
		trigger: '',
		popover: ['w-auto max-w-[calc(100vw-var(--ui-space-8))]', calendarPopoverHeight],
		// In a row from `tablet` on, where the two months fit: the component reads this direction to choose how many it shows.
		panel: 'flex flex-col gap-4 tablet:flex-row',
		presets: 'flex flex-wrap gap-2 tablet:w-36 tablet:flex-col tablet:flex-nowrap',
		preset: 'tablet:justify-start',
		error: 'tone-danger m-0 text-sm/[inherit] text-tone-11',
	},
	variants: {
		/** The text of the legend and of the labels of the dates; the fields and the shortcuts are painted by `inputTheme` and `buttonTheme`. */
		size: {
			xs: { legend: 'text-xs/[inherit]', fieldLabel: 'text-xs/[inherit]' },
			sm: { legend: 'text-xs/[inherit]', fieldLabel: 'text-xs/[inherit]' },
			md: { legend: '', fieldLabel: '' },
			lg: { legend: 'text-base/[inherit]', fieldLabel: 'text-base/[inherit]' },
			xl: { legend: 'text-base/[inherit]', fieldLabel: 'text-base/[inherit]' },
		},
	},
	defaultVariants: { size: 'md' },
})

/** Variantes de la receta de `UIDateRange`, derivadas de `dateRangeTheme`. */
export type DateRangeThemeProps = ThemeVariants<typeof dateRangeTheme>

/** The room that the last date leaves at its end for the button, as wide as the field is high. */
export const dateRangeTriggerRoom = {
	xs: 'pe-(--ui-control-height-xs)',
	sm: 'pe-(--ui-control-height-sm)',
	md: 'pe-(--ui-control-height-md)',
	lg: 'pe-(--ui-control-height-lg)',
	xl: 'pe-(--ui-control-height-xl)',
} as const
