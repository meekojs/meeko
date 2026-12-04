// The look of <UIMessage>: the layout of a message of a conversation, an avatar beside a column with the header (author
// and time), the content (the bubbles) and the footer (the status and the actions). `align` puts it on the side of its
// author and the actions wait, invisible but reachable, until the pointer or the focus is in the message. It paints no
// surface: the bubbles do.
import type { ThemeVariants } from '../../utils/theme'

import { defineTheme } from '../../utils/theme'

/** The delivery that failed takes the tone of danger, which follows the surface. Not a variant: the component adds it. */
export const messageFailed = 'tone-danger text-tone-11'

/**
 * Receta de `UIMessage`: `align` (`start` o `end`) y `continued`, con los slots `base`, `avatar`, `body`, `header`,
 * `author`, `time`, `content`, `footer`, `status` y `actions`. Sin ellas es un mensaje al inicio con su avatar y su
 * cabecera. `end` lo pone al final, con el avatar a la derecha; `continued` quita el avatar (dejando su hueco) y oculta
 * la cabecera a la vista, no a los lectores, para un mensaje que sigue a otro del mismo autor.
 *
 * @example
 * ```ts
 * import { messageTheme } from '@meekojs/ui/theme'
 *
 * const { base, body } = messageTheme({ align: 'end' })
 * ```
 */
export const messageTheme = defineTheme({
	slots: {
		base: 'meeko-ui-component group/message flex w-full min-w-0 gap-2.5 font-sans text-md text-ui-foreground',
		/** The box of the avatar: it keeps its width when the message is a continuation, so the bubbles stay aligned. */
		avatar: 'flex size-(--ui-avatar-size-md) flex-none items-center justify-center self-start',
		body: 'flex min-w-0 flex-1 flex-col gap-1',
		header: 'flex min-w-0 items-baseline gap-2 text-sm leading-snug',
		author: 'min-w-0 font-medium wrap-anywhere text-ui-foreground',
		time: 'flex-none text-xs leading-snug text-ui-muted tabular-nums',
		content: 'flex min-w-0 flex-col gap-1',
		footer: 'flex min-h-6 min-w-0 items-center gap-2 text-xs leading-snug text-ui-muted',
		/** The state of the delivery, text of the size of the footer. */
		status: 'inline-flex items-center gap-1',
		/** The buttons of the footer: invisible until the pointer or the focus is in the message, always visible on a touch screen. */
		actions: [
			'inline-flex items-center gap-0.5 opacity-0 transition-[opacity] duration-(--ui-duration-fast) ease-[ease]',
			'group-focus-within/message:opacity-100 group-hover/message:opacity-100 pointer-coarse:opacity-100 motion-reduce:transition-none',
		],
	},
	variants: {
		/** The side of the author: the avatar and the column go to the end. */
		align: {
			start: { content: 'items-start', header: 'justify-start', footer: 'justify-start' },
			end: { base: 'flex-row-reverse', content: 'items-end', header: 'justify-end', footer: 'justify-end' },
		},
		continued: {
			true: { header: 'sr-only' },
			false: {},
		},
	},
	defaultVariants: { align: 'start', continued: false },
})

/** Variantes de la receta de `UIMessage`, derivadas de `messageTheme`. */
export type MessageThemeProps = ThemeVariants<typeof messageTheme>

/** Lado del autor de un mensaje: `start` (otra persona) o `end` (el propio mensaje). */
export type UIMessageAlign = NonNullable<MessageThemeProps['align']>

/** Formato de la hora de un mensaje: `time`, `date`, `datetime` o `relative`. */
export type UIMessageTimeFormat = 'time' | 'date' | 'datetime' | 'relative'

/** Estado de entrega de un mensaje propio: `sending`, `sent`, `delivered`, `read` o `failed`. */
export type UIMessageStatus = 'sending' | 'sent' | 'delivered' | 'read' | 'failed'
