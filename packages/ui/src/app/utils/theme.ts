import { createTV, createTwMerge, type TWMergeConfig } from 'tailwind-variants/config'

import { projectFontWeights, projectRadii, projectTextSizes, projectTrackings } from './merge-options'

export type { VariantProps as ThemeVariants } from 'tailwind-variants/config'

/**
 * Enseña a Tailwind Merge las utilidades propias de `theme.css` que no sigue por defecto:
 * `text-control-<tamaño>` y los tamaños del proyecto (`text-body`) son tamaños de fuente (no colores),
 * `font-control` y `font-regular` son pesos (no familias), `tracking-snug` y `tracking-display` son interletrado, y
 * `max-w-4k`, `card-narrow` y `stat-narrow` son contenedores. Los interletrados, pesos, radios y tamaños de texto del
 * proyecto salen de `ui.merge` y del `@theme` de su hoja (véase `UIMergeOptions`). Los colores (`bg-<color>-<paso>`,
 * `text-<color>-contrast`, `bg-gray-a<n>`, `bg-tone-9`, `text-ui-foreground`…) ya se reconocen como color.
 *
 * Las clases de `styles/tones.css` y `styles/surfaces.css` forman grupos propios: un tono (`tone-primary`,
 * `tone-auto`, `tone-crimson`…) sustituye a otro, una familia de superficie (`ui-surface-solid`, `-soft`,
 * `-subtle`, `-neutral`, `-raised`) a otra, una pintura (`ui-paint-solid`, `-soft`, `-subtle`) a otra y a una
 * familia, y un contexto (`ui-context-solid`, `-soft`, `-subtle`) a otro. La superficie personalizada `ui-surface`,
 * que trae su propio tono, y un tono, una familia o una pintura se sustituyen entre sí en cualquier orden: gana la
 * última.
 *
 * Un tamaño de fuente no elimina un `leading-*` anterior: en Tailwind 4 `text-*` lee el interlineado de
 * `--tw-leading`, que fija `leading-*`, así que ambos se suman en cualquier orden. Un `text-sm/6` con
 * interlineado propio sí lo sustituye.
 */
export const themeMergeConfig = {
	extend: {
		theme: {
			text: ['control-xs', 'control-sm', 'control-md', 'control-lg', 'control-xl', ...projectTextSizes],
			'font-weight': ['regular', 'control', ...projectFontWeights],
			tracking: ['snug', 'display', ...projectTrackings],
			radius: [...projectRadii],
			container: ['4k', 'card-narrow', 'stat-narrow'],
		},
		classGroups: {
			'ui-tone': [{ tone: [(value: string) => /^[a-z]+$/.test(value)] }],
			'ui-surface-family': [{ 'ui-surface': ['solid', 'soft', 'subtle', 'neutral', 'raised'] }],
			'ui-surface-paint': [{ 'ui-paint': ['solid', 'soft', 'subtle'] }],
			'ui-surface-context': [{ 'ui-context': ['solid', 'soft', 'subtle'] }],
			'ui-surface-custom': ['ui-surface'],
		},
		conflictingClassGroups: {
			'ui-surface-custom': ['ui-tone', 'ui-surface-family', 'ui-surface-paint'],
			'ui-tone': ['ui-surface-custom'],
			'ui-surface-family': ['ui-surface-custom', 'ui-surface-paint'],
			'ui-surface-paint': ['ui-surface-custom', 'ui-surface-family'],
		},
	},
	override: {
		conflictingClassGroups: {
			'font-size': [],
		},
	},
} satisfies TWMergeConfig

/**
 * Fusiona clases de Tailwind con la configuración de {@link themeMergeConfig}: ante dos utilidades en
 * conflicto gana la última, así que las clases del consumidor, puestas al final, sustituyen a las de la
 * receta en lugar de competir con ellas por el orden de la hoja.
 *
 * @since 1.12.0
 * @example
 * ```ts
 * mergeClasses('bg-ui-control text-ui-foreground', 'bg-amber-500') // 'text-ui-foreground bg-amber-500'
 * ```
 */
export const mergeClasses = createTwMerge(themeMergeConfig)

/** Crea recetas de tema tipadas y resuelve conflictos entre utilidades de Tailwind, incluidas las propias. */
export const defineTheme = createTV({ twMergeConfig: themeMergeConfig })
