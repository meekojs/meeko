// The look of <UIMessageScroller>: the scroll box of a conversation. The box is the thin native scrollbar of
// <UIScrollArea> (`scrollAreaTheme` gives it its overflow, its scrollbar and its focus ring). With `position="end"`
// (the default) it is a `column-reverse` flex box with a single child, the list: the browser makes the end of such a box
// the origin of its scroll, so the page paints already scrolled to the last message, with no script, a short
// conversation sits at the bottom, and what is added at the top of the list does not move what the reader sees. The
// reading order stays the one of the document, because the list is the only child and keeps `column`.
import type { ThemeVariants } from '../../utils/theme'

import { defineTheme } from '../../utils/theme'

/**
 * Receta de `UIMessageScroller`, con los slots `base` (la raíz, que contiene también el botón y el indicador de carga),
 * `scroller` (la caja con el desplazamiento, `role="log"`), `list` (la columna de mensajes, que separa
 * `--ui-message-scroller-gap` y rellena `--ui-message-scroller-padding`, y a los lados `--ui-message-scroller-padding-inline` si se declara), `sentinel` (la marca que ve llegar arriba
 * al lector), `controls` (la franja del botón «Ir al final»), `button`, `count` (el contador de mensajes nuevos),
 * `loading` (la franja del indicador de carga del historial), `empty` (el snippet `empty`, centrado sobre la caja sin mensajes) e `indicator` (su píldora). La variante `position` es `end` (por defecto, empieza abajo) o
 * `start` (empieza arriba), y `maxHeight`, como en `UIScrollArea`, `sm`, `md`, `lg`, `xl` o `none`. Un mensaje que
 * se resalta lleva `data-highlighted`, pintado con `--ui-selected`.
 *
 * @example
 * ```ts
 * import { messageScrollerTheme } from '@meekojs/ui/theme'
 *
 * const { scroller, list } = messageScrollerTheme({ position: 'start' })
 * ```
 */
export const messageScrollerTheme = defineTheme({
	slots: {
		base: 'relative flex min-h-0 min-w-0 flex-col font-sans text-ui-foreground',
		/** The box that scrolls, `role="log"`; its overflow, its scrollbar and its focus ring are the ones of `scrollAreaTheme`. */
		scroller: 'flex min-h-0 w-full flex-1',
		list: [
			'relative flex w-full min-w-0 shrink-0 flex-col gap-(--ui-message-scroller-gap) py-(--ui-message-scroller-padding)',
			// The side padding can be set apart, as <UILayoutChat> does to line the messages up with its composer.
			'px-[var(--ui-message-scroller-padding-inline,var(--ui-message-scroller-padding))]',
			'[&>*]:min-w-0',
			'[&>[data-highlighted]]:rounded-md [&>[data-highlighted]]:bg-ui-selected',
			'[&>*]:transition-colors [&>*]:duration-(--ui-duration-slow) [&>*]:ease-[ease] motion-reduce:[&>*]:transition-none',
		],
		/** A line at the top of the list: where it is seen, the reader has reached the oldest message that is loaded. */
		sentinel: 'pointer-events-none absolute inset-x-0 top-0 h-px',
		controls: 'pointer-events-none absolute inset-x-0 bottom-3 flex justify-center',
		/** The anchor of the «go to the end» button and of its counter. */
		button: 'pointer-events-auto relative',
		count: 'pointer-events-none absolute -top-2 -end-2',
		loading: 'pointer-events-none absolute inset-x-0 top-2 flex justify-center',
		/** What the `empty` snippet shows when there are no messages: over the empty box, outside the log, so it is not announced as a message. */
		empty: 'pointer-events-none absolute inset-0 flex items-center justify-center p-(--ui-message-scroller-padding) text-center [&>*]:pointer-events-auto',
		/** The pill that holds the spinner of `loading`. */
		indicator: 'rounded-full border-(length:--ui-border-width) border-solid border-ui-border bg-ui-surface p-1.5 text-ui-accent-text shadow-sm',
	},
	variants: {
		position: {
			end: { scroller: 'flex-col-reverse' },
			start: { scroller: 'flex-col' },
		},
		maxHeight: {
			none: { base: 'h-full' },
			sm: { base: 'max-h-(--ui-scroll-area-max-height-sm)' },
			md: { base: 'max-h-(--ui-scroll-area-max-height-md)' },
			lg: { base: 'max-h-(--ui-scroll-area-max-height-lg)' },
			xl: { base: 'max-h-(--ui-scroll-area-max-height-xl)' },
		},
	},
	defaultVariants: { position: 'end', maxHeight: 'none' },
})

/** Variantes de la receta de `UIMessageScroller`, derivadas de `messageScrollerTheme`. */
export type MessageScrollerThemeProps = ThemeVariants<typeof messageScrollerTheme>

/** Dónde empieza un `UIMessageScroller`: `end` (el último mensaje, por defecto) o `start` (el primero). */
export type UIMessageScrollerPosition = NonNullable<MessageScrollerThemeProps['position']>
