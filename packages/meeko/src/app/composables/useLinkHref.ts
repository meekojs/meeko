import type { NavigateTarget, RouteId } from '../../framework'

import { findContext } from '../../core/reactivity'
import { linkResolver } from '../../shared/link'
import { targetUrl } from '../runtime/navigate'
import { routeKey } from '../runtime/navigation'
import { activeRouteManifest } from '../runtime/router'

/**
 * Da la dirección final de un destino, el mismo que recibe {@link navigate}. La devuelve
 * {@link useLinkHref}.
 *
 * @since 2.16.0
 * @example
 * ```ts
 * import type { LinkHref } from "@meekojs/meeko/framework";
 *
 * const guides = (resolve: LinkHref): string[] => [resolve({ to: "/guide" }), resolve({ to: "/guide", hreflang: "en" })];
 * ```
 */
export type LinkHref = <K extends RouteId>(target: NavigateTarget<K>) => string

/**
 * Para pintar un enlace propio en lugar de `<MeekoLink>`: devuelve una función que construye la
 * URL de una ruta como `href()` y la pasa por los resolvedores de enlaces de la aplicación
 * (`app.resolveLink`, como el prefijo de idioma de `@meekojs/i18n`). Se llama en el setup del
 * componente y lo que devuelve sirve en la plantilla y en manejadores. Recibe el destino tipado de
 * {@link navigate}: `to`, `params`, `search`, `hash`, `hreflang` y `resolve`. Vale en SSR, al
 * hidratar y en el navegador. Se autoimporta en `app/`.
 *
 * @returns La función que da el `href` de un destino.
 * @throws {Error} Fuera del setup de un componente de una aplicación de Meeko.
 * @since 2.16.0
 * @example
 * ```html
 * <!-- app/components/FooterLink.meeko -->
 * <script lang="ts">
 * const props = defineProps<{ to: StaticRouteId; label: string }>();
 * const resolve = useLinkHref();
 * </script>
 * <template><a bind:href="resolve({ to: props.to })">{props.label}</a></template>
 * ```
 */
export function useLinkHref(): LinkHref {
	// Without this, a call from an event handler would find no resolver and lose it without a sign.
	if (!findContext(routeKey)) {
		throw new Error('useLinkHref() necesita una aplicación de Meeko en ejecución: llámalo en el setup de un componente, no en un manejador, y usa en ellos la función que devuelve.')
	}
	const resolver = linkResolver()
	return (target) => targetUrl(activeRouteManifest(), resolver, target as Parameters<typeof targetUrl>[2])
}
