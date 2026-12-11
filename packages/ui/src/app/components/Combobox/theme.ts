// The look of <UICombobox>: the recipe of <UISelect> (../Select/theme.ts), its trigger, chevron, list and marks, with the
// chips of a searchable multiple combobox over its field and the notes of a search. Its trigger is a field, painted with
// `inputTheme` of ../Input/theme.ts. Each property is set by one part only.
import type { ThemeVariants } from '../../utils/theme'

import { defineTheme } from '../../utils/theme'
import { selectNote, selectRoot } from '../Select/theme'

/**
 * Receta de `UICombobox`, la de `UISelect` (`selectTheme`) con los slots `chips` y `chip` (los valores de una búsqueda
 * múltiple, sobre su campo), `loading` y `empty`: `base`, `trigger`, `value`, `valueItem`, `placeholder`, `chevron`,
 * `list`, `group`, `groupLabel`, `option`, `indicator`, `clear` y `error`, y las variantes `disabled`, `clearable`,
 * `size` y `searchable` (un campo de texto en lugar de un botón), que el componente fija desde sus props.
 *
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
		empty: selectNote,
	},
	variants: {
		...selectRoot.variants,
		/** A searchable trigger is a text field: the caret, not the pointer of a button. */
		searchable: {
			true: { trigger: 'cursor-text' },
			false: '',
		},
	},
	defaultVariants: { ...selectRoot.defaultVariants, searchable: false },
})

/** Variantes de la receta de `UICombobox`, derivadas de `comboboxTheme`. */
export type ComboboxThemeProps = ThemeVariants<typeof comboboxTheme>
