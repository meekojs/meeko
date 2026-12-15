// The look of <UICarousel>: a row (or a column) of slides that the browser scrolls and snaps (CSS scroll-snap), with the
// thin native scrollbar of the theme, so it works without JavaScript with the finger, the wheel and the scrollbar. The
// size of a slide is a share of the viewport, set on the children of the viewport so that it is the same for the slides
// of `items` and for the ones the author writes (`[&>*]`); the buttons and the indicators go under it, or beside it
// when it is vertical, and wait invisible until the script hydrates, since without it they could do nothing.
import type { ThemeVariants } from '../../utils/theme'

import { focusRing } from '../../theme/base/focus'
import { defineTheme } from '../../utils/theme'

/**
 * The indicator when the app draws it (the snippet `indicator`: a thumbnail, a number) instead of a dot: no size of its own,
 * and the current one is ringed.
 */
export const customIndicator = 'size-auto min-w-0 overflow-hidden rounded-md bg-transparent opacity-70 after:hidden aria-[current=true]:bg-transparent aria-[current=true]:opacity-100 aria-[current=true]:ring-2 aria-[current=true]:ring-ui-accent'

/**
 * Receta de `UICarousel`, con los slots `base`, `viewport`, `slide`, `controls`, `button`, `indicators` e `indicator`,
 * y las variantes `orientation` (`horizontal` o `vertical`) y `perView` (`1`, `2` o `3` diapositivas a la vez a ancho
 * completo; `2` y `3` bajan a una y a dos en pantallas estrechas). La separación es `--ui-carousel-gap` y la altura de
 * un carrusel vertical, `--ui-carousel-vertical-height`.
 *
 * @example
 * ```ts
 * import { carouselTheme } from '@meekojs/ui/theme'
 *
 * const { viewport } = carouselTheme({ orientation: 'horizontal', perView: '3' })
 * ```
 */
export const carouselTheme = defineTheme({
	slots: {
		base: 'meeko-ui-component grid min-w-0 gap-3',
		/** The box that scrolls and snaps; its children are the slides. */
		viewport: [
			'flex gap-(--ui-carousel-gap) overscroll-contain [scrollbar-width:thin]',
			'[scrollbar-color:var(--ui-scroll-area-thumb,var(--ui-border-strong))_var(--ui-scroll-area-track,transparent)]',
			'[&>*]:min-h-0 [&>*]:min-w-0 [&>*]:shrink-0 [&>*]:snap-start',
			focusRing,
		],
		/** The box of each slide of `items`. */
		slide: 'min-w-0',
		controls: 'flex items-center justify-center gap-3',
		/** The previous and next buttons. */
		button: '',
		indicators: 'flex items-center justify-center gap-2',
		/** One indicator: a dot that is the accent when it is the slide in view, with a grab area as large as a button. */
		indicator: [
			'relative m-0 size-2 shrink-0 cursor-pointer rounded-full border-0 bg-ui-border-strong p-0',
			'after:absolute after:-inset-2 after:content-[""]',
			'aria-[current=true]:bg-ui-accent',
			'transition-colors duration-(--ui-duration-fast) ease-[ease] motion-reduce:transition-none motion-reduce:duration-0',
			focusRing,
		],
	},
	variants: {
		orientation: {
			horizontal: {
				viewport: 'snap-x snap-mandatory flex-row overflow-x-auto overflow-y-hidden',
			},
			vertical: {
				base: 'grid-cols-[minmax(0,1fr)_auto] items-start',
				viewport: 'h-(--ui-carousel-vertical-height) snap-y snap-mandatory flex-col overflow-x-hidden overflow-y-auto',
				controls: 'flex-col',
				indicators: 'flex-col',
			},
		},
		perView: {
			'1': { viewport: '[&>*]:basis-full' },
			// Written out whole, so that Tailwind finds them: the width of a slide is the viewport minus the gaps between the slides, shared out.
			'2': { viewport: ['[&>*]:basis-full', 'compact:[&>*]:basis-[calc((100%_-_var(--ui-carousel-gap))_/_2)]'] },
			'3': { viewport: ['[&>*]:basis-full', 'compact:[&>*]:basis-[calc((100%_-_var(--ui-carousel-gap))_/_2)]', 'tablet:[&>*]:basis-[calc((100%_-_2_*_var(--ui-carousel-gap))_/_3)]'] },
		},
	},
	defaultVariants: { orientation: 'horizontal', perView: '1' },
})

/** Variantes de la receta de `UICarousel`, derivadas de `carouselTheme`. */
export type CarouselThemeProps = ThemeVariants<typeof carouselTheme>

/** Disposición de un `UICarousel`: `horizontal` (por defecto) o `vertical`. */
export type UICarouselOrientation = NonNullable<CarouselThemeProps['orientation']>
