// The look of <UISelect>, and what it shares with <UICombobox> (../Combobox/theme.ts): a trigger that is a field, which
// the component paints with `inputTheme` of ../Input/theme.ts (`variant`, `color`, `size` and `radius`, those of
// <UIInput>; the recipe here adds the room of the clear button), and a list of their own inside a <UIPopover>, with its groups and its options. Each property is set by
// one part only.
import type { ThemeVariants } from '../../utils/theme'

import { focusRingInset, focusRingOpen } from '../../theme/base/focus'
import { defineTheme } from '../../utils/theme'

/** A line of soft text in the list: nothing found or loading. */
export const selectNote = 'px-2 py-1.5 text-sm/[inherit] text-ui-muted'

/**
 * What <UISelect> and <UICombobox> share: the root dims itself when disabled and holds the clear button over the
 * trigger, and the list has groups and options that are elements. The root is as wide as its container, like
 * <UIInput>: in a flex row or a grid it would otherwise shrink to its content, and the `w-full` of the trigger
 * would only fill that.
 */
export const selectRoot = {
	slots: {
		/**
		 * `group/select`: an option reads from here whether the keyboard moves the list. As tall as its content, also
		 * in a grid row that stretches its cells: the clear button sits at its bottom, on the trigger.
		 */
		base: 'group/select block h-fit w-full font-sans',
		/**
		 * What the trigger adds to `inputTheme`: it is a button, whose text starts at the start, and the value takes the
		 * free width so the chevron stays at the end. The root already dims the disabled control, so the trigger does
		 * not dim itself a second time. While its list is open it shows the focus of a field.
		 */
		trigger: ['flex cursor-pointer items-center justify-between gap-2 text-start disabled:opacity-100', focusRingOpen, 'aria-expanded:border-ui-focus'],
		/** The value in the trigger, or the placeholder without a value: one line, cut with an ellipsis. */
		value: 'min-w-0 flex-1 truncate',
		/** A value of a `value` snippet: its icon and its text side by side, on the line of the trigger. */
		valueItem: 'inline-flex items-center gap-1.5 align-middle not-last:me-2',
		placeholder: 'min-w-0 flex-1 truncate text-ui-placeholder',
		/** The chevron at the end of the trigger: it turns while the list is open. */
		chevron: 'text-ui-muted transition-[rotate] duration-(--ui-duration-base) ease-out in-aria-expanded:rotate-180 motion-reduce:transition-none motion-reduce:duration-0',
		/** The listbox, inside the content of the <UIPopover> that paints its box. */
		list: '',
		group: 'not-first:mt-1',
		/** The name of a group: smaller and quieter than its options, so it reads as a heading and not as one more. */
		groupLabel: 'px-2 pt-1.5 pb-1 text-xs/[inherit] font-medium text-ui-muted',
		/**
		 * An option, with its content and, at its end, the mark of the chosen one. The pointer paints the active one;
		 * the keyboard ring shows only while the keyboard moves the list. The chosen one carries its mark (`indicator`):
		 * a heavier weight would make it wider and move the list. One that cannot be chosen is dimmed.
		 */
		option: [
			'flex cursor-pointer items-center gap-2 rounded-sm px-2 py-1.5',
			'data-active:bg-ui-active group-has-[[data-meeko-select-trigger]:focus-visible]/select:data-active:[box-shadow:var(--ui-option-active-ring)]',
			'data-disabled:cursor-not-allowed data-disabled:opacity-(--ui-opacity-disabled)',
		],
		/** The mark of a chosen option, at its end. */
		indicator: 'ms-auto text-ui-accent-text',
		/** A square as tall as the control (`size`), at the end of the trigger, with the icon of `close`. */
		clear: [
			'absolute end-0 bottom-0 inline-flex cursor-pointer items-center justify-center',
			'rounded-md [border:0] bg-transparent p-0 text-ui-muted hover:text-ui-foreground',
			focusRingInset,
		],
		/** What a required control says when the form found it empty: the error of a field (`fieldTheme`), under the trigger. */
		error: 'tone-danger mx-0 mt-1.5 mb-0 text-sm/[inherit] text-tone-11',
		/** The note of a list without options: `emptyText` of <UISelect>, or what the search of <UICombobox> found. */
		empty: selectNote,
	},
	variants: {
		disabled: {
			true: { base: 'cursor-not-allowed opacity-(--ui-opacity-disabled)' },
			false: '',
		},
		/** Whether the clear button shows: only then the trigger makes room for it. */
		clearable: {
			true: { base: 'relative' },
			false: '',
		},
		/**
		 * The size of the control, the same tokens as <UIInput>: the clear button is a square as tall as it. The trigger
		 * itself takes its height, padding and text from `inputTheme` (the component passes `size` to both).
		 */
		size: {
			xs: { clear: 'size-(--ui-control-height-xs)' },
			sm: { clear: 'size-(--ui-control-height-sm)' },
			md: { clear: 'size-(--ui-control-height-md)' },
			lg: { clear: 'size-(--ui-control-height-lg)' },
			xl: { clear: 'size-(--ui-control-height-xl)' },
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

/** The icon of the chevron and of the clear button for each size of the control: it grows with the text of the trigger. */
export const selectIconSizes = { xs: 'sm', sm: 'sm', md: 'md', lg: 'md', xl: 'md' } as const

/**
 * The maximum width of the box of the list of <UISelect> and <UICombobox>: a longer option wraps. The minimum of
 * `matchWidth` wins over it, so the list is never narrower than its trigger.
 */
export const selectListWidth = 'max-w-(--ui-select-list-max-width)'

/**
 * What the box of the list of <UISelect> adds to the content of <UIPopover>: its maximum width, and a list without
 * options paints nothing. Such is the one that `popovertarget` opens before the script arrives, or without it: an empty box
 * under the trigger would look like a broken list.
 */
export const selectPopover = `${selectListWidth} has-[[role=listbox]:empty]:hidden`

/**
 * Receta de `UISelect`, con los slots `base` (la raíz), `trigger` (el botón, que además toma el aspecto de campo de
 * `inputTheme`), `value`, `valueItem` (cada valor de un snippet `value`), `placeholder`, `chevron` (la flecha, que gira
 * con la lista abierta), `list` (el `role="listbox"`), `group`, `groupLabel`, `option`, `indicator` (la marca de la
 * opción elegida), `empty` (la nota de una lista sin opciones), `clear` y `error` (el mensaje de `required`), y las variantes `disabled`, `clearable` (si se ve el
 * botón de quitar) y `size` (el tamaño de ese botón, el mismo de `UIInput`), que el componente fija desde sus props.
 * La opción activa se pinta con el fondo de `--ui-active` y, mientras se maneja con el teclado, con su anillo; la
 * elegida lleva su marca, y una deshabilitada se atenúa. La caja flotante de la lista es el
 * contenido de un `UIPopover` (`popoverTheme`).
 *
 * @since 1.12.0 Los slots `placeholder`, `chevron`, `list`, `group`, `option` e `indicator`: la lista es propia.
 * @since 1.16.0 El slot `error` y la variante `size`; el slot `valueItem`, y `UICombobox` comparte la receta entera.
 * @since 2.2.0 El slot `empty`.
 * @example
 * ```ts
 * import { selectTheme } from '@meekojs/ui/theme'
 *
 * const { base, trigger, option } = selectTheme({ clearable: true })
 * ```
 */
export const selectTheme = defineTheme(selectRoot)

/** Variantes de la receta de `UISelect`, derivadas de `selectTheme`. */
export type SelectThemeProps = ThemeVariants<typeof selectTheme>
