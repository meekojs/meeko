import type { ThemeVariants } from '../../utils/theme'

import { focusRingInset } from '../../theme/base/focus'
import { scrollFadeX } from '../../theme/base/scroll-fade'
import { defineTheme } from '../../utils/theme'
import { segmentRadiusLayout, segmentShape, segmentTrack } from '../RadioGroup/theme'

const radiusLayout = segmentRadiusLayout('segmented', 'base')

/** No transition when the reader asks for less motion. */
const still = 'motion-reduce:transition-none motion-reduce:duration-0'

/**
 * The look of <UINavigationTabs>, by its `layout`. `underline`: a row whose indicator follows the current link with CSS
 * anchor positioning, and where that is missing the link marks itself; `position` makes the row the box of
 * the indicator, which scrolls with it. `segmented`: the look of a segmented <UIRadioGroup>, without the
 * indicator, with the `radius` of its track (`lg` by default).
 */
export const navigationTabsTheme = defineTheme({
	slots: {
		base: ['group/tabs relative overflow-x-auto font-sans [anchor-scope:--tabs-current] [scrollbar-width:none]', scrollFadeX],
		link: [
			'flex flex-none items-center gap-2 font-control text-control-md whitespace-nowrap no-underline decoration-current',
			'text-ui-muted hover:not-[[aria-current]]:text-ui-foreground',
			still,
			focusRingInset,
		],
		indicator: 'hidden',
	},
	variants: {
		layout: {
			underline: {
				base: 'flex gap-1 border-b-(length:--ui-border-width) border-b-ui-border',
				link: [
					'min-h-(--ui-control-height-lg) rounded-t-md rounded-b-none p-(--ui-control-padding-md) transition-[color] duration-(--ui-duration-fast) ease-[ease]',
					'[&[aria-current]]:text-ui-foreground',
					'[&[aria-current]]:[box-shadow:inset_0_calc(var(--ui-tabs-indicator-height)*-1)_var(--ui-accent-9)]',
					'supports-[anchor-name:--tabs-current]:[&[aria-current]]:[anchor-name:--tabs-current] supports-[anchor-name:--tabs-current]:[&[aria-current]]:[box-shadow:none]',
				],
				indicator: [
					'supports-[anchor-name:--tabs-current]:group-has-[a[aria-current]]/tabs:block',
					'supports-[anchor-name:--tabs-current]:absolute supports-[anchor-name:--tabs-current]:[position-anchor:--tabs-current]',
					'supports-[anchor-name:--tabs-current]:top-[calc(anchor(bottom)-var(--ui-tabs-indicator-height))] supports-[anchor-name:--tabs-current]:left-[anchor(left)]',
					'supports-[anchor-name:--tabs-current]:w-[anchor-size(width)] supports-[anchor-name:--tabs-current]:h-(--ui-tabs-indicator-height)',
					'supports-[anchor-name:--tabs-current]:bg-ui-accent supports-[anchor-name:--tabs-current]:pointer-events-none',
					'supports-[anchor-name:--tabs-current]:transition-[left,width] supports-[anchor-name:--tabs-current]:duration-(--ui-duration-base) supports-[anchor-name:--tabs-current]:ease-out',
					// A navigation moves it with its View Transition, also when each page mounts its own tabs: the
					// `left` transition would still be at the old place when the new page is captured.
					'supports-[anchor-name:--tabs-current]:[html:active-view-transition-type(meeko-route)_&]:group-has-[a[aria-current]]/tabs:[view-transition-name:ui-navigation-tabs-indicator]',
					'supports-[anchor-name:--tabs-current]:[html:active-view-transition-type(meeko-route)_&]:group-has-[a[aria-current]]/tabs:transition-none',
					still,
				],
			},
			segmented: {
				base: ['inline-flex max-w-full', segmentTrack],
				link: [
					'min-h-(--ui-control-height-sm) px-3 py-0',
					segmentShape,
					// The chosen segment of ../RadioGroup/theme.ts, for the current link.
					'[&[aria-current]]:bg-ui-surface [&[aria-current]]:text-ui-foreground [&[aria-current]]:[box-shadow:var(--ui-shadow-sm),inset_0_0_0_var(--ui-border-width)_var(--ui-border-strong)]',
				],
			},
		},
		/** The radius of the track of the `segmented` layout, whose links inherit it. Nothing in `underline`. */
		radius: radiusLayout.variant,
	},
	compoundVariants: radiusLayout.compound,
	defaultVariants: {
		layout: 'underline',
		radius: 'lg',
	},
})

/** Variantes de la receta `navigationTabsTheme`, derivadas de ella. */
export type NavigationTabsThemeProps = ThemeVariants<typeof navigationTabsTheme>

/** Radio de la pista de un `UINavigationTabs` segmentado, de `none` a `full`. */
export type UINavigationTabsRadius = NonNullable<NavigationTabsThemeProps['radius']>
