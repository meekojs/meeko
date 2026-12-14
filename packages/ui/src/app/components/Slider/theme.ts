// The look of <UISlider>: a label over a native range. WebKit and Blink have no pseudo-element for the
// filled part of the track, so the component gives its position in --slider-fill and the track paints it
// with a gradient; Firefox has ::-moz-range-progress.
import type { ThemeVariants } from '../../utils/theme'

import { focusRing } from '../../theme/base/focus'
import { defineTheme } from '../../utils/theme'

/**
 * Receta de `UISlider`, con los slots `base` (el `<label>`), `header` (la fila de la etiqueta), `label`, `value` e `input` (el rango), y la variante `size` (de `xs` a
 * `xl`; `md` por defecto): la altura de un control de ese tamaño y el grosor de la pista y el pulgar. La parte
 * llena de la pista y el borde del pulgar llevan el acento de su superficie (el color primario en la página).
 *
 * @example
 * ```ts
 * import { sliderTheme } from '@meekojs/ui/theme'
 *
 * const { base, input } = sliderTheme()
 * ```
 */
export const sliderTheme = defineTheme({
	slots: {
		base: [
			'flex min-h-(--ui-control-height-md) flex-col items-stretch gap-1.5',
			'font-sans text-md leading-normal font-regular text-ui-foreground',
			'has-disabled:cursor-not-allowed has-disabled:opacity-(--ui-opacity-disabled)',
		],
		/** The label and, with `showValue`, the value at the other end. */
		header: 'flex items-baseline justify-between gap-3',
		/** The label of a <UIField>. */
		label: 'font-medium',
		value: 'flex-none text-ui-muted tabular-nums',
		input: [
			'm-0 min-h-(--ui-control-height-md) w-full shrink-0 pointer-coarse:min-h-(--ui-control-height-lg)',
			'cursor-pointer appearance-none bg-transparent accent-ui-accent disabled:cursor-[inherit] forced-colors:appearance-auto',
			focusRing,
			// The track of WebKit and Blink, filled up to --slider-fill from the start of the line.
			'[&:dir(rtl)]:[--slider-direction:left]',
			'[&::-webkit-slider-runnable-track]:h-(--ui-slider-track) [&::-webkit-slider-runnable-track]:rounded-full',
			'[&::-webkit-slider-runnable-track]:[background:linear-gradient(to_var(--slider-direction,right),var(--ui-accent-9)_var(--slider-fill,0%),var(--ui-border-strong)_var(--slider-fill,0%))]',
			'[&::-webkit-slider-thumb]:size-(--ui-slider-thumb) [&::-webkit-slider-thumb]:appearance-none [&::-webkit-slider-thumb]:rounded-full [&::-webkit-slider-thumb]:bg-ui-accent-foreground',
			'[&::-webkit-slider-thumb]:border-(length:--ui-border-width) [&::-webkit-slider-thumb]:border-solid [&::-webkit-slider-thumb]:border-ui-accent',
			'[&::-webkit-slider-thumb]:mt-[calc((var(--ui-slider-track)-var(--ui-slider-thumb))/2)]',
			// The track, the filled part and the thumb of Firefox.
			'[&::-moz-range-track]:h-(--ui-slider-track) [&::-moz-range-track]:rounded-full [&::-moz-range-track]:bg-ui-border-strong',
			'[&::-moz-range-progress]:h-(--ui-slider-track) [&::-moz-range-progress]:rounded-full [&::-moz-range-progress]:bg-ui-accent',
			'[&::-moz-range-thumb]:box-border [&::-moz-range-thumb]:size-(--ui-slider-thumb) [&::-moz-range-thumb]:rounded-full [&::-moz-range-thumb]:bg-ui-accent-foreground',
			'[&::-moz-range-thumb]:border-(length:--ui-border-width) [&::-moz-range-thumb]:border-solid [&::-moz-range-thumb]:border-ui-accent',
		],
	},
	variants: {
		/** The height of the row and of the range, the text of the label, and the thickness of the track and the thumb. */
		size: {
			xs: { base: 'min-h-(--ui-control-height-xs) text-control-xs', input: 'min-h-(--ui-control-height-xs) [--ui-slider-track:calc(var(--ui-space-1)*0.5)] [--ui-slider-thumb:calc(var(--ui-space-1)*3)]' },
			sm: { base: 'min-h-(--ui-control-height-sm) text-control-sm', input: 'min-h-(--ui-control-height-sm) [--ui-slider-track:calc(var(--ui-space-1)*0.75)] [--ui-slider-thumb:calc(var(--ui-space-1)*3.5)]' },
			md: { base: '', header: 'text-sm/[inherit]', input: '' },
			lg: { base: 'min-h-(--ui-control-height-lg) text-control-lg', input: 'min-h-(--ui-control-height-lg) [--ui-slider-track:calc(var(--ui-space-1)*1.25)] [--ui-slider-thumb:calc(var(--ui-space-1)*5)]' },
			xl: { base: 'min-h-(--ui-control-height-xl) text-control-xl', input: 'min-h-(--ui-control-height-xl) [--ui-slider-track:calc(var(--ui-space-1)*1.5)] [--ui-slider-thumb:calc(var(--ui-space-1)*6)]' },
		},
	},
	defaultVariants: { size: 'md' },
})

/** Variantes de la receta de `UISlider`, derivadas de `sliderTheme`. */
export type SliderThemeProps = ThemeVariants<typeof sliderTheme>
