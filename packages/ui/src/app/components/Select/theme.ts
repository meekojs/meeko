// The look of <UISelect>, and what it shares with <UICombobox> (../Combobox/theme.ts): a trigger that is a field, which
// the component paints with `inputTheme` of ../Input/theme.ts (`variant`, `color`, `size` and `radius`, those of
// <UIInput>; the recipe here adds the room of the clear button), and a list of their own inside a <UIPopover>, with its groups and its options. Each property is set by
// one part only.
import type { ThemeVariants } from '../../utils/theme'

import { focusRingInset } from '../../theme/base/focus'
import { defineTheme } from '../../utils/theme'

/** A line of soft text in the list: the name of a group, nothing found or loading. */
export const selectNote = 'px-2 py-1.5 text-sm/[inherit] text-ui-muted'

/**
 * What <UISelect> and <UICombobox> share: the root dims itself when disabled and holds the clear button over the
 * trigger, and the list has groups and options that are elements. The root is as wide as its container, like
 * <UIInput>: in a flex row or a grid it would otherwise shrink to its content, and the `w-full` of the trigger
 * would only fill that.
 */
export const selectRoot = {
	slots: {
		base: 'block w-full font-sans',
		/**
		 * What the trigger adds to `inputTheme`: it is a button, whose text starts at the start. The root already dims
		 * the disabled control, so the trigger does not dim itself a second time.
		 */
		trigger: 'cursor-pointer text-start disabled:opacity-100',
		/** The value in the trigger, or the placeholder without a value. */
		value: '',
		placeholder: 'text-ui-placeholder',
		/** The listbox, inside the content of the <UIPopover> that paints its box. */
		list: '',
		group: '',
		groupLabel: selectNote,
		/** An option: the keyboard ring when active, bold when chosen, dimmed when it cannot be chosen. */
		option: [
			'cursor-pointer rounded-sm px-2 py-1.5',
			'data-active:bg-ui-active data-active:[box-shadow:var(--ui-option-active-ring)] data-selected:font-semibold',
			'data-disabled:cursor-not-allowed data-disabled:opacity-(--ui-opacity-disabled)',
		],
		/** A square as tall as the control (`size`), at the end of the trigger. */
		clear: [
			'absolute end-0 bottom-0 inline-flex cursor-pointer items-center justify-center',
			'rounded-md [border:0] bg-transparent font-sans text-xl leading-none font-regular text-ui-muted hover:text-ui-foreground',
			focusRingInset,
		],
		/** What a required control says when the form found it empty: the error of a field (`fieldTheme`), under the trigger. */
		error: 'tone-danger mx-0 mt-1.5 mb-0 text-sm/[inherit] text-tone-11',
	},
	variants: {
		disabled: {
			true: { base: 'cursor-not-allowed opacity-(--ui-opacity-disabled)' },
			false: '',
		},
		clearable: {
			true: { base: 'relative' },
			false: '',
		},
		/**
		 * The size of the control, the same tokens as <UIInput>: the clear button is a square as tall as it. The trigger
		 * itself takes its height, padding and text from `inputTheme` (the component passes `size` to both).
		 */
		size: {
			xs: { clear: 'size-(--ui-control-height-xs) text-lg leading-none' },
			sm: { clear: 'size-(--ui-control-height-sm) text-lg leading-none' },
			md: { clear: 'size-(--ui-control-height-md) text-xl leading-none' },
			lg: { clear: 'size-(--ui-control-height-lg) text-xl leading-none' },
			xl: { clear: 'size-(--ui-control-height-xl) text-2xl leading-none' },
		},
	},
	/** The trigger leaves room at its end for the clear button of its size. */
	compoundVariants: [
		{ clearable: true, size: 'xs', class: { trigger: 'pe-(--ui-control-height-xs)' } },
		{ clearable: true, size: 'sm', class: { trigger: 'pe-(--ui-control-height-sm)' } },
		{ clearable: true, size: 'md', class: { trigger: 'pe-(--ui-control-height-md)' } },
		{ clearable: true, size: 'lg', class: { trigger: 'pe-(--ui-control-height-lg)' } },
		{ clearable: true, size: 'xl', class: { trigger: 'pe-(--ui-control-height-xl)' } },
	],
	defaultVariants: {
		disabled: false,
		clearable: false,
		size: 'md',
	},
} as const

/** The icon of the chevron for each size of the control: it grows with the text of the trigger. */
export const selectChevronSizes = { xs: 'text', sm: 'text', md: 'sm', lg: 'md', xl: 'md' } as const

/**
 * What the box of the list of <UISelect> adds to the content of <UIPopover>: a list without options paints
 * nothing. Such is the one that `popovertarget` opens before the script arrives, or without it: an empty box
 * under the trigger would look like a broken list.
 */
export const selectPopover = 'has-[[role=listbox]:empty]:hidden'

/**
 * Receta de `UISelect`, con los slots `base` (la raíz), `trigger` (el botón, que además toma el aspecto de campo de
 * `inputTheme`), `value`, `placeholder`, `chevron` (la flecha, que gira con la lista abierta), `list` (el
 * `role="listbox"`), `group`, `groupLabel`, `option`, `indicator` (la marca de la opción elegida), `clear` y `error`
 * (el mensaje de `required`), y las variantes `disabled`, `clearable` y `size` (el tamaño del botón de `clearable`, el mismo de `UIInput`), que el componente fija desde sus props. Una
 * opción activa lleva el anillo del teclado, una elegida va en negrita y con su marca, y una deshabilitada se atenúa.
 * La caja flotante de la lista es el contenido de un `UIPopover` (`popoverTheme`).
 *
 * @since 1.12.0 Los slots `placeholder`, `chevron`, `list`, `group`, `option` e `indicator`: la lista es propia.
 * @since 1.16.0 El slot `error` y la variante `size`.
 * @example
 * ```ts
 * import { selectTheme } from '@meekojs/ui/theme'
 *
 * const { base, trigger, option } = selectTheme({ clearable: true })
 * ```
 */
export const selectTheme = defineTheme({
	...selectRoot,
	slots: {
		...selectRoot.slots,
		/** The value takes the free width, so the chevron stays at the end. */
		trigger: [selectRoot.slots.trigger, 'flex items-center justify-between gap-2'],
		value: 'min-w-0 flex-1 truncate',
		placeholder: [selectRoot.slots.placeholder, 'min-w-0 flex-1 truncate'],
		/** The chevron at the end of the trigger: it turns while the list is open. */
		chevron: 'text-ui-muted transition-[rotate] duration-(--ui-duration-base) ease-out in-aria-expanded:rotate-180 motion-reduce:transition-none motion-reduce:duration-0',
		groupLabel: [selectNote, 'font-regular'],
		/** The content of an option and, at its end, the mark of the chosen one. */
		option: [...selectRoot.slots.option, 'flex items-center gap-2'],
		indicator: 'ms-auto text-ui-accent-text',
	},
})

/** Variantes de la receta de `UISelect`, derivadas de `selectTheme`. */
export type SelectThemeProps = ThemeVariants<typeof selectTheme>
