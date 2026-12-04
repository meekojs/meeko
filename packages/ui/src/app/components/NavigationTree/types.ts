import type { UINavigationLink } from '../../types/navigation'
import type { UIThemeProps } from '../../types/theme'
import type { navigationTreeTheme } from './theme'

/**
 * Un enlace de `<UINavigationTree>`.
 *
 * @since 1.8.0
 * @example
 * ```ts
 * const item: UINavigationTreeItem = { label: 'useSignal', to: '/docs/reference', code: true, featured: true }
 * ```
 */
export type UINavigationTreeItem = UINavigationLink & {
	/** Trazo SVG del icono, en una rejilla de 16 por 16; el snippet `icon` lo sustituye. */
	readonly icon?: string
	/** El texto es código: se pinta en monoespaciada y en una sola línea. */
	readonly code?: boolean
	/** Añade la etiqueta de destacado. */
	readonly featured?: boolean
	/** Otras rutas para las que este enlace también es el actual. */
	readonly aliases?: readonly string[]
}

/**
 * Un grupo de `<UINavigationTree>`.
 *
 * @since 1.8.0
 * @example
 * ```ts
 * const group: UINavigationTreeGroup = { title: 'Empezar', open: true, items: [{ label: 'Instalación', href: '/installation' }] }
 * ```
 */
export interface UINavigationTreeGroup {
	/** Título del grupo; sin él, los enlaces van sueltos y el grupo no se pliega. */
	readonly title?: string
	/** Trazo SVG del icono del grupo, en una rejilla de 16 por 16. */
	readonly icon?: string
	/** Enlaces del grupo. */
	readonly items: readonly UINavigationTreeItem[]
	/** Abierto al cargar; `true` por defecto. Un grupo con el enlace actual siempre empieza abierto. */
	readonly open?: boolean
}

/**
 * Props de `<UINavigationTree>`, la navegación lateral: grupos que se pliegan con `<details>` nativo,
 * enlace actual, iconos, código y destacados. Sus snippets son `item`, `icon` y `empty`. `ui` añade
 * clases a sus slots: `base`, `group`, `title`, `titleText`, `chevron`, `list`, `link`, `label` y `empty`.
 *
 * @since 1.8.0
 * @example
 * ```html
 * <UINavigationTree bind:groups="groups" bind:current="route.path.value" label="Documentación" />
 * ```
 */
export type UINavigationTreeProps = UIThemeProps<
	typeof navigationTreeTheme,
	{
		/** Grupos de enlaces. */
		readonly groups: readonly UINavigationTreeGroup[]
		/** Ruta actual, para marcar el enlace con `aria-current="page"`. */
		readonly current?: string
		/** `aria-label` de la navegación. */
		readonly label?: string
		/** Los grupos se pliegan; `true` por defecto. */
		readonly collapsible?: boolean
		/** Etiqueta de un enlace con `featured`. */
		readonly featuredLabel?: string
		/** Mensaje sin grupos; el snippet `empty` lo sustituye. */
		readonly emptyText?: string
		/** Clases adicionales del elemento raíz; equivale a `ui.base`. */
		readonly class?: string
	}
>
