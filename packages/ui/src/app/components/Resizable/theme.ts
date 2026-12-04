// The look of <UIResizable>: a grid whose tracks are the panels, in `fr` units that add up to 100 (the component writes
// the template in `--ui-resizable-template`), with a track for the line of each handle between them. The handle is a
// thin line of the border of the context, with a grab area wider than the line (its `::after`) and a color that follows
// the pointer, the focus and the drag; the optional grip is a small pill over it. Without JavaScript the panels
// keep the sizes they were rendered with.
import type { ThemeVariants } from '../../utils/theme'

import { focusRing } from '../../theme/base/focus'
import { defineTheme } from '../../utils/theme'

/**
 * Receta de `UIResizable`, con los slots `base`, `panel`, `handle` y `grip`, y `orientation`: `horizontal` (los
 * paneles uno al lado de otro, separados por líneas verticales) o `vertical` (uno encima de otro). La línea de cada
 * separador es `--ui-resizable-handle-size` y su zona de agarre se extiende `--ui-resizable-hit-area` a cada lado;
 * el separador toma el acento al enfocarlo o arrastrarlo, y el borde fuerte bajo el puntero.
 *
 * @example
 * ```ts
 * import { resizableTheme } from '@meekojs/ui/theme'
 *
 * const { base, handle } = resizableTheme({ orientation: 'vertical' })
 * ```
 */
export const resizableTheme = defineTheme({
	slots: {
		base: 'meeko-ui-component grid min-h-0 min-w-0',
		/** A panel: it scrolls its own content, and a collapsed one clips it. */
		panel: 'min-h-0 min-w-0 overflow-auto data-[collapsed=true]:overflow-hidden',
		/** The line between two panels and its grab area. */
		handle: [
			'relative flex shrink-0 touch-none items-center justify-center bg-ui-border select-none',
			'after:absolute after:content-[""]',
			'transition-colors duration-(--ui-duration-fast) ease-[ease] motion-reduce:transition-none motion-reduce:duration-0',
			'not-aria-disabled:hover:bg-ui-border-strong data-[dragging=true]:bg-ui-accent focus-visible:bg-ui-accent',
			'aria-disabled:cursor-not-allowed',
			focusRing,
		],
		/** A small pill on the middle of the line that says it can be dragged. */
		grip: 'pointer-events-none z-10 rounded-full border-(length:--ui-border-width) border-solid border-ui-border-strong bg-ui-surface',
	},
	variants: {
		orientation: {
			horizontal: {
				base: 'grid-cols-(--ui-resizable-template) grid-rows-1',
				handle: 'cursor-col-resize after:inset-y-0 after:-inset-x-(--ui-resizable-hit-area)',
				grip: 'h-(--ui-resizable-grip-length) w-(--ui-resizable-grip-width)',
			},
			vertical: {
				base: 'grid-cols-1 grid-rows-(--ui-resizable-template)',
				handle: 'cursor-row-resize after:inset-x-0 after:-inset-y-(--ui-resizable-hit-area)',
				grip: 'h-(--ui-resizable-grip-width) w-(--ui-resizable-grip-length)',
			},
		},
	},
	defaultVariants: { orientation: 'horizontal' },
})

/** Variantes de la receta de `UIResizable`, derivadas de `resizableTheme`. */
export type ResizableThemeProps = ThemeVariants<typeof resizableTheme>

/** Disposición de los paneles de un `UIResizable`: `horizontal` (uno al lado de otro) o `vertical` (uno encima de otro). */
export type UIResizableOrientation = NonNullable<ResizableThemeProps['orientation']>
