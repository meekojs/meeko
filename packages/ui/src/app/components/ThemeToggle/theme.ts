// The look of <UIThemeToggle>: a button that moves to the next theme (`cycle`) or a group of radios
// (`select`). The `<head>` rule of the core shows the icon of the current choice; this only centres it.
// `color` puts its tone on the form, and every part paints with the steps of that tone: `variant` is the
// treatment of the button in `cycle`, and the one of the track and of the chosen radio in `select`. Each
// property is set by one part only, so what changes with the mode lives in the compounds and not in the base.
import type { ThemeVariants } from '../../utils/theme'

import { appearance } from '../../theme/base/appearance'
import { controlBorder, outlineFocusBorder } from '../../theme/base/button'
import { focusRing } from '../../theme/base/focus'
import { treatments } from '../../theme/base/treatments'
import { defineTheme } from '../../utils/theme'

/**
 * A treatment of the catalog for the button of `cycle`, and the track of `select` that goes with it. The chosen
 * radio is the same in all of them but `solid`, which shares its own with `control`.
 */
const treatment = <const Variant extends 'ghost' | 'outline' | 'soft' | 'solid' | 'subtle' | 'surface'>(variant: Variant, group: string) =>
	[
		{ mode: 'cycle', variant, class: { button: treatments[variant] } },
		{ mode: 'select', variant, class: { button: 'text-tone-11', group } },
	] as const

/**
 * Receta de `UIThemeToggle`, con los slots `base` (el `<form>`), `button` (el botón o cada radio), `group` (el grupo de
 * radios) e `icon`, y las variantes `mode`, `variant`, `color`, `size`, `radius` e `iconOnly`. `control`, la variante
 * por defecto, es el aspecto de un control de formulario; las demás son las de `UIIconButton`.
 *
 * @example
 * ```ts
 * import { themeToggleTheme } from '@meekojs/ui/theme'
 *
 * const { base, button } = themeToggleTheme({ variant: 'ghost', size: 'sm' })
 * ```
 */
