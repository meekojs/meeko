import type { ThemeVariants } from '../../utils/theme'

import { defineTheme } from '../../utils/theme'
import { frame, neutralText, selection } from '../Card/theme'

/** A neutral link card marks itself with the strong border and the background of a hovered control. */
const neutralSurfaceLink = { color: 'neutral', variant: 'surface', class: { base: 'border-border bg-surface text-text not-disabled:hover:border-border-strong not-disabled:hover:bg-control-hover not-disabled:active:bg-control-hover', description: 'text-text-soft' } } as const

const neutralSoftLink = { color: 'neutral', variant: 'soft', class: { base: 'text-text', description: 'text-text-soft' } } as const

/**
 * Receta de `UILinkCard`, una superficie enlazada que se marca bajo el puntero: `variant`, `color`, `radius` y
 * `elevation`, con los slots `base`, `title` y `description`. Sin ellas es `surface`, `neutral` y radio `lg`,
 * como `UICard`. Su padding es `--ui-link-card-padding`.
 *
 * @example
 * ```ts
 * import { linkCardTheme } from '@meekojs/ui/theme'
 *
 * const { base, title } = linkCardTheme({ variant: 'outline', color: 'primary' })
 * ```
 */
export const linkCardTheme = defineTheme({
	slots: {
		base: [
			'box-border flex h-full min-w-0 flex-col gap-1.5 p-[var(--ui-link-card-padding,var(--ui-space-4))]',
			frame,
			'font-sans no-underline decoration-current [overflow-wrap:anywhere]',
			'transition-[border-color,background-color] duration-(--ui-duration-fast) ease-[ease] motion-reduce:transition-none motion-reduce:duration-0',
			'focus-visible:outline-(length:--ui-focus-ring-width) focus-visible:outline-solid focus-visible:outline-(color:--ui-focus-ring-color) focus-visible:outline-offset-(--ui-focus-ring-offset)',
		],
		title: 'text-lg leading-snug font-medium tracking-tight',
		description: 'text-sm leading-normal',
	},
	variants: selection.variants,
	// With the pointer states of the catalog: a link card is a link.
	compoundVariants: [...selection.compoundVariants, neutralSurfaceLink, neutralSoftLink, neutralText],
	defaultVariants: { variant: 'surface', color: 'neutral', radius: 'lg' },
})

/** Variantes de la receta de `UILinkCard`, derivadas de `linkCardTheme`. */
export type LinkCardThemeProps = ThemeVariants<typeof linkCardTheme>
