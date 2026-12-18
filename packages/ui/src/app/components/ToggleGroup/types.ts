import type { UIThemeProps } from '../../types/theme'
import type { ToggleGroupModel, ToggleGroupType } from '../../utils/toggle-group'
import type { UIIconName } from '../IconButton/types'
import type { UIToggleColor, UIToggleRadius, UIToggleSize, UIToggleVariant } from '../Toggle/theme'
import type { toggleGroupTheme } from './theme'

export type { ToggleGroupModel, ToggleGroupType }

/**
 * Un conmutador de `<UIToggleGroup>`.
 *
 * @since 1.15.0
 * @example
 * ```ts
 * const items: UIToggleGroupItem<'bold' | 'italic'>[] = [
 * 	{ value: 'bold', label: 'Negrita', icon: 'M4 3h4a2.5 2.5 0 0 1 0 5H4zM4 8h4.5a2.5 2.5 0 0 1 0 5H4z' },
 * 	{ value: 'italic', label: 'Cursiva', disabled: true },
 * ]
 * ```
 */
export interface UIToggleGroupItem<Value extends string = string> {
	/** Identifica el conmutador: es el valor del modelo y su `key`. */
	readonly value: Value
	/** Texto del conmutador y, con `iconOnly`, su nombre accesible. */
	readonly label: string
	/** Icono antes del texto: el nombre de un icono del paquete (`UIIconName`) o el trazo `d` de un `<path>` de 16 por 16. */
	readonly icon?: UIIconName | (string & {})
	/** No se puede pulsar, y las flechas lo saltan. */
	readonly disabled?: boolean
	/**
	 * Contador de un filtro («Tienda web · 4»): una insignia atenuada, con cifras tabulares, tras el texto. El nombre
	 * accesible del botón lo incluye («Tienda web, 4»). Con el snippet `item` el contador es cosa del snippet: ni se dibuja ni se nombra.
	 *
	 * @since 2.0.0
	 */
	readonly count?: number
}

/**
 * Snippets de `<UIToggleGroup>`: `item` sustituye el contenido de cada conmutador (su icono y su texto) y recibe el
 * ítem y si está pulsado.
 *
 * @since 1.15.0
 * @example
 * ```html
 * <UIToggleGroup label="Alineación" bind:items="items">
 *   <snippet name="item" params="item, on"><UIIcon bind:name="item.value" /></snippet>
 * </UIToggleGroup>
 * ```
 */
export interface ToggleGroupSnippets<Value extends string = string> {
	/** El contenido de cada conmutador; sin él, su icono y su `label`. */
	item?: [item: UIToggleGroupItem<Value>, pressed: boolean]
}

/** Lo que nombra a un `<UIToggleGroup>`: un `aria-label` o un título visible al que apunta. */
type UIToggleGroupName =
	| {
			/** Nombre accesible del grupo: su `aria-label`. */
			readonly label: string
			readonly labelledBy?: never
	  }
	| {
			/** `id` de un título visible que nombra al grupo: su `aria-labelledby`. */
			readonly labelledBy: string
			readonly label?: never
	  }

/**
 * Props de `<UIToggleGroup>`, un grupo de botones de dos estados (`role="group"`, cada uno un
 * `<button aria-pressed>`) pegados como una sola pieza. Con `type="single"` (por defecto) hay uno pulsado como
 * máximo y el modelo `value` (`model:value`) es su valor o `undefined`; con `type="multiple"` puede haber
 * cualquier número y el modelo es la lista de valores, en el orden de `items`. Pulsar el elegido de un grupo
 * `single` lo suelta, salvo con `required`. Lanza `change` con el modelo nuevo. Es una barra de herramientas
 * (`Tab` entra al grupo, que tiene una sola parada, y las flechas de su `orientation`, `Inicio` y `Fin` mueven el
 * foco; `Espacio` e `Intro` pulsan), no un campo de formulario: no tiene `name` ni se envía. Para elegir una
 * opción en un formulario, `<UISegmentedControl>`. Cada conmutador se pinta con la receta de `<UIToggle>`
 * (`variant`, `color`, `size` y `radius`) y sin ellas es `outline` y `neutral`; pulsado toma el acento de su
 * superficie. Necesita un nombre: `label` o `labelledBy`. `ui` añade clases a sus slots: `base`, `item`, `icon` y `count`.
 *
 * @since 1.15.0
 * @example
 * ```html
 * <UIToggleGroup label="Formato" type="multiple" model:value="formats" bind:items="[{ value: 'bold', label: 'Negrita' }, { value: 'italic', label: 'Cursiva' }]" />
 * <UIToggleGroup label="Vista" required orientation="vertical" model:value="view" bind:items="views" on:change="save" />
 * ```
 */
export type UIToggleGroupProps<Value extends string = string, Type extends ToggleGroupType = 'single'> = UIThemeProps<
	typeof toggleGroupTheme,
	{
		/** Los conmutadores, en orden. */
		readonly items: readonly UIToggleGroupItem<Value>[]
		/** `single` (uno como máximo, por defecto) o `multiple` (cualquier número). Decide el tipo del modelo. */
		readonly type?: Type
		/** Con `type="single"`, pulsar el elegido no lo suelta: siempre queda uno elegido tras la primera elección. */
		readonly required?: boolean
		/** Dirección del grupo y de las flechas del teclado: `horizontal` (por defecto) o `vertical`. */
		readonly orientation?: 'horizontal' | 'vertical'
		/** Desactiva todos los conmutadores. */
		readonly disabled?: boolean
		/** Muestra sólo el icono de los ítems que lo tienen: su `label` es su nombre accesible. */
		readonly iconOnly?: boolean
		/**
		 * Tratamiento visual de los conmutadores; `"outline"` por defecto. `"underline"` (desde 2.4.0) no los pega: son
		 * pestañas sin paneles, con sólo una línea bajo el elegido y sin fondo al pasar el ratón ni al pulsar.
		 */
		readonly variant?: UIToggleVariant | 'underline'
		/** Color de los conmutadores; `"neutral"` por defecto, que pulsado toma el acento de la superficie. */
		readonly color?: UIToggleColor
		/** Tamaño de los conmutadores, de `xs` a `xl`; `"md"` por defecto. */
		readonly size?: UIToggleSize
		/** Radio de los extremos del grupo, de `none` a `full`; `"md"` por defecto. */
		readonly radius?: UIToggleRadius
		/** `id` del elemento raíz. */
		readonly id?: string
		/** Clases adicionales del elemento raíz; equivale a `ui.base`. */
		readonly class?: string
	}
> &
	UIToggleGroupName
