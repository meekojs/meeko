// The look of <UIContainer>, also the width of the bars of <UIHeader> and <UIFooter>. An app widens or narrows
// every container with --ui-container-max-width and --ui-container-gutter, over the preset of `size` and `gutter`.
import type { ThemeVariants } from '../../utils/theme'

import { defineTheme } from '../../utils/theme'

export const containerTheme = defineTheme({
	base: 'mx-auto box-border w-full min-w-0',
	variants: {
		size: {
			xs: ['max-w-[var(--ui-container-max-width,var(--ui-container-xs))]', '[--ui-container-size:var(--ui-container-max-width,var(--ui-container-xs))]'],
			sm: ['max-w-[var(--ui-container-max-width,var(--ui-container-sm))]', '[--ui-container-size:var(--ui-container-max-width,var(--ui-container-sm))]'],
			md: ['max-w-[var(--ui-container-max-width,var(--ui-container-md))]', '[--ui-container-size:var(--ui-container-max-width,var(--ui-container-md))]'],
			lg: ['max-w-[var(--ui-container-max-width,var(--ui-container-lg))]', '[--ui-container-size:var(--ui-container-max-width,var(--ui-container-lg))]'],
			'6xl': ['max-w-[var(--ui-container-max-width,var(--ui-container-6xl))]', '[--ui-container-size:var(--ui-container-max-width,var(--ui-container-6xl))]'],
			xl: ['max-w-[var(--ui-container-max-width,var(--ui-container-xl))]', '[--ui-container-size:var(--ui-container-max-width,var(--ui-container-xl))]'],
			'2xl': ['max-w-[var(--ui-container-max-width,var(--ui-container-2xl))]', '[--ui-container-size:var(--ui-container-max-width,var(--ui-container-2xl))]'],
			'3xl': ['max-w-[var(--ui-container-max-width,var(--ui-container-3xl))]', '[--ui-container-size:var(--ui-container-max-width,var(--ui-container-3xl))]'],
			'4k': ['max-w-[var(--ui-container-max-width,var(--ui-container-4k))]', '[--ui-container-size:var(--ui-container-max-width,var(--ui-container-4k))]'],
			full: ['max-w-[var(--ui-container-max-width,none)]', '[--ui-container-size:var(--ui-container-max-width,100%)]'],
		},
		// `none` lets a container nest in another without doubling the gutter.
		gutter: {
			none: ['px-[var(--ui-container-gutter,0)]', '[--ui-container-padding:var(--ui-container-gutter,calc(var(--ui-space-1)*0))]'],
			sm: ['px-[var(--ui-container-gutter,var(--ui-container-gutter-sm))]', '[--ui-container-padding:var(--ui-container-gutter,var(--ui-container-gutter-sm))]'],
			md: ['px-[var(--ui-container-gutter,var(--ui-container-gutter-md))]', '[--ui-container-padding:var(--ui-container-gutter,var(--ui-container-gutter-md))]'],
			lg: ['px-[var(--ui-container-gutter,var(--ui-container-gutter-lg))]', '[--ui-container-padding:var(--ui-container-gutter,var(--ui-container-gutter-lg))]'],
		},
		// `margin` centers a box of the width of `size` with `mx-auto`. `padding` leaves the box as wide as its parent and
		// centers the content with a side padding: the gutter, or half of what the parent has beyond `size` if that is more
		// (the percentage is of the parent's width). A column that scrolls by itself keeps its scroll bar at its own edge.
		// The recipe also sets `--ui-container-size` (a length) and `--ui-container-padding` (never a bare `0`, which `max()` does not
		// compare with a length) for it. It is the last variant, so that its classes win over those of `size` and `gutter`.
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
