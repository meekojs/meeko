// The look of <UIRadioGroup>: a <fieldset> of radios, each in the label of a choice (../Checkbox/theme.ts), or a segmented
// control whose options are the labels, which it shares with <UISegmentedControl> (../SegmentedControl/theme.ts).
import type { ThemeVariants } from '../../utils/theme'

import { choiceBox, choiceBoxBorder, choiceFirstLine, choiceInput, choiceLabel, choiceRow, choiceText } from '../../theme/base/choice'
import { variants } from '../../theme/base/variants'
import { defineTheme } from '../../utils/theme'
import { fieldError, fieldHelp } from '../Field/theme'

/** The dot of a radio. */
const dot = 'rounded-full checked:before:size-1.5 checked:before:rounded-full'

/** The <fieldset> of a group of radios: no frame of its own, and dimmed when disabled. */
export const radioFieldset = 'm-0 min-w-0 p-0 [border:0] font-sans text-ui-foreground disabled:cursor-not-allowed disabled:opacity-(--ui-opacity-disabled)'

/** The visible <legend> of a group. */
export const radioLegend = 'mb-2 p-0 text-sm/[inherit] font-medium'

/**
 * The track of a segmented control: a filled row whose segments are the labels. Its border
 * is transparent: it keeps the height of a control of its size and draws the frame under forced colors. The inputs are
 * unseen, so the border and the focus take the invalid color of the controls when one of them is `aria-invalid`.
 * Its fill is the one of a control, a little towards the surface: a chosen segment has no frame, so its fill alone must
 * be 3:1 on the track, also in a soft surface inside another one.
 */
export const segmentTrack = 'gap-0.5 border-(length:--ui-border-width) border-solid border-transparent bg-[color-mix(in_oklab,var(--ui-control)_90%,var(--ui-surface))] p-0.5 has-aria-invalid:border-ui-invalid has-aria-invalid:[--ui-focus:var(--ui-invalid)]'

/**
 * The chosen segment's fill slides from one segment to the next where CSS anchor positioning exists: the track is
 * the box (`relative`, so it scrolls with it) and the scope of the anchor, the chosen label is the anchor, and the
 * ::before of the track is the fill, which follows it and transitions its place. The inputs are native radios, so the
 * change is already applied when it is seen: only a transition of the insets can animate it. With no anchor support, or
 * with no segment chosen, the label keeps its own fill and the fill hides. The classes are written whole, as
 * Tailwind reads the source. A disabled chosen segment dims its fill like its label.
 */
export const segmentSlide = [
	'relative [anchor-scope:--ui-segment-current]',
	'before:hidden supports-[anchor-name:--ui-segment-current]:has-checked:before:block',
	'before:absolute before:rounded-[inherit] before:bg-ui-accent before:pointer-events-none before:[position-anchor:--ui-segment-current]',
	'supports-[anchor-name:--ui-segment-current]:before:top-[anchor(top)] supports-[anchor-name:--ui-segment-current]:before:left-[anchor(left)]',
	'supports-[anchor-name:--ui-segment-current]:before:h-[anchor-size(height)] supports-[anchor-name:--ui-segment-current]:before:w-[anchor-size(width)]',
	'before:transition-[top,left,width,height,opacity] before:duration-(--ui-duration-base) before:ease-out motion-reduce:before:transition-none motion-reduce:before:duration-0',
	'has-[:checked:disabled]:before:opacity-(--ui-opacity-disabled)',
]

/** The radii of a segmented track, `none` to `full`; its segments inherit it (`segmentShape`). */
export type SegmentRadius = keyof typeof variants.radius

/** The radii of a segmented track (`lg` is the default), and the radius class of each. */
const segmentRadii = Object.entries(variants.radius) as [SegmentRadius, string][]

/** A `radius` variant that paints the slot that is the track: `{ none: { [slot]: 'rounded-none' }, … }`. */
export const segmentRadiusVariant = <Slot extends string>(slot: Slot) => Object.fromEntries(segmentRadii.map(([radius, className]) => [radius, { [slot]: className }])) as Record<SegmentRadius, Record<Slot, string>>

/** A `radius` variant that paints nothing, for a layout that is not a track, and the compound variants that paint it when `layout` is the segmented one. */
export const segmentRadiusLayout = <const Layout extends string, Slot extends string>(layout: Layout, slot: Slot) => ({
	variant: Object.fromEntries(segmentRadii.map(([radius]) => [radius, ''])) as Record<SegmentRadius, ''>,
	compound: segmentRadii.map(([radius, className]) => ({ layout, radius, class: { [slot]: className } as Record<Slot, string> })),
})

/**
 * What a segment is whatever marks it as chosen (a checked radio, the current link): muted text on the track, and the
 * radius of the track, which it inherits so that a track with another radius keeps its segments in shape.
 */
