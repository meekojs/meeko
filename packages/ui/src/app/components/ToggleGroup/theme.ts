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
 * The items of the `underline` look: tabs without panels. They keep the `ghost` treatment of the button and undo, one by one,
 * the states that paint a background (`not-disabled:hover:`, `not-disabled:active:` and the pressed ones): a class with
 * another modifier would not replace them. The chosen item only gets a line under it, the thickness of the indicator of
 * <UITabs>, and the focus ring of the button stays.
 */
const underlineItem = [
	'rounded-none border-x-0 border-t-0 border-b-(length:--ui-tabs-indicator-height) border-b-transparent bg-transparent text-ui-muted',
	'not-disabled:hover:bg-transparent not-disabled:active:bg-transparent aria-pressed:bg-transparent aria-pressed:not-disabled:hover:bg-transparent',
	'aria-pressed:border-b-tone-9 aria-pressed:not-disabled:hover:border-b-tone-9',
	// The hover only darkens the text of an item that is not chosen: the chosen one keeps its accent.
	'[&:hover:not(:disabled,[aria-pressed=true])]:text-ui-foreground',
]

/**
 * Receta de `UIToggleGroup`, con los slots `base` (el `role="group"`), `item` (cada botón), `icon` y `count` (el contador de un ítem), y las variantes
 * `orientation` (`horizontal` o `vertical`), y `variant`, `color`, `size` y `radius`, que el grupo da a todos sus
 * ítems con `toggleTheme`. Sin ellas es una fila de botones `outline` y `neutral`, de tamaño `md` y radio `md`,
 * pegados unos a otros: el borde compartido, el radio sólo en los extremos y el foco de uno por encima del de sus
 * vecinos. `variant: 'underline'` (desde 2.4.0) no los pega: son pestañas sin paneles, con sólo una línea bajo el elegido y sin fondo
 * en ningún estado. La separación entre esas pestañas se puede cambiar con `--ui-toggle-group-gap`; los demás looks van pegados y no la leen.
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
		// The row or the column; what joins the items is added below, for every look but `underline`, which wraps instead of overflowing a narrow screen.
		orientation: {
			horizontal: { base: 'flex-row' },
			vertical: { base: 'flex-col' },
		},
		variant: { ...blank(buttonVariants), underline: { base: 'flex-wrap gap-[var(--ui-toggle-group-gap,var(--ui-space-1))] [--ui-press-scale:1]', item: underlineItem } },
		color: blank(Object.keys(variants.color) as (keyof typeof variants.color)[]),
		size: blank(Object.keys(variants.size) as (keyof typeof variants.size)[]),
		radius: blank(Object.keys(variants.radius) as (keyof typeof variants.radius)[]),
	},
	compoundVariants: [
		{ orientation: 'horizontal', variant: buttonVariants, class: { base: groupHorizontal.slice(1) } },
		{ orientation: 'vertical', variant: buttonVariants, class: { base: groupVertical.slice(1) } },
		// The line of the chosen item takes the tone of its color; a neutral one takes the accent of its surface.
		{ variant: 'underline', color: 'neutral', class: { item: 'aria-pressed:border-b-ui-accent aria-pressed:not-disabled:hover:border-b-ui-accent' } },
	],
	defaultVariants: { orientation: 'horizontal', variant: 'outline', color: 'neutral', size: 'md', radius: 'md' },
})

/** Variantes de la receta de `UIToggleGroup`, derivadas de `toggleGroupTheme`. */
export type ToggleGroupThemeProps = ThemeVariants<typeof toggleGroupTheme>
