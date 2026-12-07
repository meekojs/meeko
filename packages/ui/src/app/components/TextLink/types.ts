import type { UIAnchorAttributes, UIForwardedAttributes, UILinkTargetProps, UIRouteResolveProps, UIRouteTarget } from '../../types/action'
import type { UIThemeProps } from '../../types/theme'
import type { textLinkTheme, UITextLinkColor, UITextLinkSize, UITextLinkUnderline, UITextLinkWeight } from './theme'

export type { UITextLinkColor, UITextLinkSize, UITextLinkUnderline, UITextLinkWeight }

/**
 * `<UITextLink to>`: navega a una ruta de la aplicación con `<MeekoLink>`.
 *
 * @since 1.16.0
 */
export type UITextLinkRouteProps = UIRouteTarget &
	UIRouteResolveProps & {
		/**
		 * Cuándo el enlace es el de la página actual (`aria-current`), como en `<MeekoLink>`: `"exact"` (por defecto),
		 * sólo en su ruta, o `"prefix"`, también en las rutas que cuelgan de ella.
		 */
		readonly match?: 'exact' | 'prefix'
		readonly href?: never
		readonly external?: never
	}

/**
 * `<UITextLink href>`: un `<a>` a cualquier URL.
 *
 * @since 1.16.0
 */
export interface UITextLinkAnchorProps {
	/** URL de destino: otra web, un ancla de la página, un `mailto:` o un `tel:`. */
	readonly href: string
	/**
	 * Abre el destino en una pestaña nueva (`target="_blank"` y `rel="noopener noreferrer"`), con un icono tras el texto y
	 * un aviso para lectores de pantalla (`externalLabel`). Por defecto, `true` si `href` empieza por `http://` o
	 * `https://`; `bind:external="false"` abre en la misma pestaña un dominio propio.
	 */
	readonly external?: boolean
	readonly to?: never
	readonly params?: never
	readonly search?: never
	readonly resolve?: never
	readonly match?: never
}

/**
 * Snippets de `<UITextLink>`.
 *
 * @since 1.16.0
 * @example
 * ```meeko
 * <UITextLink to="/products">
 * 	Conocer productos
 * 	<snippet name="end"><UIIcon name="lucide:chevron-right" /></snippet>
 * </UITextLink>
 * ```
 */
export interface TextLinkSnippets {
	/** El texto del enlace. */
	default?: []
	/** Contenido decorativo antes del texto, como un icono: tiene el tamaño del texto y se asienta en su línea. */
	start?: []
	/** Contenido decorativo después del texto, como una flecha; va antes del icono de un enlace externo. */
	end?: []
}

/**
 * Props de `<UITextLink>`, un enlace de texto: dentro de un párrafo o suelto, sin la caja de un control. Es el enlace de
 * `UIProse` (el acento de la superficie, subrayado), y `color`, `underline`, `size` y `weight` lo ajustan; para un enlace
 * con aspecto de botón está `UILink`. Recibe `href` (cualquier URL) o `to` (una ruta de la aplicación con `params`,
 * `search`, `resolve` y `match` tipados, que navega con `<MeekoLink>`); los dos a la vez son un error de tipos. Un `href`
 * que empieza por `http://` o `https://` se abre en una pestaña nueva, con un icono y un aviso para lectores de
 * pantalla, salvo con `bind:external="false"`. Reenvía `target`, `rel`, `download`, `hreflang`, `lang`, `id`, `aria-*` y
 * `data-*`, y emite `click`. Su aspecto es la receta `textLinkTheme` de `@meekojs/ui/theme`; `ui` añade clases a sus
 * slots: `base`, `start`, `end` e `icon`.
 *
 * @since 1.16.0
 * @example
 * ```meeko
 * <p>Al continuar aceptas la <UITextLink to="/privacy">política de privacidad</UITextLink>.</p>
 * <UITextLink href="https://github.com/meekojs/meeko" color="default" weight="medium">GitHub</UITextLink>
 * <UITextLink to="/blog" color="muted" underline="hover">Blog</UITextLink>
 * ```
 */
export type UITextLinkProps = (UITextLinkAnchorProps | UITextLinkRouteProps) &
	UILinkTargetProps &
	UIAnchorAttributes &
	UIForwardedAttributes &
	UIThemeProps<
		typeof textLinkTheme,
		{
			/**
			 * Color: `auto` (el acento de la superficie, por defecto), `default` (el texto del contexto), `muted` (el texto
			 * atenuado, que pasa al del contexto bajo el puntero), `inherit` (el del texto que lo rodea) o el paso 11 de un tono
			 * (`primary`, `secondary`, `success`, `info`, `warning` o `danger`).
			 */
			color?: UITextLinkColor
			/** Cuándo se subraya: `always` (por defecto), `hover` (bajo el puntero) o `none`. */
			underline?: UITextLinkUnderline
			/** Tamaño: `inherit` (el del texto que lo rodea, por defecto) o un paso de la escala, `xs`, `sm`, `md` o `lg`. */
			size?: UITextLinkSize
			/** Peso: `inherit` (el del texto que lo rodea, por defecto), `medium` o `semibold`. */
			weight?: UITextLinkWeight
			/** Aviso para lectores de pantalla de un enlace externo, tras el texto; por defecto, el de `ui.messages` (`textLink.external`). */
			externalLabel?: string
			/** Clases adicionales de la raíz, fusionadas con Tailwind Merge; equivale a `ui.base`. */
			class?: string
		}
	>
