// The look of <UIModal>: a native modal <dialog> in the middle of the screen. It enters with @starting-style
// and leaves with a View Transition (view-transitions.css keeps its pseudo-elements and keyframes). utils/modal-dialog
// writes the stack: `--ui-modal-depth`, `data-meeko-ui-modal-top`, `-behind` and `-state`. Each property is set
// by one part only.
import type { ThemeVariants } from '../../utils/theme'

import { focusRing } from '../../theme/base/focus'
import { defineTheme } from '../../utils/theme'

/**
 * While a modal dialog is open the page does not scroll, until its exit ends: changing the overflow of the root inside
 * a View Transition crashes WebKit 27.2. With the width of the gutter of the scrollbar measured
 * (utils/scrollbar-gutter), the gutter goes back to the viewport and the root takes that width as padding on
 * its side, so the page does not move and the dialog and its ::backdrop reach the edge of the window. Without
 * it, as before the hydration, the gutter stays, and each recipe gives its background the color of what touches it.
 * Shared by <UIModal>, <UICommandPalette> and <UIDrawer>, which are all a modal <dialog>: a `:modal` dialog makes
 * the rest of the page inert, but the wheel still scrolls the document behind it.
 */
export const modalScrollLock = [
	'[:root:has(&:is([open],[data-meeko-ui-modal-state=closing]))]:overflow-hidden [:root:has(&:is([open],[data-meeko-ui-modal-state=closing]))]:[scrollbar-gutter:stable]',
	'[:root[data-meeko-ui-scrollbar-gutter]:has(&:is([open],[data-meeko-ui-modal-state=closing]))]:[scrollbar-gutter:auto]',
	'[:root[data-meeko-ui-scrollbar-gutter=right]:has(&:is([open],[data-meeko-ui-modal-state=closing]))]:pr-(--ui-scrollbar-gutter) [:root[data-meeko-ui-scrollbar-gutter=left]:has(&:is([open],[data-meeko-ui-modal-state=closing]))]:pl-(--ui-scrollbar-gutter)',
	// `100vw` includes the gutter again while the lock hands it back, so what the app measures in `vw` would grow by its width: this tells how much to take off.
	'[:root[data-meeko-ui-scrollbar-gutter]:has(&:is([open],[data-meeko-ui-modal-state=closing]))]:[--ui-scroll-lock-gutter:var(--ui-scrollbar-gutter)]',
]

/** The room around a dialog is at least the safe area of the device (the notch, the home indicator) on each side. */
export const modalInsets = '[--modal-inset-x:max(env(safe-area-inset-left),env(safe-area-inset-right))] [--modal-inset-y:max(env(safe-area-inset-top),env(safe-area-inset-bottom))]'

/**
 * The dialog without its place or its size, which <UICommandPalette> shares: the raised surface (styles/surfaces.css: what it holds reads its colors), the stack, the
 * entrance, the backdrop and the exit. A dialog behind another one steps back and does not take the pointer;
 * only the top one darkens the page.
 */
export const modalSurface = [
	'box-border max-w-none overflow-hidden p-0 open:flex open:flex-col',
	'ui-surface-raised rounded-xl border-(length:--ui-border-width) border-solid border-ui-border bg-ui-surface [box-shadow:var(--ui-shadow-lg)]',
	'font-sans text-md text-ui-foreground',
	'[translate:0_calc(var(--ui-modal-depth,0)*var(--ui-modal-stack-offset)*-1)] [scale:calc(1-var(--ui-modal-depth,0)*var(--ui-modal-stack-scale))]',
	'data-meeko-ui-modal-behind:pointer-events-none data-[meeko-ui-modal-state=closing]:pointer-events-none',
	// The entrance is CSS: it does not block the page, and WebKit does not paint a modal that opens inside a
	// View Transition. No `display` or `overlay allow-discrete`: they would keep the closing dialog in the new
	// capture of its exit.
	'open:starting:[translate:0_var(--ui-space-4)] open:starting:[scale:calc(1-var(--ui-modal-stack-scale))] open:starting:opacity-(--ui-opacity-hidden)',
	'transition-[opacity,scale,translate] duration-(--ui-duration-slow) ease-out',
	'backdrop:bg-transparent data-meeko-ui-modal-top:backdrop:bg-overlay open:starting:backdrop:opacity-[var(--ui-modal-backdrop-from,var(--ui-opacity-hidden))]',
	'backdrop:transition-[opacity] backdrop:duration-(--ui-duration-slow) backdrop:ease-linear',
	'motion-reduce:transition-none motion-reduce:duration-0 motion-reduce:backdrop:transition-none motion-reduce:backdrop:duration-0',
	// The exit has a name only during its own type: any other transition, such as a navigation with a modal
	// open, neither captures the modal nor plays its animation again.
	'[html:active-view-transition-type(ui-modal-close)_&[data-meeko-ui-modal-state=closing]]:[view-transition-name:ui-modal]',
	...modalScrollLock,
	// Neither a dialog nor its ::backdrop reach a gutter that stays (before the measure of the width): it only
	// takes the background of the root, so the root takes the color of the overlay, and the body covers the screen so
	// that the overlay does not darken the root twice. <UIDrawer> does the same in ../Drawer/theme.ts.
	'[:root:not([data-meeko-ui-scrollbar-gutter]):has(&:modal)]:bg-overlay-solid [:root:has(&:modal)_body]:[min-block-size:100dvh]',
	'[:root:has(&:modal)]:transition-[background-color] [:root:has(&:modal)]:duration-(--ui-duration-slow) [:root:has(&:modal)]:ease-linear motion-reduce:[:root:has(&:modal)]:transition-none motion-reduce:[:root:has(&:modal)]:duration-0',
]

