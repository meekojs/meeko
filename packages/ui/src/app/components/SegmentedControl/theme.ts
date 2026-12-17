// The look of <UISegmentedControl>: the segments of <UIRadioGroup layout="segmented"> (../RadioGroup/theme.ts) on a
// track that never wraps.
import type { ThemeVariants } from '../../utils/theme'

import { choiceInput, choiceLabelLayout, choiceLabelState } from '../../theme/base/choice'
import { defineTheme } from '../../utils/theme'
import { radioFieldset, radioLegend, segment, segmentInput, segmentRadiusVariant, segmentSlide, segmentTrack } from '../RadioGroup/theme'

/**
 * Receta de `UISegmentedControl`, con los slots `base` (el `<fieldset>`), `legend`, `options` (la pista), `option`
 * (cada `<label>`) e `input`, y las variantes `size` (`sm` o `md`) y `hideLegend`. Si los segmentos no caben, la
 * pista se desplaza en horizontal dentro de su ancho, así que la página no crece y ningún segmento se parte en
 * líneas; el anillo del foco va dentro del segmento, donde el desplazamiento no lo corta.
 *
 * @example
 * ```ts
 * import { segmentedControlTheme } from '@meekojs/ui/theme'
 *
 * const { options, option } = segmentedControlTheme({ size: 'sm' })
 * ```
 */
export const segmentedControlTheme = defineTheme({
	slots: {
		base: ['max-w-full', radioFieldset],
		legend: radioLegend,
		options: ['flex w-fit max-w-full flex-nowrap overflow-x-auto overscroll-x-contain [scrollbar-width:thin]', segmentTrack, segmentSlide],
		option: [choiceLabelLayout, 'font-sans leading-tight', choiceLabelState, 'shrink-0 justify-center whitespace-nowrap', ...segment, 'has-focus-visible:outline-offset-[calc(var(--ui-focus-ring-width)*-1)]'],
		input: [...choiceInput, segmentInput],
	},
	variants: {
		/** The size of the whole control, track included, is the one of a control of that size: a button beside it lines up. */
		size: {
			sm: { option: 'min-h-[calc(var(--ui-control-height-sm)-var(--ui-space-1)-var(--ui-border-width)*2)] px-2 text-control-sm' },
			md: { option: 'min-h-[calc(var(--ui-control-height-md)-var(--ui-space-1)-var(--ui-border-width)*2)] px-3 text-control-md' },
		},
		/** The radius of the track, `none` to `full`; the segments inherit it. */
		radius: segmentRadiusVariant('options'),
		/** A legend only for screen readers: the group keeps its name. */
		hideLegend: {
			true: { legend: 'absolute size-(--ui-border-width) overflow-hidden whitespace-nowrap [clip-path:inset(50%)]' },
			false: '',
		},
	},
	defaultVariants: {
		size: 'md',
		radius: 'lg',
		hideLegend: false,
	},
})

/** Variantes de la receta de `UISegmentedControl`, derivadas de `segmentedControlTheme`. */
export type SegmentedControlThemeProps = ThemeVariants<typeof segmentedControlTheme>

/** Radio de la pista de un control segmentado, de `none` a `full`. */
export type UISegmentedControlRadius = NonNullable<SegmentedControlThemeProps['radius']>
