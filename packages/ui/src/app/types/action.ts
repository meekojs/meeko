import type { ElementAttributes } from '@meekojs/meeko'
import type { MeekoLinkProps, RouteId } from '@meekojs/meeko/framework'

import type { UIButtonColor, UIButtonElevation, UIButtonRadius, UIButtonSize, UIButtonVariant, UIButtonWidth } from '../components/Button/theme'

/** Los params de la ruta K: `{ id: string }` en `/users/[id]`, `{}` en una ruta estática. */
type RouteParamsOf<K extends RouteId> = NonNullable<MeekoLinkProps<K>['params']>

/**
 * Destino tipado de `<UIButton to>` y `<UILink to>`: el ID de una ruta de la aplicación con sus
 * `params` correlacionados (obligatorios si la ruta tiene segmentos dinámicos, prohibidos si no) y
 * un `search` opcional. Una ruta que no existe es un error de tipos en `to`.
 *
 * @since 1.8.0
 * @example
 * ```ts
 * const profile: UIRouteTarget = { to: '/users/[id]', params: { id: '7' }, search: { tab: 'actividad' } }
 * const home: UIRouteTarget = { to: '/' }
 * ```
 */
export type UIRouteTarget = string extends RouteId ? UIRouteTargetOf<RouteId> : UIStaticRoutesTarget | UIDynamicRoutesTarget

/** Las rutas de la aplicación sin segmentos dinámicos. */
type StaticRouteId = { [K in RouteId]: keyof RouteParamsOf<K> extends never ? K : never }[RouteId]

/** Las rutas con segmentos dinámicos. */
type DynamicRouteId = Exclude<RouteId, StaticRouteId>

/** Las rutas de `Routes` cuyos params son exactamente `Params`: las que comparten una unión en `to`. */
type RoutesWithParams<Routes extends RouteId, Params> = { [K in Routes]: [RouteParamsOf<K>] extends [Params] ? ([Params] extends [RouteParamsOf<K>] ? K : never) : never }[Routes]

/** Las propiedades de un destino que no dependen de la ruta. */
interface UIRouteSearch {
	/** Parámetros de búsqueda de la ruta (`?tab=actividad`), tipados con los que declara. */
	readonly search?: MeekoLinkProps['search']
}

/** Un solo miembro para todas las rutas estáticas: `to` admite una unión de ellas. */
type UIStaticRoutesTarget = UIRouteSearch & {
	/** Ruta de la aplicación a la que navega con `<MeekoLink>`, tipada con las rutas del proyecto; sin `to`, `href`. Admite una unión de rutas. */
	readonly to: StaticRouteId
	readonly params?: never
}

/** Un miembro por forma de `params`: `to` admite una unión de las rutas que la comparten. */
type UIDynamicRoutesTarget = {
	[K in DynamicRouteId]: UIRouteSearch & {
		/** Ruta de la aplicación a la que navega con `<MeekoLink>`, tipada con las rutas del proyecto; sin `to`, `href`. Admite una unión de rutas con los mismos params. */
		readonly to: RoutesWithParams<DynamicRouteId, RouteParamsOf<K>>
		/** Parámetros de la ruta dinámica (`/users/[id]`); obligatorios cuando los tiene. */
		readonly params: RouteParamsOf<K>
	}
}[DynamicRouteId]

/** Sin rutas generadas, `RouteId` es `string`: cualquier ruta, con `params` opcionales. */
type UIRouteTargetOf<K extends RouteId> = UIRouteSearch & {
	/** Ruta de la aplicación a la que navega con `<MeekoLink>`, tipada con las rutas del proyecto; sin `to`, `href`. */
	readonly to: K
	/** Parámetros de la ruta dinámica (`/users/[id]`); obligatorios cuando los tiene. */
	readonly params?: RouteParamsOf<K>
}

/**
 * {@link UIRouteTarget} con `to` opcional: la ruta, una unión de rutas o `undefined`, para un destino
 * que depende de los datos. Con `undefined` el componente no pinta un enlace a ninguna ruta:
 * `<UIButton>` es un `<button>` y `<UILink>`, un `<a>` sin `href`. Las props que sólo valen en un
 * enlace (`target`, `rel`, `download`, `resolve`…) se aceptan y se ignoran sin destino; las de un
 * `<button>` (`type`, `disabled`, `pressed`) no, porque el tipo no sabe si habrá ruta.
 *
 * @since 1.18.0
 * @example
 * ```ts
 * declare const category: { readonly tool?: '/tools/a' | '/tools/b' }
 * const target: UIOptionalRouteTarget = { to: category.tool }
 * ```
 */
export type UIOptionalRouteTarget = UIRouteTarget extends infer Target ? (Target extends { readonly to: infer Route } ? Omit<Target, 'to'> & { readonly to: Route | undefined } : never) : never

