// The look of <UIDrawer>: a native modal <dialog> against one edge of the screen. Closed, the UA hides it;
// it enters by sliding from its edge with @starting-style, and leaves with the View Transition of <UIModal>
// (view-transitions.css). Each property is set by one part only: dragging it toward its edge to dismiss it
// (utils/swipe.ts) writes `translate` and `--ui-swipe`, which the backdrop follows, and nothing else.
import type { ThemeVariants } from '../../utils/theme'

import { focusRing } from '../../theme/base/focus'
import { defineTheme } from '../../utils/theme'
import { modalScrollLock } from '../Modal/theme'

/**
 * Where it slides from: off its edge while closed and as it opens, in its place once open. The edge is
 * `--drawer-shift`, which each side sets for both directions of the text.
 */
const slide = [
	'[translate:var(--drawer-shift)_0] open:[translate:0_0] open:starting:[translate:var(--drawer-shift)_0]',
	'transition-[translate] duration-(--ui-duration-slow) ease-out',
	'backdrop:bg-transparent open:backdrop:bg-overlay open:starting:backdrop:bg-transparent',
	'backdrop:transition-[background-color,opacity] backdrop:duration-(--ui-duration-slow) backdrop:ease-out',
	// The finger drags it toward its edge (not where it cannot: `closedby="none"`), and the backdrop clears as it goes.
	'[&:not([closedby=none])]:[touch-action:pan-y_pinch-zoom] backdrop:[opacity:calc(1-var(--ui-swipe,0))]',
	'motion-reduce:transition-none motion-reduce:duration-0 motion-reduce:backdrop:transition-none motion-reduce:backdrop:duration-0',
]

/**
 * While it is open the page does not scroll (`modalScrollLock`, shared with <UIModal>). Where the gutter stays, as
 * before the hydration, only the background of the root reaches it: the root takes the color of what touches it, and
 * the body covers the screen so that the overlay does not darken the root twice.
 */
const root = [
	...modalScrollLock,
	'[:root:has(&:modal)]:transition-[background-color] [:root:has(&:modal)]:duration-(--ui-duration-slow) [:root:has(&:modal)]:ease-linear motion-reduce:[:root:has(&:modal)]:transition-none motion-reduce:[:root:has(&:modal)]:duration-0',
	'[:root:has(&:modal)_body]:[min-block-size:100dvh]',
]

/** The name of the panel during the exit of <UIModal>, by the edge it leaves through. */
const leaves = {
	left: '[html:active-view-transition-type(ui-modal-close)_&[data-meeko-ui-modal-state=closing]]:[view-transition-name:ui-drawer-left]',
	right: '[html:active-view-transition-type(ui-modal-close)_&[data-meeko-ui-modal-state=closing]]:[view-transition-name:ui-drawer-right]',
	rtlLeft: '[html:active-view-transition-type(ui-modal-close)_&[data-meeko-ui-modal-state=closing]:dir(rtl)]:[view-transition-name:ui-drawer-left]',
	rtlRight: '[html:active-view-transition-type(ui-modal-close)_&[data-meeko-ui-modal-state=closing]:dir(rtl)]:[view-transition-name:ui-drawer-right]',
}

/**
 * Receta de `UIDrawer`: `side` (`start` o `end`), con los slots `base` (el `<dialog>`), `trigger`, `panel`,
 * `heading`, `title`, `close`, `body` y `footer`. Sin ella se abre desde el inicio de la línea.
 *
 * @example
 * ```ts
 * import { drawerTheme } from '@meekojs/ui/theme'
 *
 * const { base, body } = drawerTheme({ side: 'end' })
 * ```
 */
export const drawerTheme = defineTheme({
	slots: {
		base: [
			'fixed inset-y-0 m-0 h-dvh max-h-none w-[min(var(--ui-drawer-width),calc(100vw-var(--ui-space-12)))] max-w-none p-0',
			'ui-surface-raised [border-block:0] bg-ui-surface font-sans text-md text-ui-foreground [box-shadow:var(--ui-shadow-lg)]',
			// What takes the focus on a touch screen when the content starts with a field (utils/modal-dialog): a container, with no ring.
			'focus-visible:outline-none',
			...slide,
			...root,
		],
		// The button that opens it is a neutral outline button of ../Button/theme.ts: `ui.trigger` adds to it.
		trigger: '',
		// A grid, so that the close button, last in the DOM (the native focus starts on the content), sits in the row of the heading.
		// Its edges are the edges of the screen: the safe area of the device (notch, home indicator) is left free around it.
		panel: 'grid h-full grid-rows-[auto_minmax(0,1fr)_auto] pt-[env(safe-area-inset-top)] pb-[env(safe-area-inset-bottom)]',
		heading: 'col-start-1 row-start-1 flex items-center justify-between gap-3 border-b-(length:--ui-border-width) border-b-ui-border py-3 ps-4 pe-[calc(var(--ui-control-height-md)+var(--ui-space-6))]',
		title: 'm-0 text-lg leading-snug font-semibold tracking-tight',
		close: [
			'col-start-1 row-start-1 inline-flex size-(--ui-control-height-md) cursor-pointer items-center justify-center self-center justify-self-end',
			'me-4 rounded-md [border:0] bg-transparent text-ui-muted hover:bg-ui-hover hover:text-ui-foreground',
			focusRing,
		],
		// A box that scrolls ends the touch-action of its ancestors for what is inside it: the body says it again, for the drag that dismisses the drawer.
		body: 'relative col-start-1 row-start-2 min-h-0 overflow-y-auto overscroll-contain p-4 [dialog:not([closedby=none])_&]:[touch-action:pan-y_pinch-zoom]',
		footer: 'col-start-1 row-start-3 flex flex-wrap gap-2 border-t-(length:--ui-border-width) border-t-ui-border px-4 py-3',
	},
	variants: {
		side: {
			start: {
				base: [
					'start-0 end-auto [border-inline-start:0] [border-inline-end:var(--ui-border-width)_solid_var(--ui-border)]',
					'[--drawer-shift:-100%] rtl:[--drawer-shift:100%]',
					'[:root:not([data-meeko-ui-scrollbar-gutter]):has(&:modal)]:bg-overlay-solid',
					leaves.left,
					leaves.rtlRight,
				],
				// The inset of the edge it is against: the left one, or the right one in RTL.
				panel: 'ps-[env(safe-area-inset-left)] rtl:ps-0 rtl:pe-[env(safe-area-inset-right)]',
			},
			end: {
				base: [
					'start-auto end-0 [border-inline-end:0] [border-inline-start:var(--ui-border-width)_solid_var(--ui-border)]',
					'[--drawer-shift:100%] rtl:[--drawer-shift:-100%]',
					// Where the gutter stays, the panel touches it: the root takes its color. The root is not inside the panel, so it
					// reads the token of the raised surface, not the context (a `surface` of its own leaves the gutter raised).
					'[:root:not([data-meeko-ui-scrollbar-gutter]):has(&:modal)]:bg-(--ui-color-surface-raised)',
					leaves.right,
					leaves.rtlLeft,
				],
				panel: 'pe-[env(safe-area-inset-right)] rtl:pe-0 rtl:ps-[env(safe-area-inset-left)]',
			},
		},
	},
	defaultVariants: {
		side: 'start',
	},
})

/** Variantes de la receta de `UIDrawer`, derivadas de `drawerTheme`. */
export type DrawerThemeProps = ThemeVariants<typeof drawerTheme>
