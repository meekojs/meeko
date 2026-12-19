// The look of <UIToast> and of the host of the toasts in <UIApp>: the box, the actions and the close button of
// <UIAlert> (../../theme/base/message.ts), raised and in the corner. A toast with a background is a surface, as an
// alert (painted on its root, declared on its content and its close button); the neutral one is the raised surface. It is painted in <UIApp>, so its context is the one of the app and
// not the one of the place where `useToast().add()` was called. What stays in view-transitions.css: the pseudo-elements of the View
// Transition that closes a toast, which belong to the document, and the keyframes. Dragging it sideways to dismiss it
// (utils/swipe.ts) moves it with `translate` and `--ui-swipe`, and the toast fades with the second.
import type { ThemeVariants } from '../../utils/theme'

import { messageActions, messageBox, messageCompounds, messageDismiss, messageSelection } from '../../theme/base/message'
import { defineTheme } from '../../utils/theme'
import { messageSurfaces } from '../Alert/theme'

/**
 * The corner of the screen where the toasts are: the space token from the edges, or the safe area of the device where it takes more
 * (the notch, the rounded corners and the home indicator of a page with `viewport-fit=cover`). The inset on the right
 * is the one of the left in RTL, where the end of the line is the left.
 */
const toastCorner = 'end-[max(var(--ui-space-4),env(safe-area-inset-right))] bottom-[max(var(--ui-space-4),env(safe-area-inset-bottom))] rtl:end-[max(var(--ui-space-4),env(safe-area-inset-left))]'

/**
 * Receta de `UIToast`: los `variant` y `color` de `UIAlert`, con los slots `base`, `content`, `message` (la caja que se anuncia, con el
 * título y la descripción dentro), `title`, `description`, `actions` y `dismiss`. Sin ellas es `soft` y `neutral`: la superficie elevada, con su sombra. Con fondo es una superficie, como `UIAlert`.
 *
 * @example
 * ```ts
 * import { toastTheme } from '@meekojs/ui/theme'
 *
 * const { base, message } = toastTheme({ color: 'success' })
 * ```
 */
export const toastTheme = defineTheme({
	slots: {
		base: [
			...messageBox,
			'inset-auto m-0 [box-shadow:var(--ui-shadow-md)]',
			toastCorner,
			'transition-[opacity,translate] duration-(--ui-duration-slow) ease-out',
			'motion-reduce:transition-none motion-reduce:duration-0',
			// The finger drags it sideways: the browser keeps the vertical scroll and the zoom. It fades as it goes.
			'[touch-action:pan-y_pinch-zoom] [opacity:calc(1-var(--ui-swipe,0))]',
			// A manual popover: closed, it is not painted, whatever `display` the box has.
			'[&[popover]:not(:popover-open)]:hidden',
			// Its exit is a View Transition with a name only during its own type (view-transitions.css).
			'[html:active-view-transition-type(ui-toast-close)_&[data-meeko-ui-toast-state=closing]]:[view-transition-name:ui-toast]',
			// Dismissed by dragging it, it goes on toward the end of the line: the right, or the left in RTL.
			'[html:active-view-transition-type(ui-toast-swipe)_&[data-meeko-ui-toast-state=closing]]:[view-transition-name:ui-toast-right]',
			'[html:active-view-transition-type(ui-toast-swipe)_&[data-meeko-ui-toast-state=closing]:dir(rtl)]:[view-transition-name:ui-toast-left]',
		],
		content: 'min-w-0 flex-1',
		message: 'min-w-0',
		// Bold only when a description follows it: a toast with just its message looks as it always did.
		title: 'm-0 text-inherit [&:has(+p)]:font-semibold',
		description: 'm-0 text-inherit',
		actions: messageActions,
		dismiss: messageDismiss,
	},
	variants: messageSelection.variants,
	compoundVariants: [...messageSurfaces(['content', 'dismiss']), ...messageCompounds('ui-surface-raised border-ui-border bg-ui-surface text-ui-foreground')],
	defaultVariants: { variant: 'soft', color: 'neutral' },
})

/** Variantes de la receta de `UIToast`, derivadas de `toastTheme`. */
export type ToastThemeProps = ThemeVariants<typeof toastTheme>

/**
 * Where a toast is: in the host of <UIApp>, which places it, or alone, as a popover in the corner. Not a
 * variant, so that it is no prop of the public type: only the host decides it.
 */
export const toastPlacement = {
	// It enters from a little lower, and transparent: in the host as soon as it is added, alone as it opens.
	hosted: 'static w-full starting:[translate:0_var(--ui-space-2)] starting:opacity-(--ui-opacity-hidden)',
	alone: 'fixed w-[min(var(--ui-toast-width),calc(100%-var(--ui-space-8)))] open:starting:[translate:0_var(--ui-space-2)] open:starting:opacity-(--ui-opacity-hidden)',
}

/** The host of the toasts in <UIApp>: a manual popover in the corner that stacks them and scrolls. */
export const toastHost = [
	'fixed inset-auto m-0 grid gap-2 p-0',
	toastCorner,
	'w-[min(var(--ui-toast-width),calc(100%-var(--ui-space-8)))] max-h-[calc(100%-var(--ui-space-8)-env(safe-area-inset-top)-env(safe-area-inset-bottom))] overflow-auto',
	'[border:0] bg-transparent',
	'[&:not(:popover-open)]:hidden',
	// A toast being dragged (utils/swipe.ts) leaves over the edge of the host, which would cut it off: it does not scroll then.
	'[&:has([data-meeko-ui-toast-swiping])]:overflow-visible',
].join(' ')
