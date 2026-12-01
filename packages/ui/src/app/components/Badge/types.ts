import type { UIThemeProps } from '../../types/theme'
import type { badgeTheme, UIBadgeColor, UIBadgeRadius, UIBadgeVariant } from './theme'

export type { UIBadgeColor, UIBadgeRadius, UIBadgeVariant }

/**
 * Props de una etiqueta de estado, con la receta `badgeTheme` de `@meekojs/ui/theme`: tratamiento (`variant`),
 * color semántico (`color`) y radio. Sin ellas, se usan los valores de `ui.defaults` y, después, una píldora
 * `soft` y `neutral` de radio `full`. `ui` añade clases a sus slots: `base` y `dot`.
 *
 * @since 1.12.0 `variant`, `color` y `radius` sustituyen a `tone` (`accent` es `color="primary"`) y a `appearance`.
 * @example `<UIBadge color="success" dot>Publicado</UIBadge>`
 */
export type UIBadgeProps = UIThemeProps<
	typeof badgeTheme,
	{
		/** Tratamiento visual: `soft`, `solid`, `surface` u `outline`; `"soft"` por defecto. */
		variant?: UIBadgeVariant
		/** Color: `primary`, `secondary`, `neutral`, `success`, `info`, `warning`, `danger` o `auto` (el acento de la superficie en la que está); `"neutral"` por defecto. */
		color?: UIBadgeColor
		/** Radio del contorno, de `none` a `full`; `"full"` por defecto. */
		radius?: UIBadgeRadius
		/** Indicador circular decorativo. */
		dot?: boolean
		/** Clases adicionales del elemento raíz; equivale a `ui.base`. */
		class?: string
	}
>