export const themeToggleTheme = defineTheme({
	slots: {
		base: 'font-sans',
		/** The button of `cycle` and each radio of `select`. */
		button: ['inline-flex cursor-pointer items-center justify-center', 'border-(length:--ui-border-width) border-solid bg-transparent', focusRing],
		/** The radio group of `select`. */
		group: 'inline-flex gap-1 border-(length:--ui-border-width) border-solid p-0.5',
		/** An icon sits on the middle of the button, not on the baseline of a line of text. */
		icon: '[&>svg]:block',
	},
	variants: {
		mode: {
			cycle: {},
			// The radios are flat until the pointer is over them; the chosen one stands out.
			select: { button: 'border-transparent hover:bg-tone-4' },
		},
		variant: { control: {}, solid: {}, soft: {}, surface: {}, outline: {}, subtle: {}, ghost: {} },
		...appearance({ color: true }, { slot: 'base' }).variants,
		size: {
			xs: { button: 'px-1.5 py-0 text-xs/tight' },
			sm: { button: 'px-2 py-0 text-sm/tight' },
			md: { button: 'px-2 py-1 text-sm/[inherit]' },
			lg: { button: 'px-3 py-1 text-md/[inherit]' },
			xl: { button: 'px-4 py-1 text-lg/[inherit]' },
		},
		/** The radius of the button; the track of `select` takes the next one, to go around its radios. */
		radius: {
			none: { button: 'rounded-none', group: 'rounded-none' },
			xs: { button: 'rounded-xs', group: 'rounded-sm' },
			sm: { button: 'rounded-sm', group: 'rounded-md' },
			md: { button: 'rounded-md', group: 'rounded-lg' },
			lg: { button: 'rounded-lg', group: 'rounded-xl' },
			xl: { button: 'rounded-xl', group: 'rounded-2xl' },
			'2xl': { button: 'rounded-2xl', group: 'rounded-3xl' },
			'3xl': { button: 'rounded-3xl', group: 'rounded-3xl' },
			full: { button: 'rounded-full', group: 'rounded-full' },
		},
		/** Every choice is an icon: a square as tall as its size. */
		iconOnly: {
			true: { button: 'px-0' },
			false: {},
		},
	},
	compoundVariants: [
		{ mode: 'cycle', variant: 'control', class: { button: 'border-tone-6 bg-tone-3 text-tone-12 hover:bg-tone-4' } },
		{ mode: 'select', variant: 'control', class: { button: 'text-tone-11', group: 'border-transparent bg-tone-3' } },
		...treatment('solid', 'border-tone-6'),
		...treatment('soft', 'border-transparent bg-tone-3'),
		...treatment('surface', 'border-tone-6 bg-tone-2'),
		...treatment('outline', 'border-tone-7'),
		...treatment('subtle', 'border-transparent bg-tone-2'),
		...treatment('ghost', 'border-transparent'),
		{ mode: 'cycle', ...controlBorder, class: { button: controlBorder.class } },
		{ mode: 'cycle', ...outlineFocusBorder, class: { button: outlineFocusBorder.class } },
		{ mode: 'select', variant: ['soft', 'surface', 'outline', 'subtle', 'ghost'], class: { button: 'aria-checked:border-tone-8 aria-checked:bg-tone-5 aria-checked:text-tone-12' } },
		{ mode: 'select', variant: ['control', 'solid'], class: { button: 'aria-checked:bg-tone-9 aria-checked:text-tone-contrast aria-checked:hover:bg-tone-10 aria-checked:hover:text-tone-contrast-hover' } },
		// By default it is a segmented control (../RadioGroup/theme.ts): no frame, and the chosen radio takes the accent instead of the gray of its tone.
		{ mode: 'select', variant: 'control', color: 'neutral', class: { button: 'aria-checked:bg-ui-accent aria-checked:text-ui-accent-foreground aria-checked:hover:bg-ui-accent-hover aria-checked:hover:text-(color:--ui-accent-contrast-hover)' } },

		{ mode: 'cycle', size: 'xs', class: { button: 'min-h-(--ui-control-height-xs)' } },
		{ mode: 'cycle', size: 'sm', class: { button: 'min-h-(--ui-control-height-sm)' } },
		{ mode: 'cycle', size: 'md', class: { button: 'min-h-(--ui-control-height-md)' } },
		{ mode: 'cycle', size: 'lg', class: { button: 'min-h-(--ui-control-height-lg)' } },
		{ mode: 'cycle', size: 'xl', class: { button: 'min-h-(--ui-control-height-xl)' } },
		{ mode: 'cycle', size: 'xs', iconOnly: true, class: { button: 'min-w-(--ui-control-height-xs)' } },
		{ mode: 'cycle', size: 'sm', iconOnly: true, class: { button: 'min-w-(--ui-control-height-sm)' } },
		{ mode: 'cycle', size: 'md', iconOnly: true, class: { button: 'min-w-(--ui-control-height-md)' } },
		{ mode: 'cycle', size: 'lg', iconOnly: true, class: { button: 'min-w-(--ui-control-height-lg)' } },
		{ mode: 'cycle', size: 'xl', iconOnly: true, class: { button: 'min-w-(--ui-control-height-xl)' } },

		// A radio is one step shorter than its control, so the group, track included, is about as tall as a button.
		// The smallest step is also the least a pointer needs, 24 px.
		{ mode: 'select', size: ['xs', 'sm'], class: { button: 'min-h-(--ui-control-height-xs)' } },
		{ mode: 'select', size: 'md', class: { button: 'min-h-(--ui-control-height-sm)' } },
		{ mode: 'select', size: 'lg', class: { button: 'min-h-(--ui-control-height-md)' } },
		{ mode: 'select', size: 'xl', class: { button: 'min-h-(--ui-control-height-lg)' } },
		{ mode: 'select', size: ['xs', 'sm'], iconOnly: true, class: { button: 'min-w-(--ui-control-height-xs)' } },
		{ mode: 'select', size: 'md', iconOnly: true, class: { button: 'min-w-(--ui-control-height-sm)' } },
		{ mode: 'select', size: 'lg', iconOnly: true, class: { button: 'min-w-(--ui-control-height-md)' } },
		{ mode: 'select', size: 'xl', iconOnly: true, class: { button: 'min-w-(--ui-control-height-lg)' } },
	],
	defaultVariants: {
		mode: 'cycle',
		variant: 'control',
		color: 'neutral',
		size: 'md',
		radius: 'md',
		iconOnly: false,
	},
})

/** Variantes de la receta `themeToggleTheme`, derivadas de ella. */
export type ThemeToggleThemeProps = ThemeVariants<typeof themeToggleTheme>
