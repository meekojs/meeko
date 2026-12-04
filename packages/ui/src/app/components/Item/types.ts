import type { ElementAttributes } from '@meekojs/meeko'

import type { UILinkTargetProps } from '../../types/action'
import type { UIThemeProps } from '../../types/theme'
import type { UILinkAnchorProps, UILinkRouteProps } from '../Link/types'
import type { itemTheme } from './theme'

/** Un `<UIItem>` sin destino: no es un enlace. */
interface UIItemStaticProps {
	readonly href?: undefined
	readonly to?: undefined
	readonly params?: undefined
	readonly search?: undefined
	readonly resolve?: undefined
}

/**
 * Snippets de `<UIItem>`: `media` es el icono, el avatar o la imagen del principio, `default` es contenido libre bajo la
 * descripción y `actions`, los botones o enlaces del final.
 *
 * @since 1.15.0
 * @example
 * ```html
 * <UIItem title="Ana Pérez">
 * 	<snippet name="media"><UIAvatar name="Ana Pérez" /></snippet>
 * 	<snippet name="actions"><UIButton size="sm" variant="outline">Invitar</UIButton></snippet>
 * </UIItem>
 * ```
 */
export interface ItemSnippets {
	/** El medio de la fila: un `<UIAvatar>`, un icono (`<UIIcon>`) o una `<img>`, en una caja del tamaño de `size`. */
	media?: []
	/** Contenido libre bajo la descripción, por encima del enlace: puede llevar controles. */
	default?: []
	/** Las acciones de la fila: botones o enlaces, fuera del enlace de la fila. */
	actions?: []
}

/**
 * Props de `<UIItem>`, una fila de contenido: un medio (icono, avatar o imagen), un título con su descripción y unas
 * acciones. Con `href` (cualquier URL) o `to` (una ruta de la aplicación con `params` y `search` tipados, que navega con
 * `<MeekoLink>`), como `<UILink>`, la fila entera es un enlace: el título es el enlace, que se extiende sobre la fila, y su
 * nombre accesible es el título. Sus acciones y su contenido libre quedan por encima, fuera del enlace, así que no se
 * anidan interactivos y siguen siendo clicables. Es un `<div>`, o un `<li>` con `as="li"`, que va dentro de un
 * `<UIItemGroup>`. Su aspecto es la receta `itemTheme` de `@meekojs/ui/theme`; `ui` añade clases a sus slots: `base`, `media`,
 * `content`, `title`, `link`, `description`, `extra` y `actions`. Los demás atributos, como `id` o `aria-*`, llegan a la
 * fila.
 *
 * @since 1.15.0
 * @example
 * ```html
 * <UIItem title="Ana Pérez" description="Diseño" variant="outline">
 * 	<snippet name="media"><UIAvatar name="Ana Pérez" /></snippet>
 * 	<snippet name="actions"><UIButton size="sm" variant="outline">Invitar</UIButton></snippet>
 * </UIItem>
 * <UIItem to="/users/[id]" bind:params="{ id: user.id }" bind:title="user.name" bind:description="user.role" />
 * ```
 */
export type UIItemProps = (UILinkAnchorProps | UILinkRouteProps | UIItemStaticProps) &
	UILinkTargetProps &
	Omit<ElementAttributes<'div'>, 'class' | 'title'> &
	UIThemeProps<
		typeof itemTheme,
		{
			/** Texto principal de la fila; con `href` o `to`, el del enlace. */
			readonly title: string
			/** Texto de apoyo, bajo el título. */
			readonly description?: string
			/** Tratamiento: `default`, sin fondo ni borde, `outline`, con borde, o `muted`, con un fondo discreto; `"default"` por defecto. */
			readonly variant?: 'default' | 'outline' | 'muted'
			/** Tamaño: `sm` (compacto) o `md`; `"md"` por defecto. */
			readonly size?: 'sm' | 'md'
			/**
			 * Elemento de la fila: `div` o `li`; `"div"` por defecto. Dentro de un `<UIItemGroup>` o de un `<ul>` propio, `li`.
			 */
			readonly as?: 'div' | 'li'
			/** Clases adicionales de la fila; equivale a `ui.base`. */
			readonly class?: string
		}
	>
