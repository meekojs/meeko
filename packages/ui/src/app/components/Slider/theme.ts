// The look of <UISlider>: a label over a native range. WebKit and Blink have no pseudo-element for the
// filled part of the track, so the component gives its position in --slider-fill and the track paints it
// with a gradient; Firefox has ::-moz-range-progress.
import type { ThemeVariants } from '../../utils/theme'

import { focusRing } from '../../theme/base/focus'
import { defineTheme } from '../../utils/theme'

/**
 * Receta de `UISlider`, con los slots `base` (el `<label>`), `header` (la fila de la etiqueta), `label`, `value`, `input` (el rango) y `bubble` (la burbuja con el valor sobre el pulgar mientras se arrastra, con `showValue`), y la variante `size` (de `xs` a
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
		// The height of the range and the size of its thumb are variables of the label, so the bubble beside the range reads them too.
		base: [
			'relative flex min-h-(--ui-control-height-md) flex-col items-stretch gap-1.5',
			'[--slider-height:var(--ui-control-height-md)] pointer-coarse:[--slider-height:var(--ui-control-height-lg)]',
			'font-sans text-md leading-normal font-regular text-ui-foreground',
			'has-disabled:cursor-not-allowed has-disabled:opacity-(--ui-opacity-disabled)',
		],
		/** The label and, with `showValue`, the value at the other end. */
		header: 'flex items-baseline justify-between gap-3',
		/** The label of a <UIField>. */
		label: 'font-medium',
		value: 'flex-none text-ui-muted tabular-nums',
		input: [
			'peer m-0 min-h-(--slider-height) w-full shrink-0',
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
		// The value over the thumb while it is dragged (`:active` of the range, its previous sibling). It leaves no space: it sits on the range, its center
		// follows the one of the thumb (from half a thumb to the width less half a thumb, --slider-ratio of 0 to 1 from the start of the line) and it never goes
		// past the edges of the label, so it does not widen the page. `--ui-slider-bubble-min-width` is the width it assumes to stay inside.
		// Its text is drawn from `data-value`: the value is already in the header, and the page must not hold it twice.
		bubble: [
			'before:content-[attr(data-value)]',
			'pointer-events-none absolute bottom-(--slider-height) z-10 mb-1 w-max min-w-(--ui-slider-bubble-min-width)',
			'[inset-inline-start:clamp(0%,calc(var(--ui-slider-thumb)/2+(100%-var(--ui-slider-thumb))*var(--slider-ratio)-var(--ui-slider-bubble-min-width)/2),calc(100%-var(--ui-slider-bubble-min-width)))]',
			'ui-surface-raised rounded-md border-(length:--ui-border-width) border-solid border-ui-border bg-ui-surface px-2 py-0.5 text-center text-sm leading-snug text-ui-foreground tabular-nums [box-shadow:var(--ui-shadow-sm)]',
			'translate-y-1 opacity-0 peer-active:translate-y-0 peer-active:opacity-100',
			'transition-[opacity,translate] duration-(--ui-duration-fast) ease-(--ui-ease-out) motion-reduce:transition-none',
		],
	},
	variants: {
		/** The height of the row and of the range, the text of the label, and the thickness of the track and the thumb. */
		size: {
			xs: { base: 'min-h-(--ui-control-height-xs) text-control-xs [--ui-slider-track:calc(var(--ui-space-1)*0.5)] [--ui-slider-thumb:calc(var(--ui-space-1)*3)] [--slider-height:var(--ui-control-height-xs)]' },
			sm: { base: 'min-h-(--ui-control-height-sm) text-control-sm [--ui-slider-track:calc(var(--ui-space-1)*0.75)] [--ui-slider-thumb:calc(var(--ui-space-1)*3.5)] [--slider-height:var(--ui-control-height-sm)]' },
			md: { base: '', header: 'text-sm/[inherit]', input: '' },
			lg: { base: 'min-h-(--ui-control-height-lg) text-control-lg [--ui-slider-track:calc(var(--ui-space-1)*1.25)] [--ui-slider-thumb:calc(var(--ui-space-1)*5)] [--slider-height:var(--ui-control-height-lg)]' },
			xl: { base: 'min-h-(--ui-control-height-xl) text-control-xl [--ui-slider-track:calc(var(--ui-space-1)*1.5)] [--ui-slider-thumb:calc(var(--ui-space-1)*6)] [--slider-height:var(--ui-control-height-xl)]' },
		},
	},
	defaultVariants: { size: 'md' },
})

/** Variantes de la receta de `UISlider`, derivadas de `sliderTheme`. */
export type SliderThemeProps = ThemeVariants<typeof sliderTheme>
