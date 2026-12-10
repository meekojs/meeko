// The look of <UISwitch>: the label of a choice (../Checkbox/theme.ts) around a track whose thumb, drawn by ::before,
// travels to the end when checked.
import type { ThemeVariants } from '../../utils/theme'

import { choiceInput, choiceLabel, choiceRow, choiceSizes, choiceText } from '../../theme/base/choice'
import { defineTheme } from '../../utils/theme'

/**
 * Receta de `UISwitch`, con los slots `base` (el `<label>`), `input` (la pista), `content` y `description`, y la
 * variante `size` (de `xs` a `xl`; `md` por defecto), que da a la fila la altura de un control y escala la pista y el
 * pulgar. Activado, la pista lleva el acento de su superficie (el color primario en la página); inválido, el borde de peligro, también activado.
 *
 * @example
 * ```ts
 * import { switchTheme } from '@meekojs/ui/theme'
 *
 * const { base, input } = switchTheme()
 * ```
 */
export const switchTheme = defineTheme({
	slots: {
		base: [...choiceLabel, choiceRow],
		input: [
			...choiceInput,
			'h-(--ui-switch-height) w-(--ui-switch-width) rounded-full',
			// Unlike the box, an invalid switch keeps the danger border when checked.
			'border-(length:--ui-border-width) border-solid border-ui-border-strong checked:border-ui-accent aria-[invalid=true]:border-ui-invalid',
			'bg-ui-control group-hover:not-disabled:not-checked:bg-ui-control-hover checked:bg-ui-accent',
			'before:m-0.5 before:block before:size-(--ui-switch-thumb) before:rounded-full before:bg-ui-muted checked:before:bg-ui-accent-foreground',
			'checked:before:[translate:var(--ui-switch-travel)] [&:dir(rtl)]:checked:before:[translate:calc(-1*var(--ui-switch-travel))]',
			'before:transition-[translate] before:duration-(--ui-duration-fast) before:ease-out motion-reduce:before:transition-none motion-reduce:before:duration-0',
		],
		...choiceText,
	},
	variants: {
		/** The row, and the track, the thumb and its travel (the width less the thumb and its margins) of each size. */
		size: {
			xs: { base: choiceSizes.xs, input: '[--ui-switch-width:1.75rem] [--ui-switch-height:1rem] [--ui-switch-thumb:0.625rem] [--ui-switch-travel:0.75rem]' },
			sm: { base: choiceSizes.sm, input: '[--ui-switch-width:2rem] [--ui-switch-height:1.125rem] [--ui-switch-thumb:0.75rem] [--ui-switch-travel:0.875rem]' },
			md: { base: choiceSizes.md, input: '' },
			lg: { base: choiceSizes.lg, input: '[--ui-switch-width:2.75rem] [--ui-switch-height:1.5rem] [--ui-switch-thumb:1.125rem] [--ui-switch-travel:1.25rem]' },
			xl: { base: choiceSizes.xl, input: '[--ui-switch-width:3.25rem] [--ui-switch-height:1.75rem] [--ui-switch-thumb:1.375rem] [--ui-switch-travel:1.5rem]' },
		},
	},
	defaultVariants: { size: 'md' },
})

/** Variantes de la receta de `UISwitch`, derivadas de `switchTheme`. */
export type SwitchThemeProps = ThemeVariants<typeof switchTheme>
