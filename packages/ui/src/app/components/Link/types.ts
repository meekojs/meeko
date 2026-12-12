import type { UIActionAppearance, UIAnchorAttributes, UIForwardedAttributes, UILinkTargetProps, UIOptionalRouteTarget, UIRouteResolveProps, UIRouteTarget } from '../../types/action'

/** `<UILink to>`: navega a una ruta de la aplicación con `<MeekoLink>`. */
export type UILinkRouteProps = UIRouteTarget &
	UIRouteResolveProps & {
		readonly href?: never
	}

/** `<UILink to>` con un destino que puede faltar: `to` está siempre, pero puede valer `undefined`, y entonces pinta un `<a>` sin `href`. */
export type UILinkOptionalRouteProps = UIOptionalRouteTarget &
	UIRouteResolveProps & {
		readonly href?: never
	}

/** `<UILink href>`: un `<a>` a cualquier URL. */
export interface UILinkAnchorProps {
	/** URL de destino. */
	readonly href: string
	readonly to?: undefined
	readonly params?: never
	readonly search?: never
	readonly resolve?: never
}

/**
 * Props de `<UILink>`, un enlace con la API visual de `<UIButton>` y los defaults de
 * `ui.defaults.link`. Recibe `href` (cualquier URL) o, desde 0.2, `to` (una ruta de la aplicación
 * con `params` y `search` tipados, que navega con `<MeekoLink>`); los dos a la vez son un error de
 * tipos. `label` es el nombre accesible y reenvía además `id`, `title`, `lang`,
 * `aria-*`, `data-*` y los atributos de `<a>` (`target`, `rel`, `download`, `hreflang`…)
 * con `to` o con `href`. Con `to`, el `href` pasa por los resolvedores de enlaces de la aplicación
 * como en `<MeekoLink>`: con `@meekojs/i18n` apunta al idioma del documento o al de `hreflang`.
 *
 * @since 1.8.0
 * @example
 * ```html
 * <UILink to="/installation">Instalación</UILink>
 * <UILink to="/installation" hreflang="en">Installation</UILink>
 * <UILink href="https://github.com/meekojs/meeko" target="_blank" variant="outline" color="neutral">GitHub</UILink>
 * ```
 */
export type UILinkProps = (UILinkAnchorProps | UILinkRouteProps | UILinkOptionalRouteProps) &
	UILinkTargetProps &
	UIAnchorAttributes &
	UIActionAppearance &
	UIForwardedAttributes & {
		/**
		 * Nombre accesible cuando el contenido visible no basta; equivale a `aria-label`.
		 *
		 * @since 2.0.0
		 */
		readonly label?: string
		/**
		 * Nombre anterior de `label`; `label` gana.
		 *
		 * @deprecated Usa `label`; `ariaLabel` desaparece en la 3.0.
		 */
		readonly ariaLabel?: string
		/**
		 * Precarga los datos de la ruta al pasar el puntero por el enlace (`data-meeko-prefetch="data"`), para que el clic
		 * los use sin esperar. Sólo con `to`, o con un `href` que sea una ruta de la aplicación; sin él, el enlace precarga
		 * sólo el código de la ruta.
		 *
		 * @since 1.18.0
		 */
		readonly prefetch?: 'data'
	}
