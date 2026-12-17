// The look of <UISidebar>: the panel of an application shell, which stays under its header and scrolls on its own.
// Expanded it is `--ui-sidebar-width` wide; `collapsed` turns it into a rail of icons (`--ui-sidebar-width-icon`) or,
// with `collapsible: 'offcanvas'`, into nothing, and its width is what changes, so what is next to it takes the room.
// Below the `sidebar` breakpoint the panel leaves and a bar with the button of a <UIDrawer> takes its place. Each
// property is set by one part only: what a state changes lives in its variant, and the rail in compound variants.
import type { ThemeVariants } from '../../utils/theme'

import { chevron } from '../../theme/base/chevron'
import { focusRing, focusRingInset } from '../../theme/base/focus'
import { initialScrollMargin, initialScrollToCurrent } from '../../theme/base/initial-scroll'
import { defineTheme } from '../../utils/theme'

/** No transition when the reader asks for less motion. */
const still = 'motion-reduce:transition-none motion-reduce:duration-0'

/**
 * Receta de `UISidebar`: `side` (`start` o `end`), `collapsed` y `collapsible` (`icon`, `offcanvas` o `none`), con los
 * slots `base` (el hueco que ocupa en el layout), `panel`, `header`, `heading`, `toggle`, `body` (la zona que se desplaza),
 * `nav`, `group`, `groupTitle`, `list`, `item`, `link`, `icon`, `initial`, `label`, `badge`, `action`, `footer` y
 * `bar` (la barra de las pantallas estrechas) y, desde 1.16.0, los del submenú: `submenu` (su `<details>`), `summary`,
 * `chevron`, `sublist`, `flyout` (su panel flotante en la barra plegada) y `flyoutTitle`, y, desde 2.0.0, los de la marca,
 * las cuentas y el usuario (`brand`, `accounts` e `identity*`); y la variante `bar`, que con
 * `false` quita la barra de las pantallas estrechas. Sin ellas es una barra a la izquierda, desplegada y plegable a iconos.
 *
 * @example
 * ```ts
 * import { sidebarTheme } from '@meekojs/ui/theme'
 *
 * const { base, link } = sidebarTheme({ collapsed: true })
 * ```
 */
