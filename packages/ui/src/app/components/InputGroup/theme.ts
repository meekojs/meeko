// The look of <UIInputGroup>: a field with complements before and after it. The group is the field: it paints the
// border, the background and the focus ring of a field (../Input/theme.ts), and the control inside it (a <UIInput>, a
// <UITextarea>, a <select> or the trigger of a <UISelect>) loses its own, which this recipe takes off with rules on it, so
// the control does not know it is in a group. The focus is the one of the control: the group shows it when what has
// the focus is a control that writes, not when it is a button of a complement, which has its own ring. A grid of three
// columns, complement, control and complement, with a row above and another below that span the three.
import type { ThemeVariants } from '../../utils/theme'

import { appearance } from '../../theme/base/appearance'
import { defineTheme } from '../../utils/theme'

const selection = appearance({ radius: true }, { slot: 'base' })

/**
 * Receta de `UIInputGroup`, con los slots `base` (la caja del campo), `top`, `start`, `control`, `end` y `bottom`, y las
 * variantes `size` (de `xs` a `xl`) y `radius`. Pinta el borde de los controles de su contexto (`--ui-border-strong`),
 * el fondo de un campo, el borde y el anillo del foco, el borde inválido (`aria-invalid="true"` en el control), el
 * tinte del autorrelleno y el estado deshabilitado, y deja sin borde, sin fondo, sin anillo y sin sombra al `<input>`,
 * `<textarea>`, `<select>` o botón `role="combobox"` de su interior. `size` es el de los complementos: el control se
 * dimensiona con el suyo, que debe ser el mismo.
 *
 * @example
 * ```ts
 * import { inputGroupTheme } from '@meekojs/ui/theme'
 *
 * const { base, start } = inputGroupTheme({ size: 'sm' })
 * ```
 */
export const inputGroupTheme = defineTheme({
	slots: {
		base: [
			'box-border grid w-full grid-cols-[auto_minmax(0,1fr)_auto]',
			// A button inside does not shrink when pressed: it would show the edge of the field (theme/base/button.ts).
			'[--ui-press-scale:1]',
			'border-(length:--ui-border-width) border-solid border-ui-border-strong bg-ui-control',
			'font-sans leading-snug font-regular text-ui-foreground',
			'transition-[background-color] duration-(--ui-duration-fast) ease-[ease] motion-reduce:transition-none motion-reduce:duration-0',
			// The pointer lightens the field, as a field of its own; a disabled one does not react, and dims.
			'not-has-[:is(input,textarea,select,[role=combobox]):disabled]:hover:bg-ui-control-hover',
			'has-[:is(input,textarea,select,[role=combobox]):disabled]:cursor-not-allowed has-[:is(input,textarea,select,[role=combobox]):disabled]:opacity-(--ui-opacity-disabled)',
			'has-autofill:bg-ui-autofill',
			// The focus of the control that writes, or whose list is open: the line and the halo of a field, and its border, in the color of the error if it has one.
			'has-[:is(input,textarea,select,[role=combobox]):is(:focus-visible,[role=combobox][aria-expanded=true])]:outline-(length:--ui-focus-ring-width) has-[:is(input,textarea,select,[role=combobox]):is(:focus-visible,[role=combobox][aria-expanded=true])]:outline-solid has-[:is(input,textarea,select,[role=combobox]):is(:focus-visible,[role=combobox][aria-expanded=true])]:outline-ui-focus has-[:is(input,textarea,select,[role=combobox]):is(:focus-visible,[role=combobox][aria-expanded=true])]:outline-offset-(--ui-focus-ring-offset)',
			'has-[:is(input,textarea,select,[role=combobox]):is(:focus-visible,[role=combobox][aria-expanded=true])]:ring-(length:--ui-focus-halo-spread) has-[:is(input,textarea,select,[role=combobox]):is(:focus-visible,[role=combobox][aria-expanded=true])]:ring-ui-focus/25',
			'has-[:is(input,textarea,select,[role=combobox]):is(:focus-visible,[role=combobox][aria-expanded=true]):not([aria-invalid=true])]:border-ui-focus',
			'has-[:is(input,textarea,select,[role=combobox])[aria-invalid=true]:is(:focus-visible,[role=combobox][aria-expanded=true])]:[--ui-focus:var(--ui-invalid)]',
			'has-[:is(input,textarea,select,[role=combobox])[aria-invalid=true]]:border-ui-invalid',
		],
		top: 'col-span-full flex items-center gap-1.5 px-3 pt-2 text-ui-muted',
		start: 'col-start-1 flex items-center gap-1.5 self-stretch whitespace-nowrap text-ui-muted [&>svg]:size-(--ui-icon-size) [&>svg]:flex-none',
		control: [
			'col-start-2 flex min-w-0 self-stretch',
			// The border of the group is inside its height: the control overlaps it and the group is as tall as a lone field.
			'[&_:is(input,textarea,select,[role=combobox])]:-my-(--ui-border-width)',
			// The control gives up what the group paints: its border, its background, its focus ring and its dimming.
			'[&_:is(input,textarea,select,[role=combobox])]:border-0 [&_:is(input,textarea,select,[role=combobox])]:bg-transparent!',
			'[&_:is(input,textarea,select,[role=combobox]):is(:focus-visible,[role=combobox][aria-expanded=true])]:outline-none [&_:is(input,textarea,select,[role=combobox]):is(:focus-visible,[role=combobox][aria-expanded=true])]:ring-0',
			'[&_:is(input,textarea,select,[role=combobox]):disabled]:opacity-100',
		],
		end: 'col-start-3 flex items-center gap-1.5 self-stretch whitespace-nowrap text-ui-muted [&>svg]:size-(--ui-icon-size) [&>svg]:flex-none',
		bottom: 'col-span-full flex items-center gap-1.5 px-3 pb-2 text-ui-muted',
	},
	variants: {
		...selection.variants,
		size: {
			xs: { base: 'min-h-(--ui-control-height-xs) text-(length:--ui-input-font-size-xs)', start: 'ps-1.5', end: 'pe-1.5', top: 'px-1.5', bottom: 'px-1.5' },
			sm: { base: 'min-h-(--ui-control-height-sm) text-(length:--ui-input-font-size-sm)', start: 'ps-2', end: 'pe-2', top: 'px-2', bottom: 'px-2' },
			md: { base: 'min-h-(--ui-control-height-md) text-(length:--ui-input-font-size)', start: 'ps-3', end: 'pe-3' },
			lg: { base: 'min-h-(--ui-control-height-lg) text-(length:--ui-input-font-size)', start: 'ps-4', end: 'pe-4', top: 'px-4', bottom: 'px-4' },
			xl: { base: 'min-h-(--ui-control-height-xl) text-control-xl', start: 'ps-5', end: 'pe-5', top: 'px-5', bottom: 'px-5' },
		},
	},
	defaultVariants: { size: 'md', radius: 'md' },
})

/** With a complement before it, the control keeps a small space at its start instead of its own padding. */
export const inputGroupAfterStart = '[&_:is(input,textarea,select,[role=combobox])]:ps-1.5'

/** Variantes de la receta de `UIInputGroup`, derivadas de `inputGroupTheme`. */
export type InputGroupThemeProps = ThemeVariants<typeof inputGroupTheme>

/** Tamaño de los complementos de un grupo de campo, de `xs` a `xl`: el del control que contiene. */
export type UIInputGroupSize = NonNullable<InputGroupThemeProps['size']>

/** Radio del contorno de un grupo de campo, de `none` a `full`. */
export type UIInputGroupRadius = NonNullable<InputGroupThemeProps['radius']>
