// A colored surface that is also a tone (styles/surfaces.css): a card, a link card, an alert or a toast with a
// `color`, `auto` among them. Its root declares a tone and only paints itself with it (`ui-paint-*`); the elements
// inside it declare the context of the same family from the tone they inherit (`ui-context-*`). On one element,
// `tone-auto` (the accent of the parent) and a family that declares the accent of the content would be a cycle.
import { variants } from './variants'

/** A family of colored surface: a solid one on step 9 of the tone, a soft one on step 3 and a subtle one on step 2. */
export type SurfaceFamily = 'solid' | 'soft' | 'subtle'

/** The colors of the catalog but `neutral`, whose soft and subtle boxes are the neutral surface of each component. */
export type TintedColor = Exclude<keyof typeof variants.color, 'neutral'>

/** The colors that paint a colored soft or subtle surface. */
export const tintedColors = Object.keys(variants.color).filter((color) => color !== 'neutral') as TintedColor[]

/**
 * The classes of a colored surface of `family` in a recipe with slots: the paint on `base` and the context on each of
 * `slots`, the elements inside the root that hold its content.
 *
 * @example
 * ```ts
 * paintedSurface('solid', ['content', 'dismiss']) // { base: 'ui-paint-solid', content: 'ui-context-solid', dismiss: 'ui-context-solid' }
 * ```
 */
export const paintedSurface = <const S extends string>(family: SurfaceFamily, slots: readonly S[]): Record<'base' | S, string> => ({ base: `ui-paint-${family}`, ...Object.fromEntries(slots.map((slot) => [slot, `ui-context-${family}`])) }) as Record<'base' | S, string>