export const segmentShape = 'rounded-[inherit] text-ui-muted transition-[background-color,color] duration-(--ui-duration-fast) ease-[ease] motion-reduce:transition-none motion-reduce:duration-0'

/** A segment: the label of a radio, with the weight of a control and raised when checked. Its height and its text come from its size. */
export const segment = [
	'relative font-control',
	segmentShape,
	'[&:hover:not(:has(:disabled,:checked))]:text-ui-foreground',
	// Checked, it is filled with the accent, like a checkbox or a switch, and has no frame: the fill alone is 3:1 on the
	// track. Its weight never changes (a heavier label would move its neighbours). The classes are written whole, here and
	// in <UINavigationTabs>: Tailwind reads the source and would not see one built from its state. Under forced colors,
	// which drop the fill, an outline tells it.
	// Where the fill slides (`segmentSlide`), the track draws it and the label keeps only the text and its anchor.
	'not-supports-[anchor-name:--ui-segment-current]:has-checked:bg-ui-accent has-checked:text-ui-accent-foreground has-checked:[anchor-name:--ui-segment-current]',
	'forced-colors:has-checked:outline-(length:--ui-border-width) forced-colors:has-checked:outline-solid forced-colors:has-checked:-outline-offset-(--ui-border-width)',
	// The line of `focusRing` (theme/base/focus.ts), on the label that holds the focused input, without the halo: the
	// segments are side by side and a halo would cover the next one.
	'has-focus-visible:outline-(length:--ui-focus-ring-width) has-focus-visible:outline-solid has-focus-visible:outline-ui-focus',
]

/** The input covers its segment, unseen: the label is the segment. */
export const segmentInput = 'absolute inset-0 size-full [border:0] opacity-(--ui-opacity-hidden)'

const radiusLayout = segmentRadiusLayout('segmented', 'options')

/**
 * Receta de `UIRadioGroup`, con los slots `base` (el `<fieldset>`), `legend`, `options`, `option` (cada `<label>`)
 * `input`, `content` (el texto de la opción) y `optionDescription` (su descripción), además de `description` y `error`, los del grupo.
 * `layout` elige la presentación, no un tratamiento de color: `default` es una lista de radios, `cards`, una
 * rejilla de tarjetas (la elegida se enmarca y se tiñe) y `segmented`, un control segmentado cuyas opciones son las etiquetas; con él, `radius` (de `none` a `full`, `lg` por
 * defecto) da el radio de la pista, que heredan sus segmentos.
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
		// The text of an option, and under it its description: grid, so that the two stay together and wrap on their own.
		content: choiceText.content,
		optionDescription: choiceText.description,
		description: [fieldHelp, 'mt-1.5'],
		error: [fieldError, 'mt-1.5'],
	},
	variants: {
		layout: {
			default: {
				options: 'gap-2',
				option: [choiceRow, choiceFirstLine.row],
				input: [choiceBoxBorder, choiceFirstLine.input],
			},
			// Each option is a card with its radio, its text and its description: the chosen one is framed and filled with the soft accent.
			cards: {
				options: 'grid grid-cols-[repeat(auto-fit,minmax(min(100%,var(--ui-choice-card-width)),1fr))] gap-3',
				option: [
					choiceFirstLine.row,
					'rounded-lg border-(length:--ui-border-width) border-solid border-ui-border bg-ui-surface p-3 transition-[background-color,border-color] duration-(--ui-duration-fast) ease-[ease] motion-reduce:transition-none motion-reduce:duration-0',
					'hover:not-has-disabled:bg-ui-hover has-checked:border-ui-accent has-checked:bg-ui-accent-soft has-aria-invalid:not-has-checked:border-ui-invalid',
				],
				input: [choiceBoxBorder, choiceFirstLine.input],
			},
			segmented: {
				options: ['w-fit', segmentTrack, segmentSlide],
				option: [...segment, 'min-h-(--ui-control-height-sm) px-3 has-focus-visible:outline-offset-(--ui-focus-ring-offset)'],
				input: segmentInput,
			},
		},
		/** The radius of the track of a `segmented` layout, whose segments inherit it; `lg` by default. Nothing in the `default` layout. */
		radius: radiusLayout.variant,
	},
	compoundVariants: radiusLayout.compound,
	defaultVariants: {
		layout: 'default',
		radius: 'lg',
	},
})

/** Variantes de la receta de `UIRadioGroup`, derivadas de `radioGroupTheme`. */
export type RadioGroupThemeProps = ThemeVariants<typeof radioGroupTheme>

/** Radio de la pista de un `UIRadioGroup` segmentado, de `none` a `full`. */
export type UIRadioGroupRadius = NonNullable<RadioGroupThemeProps['radius']>
