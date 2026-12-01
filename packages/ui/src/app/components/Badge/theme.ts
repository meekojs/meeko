// The look of <UIBadge>, also used by NavigationTree for the label of a featured item. A badge never breaks: it
// is a pill, and inside a table the column grows instead. The color comes from the shared catalog
// (`appearance()`), aimed at the `base` slot: `color` adds the class of its tone (`tone-auto` is the accent of the
// surface the badge is on) and `variant` paints with its steps. A badge is not a control, so it drops the pointer
// states of the catalog (`not-disabled:hover:*`, `not-disabled:active:*`), which a <span> would match. It is a small
// chip, not a surface: it consumes the context of its parent and never declares one. `defineTheme` merges the
// classes with Tailwind Merge, so the `class` of the consumer wins over the one of the recipe.
import type { ThemeVariants } from '../../utils/theme'

import { appearance } from '../../theme/base/appearance'
import { stillTreatments } from '../../theme/base/still'
import { defineTheme } from '../../utils/theme'

/** Tratamientos que admite un badge: los rellenos y los de borde del catálogo. */
export const badgeVariants = ['soft', 'solid', 'surface', 'outline'] as const

const selection = appearance({ variant: badgeVariants, color: true, radius: true }, { slot: 'base' })

/** The treatments of the catalog without the pointer states: a badge does not react to the pointer. */
const stillVariants = { ...selection.variants, variant: stillTreatments(selection.variants.variant) }

/**
 * The neutral soft badge, the default one, reads the context with a border of its own: the background of a
 * control, the muted text and the border of the surface it is on, so inside a colored surface it takes that
 * surface's colors. On the page they are the semantic tokens, which `ui.tokens` (`border`, `textSoft`) sets.
 */
const neutralSoft = { variant: 'soft', color: 'neutral', class: { base: 'border-ui-border bg-ui-control text-ui-muted' } } as const

/**
 * Receta de `UIBadge`: `variant`, `color` y `radius`, con los slots `base` y `dot`. Sin ellas es una píldora
 * `soft` y `neutral` de radio `full`.
 *
 * @example
 * ```ts
 * import { badgeTheme } from '@meekojs/ui/theme'
 *
 * const { base, dot } = badgeTheme({ variant: 'solid', color: 'success' })
 * const classes = base({ class: 'ms-auto' })
 * ```
 */
export const badgeTheme = defineTheme({
	slots: {
		base: [
			'meeko-ui-component',
			'inline-flex items-center gap-1.5 [justify-self:start] align-middle whitespace-nowrap',
			'border-(length:--ui-border-width) border-transparent px-2 py-0.5',
			'font-sans text-xs leading-snug font-medium',
		],
		dot: 'size-(--ui-badge-dot-size) rounded-full bg-current',
	},
	variants: stillVariants,
	compoundVariants: [neutralSoft],
	defaultVariants: { variant: 'soft', color: 'neutral', radius: 'full' },
})

/** Variantes de la receta de `UIBadge`, derivadas de `badgeTheme`. */
export type BadgeThemeProps = ThemeVariants<typeof badgeTheme>

/** Tratamiento visual de un badge: `soft`, `solid`, `surface` u `outline`. */
export type UIBadgeVariant = NonNullable<BadgeThemeProps['variant']>
/** Color de un badge: `primary`, `secondary`, `neutral`, `success`, `info`, `warning`, `danger` o `auto`, el acento de la superficie en la que está. */
export type UIBadgeColor = NonNullable<BadgeThemeProps['color']>
/** Radio del contorno de un badge, de `none` a `full`. */
export type UIBadgeRadius = NonNullable<BadgeThemeProps['radius']>
