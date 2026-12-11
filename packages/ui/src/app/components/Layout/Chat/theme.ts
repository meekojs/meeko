// The look of <UILayoutChat>: the shell of a conversation screen, as tall as the window (or as its parent), a row of
// an optional sidebar and a column with the top bar, the zone of the messages, which takes what is left, and the box
// to write in at the bottom. Nothing in the shell scrolls: the scroll box of the messages is the one of <UIMessageScroller>.
//
// The reading width is not a wrapper (the scroll bar of the messages stays at the edge of the column) but a side
// margin, `--ui-layout-chat-margin`: the gutter, or half of what the column has beyond the reading width if that is more.
// The percentage is not resolved where the variable is set: each place that uses it (the padding of the composer and
// the one of the list of the messages) resolves it against its own containing block, which is as wide as the column.
import type { ThemeVariants } from '../../../utils/theme'

import { menuOnly, shellBar } from '../../../theme/base/shell-bar'
import { skipLink } from '../../../theme/base/skip-link'
import { defineTheme } from '../../../utils/theme'

/**
 * The look of <UILayoutChat>. The root is a row (a column below the `sidebar` breakpoint, so the strip of a
 * <UISidebar> with `bar` stays on top) that is as tall as the window, or as its parent with `embedded`; its column holds
 * the top bar, the zone of the messages (`main`) and the `composer`. `width` and `gutter` are those of <UIContainer>
 * and set the side margin of the messages and of the composer.
 */
export const layoutChatTheme = defineTheme({
	slots: {
		base: 'flex w-full font-sans text-ui-foreground max-sidebar:flex-col',
		skip: skipLink,
		// It sets the side margin, for the composer and, through `main`, for the list of the messages.
		column: [
			'flex min-h-0 min-w-0 flex-1 flex-col',
			'[--ui-layout-chat-margin:max(var(--ui-layout-chat-gutter),calc((100%_-_var(--ui-layout-chat-width))/2))]',
		],
		// It does not scroll, so it needs no `sticky`.
		header: shellBar,
		// The button that opens the drawer of the sidebar: only where the sidebar is not in the row.
		menu: menuOnly,
		// The zone takes the height that is left and does not scroll: the scroll box inside does. The list of that box
		// takes the margin of the column as its side padding. It takes the focus from the skip link only to move the
		// reading position: a ring around it says nothing.
		main: 'flex min-h-0 min-w-0 flex-1 flex-col focus:outline-none [--ui-message-scroller-padding-inline:var(--ui-layout-chat-margin)]',
		// Anchored at the bottom, with the side margin of the column and room for the home indicator of a phone.
		composer: 'shrink-0 px-(--ui-layout-chat-margin) pt-2 pb-[max(var(--ui-space-4),env(safe-area-inset-bottom))]',
	},
	variants: {
		embedded: {
			false: { base: 'h-dvh overflow-hidden' },
			true: { base: 'h-full min-h-0' },
		},
		// The reading width, as in `containerTheme`: the app can replace it with --ui-container-max-width.
		width: {
			xs: { column: '[--ui-layout-chat-width:var(--ui-container-max-width,var(--ui-container-xs))]' },
			sm: { column: '[--ui-layout-chat-width:var(--ui-container-max-width,var(--ui-container-sm))]' },
			md: { column: '[--ui-layout-chat-width:var(--ui-container-max-width,var(--ui-container-md))]' },
			lg: { column: '[--ui-layout-chat-width:var(--ui-container-max-width,var(--ui-container-lg))]' },
			'6xl': { column: '[--ui-layout-chat-width:var(--ui-container-max-width,var(--ui-container-6xl))]' },
			xl: { column: '[--ui-layout-chat-width:var(--ui-container-max-width,var(--ui-container-xl))]' },
			'2xl': { column: '[--ui-layout-chat-width:var(--ui-container-max-width,var(--ui-container-2xl))]' },
			'3xl': { column: '[--ui-layout-chat-width:var(--ui-container-max-width,var(--ui-container-3xl))]' },
			'4k': { column: '[--ui-layout-chat-width:var(--ui-container-max-width,var(--ui-container-4k))]' },
			// As wide as the column: there is no margin beyond the gutter.
			full: { column: '[--ui-layout-chat-width:var(--ui-container-max-width,100%)]' },
		},
		gutter: {
			// A length, not a bare `0`: the margin compares it with another length in a `max()`.
			none: { column: '[--ui-layout-chat-gutter:var(--ui-container-gutter,calc(var(--ui-space-1)*0))]' },
			sm: { column: '[--ui-layout-chat-gutter:var(--ui-container-gutter,var(--ui-container-gutter-sm))]' },
			md: { column: '[--ui-layout-chat-gutter:var(--ui-container-gutter,var(--ui-container-gutter-md))]' },
			lg: { column: '[--ui-layout-chat-gutter:var(--ui-container-gutter,var(--ui-container-gutter-lg))]' },
		},
	},
	defaultVariants: {
		embedded: false,
		width: 'md',
		gutter: 'md',
	},
})

/** Variantes de la receta `layoutChatTheme`, derivadas de ella. */
export type LayoutChatThemeProps = ThemeVariants<typeof layoutChatTheme>
