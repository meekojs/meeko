// The look of <UITour>: a modal <dialog> as large as the window and with no paint of its own, which holds the highlight and
// the panel. The highlight is an empty box over the target whose shadow darkens everything around it, so it is both the
// hole and the overlay. utils/tour.ts gives the place of both. They only travel from one step to the next
// (`data-moving`): the first place, a scroll and a resize are not animated.
import type { ThemeVariants } from '../../utils/theme'

import { defineTheme } from '../../utils/theme'
import { modalScrollLock } from '../Modal/theme'

const travel = 'data-moving:transition-[left,top,width,height] data-moving:duration-(--ui-duration-slow) data-moving:ease-out motion-reduce:transition-none motion-reduce:duration-0'

/**
 * Receta de `UITour`, con los slots `base` (el `<dialog>`, que cubre la ventana), `highlight` (el recuadro sobre el
 * elemento), `panel`, `title`, `description`, `footer`, `progress` (el texto «2 de 5») y `actions` (los botones). No tiene
 * variantes; el ancho del panel es `--ui-tour-width`.
 *
 * @example
 * ```ts
 * import { tourTheme } from '@meekojs/ui/theme'
 *
 * const { panel, title } = tourTheme()
 * ```
 */
export const tourTheme = defineTheme({
	slots: {
		base: [
			'fixed inset-0 m-0 size-full max-h-none max-w-none overflow-hidden bg-transparent p-0 [border:0] font-sans text-ui-foreground backdrop:bg-transparent',
			'open:starting:opacity-(--ui-opacity-hidden) transition-[opacity] duration-(--ui-duration-slow) ease-out motion-reduce:transition-none motion-reduce:duration-0',
			...modalScrollLock,
		],
		// Twice the window of spread: the corners of a shadow are as round as its spread, and have to fall outside it. The
		// outline tells the hole from a dark page, where the shadow barely shows, and stays when `forced-colors` drops it.
		highlight: ['pointer-events-none absolute rounded-lg [box-shadow:0_0_0_200vmax_var(--ui-color-overlay)] outline-(length:--ui-focus-ring-width) outline-solid outline-ui-border-strong', travel],
		panel: [
			'absolute box-border grid max-h-[calc(100dvh-var(--ui-space-6))] w-[min(var(--ui-tour-width),calc(100vw-var(--ui-space-6)))] gap-2 overflow-auto overscroll-contain p-4 text-md',
			'ui-surface-raised rounded-xl border-(length:--ui-border-width) border-solid border-ui-border bg-ui-surface text-ui-foreground [box-shadow:var(--ui-shadow-lg)]',
			travel,
		],
		/** It takes the focus when its step appears, so it needs no ring of its own. */
		title: 'm-0 text-lg/snug font-semibold outline-none',
		description: 'm-0 leading-normal text-ui-muted',
		footer: 'mt-2 flex flex-wrap items-center justify-between gap-3',
		progress: 'm-0 text-sm/[inherit] text-ui-muted',
		actions: 'ms-auto flex flex-wrap items-center gap-2',
	},
})

/** Variantes de la receta de `UITour`, derivadas de `tourTheme`: ninguna. */
export type TourThemeProps = ThemeVariants<typeof tourTheme>
