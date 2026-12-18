// The look of <UIBarList>: a list of rows, each with a label, a written value, an optional note and a bar as long as its
// value is next to the largest. The bar is the one of <UIProgress> (Progress/theme.ts): a track and the bar that fills it,
// painted with the steps of the tone (`solid`: 4 and 9; `soft`: 3 and 8), as tall as `--ui-progress-height` (halved by
// `sm` and a half more by `lg`), growing with a transition that `prefers-reduced-motion` removes. A row with a value above zero is never shorter than the bar is tall (`data-filled`), so a small
// value does not look like zero. It is decorative: the value of the row is its text. A label and a note break anywhere,
// so a long one never widens the row.
import type { ThemeVariants } from '../../utils/theme'

import { appearance } from '../../theme/base/appearance'
import { focusRing } from '../../theme/base/focus'
import { defineTheme } from '../../utils/theme'
import { dataDetail, dataList, dataValue } from '../Stat/theme'

const { color } = appearance({ color: true }, { slot: 'bar' }).variants

/**
 * Receta de `UIBarList`: `color`, `size` y `variant`, con los slots `base`, `item`, `label`, `link`, `value`, `note`, `bar`
 * e `indicator`. Sin ellas son barras `solid` `primary` de tamaño `md`.
 *
 * @example
 * ```ts
 * import { barListTheme } from '@meekojs/ui/theme'
 *
 * const { base, bar, indicator } = barListTheme({ color: 'success', variant: 'soft' })
 * ```
 */
export const barListTheme = defineTheme({
	slots: {
		base: [dataList, 'list-none gap-4 p-0'],
		/** A row: the label and the value on a line, the note under them and the bar last. */
		item: 'grid min-w-0 grid-cols-[minmax(0,1fr)_auto] items-baseline gap-x-3 gap-y-1',
		label: 'min-w-0 wrap-anywhere',
		link: ['rounded-xs font-medium text-ui-accent-text underline decoration-current underline-offset-(--ui-underline-offset) hover:text-ui-foreground', focusRing],
		value: [dataValue, 'font-medium'],
		note: [dataDetail, 'col-span-full'],
		bar: 'meeko-ui-component relative col-span-full block w-full overflow-hidden rounded-full',
		indicator: 'h-full rounded-full data-filled:min-w-(--ui-progress-height) transition-[width] duration-(--ui-duration-base) ease-(--ui-ease-out) motion-reduce:transition-none',
	},
	variants: {
		color,
		size: {
			sm: { bar: 'h-[calc(var(--ui-progress-height)/2)]' },
			md: { bar: 'h-(--ui-progress-height)' },
			lg: { bar: 'h-[calc(var(--ui-progress-height)*1.5)]' },
		},
		variant: {
			solid: { bar: 'bg-tone-4', indicator: 'bg-tone-9' },
			soft: { bar: 'bg-tone-3', indicator: 'bg-tone-8' },
		},
	},
	defaultVariants: { color: 'primary', size: 'md', variant: 'solid' },
})

/** Variantes de la receta de `UIBarList`, derivadas de `barListTheme`. */
export type BarListThemeProps = ThemeVariants<typeof barListTheme>

/** Color de las barras de una lista: `primary`, `secondary`, `neutral`, `success`, `info`, `warning`, `danger` o `auto`, el acento de la superficie en la que está. */
export type UIBarListColor = NonNullable<BarListThemeProps['color']>
/** Altura de las barras de una lista: `sm`, `md` o `lg`. */
export type UIBarListSize = NonNullable<BarListThemeProps['size']>
/** Tratamiento de las barras de una lista: `solid` o `soft`. */
export type UIBarListVariant = NonNullable<BarListThemeProps['variant']>
