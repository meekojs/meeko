import type { ThemeVariants } from '../../utils/theme'

import { focusRing } from '../../theme/base/focus'
import { paintedSurface, tintedColors } from '../../theme/base/surface'
import { defineTheme } from '../../utils/theme'
import { frame, neutralText, selection } from '../Card/theme'

/**
 * A neutral link card marks itself with the strong border and the background of a hovered control of its context.
 */
const neutralSurfaceLink = { color: 'neutral', variant: 'surface', class: { base: 'border-ui-border bg-ui-surface text-ui-foreground not-disabled:hover:border-ui-border-strong not-disabled:hover:bg-ui-control-hover not-disabled:active:bg-ui-control-hover', description: 'text-ui-muted' } } as const

/**
 * A colored link card is a surface as a card: its root paints with its tone and its title, its description and its
 * content declare the context. Its focus ring, on the root, keeps the color of the surface around it.
 */
const contentSlots = ['title', 'description', 'content'] as const

const linkSurfaces = [
	{ variant: 'solid', class: paintedSurface('solid', contentSlots) },
	{ variant: 'soft', color: tintedColors, class: paintedSurface('soft', contentSlots) },
	{ variant: ['subtle', 'surface'], color: tintedColors, class: paintedSurface('subtle', contentSlots) },
] as const

/** A neutral filled link card is a neutral surface, as a card: its text and its background are those of the page. */
const neutralSurface = { color: 'neutral', variant: ['surface', 'soft', 'subtle'], class: { base: 'ui-surface-neutral' } } as const

const neutralSoftLink = { color: 'neutral', variant: 'soft', class: { base: 'text-ui-foreground', description: 'text-ui-muted' } } as const

/**
 * Receta de `UILinkCard`, una superficie enlazada que se marca bajo el puntero: `variant`, `color`, `radius` y
 * `elevation`, con los slots `base`, `title`, `description` y `content` (el contenido libre, una caja `display: contents`). Sin ellas es `surface`, `neutral` y radio `lg`,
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
		content: 'contents',
	},
	variants: selection.variants,
	// With the pointer states of the catalog: a link card is a link. A neutral filled one is the neutral surface of a
	// card, on its root; a colored one declares its context inside the root, so that its focus ring, drawn around it on
	// its parent, keeps the color of the parent and not the one of its content (white on a solid card).
	compoundVariants: [...linkSurfaces, neutralSurface, neutralSurfaceLink, neutralSoftLink, neutralText],
	defaultVariants: { variant: 'surface', color: 'neutral', radius: 'lg' },
})

/** Variantes de la receta de `UILinkCard`, derivadas de `linkCardTheme`. */
export type LinkCardThemeProps = ThemeVariants<typeof linkCardTheme>
