import type { ElementAttributes } from '@meekojs/meeko'

import type { UIThemeProps } from '../../types/theme'
import type { toggleTheme, UIToggleColor, UIToggleElevation, UIToggleRadius, UIToggleSize, UIToggleVariant, UIToggleWidth } from './theme'

export type { UIToggleColor, UIToggleElevation, UIToggleRadius, UIToggleSize, UIToggleVariant, UIToggleWidth }

/** Los atributos del `<button>` que `<UIToggle>` reenvía; el estado y el tipo son suyos. */
type UIToggleAttributes = Omit<ElementAttributes<'button'>, 'aria-label' | 'aria-pressed' | 'class' | 'disabled' | 'type'>

/**
 * Props de `<UIToggle>`, un botón de dos estados: `<button type="button" aria-pressed>`. El estado es el modelo
 * `pressed` (`model:pressed="on"`), un booleano que empieza en `false`, y cada pulsación lo invierte y lanza
 * `change` con el valor nuevo. Antes de hidratar ya pinta `aria-pressed` correcto, y es un botón nativo (foco,
 * `Espacio` e `Intro`, `disabled`), pero sin JavaScript no puede cambiar. Su aspecto es el de `<UIButton>`
 * (receta `toggleTheme`, la de `buttonTheme`): `variant`, `color`, `size` y `radius`, y sin ellos es `ghost` y
 * `neutral`; pulsado toma el acento de su superficie. Con sólo un icono (`iconOnly`) necesita `label`, su
 * nombre accesible. Para varios conmutadores seguidos, `<UIToggleGroup>`.
 *
 * @since 1.15.0
 * @example
 * ```html
 * <UIToggle model:pressed="bold">Negrita</UIToggle>
 * <UIToggle model:pressed="starred" variant="outline" iconOnly label="Favorito" on:change="save">
 *   <svg viewBox="0 0 16 16" aria-hidden="true"><path d="M8 2l1.8 3.7 4.2.6-3 2.9.7 4.2L8 11.4l-3.7 2 .7-4.2-3-2.9 4.2-.6z" /></svg>
 * </UIToggle>
 * ```
 */
export type UIToggleProps = UIToggleAttributes &
	UIThemeProps<
		typeof toggleTheme,
		{
			/** Tratamiento visual: `solid`, `soft`, `surface`, `outline`, `subtle`, `ghost` o `link`; `"ghost"` por defecto. */
			variant?: UIToggleVariant
			/**
			 * Color: `primary`, `secondary`, `neutral`, `success`, `info`, `warning`, `danger` o `auto`, el acento de la
			 * superficie en la que está; `"neutral"` por defecto. Pulsado, un conmutador neutro toma el acento de su
			 * superficie.
			 */
			color?: UIToggleColor
			/** Tamaño del control, de `xs` a `xl`; `"md"` por defecto. */
			size?: UIToggleSize
			/** Radio del contorno, de `none` a `full`; `"md"` por defecto. */
			radius?: UIToggleRadius
			/** Ancho: `auto` (el de su contenido) o `full` (el de su contenedor). */
			width?: UIToggleWidth
			/** Sombra, de `none` a `2xl`. */
			elevation?: UIToggleElevation
			/** Desactiva el botón: no recibe foco ni clics y no cambia. */
			disabled?: boolean
			/** Clases adicionales del botón, fusionadas tras las de la receta: ganan en un conflicto. */
			class?: string
			/** Contenido sólo de icono: un cuadrado del alto de su tamaño, que requiere un nombre accesible (`label`). */
			iconOnly?: boolean
			/**
			 * Nombre accesible; obligatorio con `iconOnly`, y sin él, el texto del botón.
			 *
			 * @since 2.0.0
			 */
			label?: string
			/**
			 * Nombre anterior de `label`; `label` gana.
			 *
			 * @deprecated Usa `label`; `ariaLabel` desaparece en la 3.0.
			 */
			ariaLabel?: string
		}
	> &
	({ iconOnly?: false } | { iconOnly: true; label: string } | { iconOnly: true; ariaLabel: string })
