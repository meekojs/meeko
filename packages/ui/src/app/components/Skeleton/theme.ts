// The look of <UISkeleton>: bars that pulse while the content loads. The keyframes `ui-skeleton-pulse` stay in
// feedback.css.
import type { ThemeVariants } from '../../utils/theme'

import { defineTheme } from '../../utils/theme'

/**
 * Receta de `UISkeleton`, con los slots `base`, `row` y `line`.
 *
 * @example
 * ```ts
 * import { skeletonTheme } from '@meekojs/ui/theme'
 *
 * const { line } = skeletonTheme()
 * ```
 */
export const skeletonTheme = defineTheme({
	slots: {
		base: 'grid gap-3',
		/** With `shape="line"`: the box of one line of the text around, as tall as its `line-height`, with the bar centered in it. */
		row: 'flex h-[1lh] items-center',
		/** A bar that pulses, with the keyframes `ui-skeleton-pulse` of feedback.css. */
		line: [
			'h-4 rounded-sm bg-ui-control-active',
			'animate-[ui-skeleton-pulse_var(--ui-skeleton-duration)_var(--ui-ease-in-out)_infinite_alternate] motion-reduce:animate-none',
		],
	},
})

/** Variantes de la receta de `UISkeleton`, derivadas de `skeletonTheme`. */
export type SkeletonThemeProps = ThemeVariants<typeof skeletonTheme>

/**
 * The one block of a shape that is not text, from the tokens `--ui-skeleton-circle-size` and `--ui-skeleton-rect-height`.
 * Not a variant: the prop is `shape`, and `lines` and `widths` do not apply to a block.
 */
export const skeletonShapes = {
	circle: 'size-(--ui-skeleton-circle-size) rounded-full',
	rect: 'h-(--ui-skeleton-rect-height) rounded-md',
}

/**
 * What `shape="line"` changes: the lines touch (each one is a `1lh` box, so `lines="3"` is as tall as three lines of text),
 * the bar is three quarters of that box (not the fixed height of a line of `text`, which in a small text leaves almost no
 * gap between lines) and never grows past it. Not a variant: the prop is `shape`.
 */
export const skeletonRows = { base: 'gap-0', line: 'h-[0.75lh] max-h-full' }

/** The bar of a skeleton that fills the height its root was given (`class="h-6"`), instead of the fixed height of a line. */
export const skeletonFill = 'h-full'

/** The width of each line of a skeleton, from the scale of the tokens. Not a variant: the prop is `widths`, one per line. */
export const skeletonWidths = {
	full: 'w-full',
	long: 'w-(--ui-skeleton-width-long)',
	short: 'w-(--ui-skeleton-width-short)',
}
