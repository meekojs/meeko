// The look of <UIRadioGroup>: a <fieldset> of radios, each in the label of a choice (../Checkbox/theme.ts), or a segmented
// control whose options are the labels, which it shares with <UISegmentedControl> (../SegmentedControl/theme.ts).
import type { ThemeVariants } from '../../utils/theme'

import { choiceBox, choiceBoxBorder, choiceInput, choiceLabel, choiceRow } from '../../theme/base/choice'
import { defineTheme } from '../../utils/theme'

/** The dot of a radio. */
const dot = 'rounded-full checked:before:size-1.5 checked:before:rounded-full'

/** The <fieldset> of a group of radios: no frame of its own, and dimmed when disabled. */
export const radioFieldset = 'm-0 min-w-0 p-0 [border:0] font-sans text-ui-foreground disabled:cursor-not-allowed disabled:opacity-(--ui-opacity-disabled)'

/** The visible <legend> of a group. */
export const radioLegend = 'mb-2 p-0 text-sm/[inherit] font-medium'

/**
 * The track of a segmented control: a filled row whose segments are the labels. Its border
 * is transparent: it keeps the height of a control of its size and draws the frame under forced colors. The inputs are
 * unseen, so the border takes the invalid color of the controls when one of them is `aria-invalid`.
 */
export const segmentTrack = 'gap-0.5 rounded-lg border-(length:--ui-border-width) border-solid border-transparent bg-ui-control p-0.5 has-aria-invalid:border-ui-invalid'

/**
 * What a segment is whatever marks it as chosen (a checked radio, the current link): muted text on the track, and the
 * radius of the track, which it inherits so that a track with another radius keeps its segments in shape.
 */
export const segmentShape = 'rounded-[inherit] text-ui-muted transition-[background-color,color,box-shadow] duration-(--ui-duration-fast) ease-[ease] motion-reduce:transition-none motion-reduce:duration-0'

/** A segment: the label of a radio, with the weight of a control and raised when checked. Its height and its text come from its size. */
export const segment = [
	'relative font-control',
	segmentShape,
	'[&:hover:not(:has(:disabled,:checked))]:text-ui-foreground',
	// Checked, it is raised from the track: the surface, the text at full strength, a frame of the strong border (3:1 on the track) and a short shadow. Its
	// weight never changes (a heavier label would move its neighbours). The classes are written whole, here and in
	// <UINavigationTabs>: Tailwind reads the source and would not see one built from its state. Under forced colors,
	// which drop the fill and the shadow, an outline tells it.
	'has-checked:bg-ui-surface has-checked:text-ui-foreground has-checked:[box-shadow:var(--ui-shadow-sm),inset_0_0_0_var(--ui-border-width)_var(--ui-border-strong)]',
	'forced-colors:has-checked:outline-(length:--ui-border-width) forced-colors:has-checked:outline-solid forced-colors:has-checked:-outline-offset-(--ui-border-width)',
	// The line of `focusRing` (theme/base/focus.ts), on the label that holds the focused input, without the halo: the
	// segments are side by side and a halo would cover the next one.
	'has-focus-visible:outline-(length:--ui-focus-ring-width) has-focus-visible:outline-solid has-focus-visible:outline-ui-focus',
]

/** The input covers its segment, unseen: the label is the segment. */
export const segmentInput = 'absolute inset-0 size-full [border:0] opacity-(--ui-opacity-hidden)'

/**
 * Receta de `UIRadioGroup`, con los slots `base` (el `<fieldset>`), `legend`, `options`, `option` (cada `<label>`)
 * e `input`. `layout` elige la presentación, no un tratamiento de color: `default` es una lista de radios y
 * `segmented`, un control segmentado cuyas opciones son las etiquetas.
 *
 * @example
 * ```ts
 * import { radioGroupTheme } from '@meekojs/ui/theme'
 *
 * const { options, option } = radioGroupTheme({ layout: 'segmented' })
 * ```
 */
export const radioGroupTheme = defineTheme({
	slots: {
		base: radioFieldset,
		legend: radioLegend,
		options: 'flex flex-wrap',
		option: choiceLabel,
		input: [...choiceInput, choiceBox, dot],
	},
	variants: {
		layout: {
			default: {
				options: 'gap-2',
				option: choiceRow,
				input: choiceBoxBorder,
			},
			segmented: {
				options: ['w-fit', segmentTrack],
				option: [...segment, 'min-h-(--ui-control-height-sm) px-3 has-focus-visible:outline-offset-(--ui-focus-ring-offset)'],
				input: segmentInput,
			},
		},
	},
	defaultVariants: {
		layout: 'default',
	},
})

/** Variantes de la receta de `UIRadioGroup`, derivadas de `radioGroupTheme`. */
export type RadioGroupThemeProps = ThemeVariants<typeof radioGroupTheme>
