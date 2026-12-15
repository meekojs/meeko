// The look of <UIHeader>. Each property is set by one part only.
import type { ThemeVariants } from '../../utils/theme'

import { focusRing } from '../../theme/base/focus'
import { clearOfHeader } from '../../theme/base/page-scroll'
import { scrollFadeX } from '../../theme/base/scroll-fade'
import { defineTheme } from '../../utils/theme'

/**
 * A link of the bar and of its menu: muted text, the hover background of the context and the selected one on the current page.
 * The gap separates its icon from its text.
 */
const headerLink = [
	'flex items-center gap-2 rounded-md p-(--ui-control-padding-md) min-h-(--ui-control-height-md)',
	'font-control text-control-md whitespace-nowrap no-underline decoration-current',
	'text-ui-muted hover:bg-ui-hover hover:text-ui-foreground',
	'[&[aria-current]]:bg-ui-selected [&[aria-current]]:text-ui-foreground',
	'transition-[background-color,color] duration-(--ui-duration-fast) ease-[ease] motion-reduce:transition-none motion-reduce:duration-0',
	focusRing,
]

/**
 * The look of <UIHeader>: a bar of a fixed height. Below a tablet the links leave the bar for a native
 * popover menu, which floats under it.
 */
export const headerTheme = defineTheme({
	slots: {
		// The bar is the page: its fill is the surface of the context (`--ui-surface`, the page background on :root), so
		// it needs no class of surface of its own; the `surface` prop (`customSurface`) makes it a colored one.
		base: 'z-(--ui-z-sticky) border-b-(length:--ui-border-width) border-b-ui-border bg-ui-surface font-sans text-ui-foreground',
		// The bar shares its element with a <UIContainer>, which sets its width.
		bar: 'flex h-(--ui-header-height) items-center gap-6',
		// When the links do not fit next to the actions they scroll sideways, and never overlap them. The
		// padding keeps the focus ring inside the scroll box, and the negative margin gives its width back to the bar.
		nav: ['flex min-w-0 flex-1 items-center gap-1 overflow-x-auto -mx-1 p-1 [scrollbar-width:none] max-tablet:hidden', scrollFadeX],
		link: headerLink,
		actions: 'ms-auto flex flex-none items-center gap-2',
		toggle: [
			'hidden max-tablet:inline-flex size-(--ui-control-height-md) cursor-pointer items-center justify-center',
			'rounded-md border-(length:--ui-border-width) border-ui-border bg-transparent text-ui-foreground hover:bg-ui-hover',
			focusRing,
		],
		// A popover the width of the screen, under the bar. Only its bottom edge has a border. It floats above the bar,
		// so it is a raised surface (on a custom one, `customSurface` replaces the class and it follows the bar).
		menu: [
			'fixed inset-x-0 top-(--ui-header-height) bottom-auto m-0 w-full max-h-[calc(100dvh-var(--ui-header-height))] overflow-y-auto',
			'[border-width:0_0_var(--ui-border-width)] [border-style:none_none_solid] border-b-ui-border ui-surface-raised bg-ui-surface text-ui-foreground [box-shadow:var(--ui-shadow-md)]',
			'px-(--ui-container-gutter-md) pt-2 pb-4',
		],
		menuNav: 'grid gap-0.5',
		// The parts of the panel of `menuMode="drawer"`: their look is the one of <UIDrawer>, and these slots add to it.
		menuHeading: '',
		menuTitle: '',
		menuClose: '',
		menuBody: '',
	},
	variants: {
		sticky: {
			// It stays on top, and a heading reached by an anchor stays clear of it.
			true: { base: ['sticky top-0', clearOfHeader] },
			false: '',
		},
	},
	defaultVariants: {
		sticky: true,
	},
})

/** Variantes de la receta `headerTheme`, derivadas de ella. */
export type HeaderThemeProps = ThemeVariants<typeof headerTheme>
