import type { UIThemeProps } from '../../types/theme'
import type { spinnerTheme, UISpinnerColor, UISpinnerSize } from './theme'

export type { UISpinnerColor, UISpinnerSize }

/**
 * Props de `<UISpinner>`, un indicador de carga: el mismo anillo que pinta `UIButton` con `loading`. Se anuncia como
 * un `role="status"` con `label` (por defecto, el texto `feedback.loading` de los mensajes de UI); con `decorative`
 * queda oculto a los lectores de pantalla, para cuando el contenedor ya anuncia la carga. Sin `color` hereda el color
 * del texto (`currentColor`). Con `prefers-reduced-motion` no gira. El tamaño sale de los tokens `--ui-spinner-size-*`.
 * `ui` añade clases a su slot: `base`.
 *
 * @since 1.15.0
 * @example `<UISpinner size="lg" color="primary" />`
 */
export type UISpinnerProps = UIThemeProps<
	typeof spinnerTheme,
	{
		/** Lado, de `--ui-spinner-size-sm`, `-md` o `-lg`; `"md"` por defecto. */
		size?: UISpinnerSize
		/** Color: `primary`, `secondary`, `neutral`, `success`, `info`, `warning`, `danger` o `auto` (el acento de la superficie en la que está). Sin él hereda el color del texto. */
		color?: UISpinnerColor
		/** Nombre accesible; usa los mensajes de UI por defecto («Cargando»). */
		label?: string
		/** Lo oculta a los lectores de pantalla (`aria-hidden`), dentro de un contenedor que ya anuncia la carga. */
		decorative?: boolean
		/** Clases adicionales del elemento raíz; equivale a `ui.base`. */
		class?: string
	}
>
