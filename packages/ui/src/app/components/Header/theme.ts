// The look of <UIHeader>. Each property is set by one part only.
import type { ThemeVariants } from '../../utils/theme'

import { focusRing } from '../../theme/base/focus'
import { defineTheme } from '../../utils/theme'

/** A link of the bar and of its menu: soft text, a background on hover and on the current page. */
const headerLink = [
	'flex items-center rounded-md p-(--ui-control-padding-md) min-h-(--ui-control-height-md)',
	'font-control text-control-md whitespace-nowrap no-underline decoration-current',
	'text-text-soft hover:bg-control-hover hover:text-text',
	'[&[aria-current]]:bg-control-active [&[aria-current]]:text-text',
	'transition-[background-color,color] duration-(--ui-duration-fast) ease-[ease] motion-reduce:transition-none motion-reduce:duration-0',
	focusRing,
]

/**
 * The look of <UIHeader>: a bar of a fixed height. Below a tablet the links leave the bar for a native
 * popover menu, which floats under it.
 */
export const headerTheme = defineTheme({
	slots: {
		base: 'z-(--ui-z-sticky) border-b-(length:--ui-border-width) border-b-border bg-bg font-sans text-text',
		// The bar shares its element with a <UIContainer>, which sets its width.
		bar: 'flex h-(--ui-header-height) items-center gap-6',
		// When the links do not fit next to the actions they scroll sideways, and never overlap them. The
		// padding keeps the focus ring inside the scroll box.
		nav: 'flex min-w-0 flex-1 items-center gap-1 overflow-x-auto py-1 [scrollbar-width:none] max-tablet:hidden',
		link: headerLink,
		actions: 'ms-auto flex flex-none items-center gap-2',
		toggle: [
			'hidden max-tablet:inline-flex size-(--ui-control-height-md) cursor-pointer items-center justify-center',
			'rounded-md border-(length:--ui-border-width) border-border bg-transparent text-text hover:bg-control-hover',
			focusRing,
		],
		// A popover the width of the screen, under the bar. Only its bottom edge has a border.
		menu: [
			'fixed inset-x-0 top-(--ui-header-height) bottom-auto m-0 w-full max-h-[calc(100dvh-var(--ui-header-height))] overflow-y-auto',
			'[border-width:0_0_var(--ui-border-width)] [border-style:none_none_solid] border-b-border bg-surface-raised text-text [box-shadow:var(--ui-shadow-md)]',
			'px-(--ui-container-gutter-md) pt-2 pb-4',
		],
		menuNav: 'grid gap-0.5',
	},
	variants: {
		sticky: {
			// It stays on top, and a heading reached by an anchor stays clear of it.
			true: { base: 'sticky top-0 [:root:has(&)]:[scroll-padding-block-start:calc(var(--ui-header-height)+var(--ui-space-4))]' },
			false: '',
		},
	},
	defaultVariants: {
		sticky: true,
	},
})

/** Variantes de la receta `headerTheme`, derivadas de ella. */
export type HeaderThemeProps = ThemeVariants<typeof headerTheme>
