import type { ReadonlySignal, Signal } from '@meekojs/meeko'

import type { UIVariantSlots } from '../../types/theme'
import type { UIInputColor, UIInputRadius, UIInputSize, UIInputVariant } from '../Input/types'
import type { PopoverPlacement } from '../Popover/types'
import type { selectTheme } from './theme'

/**
 * Valor del modelo de `<UISelect>`: la opción elegida o `null` y, con `multiple`, un array de opciones. Se infiere
 * del tipo de `options` y de `multiple`.
 * @since 1.8.0
 * @since 1.16.0 El parámetro `Multiple`.
 * @example
 * ```ts
 * const color = signal<SelectModel<string>>(null);     // string | null
 * const tags = signal<SelectModel<string, true>>([]);  // string[]
 * ```
 */
export type SelectModel<T, Multiple extends boolean = false> = Multiple extends true ? T[] : T | null

/**
 * Estado de una opción de `<UISelect>`, el segundo parámetro del snippet `option`. La opción elegida ya lleva
 * su marca al final: `state.selected` sirve para cambiar su contenido.
 * @since 1.8.0
 * @example
 * ```html
 * <snippet name="option" params="user, state">{user.name} <small if:when="state.disabled">No disponible</small></snippet>
 * ```
 */
export interface SelectOptionState {
	/** La opción está elegida. */
	readonly selected: boolean
	/** No se puede elegir. */
	readonly disabled: boolean
}

/**
 * Snippets de `<UISelect>`, tipados con el tipo de sus opciones.
 * @since 1.8.0
 * @since 1.12.0 `value` y `group` pintan lo mismo en todos los navegadores: la lista ya no es la del navegador.
 * @example
 * ```html
 * <UISelect model="user" bind:options="users.value" by="id">
 *   <snippet name="option" params="user">{user.name}</snippet>
 *   <snippet name="value" params="user">{user.name}</snippet>
 * </UISelect>
 * ```
 */
export interface SelectSnippets<T> {
	/** Contenido de cada opción de la lista; sin él, su etiqueta. */
	option?: [option: T, state: SelectOptionState]
	/** Cómo se muestra cada valor elegido en el disparador; sin él, las etiquetas separadas por comas. */
	value?: [option: T]
	/** Encabezado de un grupo de `groupBy`; sin él, su nombre. */
	group?: [name: string]
}

/**
 * Lo que `<UISelect>` y `<UICombobox>` leen de `form.field('x')` de `useForm`: el `id`, el `name`, la señal del
 * valor, `invalid` y `describedBy`. Un `FormField` lo cumple.
 * @since 1.8.0
 * @example
 * ```html
 * <UISelect bind:field="form.field('color')" bind:options="colors" />
 * ```
 */
export interface SelectField<Value> {
	/** `id` del disparador, para el `<label for>` del campo. */
	readonly id: string
	/** `name` con el que se envía al `<form>`. */
	readonly name: string
	/** La señal del campo, que sustituye al modelo. */
	readonly value: Signal<Value>
	/** `true` si el campo tiene un error: `aria-invalid="true"`. */
	readonly invalid: ReadonlySignal<boolean>
	/**
	 * Primer mensaje de error del campo, si lo hay (`form.field('x')` lo da): con él, `required` no añade el suyo.
	 *
	 * @since 1.16.0
	 */
	readonly error?: ReadonlySignal<string | undefined>
	/** `aria-describedby` del disparador, el mensaje de error mientras lo hay. */
	readonly describedBy: ReadonlySignal<string | undefined>
}

/** Clave de texto de un tipo de objeto; `never` para un primitivo. */
export type SelectKey<T> = T extends object ? keyof T & string : never

/**
 * Lo que `<UISelect>` y `<UICombobox>` tienen en común.
 * @since 1.8.0
 * @example
 * ```ts
 * const shared: SelectBaseProps<string> = { options: ['a', 'b'], placeholder: 'Elige', clearable: true }
 * ```
 */