/** Atributos comunes a `<a>` y `<button>`. */
type SharedAttributes = Pick<ElementAttributes<'a'>, keyof ElementAttributes<'a'> & keyof ElementAttributes<'button'>>

/**
 * Atributos HTML que `<UIButton>` y `<UILink>` reenvían tal cual al elemento que pintan: los
 * comunes a `<a>` y `<button>`, como `id`, `title`, `tabindex`, `aria-*` y `data-*`. `class` es una
 * prop propia, que se suma a la clase del componente.
 *
 * @since 1.8.0
 * @example
 * ```html
 * <UIButton id="save" title="Guardar" aria-describedby="hint" data-testid="save">Guardar</UIButton>
 * ```
 */
export type UIForwardedAttributes = Omit<SharedAttributes, 'class' | 'type'>

/**
 * Atributos propios de `<a>` que `<UILink>` y `<UIButton>` reenvían cuando pintan un enlace (con
 * `to` o `href`), con el tipado de `ElementAttributes<'a'>`: `hreflang`, `ping`, `referrerpolicy`…
 * `target`, `rel` y `download` son props propias; `lang` y los demás globales están en
 * {@link UIForwardedAttributes}. Con `to`, `hreflang` también elige el idioma del enlace cuando la
 * aplicación usa `@meekojs/i18n`.
 *
 * @since 1.8.0
 * @example
 * ```html
 * <UILink href="https://example.com/en" hreflang="en" lang="en">English</UILink>
 * <UILink to="/guide" hreflang="en">Guide</UILink>
 * ```
 */
export type UIAnchorAttributes = Omit<ElementAttributes<'a'>, keyof SharedAttributes | 'href' | 'target' | 'rel' | 'download' | 'type' | 'aria-current'>

/** `target`, `rel` y `download` de un enlace, con `to` o con `href`. */
export interface UILinkTargetProps {
	/** Dónde se abre el enlace. Con `"_blank"` y sin `rel`, añade `rel="noopener noreferrer"`. */
	readonly target?: '_self' | '_blank' | '_parent' | '_top'
	/** Relación con el destino; gana sobre el valor por defecto de `target="_blank"`. */
	readonly rel?: string
	/** Descarga el destino, con el nombre de archivo indicado o el del servidor con `true`. */
	readonly download?: string | boolean
}

/** `resolve` de un enlace con `to`: si su `href` pasa por los resolvedores de enlaces de la aplicación. */
export interface UIRouteResolveProps {
	/**
	 * Si el `href` pasa por los resolvedores de enlaces de la aplicación, como el prefijo de idioma
	 * de `@meekojs/i18n`. `true` por defecto; `bind:resolve="false"` deja el `href` de la ruta tal
	 * cual, como `<MeekoLink bind:resolve="false">`.
	 *
	 * @since 1.8.0
	 */
	readonly resolve?: boolean
}

/**
 * Aspecto compartido por `<UIButton>` y `<UILink>`, el de la receta `buttonTheme` de `@meekojs/ui/theme`:
 * tratamiento (`variant`), color semántico (`color`), tamaño, radio, ancho, sombra y clases. Sin ellas, se
 * usan los valores de `ui.defaults` en `meeko.config.ts` y, después, `solid`, `primary`, `md` y radio `md`.
 * `class` se fusiona con Tailwind Merge: una utilidad tuya gana a la de la receta que fija la misma propiedad.
 *
 * @since 1.8.0
 * @example
 * ```html
 * <UIButton variant="outline" color="neutral" size="sm" radius="full" class="toolbar-action">Filtrar</UIButton>
 * ```
 */
export interface UIActionAppearance {
	/** Tratamiento visual: `solid`, `soft`, `surface`, `outline`, `subtle`, `ghost` o `link`; `"solid"` por defecto. */
	readonly variant?: UIButtonVariant
	/**
	 * Color: `primary`, `secondary`, `neutral`, `success`, `info`, `warning`, `danger` o `auto`; `"primary"` por
	 * defecto. `auto` es el acento de la superficie en la que está: el primario en la página y en una card neutra,
	 * el color de contraste sobre una card sólida (un botón claro sobre una card violeta) y la escala de una card suave.
	 *
	 * @since 1.15.0 `auto`.
	 */
	readonly color?: UIButtonColor
	/** Tamaño del control, de `xs` a `xl`; `"md"` por defecto. */
	readonly size?: UIButtonSize
	/** Radio del contorno, de `none` a `full`; `"md"` por defecto. */
	readonly radius?: UIButtonRadius
	/** Ancho: `auto` (el de su contenido) o `full` (el de su contenedor). */
	readonly width?: UIButtonWidth
	/** Sombra, de `none` a `2xl`. */
	readonly elevation?: UIButtonElevation
	/** Clases adicionales, fusionadas tras las de la receta: ganan en un conflicto. */
	readonly class?: string
}