/**
 * While its content loads (`data-meeko-ui-modal-content`, of composables/useModalVeil) only the backdrop and the spinner are in sight: the dialog
 * shrinks to it, so that a click anywhere else is on the backdrop. The toasts, a popover in the top modal, stay. Then the
 * modal comes in with the same movement as an entrance of its own.
 */
const modalVeil = [
	'data-[meeko-ui-modal-content=loading]:w-fit data-[meeko-ui-modal-content=loading]:border-transparent data-[meeko-ui-modal-content=loading]:bg-transparent data-[meeko-ui-modal-content=loading]:[box-shadow:none]',
	'data-[meeko-ui-modal-content=loading]:overflow-visible',
	'[&[data-meeko-ui-modal-content=loading]>:not([data-meeko-ui-modal-spinner],[popover])]:hidden',
	'data-[meeko-ui-modal-content=revealed]:animate-[ui-modal-in_var(--ui-duration-slow)_var(--ui-ease-out)] motion-reduce:data-[meeko-ui-modal-content=revealed]:animate-none',
]

/** The spinner over the backdrop: on a surface of its own, because the page behind may have any color. It waits before it comes in. */
export const modalSpinner = [
	'ui-surface-raised flex rounded-full bg-ui-surface p-3 text-ui-foreground [box-shadow:var(--ui-shadow-lg)]',
	'transition-opacity delay-(--ui-duration-slow) duration-(--ui-duration-base) starting:opacity-[var(--ui-modal-spinner-from,var(--ui-opacity-hidden))]',
].join(' ')

/** The still copy that covers a dialog while it leaves (utils/frozen-dialog). Its names would repeat the ones of the content. */
export const modalFrozen = 'absolute inset-0 z-10 overflow-hidden bg-ui-surface [&_*]:[view-transition-name:none]!'

/**
 * Receta de `UIModal`: `size` (`sm`, `md` o `lg`, de los tokens `--ui-modal-width-*`), con los slots `base` (el
 * `<dialog>`), `heading`, `title`, `description`, `close`, `body` y `footer`. Sin ella es `md`.
 *
 * @example
 * ```ts
 * import { modalTheme } from '@meekojs/ui/theme'
 *
 * const { base, body } = modalTheme({ size: 'lg' })
 * ```
 */
export const modalTheme = defineTheme({
	slots: {
		base: [
			modalInsets,
			'm-auto max-h-[calc(100dvh-var(--ui-space-8)-2*var(--modal-inset-y))]',
			...modalSurface,
			...modalVeil,
			// What takes the focus on a touch screen when the content starts with a field (utils/modal-dialog): a container, with no ring.
			'focus-visible:outline-none',
		],
		heading: 'flex flex-none items-start justify-between gap-4 px-5 pt-5 max-phone:px-4 max-phone:pt-4',
		title: 'm-0 text-xl leading-snug font-semibold tracking-tight',
		description: 'mx-0 mt-1.5 mb-0 leading-normal text-ui-muted',
		close: [
			// Last in the DOM, so that the native focus starts on the content, and put at the corner of the heading.
			'absolute end-3 top-3 inline-flex size-(--ui-control-height-md) cursor-pointer items-center justify-center p-0 max-phone:end-2 max-phone:top-2',
			'rounded-md [border:0] bg-transparent text-ui-muted hover:bg-ui-active hover:text-ui-foreground',
			focusRing,
		],
		body: 'relative min-h-0 overflow-auto overscroll-contain p-5 max-phone:p-4',
		footer: [
			'flex flex-none flex-wrap justify-end gap-2 px-5 py-3 max-phone:px-4 max-phone:py-4',
			'border-t-(length:--ui-border-width) [border-top-style:solid] border-t-ui-border',
		],
	},
	variants: {
		size: {
			sm: { base: 'w-[min(var(--ui-modal-width-sm),calc(100vw-var(--ui-space-8)-2*var(--modal-inset-x)))]' },
			md: { base: 'w-[min(var(--ui-modal-width-md),calc(100vw-var(--ui-space-8)-2*var(--modal-inset-x)))]' },
			lg: { base: 'w-[min(var(--ui-modal-width-lg),calc(100vw-var(--ui-space-8)-2*var(--modal-inset-x)))]' },
		},
	},
	defaultVariants: {
		size: 'md',
	},
})

/** Variantes de la receta de `UIModal`, derivadas de `modalTheme`. */
export type ModalThemeProps = ThemeVariants<typeof modalTheme>

/** With a close button, which sits over the corner of the heading: the title does not run under it. */
export const modalHeadingClosable = 'pe-14 max-phone:pe-13'

/** Without a body (a confirmation: a title, its description and the actions), the heading keeps the space the body gave. */
export const modalHeadingAlone = 'pb-5 max-phone:pb-4'
