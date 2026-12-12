// The look of <UIAccountSwitcher>: a row that says which account is in use (the picture, the name and a second line) and
// opens a panel with the list of accounts, a search field when there are many, the states of a list that loads and a last
// action. The row is the one of the account of <UISidebar>, so that both sit well in the same side bar.
import { focusRing, focusRingInset } from '../../theme/base/focus'
import { defineTheme } from '../../utils/theme'

/** No transition when the reader asks for less motion. */
const still = 'motion-reduce:transition-none motion-reduce:duration-0'

/**
 * Receta de `UIAccountSwitcher`, con los slots `base`, `trigger`, `text`, `name`, `description`, `icon`, `popover`,
 * `panel`, `search`, `list`, `item`, `option`, `check`, `status` y `action`.
 *
 * @example
 * ```ts
 * import { accountSwitcherTheme } from '@meekojs/ui/theme'
 *
 * const { trigger, option } = accountSwitcherTheme()
 * ```
 */
export const accountSwitcherTheme = defineTheme({
	slots: {
		base: 'block w-full min-w-0 font-sans text-ui-foreground',
		trigger: [
			'flex min-h-(--ui-control-height-lg) w-full min-w-0 cursor-pointer items-center gap-2 rounded-md border-0 bg-transparent px-2 py-1 text-start font-[inherit] text-ui-foreground',
			'hover:bg-ui-hover aria-expanded:bg-ui-hover disabled:cursor-not-allowed disabled:opacity-(--ui-opacity-disabled)',
			'transition-[background-color] duration-(--ui-duration-fast) ease-[ease]',
			still,
			focusRingInset,
		],
		text: 'grid min-w-0 flex-1',
		name: 'truncate text-sm/snug font-medium',
		description: 'truncate text-xs/snug text-ui-muted',
		icon: 'flex-none text-ui-muted',
		/** The content of the <UIPopover>: as wide as the row at least, with less room around than a dialog. */
		popover: 'w-auto p-1.5',
		// The panel is inside it: it brings its own padding and surface; this one lays out what is inside.
		panel: 'flex min-w-0 flex-col gap-1',
		search: 'flex-none',
		list: 'm-0 flex max-h-72 min-h-0 list-none flex-col gap-0.5 overflow-y-auto overscroll-contain p-0 [scrollbar-width:thin]',
		item: 'flex flex-none',
		option: [
			'flex min-w-0 flex-1 cursor-pointer items-center gap-2 rounded-md border-0 bg-transparent px-2 py-1.5 text-start font-[inherit] text-ui-foreground',
			'hover:bg-ui-hover disabled:cursor-not-allowed disabled:opacity-(--ui-opacity-disabled) disabled:hover:bg-transparent aria-current:bg-ui-accent-soft',
			'transition-[background-color] duration-(--ui-duration-fast) ease-[ease]',
			still,
			focusRingInset,
		],
		/** The mark of the account in use, at the end of its option. */
		check: 'flex-none text-ui-accent-text',
		/** The note of a list that loads, fails or is empty. */
		status: 'm-0 flex items-center justify-center gap-2 px-3 py-6 text-center text-sm leading-normal text-ui-muted',
		/** The last action, set apart from the list by a line. */
		action: [
			'-mx-1 mt-1 -mb-1 flex flex-none cursor-pointer items-center gap-2 rounded-none border-0 border-t-(length:--ui-border-width) border-solid border-t-ui-border bg-transparent px-3 py-2.5 text-start font-[inherit] text-sm/snug font-medium text-ui-foreground',
			'hover:bg-ui-hover',
			'transition-[background-color] duration-(--ui-duration-fast) ease-[ease]',
			still,
			focusRing,
		],
	},
})
