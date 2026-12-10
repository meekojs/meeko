import type { ElementAttributes } from '@meekojs/meeko'

import type { UILinkTargetProps } from '../../types/action'
import type { UIThemeProps } from '../../types/theme'
import type { UILinkAnchorProps, UILinkOptionalRouteProps, UILinkRouteProps } from '../Link/types'
import type { itemTheme, UIItemColor } from './theme'

export type { UIItemColor }

/** Un `<UIItem>` con `href` o `to`: su título es un enlace, no un botón. */
interface UIItemLinkProps {
	readonly type?: undefined
}

/** Un `<UIItem>` sin destino: no es un enlace ni un botón. */
interface UIItemStaticProps {
	readonly href?: undefined
	readonly to?: undefined
	readonly params?: undefined
	readonly search?: undefined
	readonly resolve?: undefined
	readonly type?: undefined
}

/** Un `<UIItem type="button">`: su título es un botón que se extiende sobre la fila y emite `click`. */
interface UIItemButtonProps {
	/**
	 * Con `"button"`, el título es un `<button type="button">` que se extiende sobre la fila y emite `click`: una lista
	 * de la que se elige una fila. Excluye `href` y `to`.
	 *
	 * @since 1.16.0
	 */
	readonly type: 'button'
	readonly href?: undefined
	readonly to?: undefined
	readonly params?: undefined
	readonly search?: undefined
	readonly resolve?: undefined
}

/**
 * Snippets de `<UIItem>`: `media` es el icono, el avatar o la imagen del principio; `title`, `description` y `meta`
 * sustituyen o acompañan al texto; `default` es contenido libre bajo la descripción; `footer`, el pie de la columna de
 * texto, y `actions`, los botones o enlaces del final.
 *
 * @since 1.15.0
 * @example
 * ```html
 * <UIItem title="Ana Pérez">
 * 	<snippet name="media"><UIAvatar name="Ana Pérez" /></snippet>
 * 	<snippet name="meta"><time datetime="2026-12-01">1 dic</time></snippet>
 * 	<snippet name="actions"><UIButton size="sm" variant="outline">Invitar</UIButton></snippet>
 * </UIItem>
 * ```
 */
export interface ItemSnippets {
	/** El medio de la fila: un `<UIAvatar>`, un icono (`<UIIcon>`) o una `<img>`, en una caja del tamaño de `size`. */
	media?: []
	/**
	 * Título con marcado; sustituye a `title`. Con destino va dentro del enlace o del botón: no pongas otro enlace.
	 *
	 * @since 1.16.0
	 */
	title?: []
	/**
	 * Metadatos junto al título (una fecha, un contador, un `<UIBadge>`); pasan debajo cuando no caben.
	 *
	 * @since 1.16.0
	 */
	meta?: []
	/**
	 * Descripción con marcado (un enlace, un `<time>`); sustituye a `description`.
	 *
	 * @since 1.16.0
	 */
	description?: []
	/** Contenido libre bajo la descripción, por encima del enlace: puede llevar controles. */
	default?: []
	/**
	 * Pie de la columna de texto, en fila: badges o enlaces secundarios, por encima del enlace de la fila.
	 *
	 * @since 1.16.0
	 */
	footer?: []
	/** Las acciones de la fila: botones o enlaces, fuera del enlace de la fila. */
	actions?: []
}

/**
 * Props de `<UIItem>`, una fila de contenido: un medio (icono, avatar o imagen), un título con sus metadatos, una
 * descripción, un pie y unas acciones. Con `href` (cualquier URL) o `to` (una ruta de la aplicación con `params` y
 * `search` tipados, que navega con `<MeekoLink>`), como `<UILink>`, la fila entera es un enlace: el título es el enlace,
 * que se extiende sobre la fila, y su nombre accesible es el título. Con `type="button"` el título es un botón que emite
 * `click`, para una lista de la que se elige una fila; `selected` la marca (`aria-current="true"` en un enlace,
 * `aria-pressed` en un botón) y `color` tiñe esa selección. Sus acciones, su pie y su contenido libre quedan por encima,
 * fuera del enlace, así que no se anidan interactivos y siguen siendo clicables. Es un `<div>`, un `<li>` con `as="li"`,
 * que va dentro de un `<UIItemGroup>`, o un `<article>`. El título es un `<p>`, o el encabezado de `headingLevel`. Su
 * aspecto es la receta `itemTheme` de `@meekojs/ui/theme`; `ui` añade clases a sus slots: `base`, `media`, `content`,
 * `header`, `title`, `link`, `meta`, `description`, `extra`, `footer` y `actions`. Los demás atributos, como `id` o
 * `aria-*`, llegan a la fila.
 *
 * @since 1.15.0
 * @example
 * ```html
 * <UIItem title="Ana Pérez" description="Diseño" variant="outline">
 * 	<snippet name="media"><UIAvatar name="Ana Pérez" /></snippet>
 * 	<snippet name="actions"><UIButton size="sm" variant="outline">Invitar</UIButton></snippet>
 * </UIItem>
 * <UIItem to="/users/[id]" bind:params="{ id: user.id }" bind:title="user.name" bind:description="user.role" />
 * <UIItem as="li" type="button" color="primary" bind:title="chat.name" bind:selected="chat.id === current.value" on:click="() => open(chat)" />
 * ```
 */
