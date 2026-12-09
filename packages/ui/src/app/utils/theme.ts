import { createTV, createTwMerge, type TWMergeConfig } from 'tailwind-variants/config'

export type { VariantProps as ThemeVariants } from 'tailwind-variants/config'

/** Los tamaños de texto del `@theme` del proyecto, sin el prefijo `text-`: `body` para `text-body`. Los llena {@link registerTextSizes}. */
const projectTextSizes = new Set<string>()

/**
 * Registra los tamaños de texto propios del proyecto (`--text-body` en su `@theme`, `text-body` en una clase)
 * para que Tailwind Merge los trate como tamaño y no como color: `text-body` sustituye a `text-sm` y convive con
 * `text-ui-muted`. Sin registrar, un nombre desconocido es un color y borra el de la receta.
 *
 * Lo llama el módulo con `ui.merge.textSizes`, en el servidor y en el navegador, al crear la aplicación; los
 * nombres se suman a los ya registrados. Regístralos antes del primer `mergeClasses`: Tailwind Merge recuerda
 * cómo clasificó cada clase.
 *
 * @since 1.16.0
 * @example
 * ```ts
 * registerTextSizes(['body', 'lead'])
 * mergeClasses('text-ui-muted text-sm', 'text-body') // 'text-ui-muted text-body'
 * ```
 */
export function registerTextSizes(names: readonly string[]): void {
	for (const name of names) projectTextSizes.add(name)
}

/**
 * Enseña a Tailwind Merge las utilidades propias de `theme.css` que no sigue por defecto:
 * `text-control-<tamaño>` es tamaño de fuente (no color), `font-control` y `font-regular` son pesos (no
 * familias), `tracking-snug` y `tracking-display` son interletrado, y `max-w-4k`, `card-narrow` y
 * `stat-narrow` son contenedores. Los colores (`bg-<color>-<paso>`, `text-<color>-contrast`,
 * `bg-gray-a<n>`, `bg-tone-9`, `text-ui-foreground`…) ya se reconocen como color. Los tamaños de texto del
 * proyecto (`text-body`) los añade `ui.merge.textSizes`, porque de otro modo también serían color.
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
			text: ['control-xs', 'control-sm', 'control-md', 'control-lg', 'control-xl', (value: string) => projectTextSizes.has(value)],
			'font-weight': ['regular', 'control'],
			tracking: ['snug', 'display'],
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
