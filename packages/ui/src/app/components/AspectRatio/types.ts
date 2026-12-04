import type { UIThemeProps } from '../../types/theme'
import type { aspectRatioTheme, UIAspectRatioRadius } from './theme'

export type { UIAspectRatioRadius }

/**
 * Snippets de `<UIAspectRatio>`.
 *
 * @since 1.15.0
 * @example
 * ```html
 * <UIAspectRatio><img src="/foto.webp" alt="Una foto" /></UIAspectRatio>
 * ```
 */
export interface AspectRatioSnippets {
	/** El contenido de la caja: una imagen, un vídeo o un iframe que la llena. */
	default?: []
}

/**
 * Props de `<UIAspectRatio>`, una caja con el `aspect-ratio` de CSS: su alto sigue a su ancho. La imagen, el vídeo o
 * el iframe que lleva dentro llena la caja con `object-fit: cover`. No usa JavaScript. `ui` añade clases a su slot: `base`.
 *
 * @since 1.15.0
 * @example `<UIAspectRatio ratio="16/9"><img src="/foto.webp" alt="Una foto" /></UIAspectRatio>`
 */
export type UIAspectRatioProps = UIThemeProps<
	typeof aspectRatioTheme,
	{
		/** Proporción ancho/alto, como número (`1.5`) o como fracción (`"16/9"`); `"16/9"` por defecto. */
		ratio?: number | `${number}/${number}`
		/** Radio de la caja, de `none` a `full`; `"none"` por defecto. */
		radius?: UIAspectRatioRadius
		/** Clases adicionales del elemento raíz; equivale a `ui.base`. */
		class?: string
	}
>
