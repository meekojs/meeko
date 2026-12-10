import type { ElementAttributes } from '@meekojs/meeko'

import type { UIThemeProps } from '../../types/theme'
import type { progressTheme, UIProgressColor, UIProgressSize, UIProgressVariant } from './theme'

export type { UIProgressColor, UIProgressSize, UIProgressVariant }

/**
 * Umbral de color de `<UIProgress>`: con un valor igual o mayor que `at` (en las mismas unidades que `value`), la
 * barra usa `color`.
 *
 * @since 1.18.0
 */
export type UIProgressThreshold = {
	/** Valor desde el que se aplica el color, en las mismas unidades que `value`. */
	at: number
	/** Color de la barra desde `at`. */
	color: UIProgressColor
}

/**
 * Props de `<UIProgress>`, una barra de progreso determinada (con `value`) o indeterminada (sin él). Con la receta
 * `progressTheme` de `@meekojs/ui/theme`: color (`color`), altura (`size`) y tratamiento (`variant`). Sin ellas, es
 * una barra `solid` `primary` de altura `md`. Es un `role="progressbar"` con `aria-valuemin`, `aria-valuemax` y
 * `aria-valuenow` (sin él, la barra es indeterminada y lleva `aria-busy`), y necesita un nombre: `label`, `aria-label` o
 * `aria-labelledby`; `aria-valuetext` da el progreso en palabras («3 de 10 archivos»). Con `prefers-reduced-motion`
 * ni la barra crece con transición ni la indeterminada se desplaza. Los demás atributos llegan a la raíz. `ui` añade
 * clases a sus slots: `base` (la pista) e `indicator` (la barra).
 *
 * @since 1.18.0
 * @example
 * ```html
 * <UIProgress aria-label="Subida" bind:value="42" />
 * <UIProgress aria-label="Cargando" color="info" />
 * ```
 */
export type UIProgressProps = Omit<ElementAttributes<'div'>, 'class' | 'role' | 'aria-valuemin' | 'aria-valuemax' | 'aria-valuenow'> &
	Omit<
		UIThemeProps<
			typeof progressTheme,
			{
				/** Progreso actual, entre 0 y `max` (se acota a ese rango). Sin valor, o con uno que no es finito, la barra es indeterminada. */
				value?: number
				/** Valor que corresponde a la barra llena; `100` por defecto. Un valor que no es mayor que 0 se ignora. */
				max?: number
				/** Color: `primary`, `secondary`, `neutral`, `success`, `info`, `warning`, `danger` o `auto` (el acento de la superficie en la que está); `"primary"` por defecto. */
				color?: UIProgressColor
				/**
				 * Colores según el valor: gana el de la `at` más alta que el valor alcanza (`value >= at`), y `color` queda como
				 * el de respaldo por debajo del primero y en una barra indeterminada. Sirve para pasar a `warning` o `danger`
				 * sin calcular el color fuera.
				 *
				 * @since 1.18.0
				 * @example `<UIProgress label="Cuota" bind:value="used" color="success" bind:thresholds="[{ at: 80, color: 'warning' }, { at: 100, color: 'danger' }]" />`
				 */
				thresholds?: readonly UIProgressThreshold[]
				/** Altura, de `--ui-progress-height`: `sm` (la mitad), `md` o `lg` (una vez y media); `"md"` por defecto. */
				size?: UIProgressSize
				/** Tratamiento: `solid` (pista y barra de los pasos 4 y 9 del tono) o `soft` (3 y 8); `"solid"` por defecto. */
				variant?: UIProgressVariant
				/**
				 * Nombre accesible de la barra: se pone en su `aria-label` y gana a `aria-label`. Una barra indeterminada que
				 * no tiene `label`, `aria-label` ni `aria-labelledby` se llama como el texto de carga integrado.
				 *
				 * @since 1.18.0
				 * @example `<UIProgress label="Subida" bind:value="42" />`
				 */
				label?: string
				/** Nombre accesible de la barra; usa `aria-labelledby` si hay una etiqueta visible. */
				'aria-label'?: string
				/** Identificador del elemento que nombra la barra. */
				'aria-labelledby'?: string
				/** Texto legible del progreso, por ejemplo «3 de 10 archivos». */
				'aria-valuetext'?: string
				/** Clases adicionales de la pista; equivale a `ui.base`. */
				class?: string
			}
		>,
		'indeterminate'
	>
