import type { ElementAttributes } from '@meekojs/meeko'

import type { UIBrand, UINavigationLink } from '../../types/navigation'
import type { UIThemeProps } from '../../types/theme'
import type { UIContainerGutter, UIContainerSize } from '../Container/types'
import type { footerTheme } from './theme'

/**
 * Un enlace de `<UIFooter>`, de una columna o de la fila legal, con un icono opcional tras el texto.
 *
 * @since 1.16.0
 * @example
 * ```ts
 * const item: UIFooterItem = { label: 'Contacto', to: '/contacto', icon: 'M5 11 11 5M6 5h5v5', strong: true }
 * ```
 */
export type UIFooterItem = UINavigationLink & {
	/**
	 * Trazo SVG del icono, en una rejilla de 16 por 16, tras el texto y del tamaño del texto. El snippet `icon` lo
	 * sustituye: con él, `icon` puede ser cualquier texto que el snippet entienda, como el nombre de un icono.
	 *
	 * @since 1.16.0
	 */
	readonly icon?: string
	/**
	 * Destaca el enlace con el peso medio, el del título de su columna: para la acción principal del pie.
	 *
	 * @since 1.16.0
	 */
	readonly strong?: boolean
}

/**
 * Una columna de enlaces de `<UIFooter>`.
 *
 * @since 1.8.0
 * @example
 * ```ts
 * const group: UIFooterGroup = { title: 'Recursos', items: [{ label: 'Guía', to: '/docs' }] }
 * ```
 */
export interface UIFooterGroup {
	/** Título de la columna. */
	readonly title: string
	/**
	 * Texto entre el título y los enlaces.
	 *
	 * @since 1.16.0
	 * @example `{ title: 'Conversemos', description: 'Cuéntanos tu proyecto.', items: [{ label: 'Contacto', to: '/contacto' }] }`
	 */
	readonly description?: string
	/** Enlaces de la columna. */
	readonly items: readonly UIFooterItem[]
}

/**
 * Props de `<UIFooter>`: marca y descripción, columnas de enlaces (`groups`), una fila de enlaces
 * (`items`) y una línea legal. Sus snippets son `brand`, `about`, `actions`, `legal` e `icon` (el icono de
 * un enlace, con el enlace). `ui` añade clases a sus slots: `base`, `inner`, `about`, `actions`, `groups`,
 * `title`, `groupDescription`, `list`, `link` (cada enlace de las columnas y de la fila), `icon`, `legal`,
 * `legalText` (el contenido del snippet `legal`) y `legalNav`. Desde `1.16`, los demás atributos (`id`,
 * `data-*`, `aria-*`…) llegan al `<footer>`.
 *
 * @since 1.8.0
 * @example
 * ```html
 * <UIFooter bind:brand="brand" description="Un framework con SSR." bind:groups="groups">
 * 	<snippet name="legal">MIT</snippet>
 * </UIFooter>
 * ```
 */
export type UIFooterProps = Omit<ElementAttributes<'footer'>, 'class'> &
	UIThemeProps<
		typeof footerTheme,
		{
			/** Marca; el snippet `brand` la sustituye. */
			readonly brand?: UIBrand
			/** Texto bajo la marca; el snippet `about` lo sustituye. */
			readonly description?: string
			/** Columnas de enlaces. */
			readonly groups?: readonly UIFooterGroup[]
			/** Fila de enlaces, sin columnas. */
			readonly items?: readonly UIFooterItem[]
			/** `aria-label` de la navegación de las columnas. */
			readonly label?: string
			/**
			 * `aria-label` de la fila de enlaces `items`, que es otra navegación y necesita su propio nombre. Por
			 * defecto, «Enlaces legales»; sin `groups`, la fila usa `label`.
			 *
			 * @since 1.16.0
			 */
			readonly legalLabel?: string
			/** Ancho máximo del contenido, como en `<UIContainer>`; `"2xl"` por defecto, el de `<UILayoutDocs>`. */
			readonly width?: UIContainerSize
			/**
			 * Nombre anterior de `width`; `width` gana.
			 *
			 * @deprecated Usa `width`; `size` desaparece en la 3.0.
			 */
			readonly size?: UIContainerSize
			/**
			 * Margen lateral del contenido, como en `<UIContainer>`; `"md"` por defecto. `"none"` deja el margen a
			 * las clases de `ui.inner`.
			 *
			 * @since 1.16.0
			 * @example `<UIFooter width="xl" gutter="none" bind:ui="{ inner: 'w-[calc(100%-2rem)]' }" />`
			 */
			readonly gutter?: UIContainerGutter
			/** Clases adicionales del elemento raíz; equivale a `ui.base`. */
			readonly class?: string
		}
	>
