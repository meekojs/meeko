// The look of <UIMenu>: what the `menu` role of ../Popover/theme.ts and the rules of ../../styles/popover.css leave to
// it. The content of the menu, its padding and its shadow, and the box of an item (padding, width, hover and
// focus) come from there; these classes only add the parts of an item, its color, the disabled state and the
// separator. They are in the utilities layer, after popover.css, so they win over it without a higher
// specificity. Each property is set by one part only: the background of a disabled item and the one of a danger
// item answer to selectors that never meet.
import type { ThemeVariants } from '../../utils/theme'

import { defineTheme } from '../../utils/theme'

/**
 * Receta de `UIMenu`: `color`, el de un ítem (`neutral`, `danger` o `auto`), con los slots `base` (la lista), `trigger`,
 * `chevron`, `item`, `icon`, `label`, `description`, `check`, `shortcut` y `separator`. El disparador toma el aspecto de `buttonTheme`.
 *
 * @example
 * ```ts
 * import { menuTheme } from '@meekojs/ui/theme'
 *
 * const { item } = menuTheme()
 * const remove = item({ color: 'danger' })
 * ```
 */
export const menuTheme = defineTheme({
	slots: {
		/** The content, the element with `popover`: its look is the `menu` role of <UIPopover>. */
		base: '',
		/** The trigger that <UIMenu> paints; its look is the one of `buttonTheme` in ../Button/theme.ts. */
		trigger: '',
		/** The chevron after the text of a trigger with `triggerLabel`. */
		chevron: 'motion-safe:transition-[rotate] duration-(--ui-duration-fast) ease-[ease] in-aria-expanded:rotate-180',
		/** An item of the data: an action (<button>) or a link (<a>, <MeekoLink>). */
		item: [
			'box-border items-center gap-[var(--ui-menu-gap,var(--ui-space-2))] text-[length:var(--ui-menu-font-size,inherit)] leading-snug',
			'aria-disabled:cursor-not-allowed aria-disabled:bg-transparent aria-disabled:opacity-(--ui-opacity-disabled)',
		],
		/** The icon of an item: it takes the colour of its text. */
		icon: '[color:var(--ui-menu-icon-color,inherit)]',
		/** The text of an item: it takes the free width, so the shortcut goes to the end. */
		label: 'min-w-0 flex-1',
		/** The second line of an item, inside its label. */
		description: 'block text-sm/snug text-ui-muted',
		/** The mark of the chosen item of a group; the others keep its place, so the texts and shortcuts stay in line. */
		check: 'flex-none text-ui-accent-text',
		/** The shortcut of an item, after its text: a reminder, the app is the one that listens to it. */
		shortcut: 'ms-4 rounded-none [border:0] bg-transparent p-0 font-sans text-sm leading-snug font-regular text-ui-muted',
		/** A line between two groups of items. */
		separator: 'my-1 block h-(--ui-border-width) bg-ui-border',
	},
	variants: {
		/** The color of an item: `danger` for an action that destroys or cannot be undone, `auto` for the accent of its context. */
		color: {
			neutral: '',
			danger: { item: 'tone-danger text-tone-11 not-aria-disabled:hover:bg-tone-3 not-aria-disabled:focus:bg-tone-3' },
			/** The accent of the surface the menu is on: the scale of its context, as `color="auto"` of a button. */
			auto: { item: 'tone-auto text-tone-11 not-aria-disabled:hover:bg-tone-3 not-aria-disabled:focus:bg-tone-3' },
		},
	},
	defaultVariants: {
		color: 'neutral',
	},
})

/** Variantes de la receta de `UIMenu`, derivadas de `menuTheme`. */
export type MenuThemeProps = ThemeVariants<typeof menuTheme>

/** Color de un ítem de `UIMenu`: `neutral`, `danger`, para una acción destructiva, o `auto`, el acento del contexto. */
export type UIMenuItemColor = NonNullable<MenuThemeProps['color']>
