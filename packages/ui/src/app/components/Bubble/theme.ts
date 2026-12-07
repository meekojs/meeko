// The look of <UIBubble>: the visible surface of a message of a conversation. `variant` paints it (the own message is a
// solid of the primary tone, the others a quiet fill or a line) and `align` squares the corner of the side of its author.
// A painted bubble is a surface (styles/surfaces.css): its root only paints itself with its tone (`ui-paint-*`) and the
// elements inside it, its content and its button, declare the context again (`ui-context-*`), so that the text, the links
// and the code of a `primary` bubble keep their contrast. The reactions sit over its lower border, outside the paint.
import type { ThemeVariants } from '../../utils/theme'

import { focusRing } from '../../theme/base/focus'
import { paintedSurface } from '../../theme/base/surface'
import { defineTheme } from '../../utils/theme'

/** The content folded to `--ui-bubble-lines` lines, with the ellipsis. Not a variant: the component adds it when the content overflows. */
export const bubbleClamped = 'line-clamp-(--ui-bubble-lines)'

/** With reactions, the bubble leaves room for the half of them that hangs under it. Not a variant: the component adds it. */
export const bubbleReacted = 'mb-3'

/** A painted bubble: its tone and its paint on the root, and the context of the same family in its content and its button. */
const painted = (family: 'solid' | 'soft', tone: string, extra = '') => {
	const classes = paintedSurface(family, ['content', 'toggle'])
	return { ...classes, base: `${tone} ${classes.base} ${extra}`.trim() }
}

/**
 * Receta de `UIBubble`: `variant` (`default`, `primary`, `soft`, `outline`, `ghost` o `danger`), `align` (`start` o
 * `end`), con los slots `base`, `content`, `toggle` y `reactions`. Sin ellas es una burbuja
 * `default` alineada al inicio: un relleno neutro con su borde. `primary` es el sólido del color principal, para los
 * mensajes propios; `soft` y `danger` son rellenos suaves de su tono; `outline` sólo lleva el borde y `ghost` ni
 * relleno ni borde.
 *
 * @example
 * ```ts
 * import { bubbleTheme } from '@meekojs/ui/theme'
 *
 * const { base, content } = bubbleTheme({ variant: 'primary', align: 'end' })
 * ```
 */
export const bubbleTheme = defineTheme({
	slots: {
		base: [
			'meeko-ui-component relative box-border w-fit max-w-[min(100%,var(--ui-bubble-max-width))] min-w-0',
			'rounded-2xl border-(length:--ui-border-width) border-solid border-transparent px-3.5 py-2',
			'font-sans text-md leading-normal wrap-anywhere',
		],
		/** The message. A <UIProse> inside it loses the margins of its first and last block. */
		content: 'min-w-0 [&>.meeko-ui-prose>:first-child]:mt-0 [&>.meeko-ui-prose>:last-child]:mb-0',
		/** «Ver más»: a button that looks like a link, in the color of the text of the bubble. */
		toggle: ['mt-1 block cursor-pointer border-0 bg-transparent p-0 font-sans text-sm leading-snug font-medium text-inherit underline underline-offset-2 hover:no-underline', focusRing],
		/** The chips over the lower border, half in and half out of the bubble. */
		reactions: 'absolute top-full z-10 flex -translate-y-1/2 flex-wrap gap-1',
	},
	variants: {
		// The text of a bubble without paint is the one of the context. A painted one takes it from its `ui-paint-*`: with
		// `text-ui-foreground` on the root, a utility, the text would keep the color of the surface around the bubble.
		variant: {
			default: { base: 'border-ui-border bg-ui-panel text-ui-foreground' },
			primary: painted('solid', 'tone-primary'),
			soft: painted('soft', 'tone-neutral'),
			outline: { base: 'border-ui-border-strong bg-transparent text-ui-foreground' },
			ghost: { base: 'bg-transparent px-0 text-ui-foreground' },
			danger: painted('soft', 'tone-danger', 'border-tone-7'),
		},
		/** The side of the author: its lower corner is the tail of the bubble, squared. */
		align: {
			start: { base: 'rounded-es-sm', reactions: 'start-3' },
			end: { base: 'rounded-ee-sm', reactions: 'end-3' },
		},
	},
	defaultVariants: { variant: 'default', align: 'start' },
})

/** Variantes de la receta de `UIBubble`, derivadas de `bubbleTheme`. */
export type BubbleThemeProps = ThemeVariants<typeof bubbleTheme>

/** Tratamiento visual de una burbuja: `default`, `primary`, `soft`, `outline`, `ghost` o `danger`. */
export type UIBubbleVariant = NonNullable<BubbleThemeProps['variant']>

/** Lado del autor de una burbuja: `start` (otra persona) o `end` (el propio mensaje). */
export type UIBubbleAlign = NonNullable<BubbleThemeProps['align']>
