// The look of <UICalendar>: one or two months, each with a header (title and the buttons of the month) and a table
// that is a grid. The days are buttons the size of a control (`--ui-control-height-md`, taller with a coarse pointer);
// the state of each one is read from `data-*` attributes the component writes (`data-selected`, `data-today`,
// `data-outside`) and from `aria-disabled`, and the band of a range from `data-range` on its cell. Selected is the solid
// accent of the context, the days between the ends of a range its soft one, and today a border. The buttons of the
// months are <UIIconButton>s whose class only places them.
import type { ThemeVariants } from '../../utils/theme'

import { focusRingInset } from '../../theme/base/focus'
import { defineTheme } from '../../utils/theme'

/**
 * Receta de `UICalendar`, con los slots `base` (el grupo), `months`, `month`, `header`, `title`, `nav` (los botones de
 * mes), `navSpacer`, `navIcon`, `grid` (la tabla), `weekday` (el encabezado de cada día de la semana), `cell` (la celda de
 * la tabla, que lleva la banda de un rango), `day` (el botón de cada fecha) y `empty` (una celda sin fecha). No tiene
 * variantes. El día elegido es el sólido del acento del contexto, los de dentro de un rango su tono suave y hoy lleva
 * un borde; las fechas de otro mes son más tenues y las deshabilitadas (`aria-disabled`), también.
 *
 * @example
 * ```ts
 * import { calendarTheme } from '@meekojs/ui/theme'
 *
 * const { base, day } = calendarTheme()
 * ```
 */
export const calendarTheme = defineTheme({
	slots: {
		base: 'inline-block max-w-full font-sans text-ui-foreground',
		months: 'flex flex-wrap items-start gap-x-6 gap-y-4',
		month: 'grid gap-2',
		header: 'flex items-center justify-between gap-1',
		title: 'm-0 min-w-0 flex-1 text-center text-md/[inherit] font-semibold text-ui-foreground',
		nav: '',
		navSpacer: 'size-(--ui-control-height-sm) flex-none',
		navIcon: 'rtl:[scale:-1_1]',
		grid: 'm-0 border-separate border-spacing-0 p-0',
		weekday: 'h-(--ui-control-height-sm) p-0 text-center text-xs/[inherit] font-medium text-ui-muted',
		cell: [
			'p-0 text-center',
			// A range is a band of the soft accent behind its days, rounded at its two ends and at the ends of each week.
			'data-range:bg-ui-accent-soft data-[range=start]:rounded-s-md data-[range=end]:rounded-e-md',
			'data-[range=middle]:first:rounded-s-md data-[range=middle]:last:rounded-e-md',
		],
		day: [
			'relative m-0 box-border inline-flex size-(--ui-control-height-md) cursor-pointer items-center justify-center rounded-md p-0',
			'border-(length:--ui-border-width) border-solid border-transparent bg-transparent font-sans text-md leading-none text-ui-foreground [font-variant-numeric:tabular-nums]',
			'transition-[background-color,color] duration-(--ui-duration-fast) ease-[ease] motion-reduce:transition-none',
			focusRingInset,
			'focus-visible:z-10',
			'not-aria-disabled:hover:bg-ui-control-hover',
			'data-outside:text-ui-muted',
			'data-today:border-ui-border-strong',
			// Chosen: the solid accent; inside a range, its soft tone.
			'data-selected:border-transparent data-selected:bg-ui-accent data-selected:text-ui-accent-foreground',
			'not-aria-disabled:data-selected:hover:bg-ui-accent-hover',
			'data-in-range:bg-transparent data-in-range:text-ui-accent-text not-aria-disabled:data-in-range:hover:bg-ui-accent-soft-hover',
			'data-range-start:rounded-e-none data-range-end:rounded-s-none',
			'aria-disabled:cursor-not-allowed aria-disabled:opacity-(--ui-opacity-disabled)',
		],
		empty: 'block size-(--ui-control-height-md)',
	},
})

/** Variantes de la receta de `UICalendar`, derivadas de `calendarTheme`: ninguna. */
export type CalendarThemeProps = ThemeVariants<typeof calendarTheme>

/**
 * The height that a popover with a calendar may take (<UIDatePicker>, <UIDateRange>): a month of six weeks with its
 * header, and the shortcuts over it on a narrow screen, are taller than `--ui-popover-max-height`, which is for lists.
 */
export const calendarPopoverHeight = 'max-h-[min(40rem,90dvh)]'
