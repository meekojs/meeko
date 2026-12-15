import type { UIThemeProps } from '../../types/theme'
import type { descriptionListTheme } from './theme'

/** Elemento de una lista de descripciones. @example const item: UIDescriptionItem = { label: 'Estado', value: 'Activo' } */
export interface UIDescriptionItem {
	/** Término, único dentro de la lista. */
	label: string
	/** Valor presentado por la aplicación. */
	value: string | number
	/** Contexto del valor. */
	detail?: string
	/** El valor es código o una ruta: se pinta en `<code>`, en monoespaciada. */
	code?: boolean
	/** Con `code`, texto de ayuda del valor, como un hash completo tras uno abreviado. */
	title?: string
	/** `lang` de la etiqueta, si está en otro idioma que el valor. */
	labelLang?: string
}

/**
 * Lista semántica de datos. `ui` añade clases a sus slots: `base`, `item`, `label`, `value`, `code` y `detail`.
 *
 * @example `<UIDescriptionList bind:items="facts" bind:columns="2" />`
 */
export type UIDescriptionListProps = UIThemeProps<
	typeof descriptionListTheme,
	{
		/** Datos en orden de lectura. */
		items: readonly UIDescriptionItem[]
		/**
		 * Columnas en espacios amplios; una en móvil. Acepta número o cadena, como `columns` de `<UIFieldGroup>`.
		 *
		 * @since 2.2.0 Acepta también la cadena.
		 */
		columns?: 1 | 2 | 3 | '1' | '2' | '3'
		/** Clases adicionales del elemento raíz; equivale a `ui.base`. */
		class?: string
	}
>
