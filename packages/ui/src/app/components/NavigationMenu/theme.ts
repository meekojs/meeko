// The look of <UINavigationMenu>: the list of a site's main links, whose entries are a link or a button that opens a panel.
// A panel is a native popover anchored to its button (the box and the motion of ../Popover/theme.ts); its entries are rows
// with the recipe of <UIItem> (../Item/theme.ts): a title, a description and an optional icon, the link stretched over
// the row. Each property is set by one part only.
import type { ThemeVariants } from '../../utils/theme'

import { focusRing } from '../../theme/base/focus'
import { defineTheme } from '../../utils/theme'

/** A link or a button of the bar: the same box, so a link and the button of a panel sit side by side. */
const control = [
	'flex min-h-(--ui-control-height-md) cursor-pointer items-center gap-1 rounded-md border-0 bg-transparent p-(--ui-control-padding-md)',
	'font-control text-control-md whitespace-nowrap no-underline decoration-current',
	'text-ui-muted hover:bg-ui-hover hover:text-ui-foreground',
	'transition-[background-color,color] duration-(--ui-duration-fast) ease-[ease] motion-reduce:transition-none motion-reduce:duration-0',
	focusRing,
]

/**
 * Receta de `UINavigationMenu`, con los slots `base` (el `<nav>`), `list`, `item`, `link` (un enlace de la barra),
 * `trigger` (el botón de un panel), `chevron`, `panel`, `grid`, `entry` (una fila del panel), `icon`, `title` y `description`.
 *
 * @example
 * ```ts
 * import { navigationMenuTheme } from '@meekojs/ui/theme'
 *
 * const { link, trigger } = navigationMenuTheme()
 * ```
 */
export const navigationMenuTheme = defineTheme({
	slots: {
		/** The `<nav>`: it does not grow, so a header places it where it wants. */
		base: 'min-w-0 font-sans text-ui-foreground',
		/** The row of entries. */
		list: 'm-0 flex list-none items-center gap-1 p-0',
		/** An entry of the bar, the group of its link or button and its panel. */
		item: 'group/item relative',
		/** A link of the bar; the current page keeps the selected background. */
		link: [control, '[&[aria-current]]:bg-ui-selected [&[aria-current]]:text-ui-foreground'],
		/** The button that opens a panel; it reads as current when the panel holds the current page. */
		trigger: [control, 'aria-expanded:bg-ui-hover aria-expanded:text-ui-foreground group-has-[[aria-current]]/item:text-ui-foreground'],
		/** The chevron after the text of a button, which turns while its panel is open. */
		chevron: 'motion-safe:transition-[rotate] duration-(--ui-duration-fast) ease-[ease] in-aria-expanded:rotate-180',
		/** The panel, the element with `popover`: its size is `navigationMenuColumns`, and it does not touch its button. */
		panel: 'p-2 [--popover-offset:var(--ui-space-1)]',
		/** The entries of a panel, in columns that are one on a narrow screen. */
		grid: 'm-0 grid list-none gap-1 p-0',
		/** An entry of a panel: a row of `UIItem`, `sm`. */
		entry: '',
		/** The icon of an entry: in the medium of its row. */
		icon: 'text-ui-muted',
		/** The title of an entry. */
		title: '',
		/** The description of an entry. */
		description: '',
	},
})

/**
 * Lo que cambia con el número de columnas de un panel (`1`, `2` o `3`): su ancho, que sale de `--ui-navigation-menu-column-width`
 * y nunca pasa del de la pantalla, y las columnas de su rejilla, que en una pantalla estrecha son una.
 */
export const navigationMenuColumns = {
	1: { panel: 'w-[min(var(--ui-navigation-menu-column-width),calc(100vw-var(--ui-space-8)))]', grid: 'grid-cols-1' },
	2: { panel: 'w-[min(calc(var(--ui-navigation-menu-column-width)*2),calc(100vw-var(--ui-space-8)))]', grid: 'grid-cols-1 compact:grid-cols-2' },
	3: { panel: 'w-[min(calc(var(--ui-navigation-menu-column-width)*3),calc(100vw-var(--ui-space-8)))]', grid: 'grid-cols-1 compact:grid-cols-2 tablet:grid-cols-3' },
} as const

/** Variantes de la receta de `UINavigationMenu`, derivadas de `navigationMenuTheme`. */
export type NavigationMenuThemeProps = ThemeVariants<typeof navigationMenuTheme>