export interface SelectBaseProps<T> {
	/** Las opciones, primitivos u objetos. Es reactiva: una lista nueva actualiza la lista abierta. */
	readonly options: readonly T[]
	/** Cómo se comparan las opciones con el valor: una clave (`by="id"`) o una función; por defecto, `Object.is`. */
	readonly by?: SelectKey<T> | ((a: T, b: T) => boolean)
	/** Etiqueta de cada opción: una clave o una función; por defecto, el texto del primitivo o `label`/`name` del objeto. */
	readonly labelBy?: SelectKey<T> | ((option: T) => string)
	/** Qué opciones están deshabilitadas: una clave o una función; por defecto, las que tienen `disabled: true`. */
	readonly disabledBy?: SelectKey<T> | ((option: T) => boolean)
	/** Grupo de cada opción, con un encabezado por grupo: una clave (`groupBy="category"`) o una función. */
	readonly groupBy?: SelectKey<T> | ((option: T) => string | undefined)
	/** Texto del disparador sin valor elegido. */
	readonly placeholder?: string
	/** `name` con el que se envía al `<form>`. */
	readonly name?: string
	/** Exige un valor al enviar el `<form>`. */
	readonly required?: boolean
	/** Deshabilita el control; no se envía con el `<form>`. */
	readonly disabled?: boolean
	/**
	 * Añade un botón junto al disparador que quita la selección y devuelve el foco al disparador. Sólo se
	 * muestra mientras hay algo elegido.
	 */
	readonly clearable?: boolean
	/** `aria-label` del botón de `clearable`; por defecto, `select.clear` de `ui.messages` («Quitar selección» en español). */
	readonly clearLabel?: string
	/** `id` del disparador, para un `<label for>`; por defecto, el del campo o uno de `useId`. */
	readonly id?: string
	/** `aria-label` del disparador y de la lista, sin `<label>`. */
	readonly label?: string
	/** `aria-describedby` del disparador. */
	readonly describedBy?: string
	/** Marca el disparador con `aria-invalid="true"`. */
	readonly invalid?: boolean
	/**
	 * Tratamiento visual del disparador, el de `<UIInput>`: `outline` (el campo de siempre), `surface`, `soft` o
	 * `ghost`; `"outline"` por defecto, o `ui.defaults.select` (`ui.defaults.combobox`).
	 *
	 * @since 1.16.0
	 */
	readonly variant?: UIInputVariant
	/**
	 * Color del fondo y del texto del disparador, el de `<UIInput>`; `"neutral"` por defecto. El borde sigue siendo
	 * el de los controles de su contexto.
	 *
	 * @since 1.16.0
	 */
	readonly color?: UIInputColor
	/**
	 * Alto y relleno del disparador, de `xs` a `xl`, sobre los tokens `--ui-control-*` y con el mismo alto y texto que
	 * un `<UIInput>` de ese tamaño; el botón de `clearable` y la flecha lo siguen. `"md"` por defecto.
	 *
	 * @since 1.16.0
	 */
	readonly size?: UIInputSize
	/**
	 * Radio del contorno del disparador, de `none` a `full`; `"md"` por defecto.
	 *
	 * @since 1.16.0
	 */
	readonly radius?: UIInputRadius
	/** Clases del elemento raíz. */
	readonly class?: string
	/** Clases de la caja flotante de la lista, el contenido del `<UIPopover>`. */
	readonly listClass?: string
	/**
	 * Superficie de un color cualquiera (un color CSS: `#7c3aed`, `oklch(…)`, `var(--marca)`) en lugar de la
	 * superficie elevada de la caja de la lista, el contenido del `<UIPopover>`. Va en `--ui-surface-source`.
	 *
	 * @since 1.15.0
	 * @example `<UISelect surface="#7c3aed" … />`
	 */
	readonly surface?: string
	/** Dónde se abre la lista; `"bottom-start"` por defecto. */
	readonly placement?: PopoverPlacement
	/** Separación en píxeles entre el disparador y la lista; por defecto, 4 en `<UISelect>` y 0 en `<UICombobox>`. */
	readonly offset?: number
}

/** What a searched list says to a screen reader: nothing, loading, nothing found or how many options are left. */
export type SelectStatus = { readonly state: 'off' } | { readonly state: 'loading' } | { readonly state: 'empty' } | { readonly state: 'results'; readonly count: number }

/** The message of the type error for a prop of `<UICombobox>` on `<UISelect>`: a string nobody passes by chance. */
type OnlyInCombobox<Prop extends string> = `UISelect no busca: usa <UICombobox ${Prop}>`

