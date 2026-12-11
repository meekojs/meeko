// The look of <UIDateRange>: a <fieldset> without a frame, a row of shortcut buttons, the two native date
// fields with their labels, and the message of an invalid range. The component paints the shortcuts with
// `buttonTheme` (../Button/theme.ts: an outline, neutral button of size `sm`, whose pressed state is the soft primary
// accent read from `aria-pressed`) and the fields with `inputTheme` (../Input/theme.ts, as <UIInput type="date">); the
// `preset` and `input` slots only carry the classes of the consumer.
import type { ThemeVariants } from '../../utils/theme'

import { defineTheme } from '../../utils/theme'

/**
 * Receta de `UIDateRange`, con los slots `base` (el `<fieldset>`), `legend`, `presets` (la fila de atajos),
 * `preset`, `fields` (la fila de las dos fechas), `field`, `fieldLabel`, `input` y `error`, y la variante `size` (de `xs` a `xl`; `md` por defecto), que escala el texto de la leyenda y de las
 * etiquetas; el componente da el mismo tamaño a las fechas (`inputTheme`) y uno menos a los atajos.
 * Los atajos tienen el aspecto de `buttonTheme({ variant: 'outline', color: 'neutral', size: 'sm' })`, con el
 * acento suave cuando están pulsados (`aria-pressed`), y las fechas, el de `inputTheme()`; las dos fechas se
 * reparten la fila y bajan una bajo otra si no caben.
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
		presets: 'flex flex-wrap gap-2',
		preset: '',
		fields: 'flex flex-wrap items-end gap-3',
		field: 'grid min-w-0 flex-[1_1_10rem] gap-1.5',
		fieldLabel: 'text-sm/[inherit] font-medium',
		input: '',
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
