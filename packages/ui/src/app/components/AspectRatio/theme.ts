// The look of <UIAspectRatio>: a box whose height follows its width with the CSS `aspect-ratio` that `ratio` puts in
// `--ui-aspect-ratio`. Its image, video or iframe fills the box and crops without distortion. `radius` is the axis
// of the shared catalog (`appearance()`); the box clips its content, so the corners apply to it.
import type { ThemeVariants } from '../../utils/theme'

import { appearance } from '../../theme/base/appearance'
import { defineTheme } from '../../utils/theme'

const selection = appearance({ radius: true })

/**
 * Receta de `UIAspectRatio`: `radius` (de `none`, por defecto, a `full`), con el slot `base`. El contenido directo
 * (`img`, `video`, `iframe`, `picture`, `canvas`, `svg`) llena la caja con `object-fit: cover`.
 *
 * @example
 * ```ts
 * import { aspectRatioTheme } from '@meekojs/ui/theme'
 *
 * const { base } = aspectRatioTheme({ radius: 'lg' })
 * ```
 */
export const aspectRatioTheme = defineTheme({
	slots: {
		base: [
			'meeko-ui-component relative block w-full overflow-hidden aspect-(--ui-aspect-ratio)',
			'[&>:is(img,video,iframe,picture,canvas,svg)]:block [&>:is(img,video,iframe,picture,canvas,svg)]:size-full [&>:is(img,video,iframe,canvas,svg)]:object-cover [&>iframe]:border-0',
			'[&>picture>img]:size-full [&>picture>img]:object-cover',
		],
	},
	variants: selection.variants,
	defaultVariants: { radius: 'none' },
})

/** Variantes de la receta de `UIAspectRatio`, derivadas de `aspectRatioTheme`. */
export type AspectRatioThemeProps = ThemeVariants<typeof aspectRatioTheme>

/** Radio de la caja de un `UIAspectRatio`, de `none` a `full`. */
export type UIAspectRatioRadius = NonNullable<AspectRatioThemeProps['radius']>
