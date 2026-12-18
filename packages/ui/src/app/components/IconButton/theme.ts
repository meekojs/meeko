// The look of <UIIconButton>: the structure of a button (../Button/theme.ts) as a square of the height of its size,
// with the `variant` and the `color` (a tone, `tone-auto` included) of the catalog on its `base` slot, the pressed
// state of a toggle and the slots of its icon, of its tooltip and of its badge. The pressed state is read from `aria-pressed`, so
// it needs no class of its own: a deeper solid, or the soft background of the tone with its border, which the
// pointer keeps.
import type { ThemeVariants } from '../../utils/theme'

import { appearance } from '../../theme/base/appearance'
import { buttonBase, controlBorder, outlineFocusBorder, pressedNeutral, pressedSoft, pressedSolid } from '../../theme/base/button'
import { defineTheme } from '../../utils/theme'

/** Los tratamientos de un botón salvo `link`: un icono no tiene texto que subrayar. */
export const iconButtonVariants = ['solid', 'soft', 'surface', 'outline', 'subtle', 'ghost'] as const

const selection = appearance({ variant: iconButtonVariants, color: true, radius: true, elevation: true }, { slot: 'base' })

/** Every treatment but `solid`: the pressed state of these is the soft background of their color. */
const unfilled = iconButtonVariants.filter((variant) => variant !== 'solid')

/**
 * Receta de `UIIconButton`: los `variant` (salvo `link`), `color`, `size`, `radius` y `elevation` de `UIButton` sobre un
 * cuadrado del alto de su tamaño, con los slots `base`, `icon`, `tooltip`, `badge` (la caja de la insignia sobre la esquina), `badgeCount` (la píldora con el número) y `badgeDot` (el punto). Sin ellas es `ghost` y `neutral`.
 *
 * @example
 * ```ts
 * import { iconButtonTheme } from '@meekojs/ui/theme'
 *
 * const { base } = iconButtonTheme({ variant: 'outline', size: 'sm' })
 * ```
 */
export const iconButtonTheme = defineTheme({
	slots: {
		// `relative` anchors the badge to the corner of the button (and the stretched hit area of the pressed state).
		base: [...buttonBase, 'relative p-0 [&>svg]:size-(--ui-icon-size) [&>svg]:flex-none aria-busy:*:hidden'],
		icon: '',
		tooltip: '',
		// The badge: a decorative box on the top corner, out of the flow and out of the pointer's way, with the pill of
		// <UIBadge> or the dot of <UIStatusDot> inside. The ring of the surface cuts it out from what is below.
		badge: 'pointer-events-none absolute end-0 top-0 flex',
		// The pill is centered on the corner, so a wide number (`99+`) grows over the outside, not over the icon.
		badgeCount: 'min-w-4.5 translate-x-1/2 -translate-y-1/2 justify-center px-1 py-0 leading-4 tabular-nums ring-2 ring-ui-surface rtl:-translate-x-1/2',
		// The dot sits inside the corner, close to the icon, so that on a button without a border it does not float away.
		badgeDot: 'me-1 mt-1 ring-2 ring-ui-surface',
	},
	variants: {
		...selection.variants,
		size: {
			// On the small ones the dot goes to the very corner: inside it would cover the icon.
			xs: { base: 'min-h-(--ui-control-height-xs) min-w-(--ui-control-height-xs) text-control-xs', badgeDot: 'me-0 mt-0' },
			sm: { base: 'min-h-(--ui-control-height-sm) min-w-(--ui-control-height-sm) text-control-sm', badgeDot: 'me-0 mt-0' },
			md: { base: 'min-h-(--ui-control-height-md) min-w-(--ui-control-height-md) text-control-md' },
			lg: { base: 'min-h-(--ui-control-height-lg) min-w-(--ui-control-height-lg) text-control-lg' },
			xl: { base: 'min-h-(--ui-control-height-xl) min-w-(--ui-control-height-xl) text-control-xl' },
		},
	},
	compoundVariants: [
		{ ...controlBorder, class: { base: controlBorder.class } },
		{ ...outlineFocusBorder, class: { base: outlineFocusBorder.class } },
		// The line height of every size; a `text-*` of the consumer keeps it (see `themeMergeConfig`).
		{ size: ['xs', 'sm', 'md', 'lg', 'xl'], class: { base: 'leading-tight' } },
		// Pressed: a deeper solid, or the soft background of the color with its border (see ../Button/theme.ts).
		{ variant: 'solid', class: { base: pressedSolid } },
		{ variant: unfilled, class: { base: pressedSoft } },
		{ variant: unfilled, color: 'neutral', class: { base: pressedNeutral } },
	],
	defaultVariants: { variant: 'ghost', color: 'neutral', size: 'md', radius: 'md' },
})

/** Variantes de la receta de `UIIconButton`, derivadas de `iconButtonTheme`. */
export type IconButtonThemeProps = ThemeVariants<typeof iconButtonTheme>
