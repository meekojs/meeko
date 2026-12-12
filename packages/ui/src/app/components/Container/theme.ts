// The look of <UIContainer>, also the width of the bars of <UIHeader> and <UIFooter>. An app widens or narrows
// every container with --ui-container-max-width and --ui-container-gutter, over the preset of `size` and `gutter`.
import type { ThemeVariants } from '../../utils/theme'

import { defineTheme } from '../../utils/theme'

/**
 * The scale of widths, as the variable `--ui-container-size` of the element: the only place that maps each step, for
 * <UIContainer> and for the layouts that place a column of that width. The app replaces it with --ui-container-max-width.
 */
export const containerSizes = {
	xs: '[--ui-container-size:var(--ui-container-max-width,var(--ui-container-xs))]',
	sm: '[--ui-container-size:var(--ui-container-max-width,var(--ui-container-sm))]',
	md: '[--ui-container-size:var(--ui-container-max-width,var(--ui-container-md))]',
	lg: '[--ui-container-size:var(--ui-container-max-width,var(--ui-container-lg))]',
	'6xl': '[--ui-container-size:var(--ui-container-max-width,var(--ui-container-6xl))]',
	xl: '[--ui-container-size:var(--ui-container-max-width,var(--ui-container-xl))]',
	'2xl': '[--ui-container-size:var(--ui-container-max-width,var(--ui-container-2xl))]',
	'3xl': '[--ui-container-size:var(--ui-container-max-width,var(--ui-container-3xl))]',
	'4k': '[--ui-container-size:var(--ui-container-max-width,var(--ui-container-4k))]',
	full: '[--ui-container-size:var(--ui-container-max-width,100%)]',
}

/**
 * The scale of side margins, as the variable `--ui-container-padding`. `none` lets a container nest in another without
 * doubling the margin; it is a length and not a bare `0`, which `max()` does not compare with a length.
 */
export const containerGutters = {
	none: '[--ui-container-padding:var(--ui-container-gutter,calc(var(--ui-space-1)*0))]',
	sm: '[--ui-container-padding:var(--ui-container-gutter,var(--ui-container-gutter-sm))]',
	md: '[--ui-container-padding:var(--ui-container-gutter,var(--ui-container-gutter-md))]',
	lg: '[--ui-container-padding:var(--ui-container-gutter,var(--ui-container-gutter-lg))]',
}

/** A scale as the variants of a slot of a layout: `slotScale('body', containerSizes)`. `classes` go with every step. */
export function slotScale<Slot extends string, Step extends string>(slot: Slot, scale: Readonly<Record<Step, string>>, classes = ''): Record<Step, Record<Slot, string>> {
	return Object.fromEntries(Object.entries(scale).map(([step, value]) => [step, { [slot]: `${value} ${classes}`.trim() }])) as Record<Step, Record<Slot, string>>
}

export const containerTheme = defineTheme({
	base: 'mx-auto box-border w-full min-w-0 max-w-(--ui-container-size) px-(--ui-container-padding)',
	variants: {
		size: containerSizes,
		gutter: containerGutters,
		// `margin` centers a box of the width of `size` with `mx-auto`. `padding` leaves the box as wide as its parent and
		// centers the content with a side padding: the gutter, or half of what the parent has beyond `size` if that is more
		// (the percentage is of the parent's width). A column that scrolls by itself keeps its scroll bar at its own edge.
		// It is a variant, so that its classes win over those of the base.
		center: {
			margin: '',
			padding: 'mx-0 max-w-none px-[max(var(--ui-container-padding),calc((100%_-_var(--ui-container-size))/2))]',
		},
	},
	defaultVariants: {
		size: 'xl',
		gutter: 'md',
		center: 'margin',
	},
})

/** Variantes de la receta `containerTheme`, derivadas de ella. */
export type ContainerThemeProps = ThemeVariants<typeof containerTheme>
