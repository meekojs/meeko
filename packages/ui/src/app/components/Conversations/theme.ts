// The look of <UIConversations>: a search field that stays and a list that scrolls, whose rows are as dense as a chat needs:
// two lines, the name with the time and the last message with its marks.
import { focusRingInset } from '../../theme/base/focus'
import { defineTheme } from '../../utils/theme'

/**
 * Receta de `UIConversations`, con los slots `base`, `search`, `list`, `item`, `row`, `picture`,
 * `online`, `text`, `line`, `name`, `time`, `preview`, `marks`, `mark` y `empty`.
 *
 * @example
 * ```ts
 * import { conversationsTheme } from '@meekojs/ui/theme'
 *
 * const { row, time } = conversationsTheme()
 * ```
 */
export const conversationsTheme = defineTheme({
	slots: {
		base: 'flex min-h-0 w-full min-w-0 flex-1 flex-col font-sans text-ui-foreground',
		search: 'flex flex-none flex-col gap-2 px-3 pt-3 pb-1',
		list: 'm-0 flex min-h-0 flex-1 list-none flex-col gap-0.5 overflow-y-auto overscroll-contain p-2 [scrollbar-width:thin]',
		// A long list does not paint the rows out of sight; the size is the one of a row.
		item: 'flex flex-none [contain-intrinsic-block-size:auto_4rem] [content-visibility:auto]',
		row: [
			'flex min-w-0 flex-1 cursor-pointer items-center gap-3 rounded-md border-0 bg-transparent px-2 py-2.5 text-start font-[inherit] text-ui-foreground no-underline decoration-current',
			'hover:bg-ui-hover [&[aria-current]]:bg-ui-accent-soft',
			'transition-[background-color] duration-(--ui-duration-fast) ease-[ease] motion-reduce:transition-none motion-reduce:duration-0',
			focusRingInset,
		],
		picture: 'relative flex-none',
		// The dot of who is online, over the edge of the picture.
		online: 'absolute end-0 bottom-0 ring-2 ring-ui-surface',
		text: 'grid min-w-0 flex-1 gap-0.5',
		line: 'flex min-w-0 items-center gap-2',
		name: 'min-w-0 flex-1 truncate text-md leading-snug font-medium',
		time: 'flex-none text-xs leading-snug text-ui-muted',
		preview: 'min-w-0 flex-1 truncate text-sm leading-snug text-ui-muted',
		// The count is taller than the line: without its margins, a row with messages waiting would be taller than the others.
		marks: '-my-1 flex flex-none items-center gap-1.5 text-ui-muted',
		mark: 'flex-none',
		empty: 'm-0 px-4 py-10 text-center text-sm leading-normal text-ui-muted',
	},
})

/** What a conversation with messages waiting adds to its time and to its last message. It is a state of the row, not a choice of the list. */
export const unreadRow = { time: 'font-medium text-ui-accent-text', preview: 'text-ui-foreground' } as const

/** What «typing…» adds in the place of the last message. */
export const typingPreview = 'text-ui-accent-text'
