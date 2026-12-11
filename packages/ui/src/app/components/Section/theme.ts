// The look of <UISection>: a band of a page, as wide as its parent. The root carries the background and the vertical
// rhythm; its content sits in a <UIContainer> recipe (`containerTheme`), which sets the width and the side margin.
// Each property is set by one part only: the vertical space lives in `padding` (as a variable, so `offsetHeader` can add
// to it), the top edge in `offsetHeader`, the bottom edge in the base, and the background in `variant`.
import type { ThemeVariants } from '../../utils/theme'

import { defineTheme } from '../../utils/theme'

/**
 * The look of <UISection>. The root is a full-width box that paints the band; `container` is the box inside it with the
 * width and the gutter of a <UIContainer>.
 */
export const sectionTheme = defineTheme({
	slots: {
		base: 'box-border w-full min-w-0 pb-(--ui-section-padding)',
		// Its width and gutter come from `containerTheme`, which the component adds.
		container: '',
	},
	variants: {
		// The vertical space is the variable `--ui-section-padding` (a step for a phone, a larger one from a tablet and another from
		// a desktop), which both edges read, so `offsetHeader` adds to it.
		padding: {
			// A length, not a bare `0`: `offsetHeader` adds it to the height of the header in a `calc()`.
			none: '[--ui-section-padding:calc(var(--ui-space-1)*0)]',
			sm: [
				'[--ui-section-padding:calc(var(--ui-space-1)*8)]',
				'tablet:[--ui-section-padding:calc(var(--ui-space-1)*10)]',
				'desktop:[--ui-section-padding:calc(var(--ui-space-1)*12)]',
			],
			md: [
				'[--ui-section-padding:calc(var(--ui-space-1)*12)]',
				'tablet:[--ui-section-padding:calc(var(--ui-space-1)*16)]',
				'desktop:[--ui-section-padding:calc(var(--ui-space-1)*20)]',
			],
			lg: [
				'[--ui-section-padding:calc(var(--ui-space-1)*16)]',
				'tablet:[--ui-section-padding:calc(var(--ui-space-1)*24)]',
				'desktop:[--ui-section-padding:calc(var(--ui-space-1)*28)]',
			],
			xl: [
				'[--ui-section-padding:calc(var(--ui-space-1)*20)]',
				'tablet:[--ui-section-padding:calc(var(--ui-space-1)*28)]',
				'desktop:[--ui-section-padding:calc(var(--ui-space-1)*36)]',
			],
		},
		// `plain` paints nothing: the band is the surface of its context. `muted` is the quiet neutral surface,
		// `accent` a solid of the primary color and `inverse` one of the color of the text; both declare the colors of the context again for their content.
		variant: {
			plain: '',
			muted: 'ui-surface-neutral',
			accent: 'tone-primary ui-surface-solid',
			// The text color as the background (`--ui-color-text`, not `--ui-foreground`, which the surface itself redeclares): a dark
			// band on a light page and a light one on a dark page, with the text that contrasts most.
			inverse: 'ui-surface bg-ui-surface text-ui-foreground [--ui-surface-source:var(--ui-color-text)]',
		},
		// The line that separates a band from the one above, for two of the same background.
		divided: {
			true: 'border-t-(length:--ui-border-width) border-t-ui-border',
			false: '',
		},
		// The first band under a transparent header (`overlay` of <UILayoutLanding>) reserves its height on top.
		offsetHeader: {
			true: 'pt-[calc(var(--ui-section-padding)+var(--ui-header-height))]',
			false: 'pt-(--ui-section-padding)',
		},
	},
	defaultVariants: {
		padding: 'md',
		variant: 'plain',
		divided: false,
		offsetHeader: false,
	},
})

/** Variantes de la receta `sectionTheme`, derivadas de ella. */
export type SectionThemeProps = ThemeVariants<typeof sectionTheme>
