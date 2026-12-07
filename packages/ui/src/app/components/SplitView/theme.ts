// The look of <UISplitView>: a list and the detail of what is chosen in it, on a <UICard>. The card brings the surface,
// the border and the radius; this recipe only shares its body between the two panes. `base` and `body` go to the card
// (its `ui.base` and `ui.body`): the body loses the padding of the card and becomes a grid of one row, whose columns
// `columns` shares from `lg`. Below `lg` only one pane is shown, the one `detail` says. The headers, the body of the
// detail and its footer take their space from `--card-padding` (the `padding` of the card); the rows of the list reach
// its edges. The headers and the footer stay; the bodies scroll. Each property is set by one part only.
import type { ThemeVariants } from '../../utils/theme'

import { defineTheme } from '../../utils/theme'

/**
 * Receta de `UISplitView`: `columns` (`balanced`, `list-narrow` o `list-wide`), `detail` (el panel que se ve por debajo
 * de `lg`) y `headed` (si el detalle tiene cabecera propia), con los slots `base` y `body` (que recibe la card), `list`,
 * `listHeader`, `listBody`, `detail`, `detailHeader`, `detailBody`, `detailFooter`, `empty` y `back`. Sin ellas reparte
 * las columnas con la lista estrecha y, por debajo de `lg`, muestra la lista.
 *
 * @since 1.16.0
 * @example
 * ```ts
 * import { splitViewTheme } from '@meekojs/ui/theme'
 *
 * const { list, detail } = splitViewTheme({ columns: 'balanced', detail: true })
 * ```
 */
export const splitViewTheme = defineTheme({
	slots: {
		base: 'overflow-hidden',
		body: 'grid min-h-0 grid-rows-[minmax(0,1fr)] gap-0 p-0',
		list: 'min-h-0 min-w-0 flex-col focus:outline-none lg:flex lg:border-e-(length:--ui-border-width) lg:border-e-ui-border',
		listHeader: 'flex min-h-(--ui-control-height-lg) flex-none flex-wrap items-center justify-between gap-2 border-b-(length:--ui-border-width) border-b-ui-border px-(--card-padding) py-2',
		listBody: 'flex min-h-0 flex-1 flex-col overflow-y-auto overscroll-contain',
		detail: 'min-h-0 min-w-0 flex-col focus:outline-none lg:flex',
		detailHeader: 'flex flex-none flex-col gap-3 border-b-(length:--ui-border-width) border-b-ui-border p-(--card-padding)',
		detailBody: 'flex min-h-0 flex-1 flex-col overflow-y-auto overscroll-contain p-(--card-padding)',
		detailFooter: 'flex-none border-t-(length:--ui-border-width) border-t-ui-border p-(--card-padding)',
		empty: 'flex min-h-0 flex-1 flex-col items-center justify-center p-(--card-padding)',
		// The button that goes back to the list: only where one pane is shown. Its arrow points to the start in both directions of the text.
		back: '-ms-2 self-start lg:hidden rtl:[&>svg]:[scale:-1_1]',
	},
	variants: {
		// Written whole, so that Tailwind finds them: the list and the detail, never narrower than their tokens.
		columns: {
			balanced: { body: 'lg:grid-cols-[minmax(var(--ui-split-view-list-min-width),1fr)_minmax(var(--ui-split-view-detail-min-width),1fr)]' },
			'list-narrow': { body: 'lg:grid-cols-[minmax(var(--ui-split-view-list-min-width),0.78fr)_minmax(var(--ui-split-view-detail-min-width),1.22fr)]' },
			'list-wide': { body: 'lg:grid-cols-[minmax(var(--ui-split-view-list-min-width),1.22fr)_minmax(var(--ui-split-view-detail-min-width),0.78fr)]' },
		},
		// The pane shown below `lg`: the detail with `true`, the list with `false`.
		detail: {
			false: { list: 'flex', detail: 'hidden' },
			true: { list: 'hidden', detail: 'flex' },
		},
		// Without a header of its own, the strip of the detail is there only below `lg`, for the button that goes back.
		headed: {
			true: '',
			false: { detailHeader: 'lg:hidden' },
		},
	},
	defaultVariants: {
		columns: 'list-narrow',
		detail: false,
		headed: true,
	},
})

/** Variantes de la receta de `UISplitView`, derivadas de `splitViewTheme`. */
export type SplitViewThemeProps = ThemeVariants<typeof splitViewTheme>

/**
 * Cómo reparte `<UISplitView>` el ancho desde `lg`: `balanced` (a partes iguales), `list-narrow` (la lista más estrecha
 * que el detalle) o `list-wide` (la lista más ancha).
 *
 * @since 1.16.0
 * @example
 * ```ts
 * const columns: UISplitViewColumns = 'balanced'
 * ```
 */
export type UISplitViewColumns = NonNullable<SplitViewThemeProps['columns']>