export type UIItemProps = ((UILinkAnchorProps & UIItemLinkProps) | (UILinkRouteProps & UIItemLinkProps) | (UILinkOptionalRouteProps & UIItemLinkProps) | UIItemButtonProps | UIItemStaticProps) &
	UILinkTargetProps &
	Omit<ElementAttributes<'div'>, 'class' | 'color' | 'title' | 'type'> &
	UIThemeProps<
		typeof itemTheme,
		{
			/**
			 * Con `href` o `to`, precarga los datos de la ruta al pasar el puntero (`data-meeko-prefetch="data"`), como
			 * `prefetch` de `<UILink>`.
			 *
			 * @since 1.16.0
			 */
			readonly prefetch?: 'data'
			/** Texto principal de la fila; con `href`, `to` o `type="button"`, el del enlace o el botón. El snippet `title` lo sustituye. */
			readonly title?: string
			/** Texto de apoyo, bajo el título. El snippet `description` lo sustituye. */
			readonly description?: string
			/** Tratamiento: `default`, sin fondo ni borde, `outline`, con borde, o `muted`, con un fondo discreto; `"default"` por defecto. */
			readonly variant?: 'default' | 'outline' | 'muted'
			/** Tamaño: `sm` (compacto), `md` o `lg`, la fila holgada de una lista editorial; `"md"` por defecto. */
			readonly size?: 'sm' | 'md' | 'lg'
			/**
			 * Disposición del texto: `row`, en una columna, o `split`, el título a la izquierda y la descripción, el contenido
			 * libre y el pie a la derecha desde `sm`; `"row"` por defecto.
			 *
			 * @since 1.16.0
			 */
			readonly orientation?: 'row' | 'split'
			/**
			 * Aspecto del medio: `default`, una caja del tamaño de `size` en texto atenuado; `plain`, a su tamaño y en el color
			 * del texto; `icon`, un chip cuadrado con borde, para un número o un icono, o `avatar`, un recorte redondo;
			 * `"default"` por defecto.
			 *
			 * @since 1.16.0
			 */
			readonly mediaVariant?: 'default' | 'plain' | 'icon' | 'avatar'
			/**
			 * Marca la fila como la elegida, con el fondo de la selección. Con `href` o `to` el enlace lleva
			 * `aria-current="true"`, y con `type="button"` el botón lleva `aria-pressed`; sin la prop, ninguno de los dos.
			 *
			 * @since 1.16.0
			 */
			readonly selected?: boolean
			/**
			 * Color de la selección: `primary`, `secondary`, `neutral`, `success`, `info`, `warning`, `danger` o `auto`. Sin
			 * él, una fila elegida usa el fondo neutro de la selección.
			 *
			 * @since 1.16.0
			 */
			readonly color?: UIItemColor
			/**
			 * Nivel del encabezado (`2` a `6`) del título, para que cada fila aparezca en la lista de encabezados. Sin él, el
			 * título es un `<p>`: elige el nivel que sigue al de la sección donde está la lista.
			 *
			 * @since 1.16.0
			 */
			readonly headingLevel?: 2 | 3 | 4 | 5 | 6
			/**
			 * Elemento de la fila: `div`, `li` o `article`; `"div"` por defecto. Dentro de un `<UIItemGroup>` o de un `<ul>`
			 * propio, `li`.
			 */
			readonly as?: 'div' | 'li' | 'article'
			/** Clases adicionales de la fila; equivale a `ui.base`. */
			readonly class?: string
		}
	>
