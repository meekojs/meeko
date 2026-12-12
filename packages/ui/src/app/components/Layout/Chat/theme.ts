// The look of <UILayoutChat>: the shell of a conversation screen, as tall as the window (or as its parent), a row of
// an optional sidebar, an optional list of conversations and a column with the top bar, the zone of the messages, which
// takes what is left, and the box to write in at the bottom. Nothing in the shell scrolls: the scroll box of the messages is
// the one of <UIMessageScroller> and the one of the list, that of <UIConversations>.
//
// With a list, below `lg` only one of the two panes is shown (`otherPane`), so each one fills the row; from `lg` the list has the
// width of `--ui-layout-chat-list-width` and the conversation the rest.
//
// The reading width is not a wrapper (the scroll bar of the messages stays at the edge of the column) but a side
// margin, `--ui-layout-chat-margin`: the gutter, or half of what the column has beyond the reading width if that is more.
// The percentage is not resolved where the variable is set: each place that uses it (the padding of the composer and
// the one of the list of the messages) resolves it against its own containing block, which is as wide as the column.
import type { ThemeVariants } from '../../../utils/theme'

import { windowShell } from '../../../theme/base/page-scroll'
import { menuOnly, shellBar } from '../../../theme/base/shell-bar'
import { skipLink } from '../../../theme/base/skip-link'
import { defineTheme } from '../../../utils/theme'
import { containerGutters, containerSizes, slotScale } from '../../Container/theme'

/** A bar with only the button that goes back to the list exists only where one pane is shown. */
export const backOnly = 'lg:hidden'

/**
 * The pane that is not shown below `lg`. The skip link takes it too while the list is what is shown: it leads to the
 * conversation, which is not there. It is a state of the screen (the `detail` model), not a choice of the recipe.
 */
export const otherPane = 'max-lg:hidden'

/**
 * The look of <UILayoutChat>. The root is a row (a column below the `sidebar` breakpoint, so the strip of a
 * <UISidebar> with `bar` stays on top) that is as tall as the window, or as its parent with `embedded`; the
 * `list` of conversations, under its bar (`listHeader`), and the column of the conversation are side by side from `lg`; below
 * it only one is shown. The column holds the top bar, the zone of the messages (`main`) and the `composer`. `width` and `gutter` are those of <UIContainer>
 * and set the side margin of the messages and of the composer.
 */
export const layoutChatTheme = defineTheme({
	slots: {
		base: 'flex w-full font-sans text-ui-foreground max-sidebar:flex-col',
		skip: skipLink,
		list: 'flex min-h-0 min-w-0 flex-col bg-ui-surface focus:outline-none max-lg:flex-1 lg:w-(--ui-layout-chat-list-width) lg:flex-none lg:border-e-(length:--ui-border-width) lg:border-e-ui-border',
		// Its title starts where the pictures of <UIConversations> do.
		listHeader: [shellBar, 'px-4'],
		// It sets the side margin, for the composer and, through `main`, for the list of the messages.
		column: [
			'flex min-h-0 min-w-0 flex-1 flex-col focus:outline-none',
			'[--ui-layout-chat-margin:max(var(--ui-container-padding),calc((100%_-_var(--ui-container-size))/2))]',
		],
		// It does not scroll, so it needs no `sticky`.
		header: shellBar,
		// The button that opens the drawer of the sidebar: only where the sidebar is not in the row.
		menu: menuOnly,
		// The button that goes back to the list. Its arrow points to the start in both directions of the text.
		back: [backOnly, 'rtl:[&>svg]:[scale:-1_1]'],
		// The zone takes the height that is left and does not scroll: the scroll box inside does. The list of that box
		// takes the margin of the column as its side padding. It takes the focus from the skip link only to move the
		// reading position: a ring around it says nothing.
		main: 'flex min-h-0 min-w-0 flex-1 flex-col [--ui-message-scroller-padding-inline:var(--ui-layout-chat-margin)]',
		// Anchored at the bottom, with the side margin of the column and room for the home indicator of a phone.
		composer: 'shrink-0 px-(--ui-layout-chat-margin) pt-2 pb-[max(var(--ui-space-4),env(safe-area-inset-bottom))]',
	},
	variants: {
		embedded: {
			false: { base: windowShell },
			true: { base: 'relative h-full min-h-0' },
		},
		width: slotScale('column', containerSizes),
		gutter: slotScale('column', containerGutters),
	},
	defaultVariants: {
		embedded: false,
		width: 'md',
		gutter: 'md',
	},
})

/** Variantes de la receta `layoutChatTheme`, derivadas de ella. */
export type LayoutChatThemeProps = ThemeVariants<typeof layoutChatTheme>
