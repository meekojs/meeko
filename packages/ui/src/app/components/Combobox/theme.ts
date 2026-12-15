// The look of <UICombobox>: the recipe of <UISelect> (../Select/theme.ts), its trigger, chevron, list and marks, with the
// chips of a searchable multiple combobox over its field and the notes of a search. Its trigger is a field, painted with
// `inputTheme` of ../Input/theme.ts. Each property is set by one part only.
import type { ThemeVariants } from '../../utils/theme'

import { defineTheme } from '../../utils/theme'
import { selectNote, selectRoot } from '../Select/theme'

/**
 * Receta de `UICombobox`, la de `UISelect` (`selectTheme`) con los slots `chips` y `chip` (los valores de una búsqueda
 * múltiple, sobre su campo), `loading` y `empty`, y, con `searchable`, `field` (la caja del campo, su flecha y su botón de quitar), `arrow` y `arrowIcon` (la flecha, que gira con la lista abierta): `base`, `trigger`, `value`, `valueItem`, `placeholder`, `chevron`,
 * `list`, `group`, `groupLabel`, `option`, `indicator`, `clear` y `error`, y las variantes `disabled`, `clearable`,
 * `size` y `searchable` (un campo de texto en lugar de un botón), que el componente fija desde sus props.
 *
 * @since 2.2.0 Los slots `field`, `arrow` y `arrowIcon`: una búsqueda lleva la flecha de `UISelect`.
 * @since 1.16.0 El slot `error` y la variante `size`; los slots `valueItem`, `chevron` e `indicator`; `values` queda obsoleto.
 * @example
 * ```ts
 * import { comboboxTheme } from '@meekojs/ui/theme'
 *
 * const { option } = comboboxTheme()
 * ```
 */
export const comboboxTheme = defineTheme({
	...selectRoot,
	slots: {
		...selectRoot.slots,
		/** @deprecated The values of a `value` snippet now share the `value` slot, each in a `valueItem`; kept on that span. */
		values: '',
		/** The chips of a searchable multiple combobox, over its field. */
		chips: 'mb-1.5 flex flex-wrap gap-1.5',
		chip: 'rounded-full border-(length:--ui-border-width) border-solid border-ui-border bg-ui-control px-2 py-0.5 text-sm/[inherit]',
		loading: selectNote,
		/** A searchable control holds its field, its arrow and its clear button in one box, so they sit on the field and not on a message under it. */
		field: 'relative block',
		/** The arrow of a searchable control, as the one of <UISelect>: for the pointer only, it is not read or focused. */
		arrow: 'absolute end-0 bottom-0 inline-flex cursor-pointer items-center justify-center text-ui-muted group-data-disabled/select:pointer-events-none',
		/** The chevron of that arrow: it turns while the list is open, as the one of the trigger of <UISelect>. */
		arrowIcon: 'transition-[rotate] duration-(--ui-duration-base) ease-out group-data-open/select:rotate-180 motion-reduce:transition-none motion-reduce:duration-0',
	},
	variants: {
		...selectRoot.variants,
		/** A searchable trigger is a text field: the caret, not the pointer of a button. */
		searchable: {
			true: { trigger: 'cursor-text' },
			false: '',
		},
	},
	/**
	 * A searchable control always has its arrow, a square as tall as it at its end, and the clear button goes beside it:
	 * the field leaves the room of both.
	 */
	compoundVariants: [
		...selectRoot.compoundVariants,
		{ searchable: true, size: 'xs', class: { arrow: 'size-(--ui-control-height-xs)', trigger: 'pe-(--ui-control-height-xs)' } },
		{ searchable: true, size: 'sm', class: { arrow: 'size-(--ui-control-height-sm)', trigger: 'pe-(--ui-control-height-sm)' } },
		{ searchable: true, size: 'md', class: { arrow: 'size-(--ui-control-height-md)', trigger: 'pe-(--ui-control-height-md)' } },
		{ searchable: true, size: 'lg', class: { arrow: 'size-(--ui-control-height-lg)', trigger: 'pe-(--ui-control-height-lg)' } },
		{ searchable: true, size: 'xl', class: { arrow: 'size-(--ui-control-height-xl)', trigger: 'pe-(--ui-control-height-xl)' } },
		{ searchable: true, clearable: true, size: 'xs', class: { clear: 'end-(--ui-control-height-xs)', trigger: 'pe-[calc(var(--ui-control-height-xs)*2)]' } },
		{ searchable: true, clearable: true, size: 'sm', class: { clear: 'end-(--ui-control-height-sm)', trigger: 'pe-[calc(var(--ui-control-height-sm)*2)]' } },
		{ searchable: true, clearable: true, size: 'md', class: { clear: 'end-(--ui-control-height-md)', trigger: 'pe-[calc(var(--ui-control-height-md)*2)]' } },
		{ searchable: true, clearable: true, size: 'lg', class: { clear: 'end-(--ui-control-height-lg)', trigger: 'pe-[calc(var(--ui-control-height-lg)*2)]' } },
		{ searchable: true, clearable: true, size: 'xl', class: { clear: 'end-(--ui-control-height-xl)', trigger: 'pe-[calc(var(--ui-control-height-xl)*2)]' } },
	],
	defaultVariants: { ...selectRoot.defaultVariants, searchable: false },
})

/** Variantes de la receta de `UICombobox`, derivadas de `comboboxTheme`. */
export type ComboboxThemeProps = ThemeVariants<typeof comboboxTheme>
