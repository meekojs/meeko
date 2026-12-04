// The look of <UIMenubar>: the bar and what a list of <UIMenu> does not have. The lists are native popovers with the
// `menu` role of ../Popover/theme.ts and the rules of ../../styles/popover.css, and their items use the slots of
// ../Menu/theme.ts (its color, the disabled state, the separator): a menu and a menubar are the same list. These
// classes add the bar, its items, the group label, the indicator of a checkbox or a radio and the chevron of a submenu.
// Each property is set by one part only.
import type { ThemeVariants } from '../../utils/theme'

import { focusRing } from '../../theme/base/focus'
import { defineTheme } from '../../utils/theme'

/**
 * Receta de `UIMenubar`, con los slots `base` (la barra), `wrapper`, `trigger` (un menú de la barra), `menu`, `submenu`, `item`, `icon`,
 * `label`, `shortcut`, `separator`, `group`, `groupLabel`, `indicator`, `dot` y `chevron`. La lista y los ítems toman el
 * aspecto de `menuTheme`, incluido el color de un ítem.
 *
 * @example
 * ```ts
 * import { menubarTheme } from '@meekojs/ui/theme'
 *
 * const { base, trigger } = menubarTheme()
 * ```
 */
export const menubarTheme = defineTheme({
	slots: {
		/** The bar: a row of buttons on a raised border, the `menubar` of the APG. */
		base: 'inline-flex max-w-full items-center gap-0.5 rounded-lg border-(length:--ui-border-width) border-solid border-ui-border bg-ui-surface p-1 font-sans text-ui-foreground',
		/** The wrapper of a trigger and its list, which takes no box of its own. */
		wrapper: 'contents',
		/** A menu of the bar: a button with the look of a ghost control that stays pressed while its list is open. */
		trigger: [
			'inline-flex min-h-(--ui-control-height-sm) cursor-pointer items-center rounded-md border-0 bg-transparent px-3 py-0',
			'font-control text-control-md leading-tight tracking-snug whitespace-nowrap text-ui-foreground select-none',
			'hover:bg-ui-hover aria-expanded:bg-ui-active',
			'transition-[background-color] duration-(--ui-duration-fast) ease-[ease] motion-reduce:transition-none motion-reduce:duration-0',
			'disabled:cursor-not-allowed disabled:bg-transparent disabled:opacity-(--ui-opacity-disabled)',
			focusRing,
		],
		/** The list of a menu of the bar, the element with `popover`: its offset to the trigger and no outline when the pointer focuses it. */
		menu: '[--popover-offset:var(--ui-space-1)] outline-hidden',
		/** The list of a submenu: beside its item, with its first item level with it. */
		submenu: '[--popover-offset:calc(var(--ui-space-1)+var(--ui-border-width))] [margin-block-start:calc((var(--ui-space-1)+var(--ui-border-width))*-1)] outline-hidden',
		/** An item: what ../Menu/theme.ts does not set. */
		item: '',
		/** The icon of an item. */
		icon: '',
		/** The text of an item. */
		label: '',
		/** The shortcut of an item, after its text. */
		shortcut: 'ms-4 flex flex-none items-center',
		/** A line between two groups of items. */
		separator: '',
		/** A labelled group of items: a `role="group"`. */
		group: '',
		/** The label of a group: text over its items, not an item. */
		groupLabel: 'px-2 pt-1.5 pb-1 text-sm leading-snug font-medium text-ui-muted select-none',
		/** The box where a checkbox shows its check and a radio its dot; an item without it keeps the width if its list has one. */
		indicator: 'flex size-(--ui-icon-size-sm) flex-none items-center justify-center',
		/** The dot of a radio that is on. */
		dot: 'size-1.5 rounded-full bg-current',
		/** The chevron of an item that opens a submenu: it points to the end of the line. */
		chevron: 'ms-auto flex-none text-ui-subtle rtl:-scale-x-100',
	},
})

/** Variantes de la receta de `UIMenubar`, derivadas de `menubarTheme`. */
export type MenubarThemeProps = ThemeVariants<typeof menubarTheme>
