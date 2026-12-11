// The look of <UISectionHeader>: the eyebrow, the heading, the description, the metadata and the actions of a block of a
// page. `size` sets the scale of the title with the roles of the type scale of <UIText> (`heading-sm` for a subsection
// up to `display`, the title of a landing), so an application that redefines the `--ui-text-*` tokens gives its scale
// to these titles too, and the rhythm of the block: the gap of the root and the margins around the title. The title
// takes the family of `--ui-font-display`, which is the one of the interface unless a brand sets it. `layout` sets the arrangement: `stacked` (a column), `split` (the title on the left; the description,
// the metadata and the actions on the right from `lg`) and `inline` (the text on the left and the actions on the right
// from `sm`). The title reads `text-ui-foreground` and the description `text-ui-muted`, the tokens of the context: the
// header reads the same on the page and inside any surface.
import type { ThemeVariants } from '../../utils/theme'

import { defineTheme } from '../../utils/theme'
import { textRoles } from '../Text/theme'

/**
 * Receta de `UISectionHeader`: `size` (`sm`, `md`, `lg`, `xl` o `display`), `layout` (`stacked`, `split` o `inline`) y
 * `align` (`start` o `center`), con los slots `base`, `leading`, `text`, `eyebrow`, `title`, `description`, `meta`,
 * `actions` y `aside`, la columna derecha de `split`. Sin ellas es un bloque apilado de tamaño `md` alineado al inicio.
 *
 * @example
 * ```ts
 * import { sectionHeaderTheme } from '@meekojs/ui/theme'
 *
 * const { base, title } = sectionHeaderTheme({ size: 'xl', layout: 'split' })
 * ```
 */
export const sectionHeaderTheme = defineTheme({
	slots: {
		base: 'min-w-0 font-sans',
		/** What goes before the text: a back button, a mark, a status. */
		leading: 'flex min-w-0 flex-wrap items-center gap-3',
		/** The column of the eyebrow, the title and, out of `split`, the description and the metadata. */
		text: 'flex min-w-0 flex-col',
		eyebrow: 'm-0 text-sm leading-snug font-medium text-ui-accent-text',
		// A heading keeps its own measure (`--ui-heading-measure`, in `ch` of its size); `ui.title` can lift it with `max-w-none`.
		title: 'm-0 max-w-(--ui-heading-measure) min-w-0 font-(family-name:--ui-font-display) text-balance text-ui-foreground',
		description: 'm-0 max-w-(--ui-prose-measure) text-pretty text-ui-muted',
		meta: 'flex flex-wrap items-center gap-x-4 gap-y-2 text-sm leading-normal text-ui-muted',
		/** A column on a narrow screen and a row from `sm`. */
		actions: 'flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-center',
		/** The right column of `split`: the description, the metadata and the actions. */
		aside: 'flex min-w-0 flex-col gap-6',
	},
	variants: {
		size: {
			sm: { base: 'gap-3', eyebrow: 'mb-1', title: [textRoles['heading-sm'], 'font-semibold'], description: 'mt-1 text-sm leading-normal', meta: 'mt-2' },
			md: { base: 'gap-4', eyebrow: 'mb-2', title: [textRoles['heading-md'], 'font-semibold'], description: 'mt-2 text-md leading-normal', meta: 'mt-3' },
			lg: { base: 'gap-6', eyebrow: 'mb-3', title: [textRoles['heading-lg'], 'font-semibold'], description: ['mt-3', textRoles.body], meta: 'mt-4' },
			xl: { base: 'gap-6', eyebrow: 'mb-4', title: [textRoles['heading-xl'], 'font-semibold'], description: ['mt-4', textRoles.body], meta: 'mt-5' },
			display: { base: 'gap-8', eyebrow: 'mb-5', title: [textRoles.display, 'font-bold'], description: 'mt-5 text-xl leading-relaxed', meta: 'mt-6' },
		},
		layout: {
			stacked: { base: 'flex flex-col' },
			split: { base: 'grid lg:grid-cols-2 lg:items-end', leading: 'lg:col-span-2', aside: 'lg:pb-1' },
			inline: { base: 'flex flex-col sm:flex-row sm:items-end sm:justify-between', text: 'flex-1', actions: 'sm:flex-none' },
		},
		align: {
			start: '',
			center: '',
		},
	},
	compoundVariants: [
		{ layout: 'stacked', align: 'center', class: { base: 'items-center text-center', leading: 'justify-center', title: 'mx-auto', description: 'mx-auto', meta: 'justify-center', actions: 'sm:justify-center' } },
		// In `split` the description and the metadata live in `aside`, whose gap already separates them.
		{ layout: 'split', class: { description: 'mt-0', meta: 'mt-0' } },
	],
	defaultVariants: { size: 'md', layout: 'stacked', align: 'start' },
})

/** Variantes de la receta de `UISectionHeader`, derivadas de `sectionHeaderTheme`. */
export type SectionHeaderThemeProps = ThemeVariants<typeof sectionHeaderTheme>
