import type { ThemeVariants } from '../../utils/theme'

import { focusRing } from '../../theme/base/focus'
import { defineTheme } from '../../utils/theme'
import { frame, neutralText, selection } from '../Card/theme'

/**
 * A neutral link card marks itself with a stronger border and the background of a hovered control of its context.
 * The hovered border is the decorative strong step, `--ui-color-border-strong`, which has no color of the context.
 */
const neutralSurfaceLink = { color: 'neutral', variant: 'surface', class: { base: 'border-ui-border bg-ui-surface text-ui-foreground not-disabled:hover:border-border-strong not-disabled:hover:bg-ui-control-hover not-disabled:active:bg-ui-control-hover', description: 'text-ui-muted' } } as const

/** A neutral filled link card is a neutral surface, as a card: its text and its background are those of the page. */
const neutralSurface = { color: 'neutral', variant: ['surface', 'soft', 'subtle'], class: { base: 'ui-surface-neutral' } } as const

const neutralSoftLink = { color: 'neutral', variant: 'soft', class: { base: 'text-ui-foreground', description: 'text-ui-muted' } } as const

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
			focusRing,
		],
		title: 'text-lg leading-snug font-medium tracking-tight',
		description: 'text-sm leading-normal',
	},
	variants: selection.variants,
	// With the pointer states of the catalog: a link card is a link. Only a neutral filled one is a surface, the neutral
	// one of a card: a colored surface would turn the color of its own focus ring into the one of its content (white on
	// a solid card), and the ring, drawn around it on its parent, needs the color of the parent.
	compoundVariants: [neutralSurface, neutralSurfaceLink, neutralSoftLink, neutralText],
	defaultVariants: { variant: 'surface', color: 'neutral', radius: 'lg' },
})

/** Variantes de la receta de `UILinkCard`, derivadas de `linkCardTheme`. */
export type LinkCardThemeProps = ThemeVariants<typeof linkCardTheme>
