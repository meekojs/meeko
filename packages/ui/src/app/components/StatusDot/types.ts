import type { ElementAttributes } from '@meekojs/meeko'

import type { UIThemeProps } from '../../types/theme'
import type { statusDotTheme, UIStatusDotColor, UIStatusDotSize } from './theme'

export type { UIStatusDotColor, UIStatusDotSize }

/**
 * Props de `<UIStatusDot>`, un punto de color que indica un estado (en línea, en curso, con error) junto a un texto,
 * en la barra de una ventana o como señal de una cabecera. Con la receta `statusDotTheme` de `@meekojs/ui/theme`:
 * color (`color`), tamaño (`size`), halo (`glow`) y anillo animado (`pulse`). Sin ellas, es un punto `success` de
 * tamaño `md`, sin halo ni animación. Es decorativo (`aria-hidden`) salvo que lleve `label`, un texto sólo para
 * lectores de pantalla; en ese caso el estado no debe depender del color. Con `prefers-reduced-motion`, `pulse` no
 * se anima. Los demás atributos, como `id` o `title`, llegan a la raíz. `ui` añade clases a sus slots: `base` y
 * `ping`.
 *
 * @since 1.16.0
 * @example
 * ```html
 * <UIStatusDot color="success" pulse label="En línea" />
 * <UIStatusDot color="primary" size="lg" glow />
 * ```
 */
export type UIStatusDotProps = Omit<ElementAttributes<'span'>, 'class' | 'color'> &
	UIThemeProps<
		typeof statusDotTheme,
		{
			/** Color del punto: `primary`, `secondary`, `neutral`, `success`, `info`, `warning`, `danger` o `auto`; `"success"` por defecto. */
			color?: UIStatusDotColor
			/** Diámetro: `sm` (0.375rem), `md` (0.5rem) o `lg` (0.625rem); `"md"` por defecto. */
			size?: UIStatusDotSize
			/** Halo difuso del color del punto; `false` por defecto. */
			glow?: boolean
			/** Anillo que se expande, sólo con `motion-safe` (quieto con `prefers-reduced-motion`); `false` por defecto. */
			pulse?: boolean
			/**
			 * Texto sólo para lectores de pantalla (por ejemplo, «En línea»). Sin él, el punto es decorativo y se oculta con
			 * `aria-hidden`: el estado debe estar entonces en el texto visible cercano.
			 */
			label?: string
			/** Clases adicionales de la raíz; equivale a `ui.base`. */
			class?: string
		}
	>
