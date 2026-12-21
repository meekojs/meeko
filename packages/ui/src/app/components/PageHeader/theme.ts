import type { ThemeVariants } from '../../utils/theme'

import { defineTheme } from '../../utils/theme'

/** The look of <UIPageHeader>, the only <h1> of a page: its size and its border follow the layout. */
export const pageHeaderTheme = defineTheme({
	slots: {
		base: 'grid gap-4 font-sans',
		row: 'flex flex-wrap items-start justify-between gap-x-8 gap-y-4',
		text: 'min-w-0 grow shrink basis-(--ui-floating-panel-width)',
		title: 'm-0 leading-tight text-balance wrap-anywhere text-ui-foreground',
		description: 'mx-0 mb-0 max-w-(--ui-prose-measure) text-pretty text-ui-muted',
		// It may shrink: with `flex: none` the row of actions keeps its whole width and widens a narrow page.
		actions: 'flex flex-initial flex-wrap items-center gap-2',
	},
	variants: {
		layout: {
			docs: {
				base: 'mb-10 border-b-(length:--ui-border-width) border-b-ui-border pb-8',
				title: 'text-(length:--ui-page-title-size) font-semibold tracking-(--ui-page-title-tracking)',
				description: 'mt-3 text-lg leading-relaxed',
			},
			dashboard: {
				base: 'mb-6 pb-0',
				title: 'text-(length:--ui-page-title-size) font-semibold tracking-(--ui-page-title-tracking)',
				description: 'mt-1.5 text-md leading-normal',
			},
			landing: {
				base: 'mb-0 pb-8',
				// The code of a title, written in its `title` snippet, reads as a chip with the code palette: its own pair of
				// background and text, legible on any surface.
				title: [
					'text-(length:--ui-landing-title-size) font-bold tracking-display',
					'[&_code]:rounded-sm [&_code]:bg-code-soft [&_code]:p-(--ui-prose-code-padding) [&_code]:text-(length:--ui-prose-code-size) [&_code]:font-medium [&_code]:text-code-text',
				],
				description: 'mt-3 text-xl leading-relaxed',
			},
		},
	},
	defaultVariants: {
		layout: 'docs',
	},
})

/** Variantes de la receta `pageHeaderTheme`, derivadas de ella. */
export type PageHeaderThemeProps = ThemeVariants<typeof pageHeaderTheme>