export const sidebarTheme = defineTheme({
	slots: {
		// Its place in the row of the shell: as tall as the window under what is above it (`--ui-sidebar-top`, the header
		// of <UILayoutDefault>), and as wide as its state says. Below `sidebar` it is only the bar of the drawer.
		base: [
			'group/sidebar ui-surface-neutral relative flex shrink-0 self-start overflow-x-clip bg-ui-surface font-sans text-md text-ui-foreground',
			'sticky top-(--ui-sidebar-top) h-[calc(var(--ui-viewport-height)-var(--ui-sidebar-top))]',
			'transition-[width,visibility] duration-(--ui-duration-slow) ease-(--ui-ease-out)',
			still,
			'max-sidebar:static max-sidebar:block max-sidebar:h-auto max-sidebar:w-full max-sidebar:overflow-visible max-sidebar:border-0 max-sidebar:bg-transparent',
		],
		panel: 'box-border flex h-full min-w-0 flex-col max-sidebar:hidden',
		header: 'flex min-h-(--ui-header-height) flex-none items-center gap-2 border-b-(length:--ui-border-width) border-b-ui-border px-3 not-has-[*]:hidden',
		// What the app puts in `header`, before the button that folds the panel.
		heading: 'min-w-0 flex-1 overflow-hidden',
		// The brand and the account, when the sidebar paints them: they share the row with the button that folds the panel.
		brand: 'flex min-w-0 flex-1 items-center gap-1',
		// On the rail, the account has a row of its own over the groups, so the header stays as tall as the top bar.
		accounts: 'flex justify-center px-2 pt-3',
		// An account or the person who uses the app: the whole row is the trigger of its menu, when it has one.
		identity: [
			'flex min-h-(--ui-control-height-lg) w-full min-w-0 items-center gap-2 rounded-md border-0 bg-transparent px-2 py-1 text-start font-[inherit] text-ui-foreground',
			'[&:is(button)]:cursor-pointer [&:is(button)]:hover:bg-ui-hover aria-expanded:bg-ui-hover',
			'transition-[background-color] duration-(--ui-duration-fast) ease-[ease]',
			still,
			focusRingInset,
		],
		identityText: 'grid min-w-0 flex-1',
		identityName: 'truncate text-sm/snug font-medium',
		identityDescription: 'truncate text-xs/snug text-ui-muted',
		identityIcon: 'flex-none text-ui-muted',
		identityMenu: 'max-h-80 min-w-56 overflow-y-auto',
		toggle: [
			'ms-auto inline-flex size-(--ui-control-height-md) flex-none cursor-pointer items-center justify-center rounded-md border-0 bg-transparent p-0 text-ui-muted',
			'hover:bg-ui-hover hover:text-ui-foreground pointer-coarse:size-(--ui-control-height-lg)',
			'transition-[background-color,color] duration-(--ui-duration-fast) ease-[ease]',
			still,
			focusRing,
			// The arrow of the icon points the way the panel goes, in both directions of the text.
			'rtl:[&>svg]:[scale:-1_1]',
		],
		body: ['min-h-0 flex-1 overflow-y-auto overscroll-contain [scrollbar-gutter:stable] [scrollbar-width:thin] [scrollbar-color:transparent_transparent] hover:[scrollbar-color:var(--ui-color-border-strong)_transparent] focus-within:[scrollbar-color:var(--ui-color-border-strong)_transparent]', initialScrollMargin],
		nav: ['grid gap-4 p-3', initialScrollToCurrent],
		group: 'grid gap-1',
		groupTitle: 'm-0 truncate px-2 py-1 text-sm/normal font-medium text-ui-muted',
		list: 'm-0 grid list-none gap-0.5 p-0',
		item: 'relative flex',
		link: [
			'flex min-h-(--ui-control-height-md) min-w-0 flex-1 cursor-pointer items-center gap-2 rounded-md border-0 bg-transparent px-2 py-1 text-start font-[inherit] text-md leading-normal text-ui-muted no-underline decoration-current pointer-coarse:min-h-(--ui-control-height-lg)',
			'hover:bg-ui-hover hover:text-ui-foreground',
			'[&[aria-current]]:bg-ui-accent-soft [&[aria-current]]:text-ui-accent-text',
			'transition-[background-color,color] duration-(--ui-duration-fast) ease-[ease]',
			still,
			focusRingInset,
		],
		icon: 'flex-none',
		// An item without icon shows its first letter, so that the rail has something to point at.
		initial: 'inline-flex size-(--ui-icon-size) flex-none items-center justify-center text-sm/none font-medium uppercase',
		label: 'min-w-0 flex-1 truncate',
		badge: 'ms-auto flex-none rounded-full bg-ui-control px-1.5 text-xs/[1.5] font-medium text-ui-muted [font-variant-numeric:tabular-nums]',
		// A second action of the row (add, more): it sits over the end of the link, which makes room for it.
		action: [
			'absolute end-1 top-1/2 inline-flex size-6 -translate-y-1/2 cursor-pointer items-center justify-center rounded-sm border-0 bg-transparent p-0 text-ui-muted',
			'hover:bg-ui-control-hover hover:text-ui-foreground pointer-coarse:size-8',
			'transition-[background-color,color] duration-(--ui-duration-fast) ease-[ease]',
			still,
			focusRing,
		],
		footer: 'flex flex-none flex-col gap-1 border-t-(length:--ui-border-width) border-t-ui-border p-3 [&>:first-child]:border-t-0 not-has-[*]:hidden',
		// The bar that carries the button of the drawer; the app can leave it empty and open the drawer by itself.
		bar: 'hidden max-sidebar:flex max-sidebar:min-h-(--ui-control-height-lg) max-sidebar:items-center max-sidebar:gap-3 max-sidebar:border-b-(length:--ui-border-width) max-sidebar:border-b-ui-border max-sidebar:px-(--ui-container-gutter-md) not-has-[*]:max-sidebar:hidden',
		// A submenu: a native <details> that opens by its height where the browser animates to `auto`.
		submenu: [
			'flex min-w-0 flex-1 flex-col',
			'supports-[interpolate-size:allow-keywords]:[interpolate-size:allow-keywords]',
			'supports-[interpolate-size:allow-keywords]:details-content:[block-size:0] supports-[interpolate-size:allow-keywords]:details-content:overflow-clip',
			'supports-[interpolate-size:allow-keywords]:details-content:[transition:block-size_var(--ui-duration-base)_var(--ui-ease-out),content-visibility_var(--ui-duration-base)_allow-discrete]',
			'supports-[interpolate-size:allow-keywords]:open:details-content:[block-size:auto]',
			'motion-reduce:details-content:[transition:none]',
		],
		// The <summary> of a submenu, or the button of its flyout on the rail: the row of one that holds the current page is in the color of the text.
		summary: 'list-none [&::-webkit-details-marker]:hidden data-current:text-ui-foreground aria-expanded:bg-ui-hover aria-expanded:text-ui-foreground',
		chevron: ['ms-auto flex-none', chevron],
		// The children of an open submenu, under a line that ties them to their parent.
		sublist: 'm-0 ms-4 mt-0.5 grid list-none gap-0.5 border-s-(length:--ui-border-width) border-s-ui-border p-0 ps-2',
		flyout: 'open:grid min-w-(--ui-sidebar-width) gap-0.5 p-1',
		flyoutTitle: 'm-0 truncate px-2 py-1 text-sm/normal font-medium text-ui-muted',
	},
	variants: {
		side: {
			start: { base: 'justify-start border-e-(length:--ui-border-width) border-e-ui-border' },
			// After the content in the row, whatever its place in the document: it is the end of the line.
			end: { base: 'order-last justify-end border-s-(length:--ui-border-width) border-s-ui-border' },
		},
		collapsed: {
			false: { base: 'w-(--ui-sidebar-width)', panel: 'w-(--ui-sidebar-width)' },
			true: '',
		},
		collapsible: {
			icon: '',
			offcanvas: '',
			none: '',
		},
		// Without the bar, a narrow screen keeps nothing of the sidebar in the row: only the drawer, opened from outside.
		bar: {
			true: '',
			false: { base: 'max-sidebar:contents', bar: 'max-sidebar:contents' },
		},
	},
	compoundVariants: [
		// A rail of icons: the text of an item stays for a screen reader, and what does not fit in a square goes.
		{
			collapsed: true,
			collapsible: 'icon',
			class: {
				base: 'w-(--ui-sidebar-width-icon)',
				panel: 'w-full overflow-hidden',
				header: 'flex-col justify-center gap-2 px-0 py-2',
				heading: 'flex-none',
				toggle: 'ms-0',
				nav: 'justify-items-center px-2',
				group: 'w-full justify-items-center [&:not(:first-child)]:border-t-(length:--ui-border-width) [&:not(:first-child)]:border-t-ui-border [&:not(:first-child)]:pt-3',
				groupTitle: 'sr-only',
				list: 'justify-items-center',
				link: 'size-(--ui-control-height-md) flex-none justify-center px-0 pointer-coarse:size-(--ui-control-height-lg)',
				label: 'sr-only',
				badge: 'hidden',
				action: 'hidden',
				chevron: 'hidden',
				footer: 'items-center px-2',
				identity: 'size-(--ui-control-height-lg) flex-none justify-center p-0',
				identityText: 'sr-only',
				identityIcon: 'hidden',
			},
		},
		// Nothing: the panel leaves the tab order and the reading, and what is beside it takes the room.
		{
			collapsed: true,
			collapsible: 'offcanvas',
			class: {
				base: 'invisible w-0 border-0 max-sidebar:visible',
				panel: 'w-(--ui-sidebar-width)',
			},
		},
	],
	defaultVariants: {
		side: 'start',
		collapsed: false,
		collapsible: 'icon',
		bar: true,
	},
})

/** Variantes de la receta de `UISidebar`, derivadas de `sidebarTheme`. */
export type SidebarThemeProps = ThemeVariants<typeof sidebarTheme>
