// The look of <UINavigationTree>. Each property is set by one part only; what a component decides by itself (a group
// that folds, a nested entry…) lives in its own constant or defineTheme(), so that it never becomes a prop.
import type { ThemeVariants } from '../../utils/theme'

import { chevron } from '../../theme/base/chevron'
import { focusRingInset } from '../../theme/base/focus'
import { defineTheme } from '../../utils/theme'

/** No transition when the reader asks for less motion. */
const still = 'motion-reduce:transition-none motion-reduce:duration-0'

/** The look of <UINavigationTree>: groups that fold with a native <details>, and their links. */
export const navigationTreeTheme = defineTheme({
	slots: {
		base: 'grid grid-cols-[minmax(0,1fr)] gap-5 font-sans text-md text-ui-muted',
		// Where the browser animates to `auto`, a group opens and closes by its height.
		group: [
			'supports-[interpolate-size:allow-keywords]:[interpolate-size:allow-keywords]',
			'supports-[interpolate-size:allow-keywords]:details-content:[block-size:0] supports-[interpolate-size:allow-keywords]:details-content:overflow-clip',
			'supports-[interpolate-size:allow-keywords]:details-content:[transition:block-size_var(--ui-duration-base)_var(--ui-ease-out),content-visibility_var(--ui-duration-base)_allow-discrete]',
			'supports-[interpolate-size:allow-keywords]:open:details-content:[block-size:auto]',
			'motion-reduce:details-content:[transition:none]',
		],
		// The title of a group: a <summary> when the group folds (`foldingTitle`), a <p> otherwise.
		title: 'm-0 flex items-center justify-between gap-2 rounded-sm px-2 py-1 text-md font-medium text-ui-foreground',
		titleText: 'inline-flex min-w-0 items-center gap-2',
		chevron,
		list: 'mx-0 mt-1 mb-0 grid list-none grid-cols-[minmax(0,1fr)] gap-0.5 p-0',
		link: [
			'flex items-center gap-2 rounded-sm px-2 py-1 text-md leading-normal text-inherit no-underline decoration-current',
			'hover:bg-ui-hover hover:text-ui-foreground',
			'[&[aria-current]]:bg-ui-accent-soft [&[aria-current]]:font-medium [&[aria-current]]:text-ui-accent-text',
			'transition-[background-color,color] duration-(--ui-duration-fast) ease-[ease]',
			still,
			focusRingInset,
		],
		label: 'min-w-0',
		empty: 'px-2 py-1 text-md',
	},
})

/** The title of a group of <UINavigationTree> that folds: its <summary>, without the marker. */
export const foldingTitle = ['cursor-pointer list-none [&::-webkit-details-marker]:hidden hover:bg-ui-hover', focusRingInset].join(' ')

/** The text of a link of <UINavigationTree> whose label is code: one line of monospace. */
export const codeLabel = 'overflow-hidden font-mono text-md text-ellipsis whitespace-nowrap'

/** Variantes de la receta `navigationTreeTheme`, derivadas de ella. */
export type NavigationTreeThemeProps = ThemeVariants<typeof navigationTreeTheme>
