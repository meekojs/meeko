// The look of <UIToggleGroup>: a row (or a column) of the buttons of <UIToggle> that look like one piece. Each item is
// painted with `toggleTheme` (../Toggle/theme.ts), so its variants are the ones of a button and a pressed item takes
// the accent of its surface; this recipe only joins them (theme/base/group.ts) and chooses their look, which the
// component hands to every item. Its own variants choose and paint nothing, so `ui.defaults.toggleGroup` takes the same
// values as `ui.defaults.toggle`.
import type { ThemeVariants } from '../../utils/theme'

import { groupHorizontal, groupVertical } from '../../theme/base/group'
import { variants } from '../../theme/base/variants'
import { defineTheme } from '../../utils/theme'
import { buttonVariants } from '../Button/theme'

/** The values of a variant that only chooses: the items that it reaches paint them. */
const blank = <K extends string>(keys: readonly K[]): Record<K, ''> => Object.fromEntries(keys.map((key) => [key, ''])) as Record<K, ''>

/**
 * Receta de `UIToggleGroup`, con los slots `base` (el `role="group"`), `item` (cada botón), `icon` y `count` (el contador de un ítem), y las variantes
 * `orientation` (`horizontal` o `vertical`), y `variant`, `color`, `size` y `radius`, que el grupo da a todos sus
 * ítems con `toggleTheme`. Sin ellas es una fila de botones `outline` y `neutral`, de tamaño `md` y radio `md`,
 * pegados unos a otros: el borde compartido, el radio sólo en los extremos y el foco de uno por encima del de sus
 * vecinos.
 *
 * @example
 * ```ts
 * import { toggleGroupTheme } from '@meekojs/ui/theme'
 *
 * const { base } = toggleGroupTheme({ orientation: 'vertical' })
 * ```
 */
export const toggleGroupTheme = defineTheme({
	slots: {
		base: 'isolate flex w-fit max-w-full',
		item: '',
		icon: '',
		// The count of an item: dimmed with the opacity of the text, so it reads on every pressed look; figures of one width.
		count: 'tabular-nums opacity-70',
	},
	variants: {
		orientation: {
			horizontal: { base: groupHorizontal },
			vertical: { base: groupVertical },
		},
		variant: blank(buttonVariants),
		color: blank(Object.keys(variants.color) as (keyof typeof variants.color)[]),
		size: blank(Object.keys(variants.size) as (keyof typeof variants.size)[]),
		radius: blank(Object.keys(variants.radius) as (keyof typeof variants.radius)[]),
	},
	defaultVariants: { orientation: 'horizontal', variant: 'outline', color: 'neutral', size: 'md', radius: 'md' },
})

/** Variantes de la receta de `UIToggleGroup`, derivadas de `toggleGroupTheme`. */
export type ToggleGroupThemeProps = ThemeVariants<typeof toggleGroupTheme>