/**
 * Props de la etiqueta propia `<UISelect>`, un botón que abre una lista propia (`role="listbox"`) sobre
 * `<UIPopover>`, con el patrón de combobox de sólo selección: se ve y se maneja igual en todos los
 * navegadores, y un `<input type="hidden">` envía su valor con el `<form>`. Con `multiple` cada opción se alterna,
 * la lista sigue abierta y el modelo es un array. `T` es el tipo de cada opción y `Multiple`, si se eligen varias;
 * los dos se infieren de la etiqueta. Para buscar o filtrar en un servidor, usa `<UICombobox>`: esas props aquí son
 * un error de tipos. `ui` añade clases a sus partes: `base` (la raíz), `trigger` (el botón), `value`, `valueItem`,
 * `placeholder`, `chevron` (la flecha), `list` (el `role="listbox"`), `group`, `groupLabel`, `option`, `indicator`
 * (la marca de la opción elegida), `clear` y `error`. Se autoimporta en `app/`.
 * @since 1.8.0
 * @since 1.12.0 Deja de ser un `<select>` nativo: la lista es propia y sus opciones se crean al abrirla, `ui`
 * gana los slots `placeholder`, `chevron`, `list`, `group`, `option` e `indicator`, `listClass` va en la caja
 * flotante de la lista y un `reset` del formulario devuelve el valor con el que se montó.
 * @since 1.16.0 `multiple` y `max`.
 * @example
 * ```html
 * <UISelect model="color" bind:options="colors" placeholder="Elige un color" name="color" />
 * <UISelect model="tags" multiple bind:options="tags" bind:max="3" />
 * ```
 */
export interface UISelectProps<T, Multiple extends boolean = false> extends SelectBaseProps<T>, UIVariantSlots<typeof selectTheme> {
	/** El campo de `useForm` (`form.field('x')`): su `id`, su `name`, su valor, `aria-invalid` y `aria-describedby`. */
	readonly field?: SelectField<SelectModel<T, Multiple>>
	/**
	 * Con `true`, el modelo es un array, cada opción se alterna y la lista sigue abierta al elegir.
	 *
	 * @since 1.16.0
	 */
	readonly multiple?: Multiple
	/**
	 * Con `multiple`, cuántas opciones se pueden elegir como mucho; el resto se deshabilita al llegar.
	 *
	 * @since 1.16.0
	 */
	readonly max?: number
	/**
	 * Texto de la caja cuando no hay opciones, como `emptyText` de `<UITable>`; sin él, `select.noOptions` de `ui.messages`
	 * («No hay opciones» en español).
	 *
	 * @since 2.2.0
	 * @example `<UISelect model="number" bind:options="numbers.value" emptyText="Elige primero una oferta" />`
	 */
	readonly emptyText?: string
	/** No existe aquí: usa `<UICombobox searchable>`. */
	readonly searchable?: OnlyInCombobox<'searchable'>
	/** No existe aquí: usa `<UICombobox filter>`. */
	readonly filter?: OnlyInCombobox<'filter'>
	/** No existe aquí: el estado de carga es de `<UICombobox filter>`. */
	readonly loading?: OnlyInCombobox<'filter'>
}

/** The props as the controller reads them: the field's value of any type. */
export type SelectSettings<T> = Omit<UISelectProps<T, boolean>, 'field'> & {
	readonly field?: Omit<SelectField<unknown>, 'value'> & { readonly value: { value: unknown } }
}

/** What the helpers of the options read. */
export type SelectOptionSettings<T> = Pick<SelectBaseProps<T>, 'by' | 'labelBy' | 'disabledBy' | 'groupBy'>

/** An option as the list renders it. */
export interface SelectEntry<T> {
	readonly option: T
	/** Position in the list as shown, grouped: the index that the keyboard moves. */
	readonly index: number
	readonly key: string
	readonly id: string
	readonly label: string
	readonly disabled: boolean
	/** The entry that creates the text being searched (`creatable` of `<UICombobox>`): `option` is that text. */
	readonly create?: true
}

/** A group of the list; the one of the options without a group has no name. */
export interface SelectGroup<T> {
	readonly key: string
	readonly name: string | undefined
	readonly id: string | undefined
	readonly entries: readonly SelectEntry<T>[]
}
