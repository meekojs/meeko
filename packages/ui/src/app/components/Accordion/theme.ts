// The look of <UIAccordion>: sections that fold, each a native <details> with the summary and the chevron of
// <UIDisclosure> (../../theme/base/disclosure.ts, ../../theme/base/chevron.ts), as rows divided by lines or inside a
// card. A row touches the next one, so its focus ring goes inside.
import type { ThemeVariants } from '../../utils/theme'

import { disclosureFold, disclosureSummary } from '../../theme/base/disclosure'
import { focusRingInset } from '../../theme/base/focus'
import { defineTheme } from '../../utils/theme'

/**
 * The line between two sections, of the color of every border of the context. Each box says which sides have a width:
 * a page without the reset of Tailwind would otherwise draw the default one on the rest.
 */
const line = 'border-solid border-ui-border'

/**
 * Receta de `UIAccordion`: `layout` (`divided` o `card`), con los slots `base`, `item`, `summary`, `title`, `icon` y
 * `body`. Sin ella es `divided`: filas separadas por líneas. El aspecto de `summary` y `icon` es el de
 * `UIDisclosure`.
 *
 * @example
 * ```ts
 * import { accordionTheme } from '@meekojs/ui/theme'
 *
 * const { base, summary } = accordionTheme({ layout: 'card' })
 * ```
 */
export const accordionTheme = defineTheme({
	slots: {
		base: 'font-sans',
		/** Una sección: el `<details>`, con la línea que la separa de la siguiente y la altura que se anima. */
		item: ['border-x-0 border-t-0 border-b-(length:--ui-border-width)', line, disclosureFold],
		/** El resumen, como el de `UIDisclosure` pero a todo el ancho de la fila y con el foco hacia dentro. */
		summary: ['flex w-full justify-between py-3 font-medium', disclosureSummary, focusRingInset, 'aria-disabled:pointer-events-none aria-disabled:opacity-(--ui-opacity-disabled)'],
		/** El título, dentro del resumen: un `<span>` o, con `headingLevel`, el encabezado. */
		title: 'm-0 min-w-0 flex-1 text-start',
		/** El chevron, con las clases de `../../theme/base/chevron.ts`. */
		icon: 'flex-none',
		body: 'pb-4 text-md leading-normal text-ui-foreground [&>:first-child]:mt-0 [&>:last-child]:mb-0',
	},
	variants: {
		layout: {
			divided: { base: ['border-x-0 border-b-0 border-t-(length:--ui-border-width)', line], summary: 'px-1', body: 'px-1' },
			card: { base: ['ui-surface-neutral overflow-hidden rounded-lg border-(length:--ui-border-width) bg-ui-surface', line], item: 'last:border-b-0', summary: 'px-4', body: 'px-4' },
		},
	},
	defaultVariants: { layout: 'divided' },
})

/** Variantes de la receta de `UIAccordion`, derivadas de `accordionTheme`. */
export type AccordionThemeProps = ThemeVariants<typeof accordionTheme>
