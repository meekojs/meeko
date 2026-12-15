// The look of <UIAlert>, whose box, actions and close button <UIToast> shares (../../theme/base/message.ts). The color comes from
// the shared catalog (`appearance()`), aimed at the `base` slot: `color` adds the class of its tone (`tone-auto` is
// the accent of the context) and `variant` paints with its steps. A message is not a control, so it drops the pointer
// states of the catalog. The default `soft` keeps the border of step 7 that a message always had, and the neutral
// one is the neutral surface. A message that paints a background is a surface (styles/surfaces.css): a colored one
// paints its root with its tone (`ui-paint-*`), and its icon, its content and its close button declare the colors of
// the context again for its text and its actions (`ui-context-*`), so that `color="auto"` can read the accent of its
// parent on the root; `outline` paints none and consumes the context of its parent. `defineTheme` merges the classes with Tailwind Merge, so the `class` of the
// consumer wins over the one of the recipe.
import type { ThemeVariants } from '../../utils/theme'

import { messageActions, messageBox, messageCompounds, messageDismiss, messageSelection } from '../../theme/base/message'
import { paintedSurface, tintedColors } from '../../theme/base/surface'
import { defineTheme } from '../../utils/theme'
import { containerGutters, containerSizes } from '../Container/theme'

/**
 * The surface each treatment establishes, painted on the root and declared on `slots`: a solid one on step 9 of its
 * tone, a soft one on step 3 and `surface` on step 2. `outline` is transparent. A neutral soft message is the neutral
 * surface of each component instead (`messageCompounds`). Shared with <UIToast>.
 */
export const messageSurfaces = <const S extends string>(slots: readonly S[]) =>
	[
		{ variant: 'solid', class: paintedSurface('solid', slots) },
		{ variant: 'soft', color: tintedColors, class: paintedSurface('soft', slots) },
		{ variant: 'surface', class: paintedSurface('subtle', slots) },
	] as const

/**
 * Receta de `UIAlert`: `variant`, `color` y `layout`, con los slots `base`, `container` (la caja interior de `banner`; en `box` no pinta ninguna), `icon`, `content`, `title`,
 * `description`, `actions` y `dismiss`. Sin ellas es un aviso `soft` y `neutral`, una superficie neutra con su borde; con
 * otro color, el fondo suave de su escala con el borde del paso 7. Con fondo (`soft`, `surface`, `solid`) es una
 * superficie: su contenido toma sus colores.
 *
 * @example
 * ```ts
 * import { alertTheme } from '@meekojs/ui/theme'
 *
 * const { base, title } = alertTheme({ color: 'warning' })
 * ```
 */
export const alertTheme = defineTheme({
	slots: {
		// In the text of <UIProse> it is a block of its own, with the space of a paragraph under it unless it ends the text.
		base: [...messageBox, '[.meeko-ui-prose>&]:mt-0 [.meeko-ui-prose>&:not(:last-child)]:mb-6'],
		/** The icon snippet: a direct <svg> is drawn with lines, as tall as the first line. */
		icon: [
			'inline-flex w-(--ui-icon-size) h-[calc(var(--ui-font-size-md)*var(--ui-line-height-normal))] shrink-0',
			'[&>svg]:size-full [&>svg]:fill-none [&>svg]:stroke-current [&>svg]:[stroke-linecap:round] [&>svg]:[stroke-linejoin:round] [&>svg]:[stroke-width:var(--ui-icon-stroke-width)]',
		],
		/** The inner box of a `banner`, as wide as the page: the background stays on the root, from side to side. In a `box` it has no box of its own. */
		container: '',
		content: 'min-w-0 flex-1',
		title: 'm-0 font-semibold',
		description: 'm-0 text-inherit',
		actions: messageActions,
		dismiss: messageDismiss,
	},
	variants: {
		...messageSelection.variants,
		// `banner` is a strip from side to side: only the bottom border, no corners and no padding of its own (the container has it).
		layout: {
			box: { container: 'contents' },
			banner: { base: 'rounded-none border-x-0 border-t-0 p-0', container: `mx-auto box-border flex w-full min-w-0 max-w-(--ui-container-size) items-start gap-3 px-(--ui-container-padding) py-4 ${containerSizes.xl} ${containerGutters.md}` },
		},
	},
	compoundVariants: [...messageSurfaces(['icon', 'content', 'dismiss']), ...messageCompounds('ui-surface-neutral border-ui-border bg-ui-surface text-ui-foreground')],
	defaultVariants: { variant: 'soft', color: 'neutral', layout: 'box' },
})

/** Variantes de la receta de `UIAlert`, derivadas de `alertTheme`. */
export type AlertThemeProps = ThemeVariants<typeof alertTheme>

/** Tratamiento visual de un aviso o una notificación: `soft`, `surface`, `outline` o `solid`. */
export type UIMessageVariant = NonNullable<AlertThemeProps['variant']>

/** Color de un aviso o una notificación: `primary`, `secondary`, `neutral`, `success`, `info`, `warning`, `danger` o `auto`. */
export type UIMessageColor = NonNullable<AlertThemeProps['color']>
