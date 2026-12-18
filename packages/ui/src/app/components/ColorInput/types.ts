import type { ElementAttributes } from '@meekojs/meeko'

import type { UIFormField } from '../../types/forms'
import type { UIThemeProps } from '../../types/theme'
import type { UIInputSize } from '../Input/theme'
import type { colorInputTheme } from './theme'

/**
 * Una muestra de `<UIColorInput>`: un color que se elige de un solo gesto.
 *
 * @since 2.4.0
 * @example
 * ```ts
 * const swatches: UIColorSwatch[] = [{ value: '#ede6cf', label: 'Crema' }, { value: '#1b3a4b' }]
 * ```
 */
export interface UIColorSwatch {
	/** El color, `#rrggbb` (o `#rgb`, que se completa); uno que no lo sea no se muestra. Se compara y se guarda en minúsculas. */
	readonly value: string
	/** Nombre accesible de la muestra y su ayuda al pasar el puntero; sin él, su valor hexadecimal. */
	readonly label?: string
}

/**
 * Props de `<UIColorInput>`, un campo para elegir un color. Es un `<input type="color">` nativo (el selector del
 * sistema) con su valor en hexadecimal al lado y, con `swatches`, una fila de colores sugeridos que se eligen de un
 * gesto (cada una es un `<input type="radio">`: `Tab` entra al grupo y las flechas cambian de muestra, y cada una tiene
 * como nombre accesible su `label`). El `model` es un `string`: `#rrggbb` en minúsculas, o `""` si no hay color. El
 * selector del navegador no puede estar vacío (enseñaría negro), así que sin color dibuja una raya en su lugar y
 * el texto dice «Sin color»; con `clearable`, un botón vuelve a vaciarlo. Sin canal alfa. Se envía con `name`: un
 * `<input type="hidden">` lleva el valor, `""` incluido, y ni el selector ni las muestras entran en el envío. Dentro de
 * `<UIField>` o con `useForm`, funciona como `<UIInput>`: `bind:field` da el `id` (el del selector, que es lo
 * que nombra la etiqueta), el `name`, el valor, `aria-invalid` y `aria-describedby`. `required` no valida
 * un campo sin color; exígelo en el esquema de `useForm`. `class` llega a la fila; `ui` añade clases a sus slots:
 * `base`, `swatches`, `swatch`, `custom`, `pick`, `picker`, `value` y `clear`.
 *
 * @since 2.4.0
 * @example
 * ```html
 * <UIColorInput name="accent" model="accent" bind:swatches="[{ value: '#ede6cf', label: 'Crema' }]" clearable />
 * <UIField label="Color de la marca" bind:field="form.field('color')">
 *   <snippet name="default" params="id, describedBy">
 *     <UIColorInput bind:field="form.field('color')" bind:describedBy="describedBy" clearable />
 *   </snippet>
 * </UIField>
 * ```
 */
export type UIColorInputProps = Omit<ElementAttributes<'input'>, 'class' | 'size' | 'type' | 'value'> &
	UIThemeProps<
		typeof colorInputTheme,
		{
			/** Colores sugeridos, en una fila antes del selector; el que coincide con el valor queda marcado. */
			swatches?: readonly UIColorSwatch[]
			/** Muestra un botón que vacía el color mientras hay uno. */
			clearable?: boolean
			/** Alto del campo y tamaño de las muestras, de `xs` a `xl`, sobre los tokens `--ui-control-*`; `"md"` por defecto. */
			size?: UIInputSize
			/** Marca el campo como inválido. */
			invalid?: boolean
			/** Identificadores de los mensajes de ayuda. */
			describedBy?: string
			/** El campo de `useForm` (`form.field('x')`): su señal, un `string`, sustituye al modelo, y da el `id`, el `name`, `aria-invalid` y `aria-describedby` que no lleguen por props. */
			field?: UIFormField<string>
			/** Nombre accesible del grupo de muestras; por defecto, el mensaje `colorInput.swatches`. */
			swatchesLabel?: string
			/** Nombre accesible del botón que vacía el color; por defecto, el mensaje `colorInput.clear`. */
			clearLabel?: string
			/** Clases adicionales de la fila; equivale a `ui.base`. */
			class?: string
		}
	>
