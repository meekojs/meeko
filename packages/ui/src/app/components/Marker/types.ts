import type { ElementAttributes } from '@meekojs/meeko'

import type { UIThemeProps } from '../../types/theme'
import type { UIIconName } from '../IconButton/types'
import type { markerTheme, UIMarkerVariant } from './theme'

export type { UIMarkerVariant }

/**
 * Snippets de `<UIMarker>`.
 *
 * @since 1.15.0
 * @example
 * ```html
 * <UIMarker><snippet name="icon"><svg viewBox="0 0 16 16"><path d="M8 2v12" /></svg></snippet>Ana se unió</UIMarker>
 * ```
 */
export interface MarkerSnippets {
	/** El texto del marcador, en lugar de `label`. */
	default?: []
	/** Un icono propio, en lugar de `icon`; se oculta a los lectores de pantalla. */
	icon?: []
}

/**
 * Props de `<UIMarker>`, una línea de estado o una nota de sistema dentro de una conversación («Ana se unió», «Ayer»,
 * «Pensando…»). `variant` elige `default` (texto pequeño atenuado y centrado), `border` (una fila con borde) o
 * `separator` (el texto entre dos líneas, con la receta de `<UISeparator>`). El icono, `icon` o el snippet `icon`, es
 * decorativo (`aria-hidden`). Con `status` es un `role="status"`, una región viva educada: sirve para un marcador que
 * cambia mientras la conversación sigue (el streaming de una respuesta, «escribiendo…»); `indicator` añade tres puntos o un
 * `<UISpinner>`, también ocultos a los lectores, que no se mueven con `prefers-reduced-motion`. Sin `status` es texto
 * estático, sin rol: un separador de día no merece un anuncio. El texto es `label` o el snippet por defecto. Los demás
 * atributos, como `id` o `aria-*`, llegan a la raíz. `ui` añade clases a sus slots: `base`, `icon`, `label` y `dots`.
 *
 * @since 1.15.0
 * @example
 * ```html
 * <UIMarker variant="separator" label="Ayer" />
 * <UIMarker icon="info" label="Ana se unió a la conversación" />
 * <UIMarker status indicator="dots" label="Luis está escribiendo" />
 * ```
 */
export type UIMarkerProps = Omit<ElementAttributes<'div'>, 'class' | 'role'> &
	UIThemeProps<
		typeof markerTheme,
		{
			/** Tratamiento visual: `default`, `border` o `separator`; `"default"` por defecto. */
			readonly variant?: UIMarkerVariant
			/** Texto del marcador, si no se usa el snippet por defecto. */
			readonly label?: string
			/** Nombre de un icono del paquete o trazo `d` de un `<path>` de 16 por 16; decorativo. */
			readonly icon?: UIIconName | (string & {})
			/** Marcador vivo: `role="status"`, para que un cambio de su texto se anuncie sin quitar el foco. */
			readonly status?: boolean
			/** Indicador animado y decorativo tras el texto: tres puntos o un `<UISpinner>`. Sin él, ninguno. */
			readonly indicator?: 'dots' | 'spinner'
			/** Clases adicionales de la raíz; equivale a `ui.base`. */
			readonly class?: string
		}
	>
