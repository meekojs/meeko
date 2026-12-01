// The look of <UIAlert>, whose box, actions and close button <UIToast> shares (../../theme/base/message.ts). The color comes from
// the shared catalog (`appearance()`), aimed at the `base` slot: `color` adds the class of its tone (`tone-auto` is
// the accent of the context) and `variant` paints with its steps. A message is not a control, so it drops the pointer
// states of the catalog. The default `soft` keeps the border of step 7 that a message always had, and the neutral
// one is the neutral surface. A message that paints a background is a surface (styles/surfaces.css): it declares
// the colors of the context again for its text, its actions and its close button; `outline` paints none and
// consumes the context of its parent. `defineTheme` merges the classes with Tailwind Merge, so the `class` of the
// consumer wins over the one of the recipe.
import type { ThemeVariants } from '../../utils/theme'

import { messageActions, messageBox, messageCompounds, messageDismiss, messageSelection } from '../../theme/base/message'
import { defineTheme } from '../../utils/theme'

/**
 * The surface each treatment establishes: a solid one on step 9 of its tone, a soft one on step 3 and `surface` on
 * step 2. `outline` is transparent. Shared with <UIToast>, which adds the neutral one (raised).
 */
export const messageSurfaces = [
	{ variant: 'solid', class: { base: 'ui-surface-solid' } },
	{ variant: 'soft', class: { base: 'ui-surface-soft' } },
	{ variant: 'surface', class: { base: 'ui-surface-subtle' } },
] as const

/** The close button reads the hover colors of its context: on a colored surface they are those of that surface. */
export const messageDismissHover = 'hover:bg-ui-control-hover hover:text-ui-foreground'

/**
 * Receta de `UIAlert`: `variant` y `color`, con los slots `base`, `icon`, `content`, `title`, `description`,
 * `actions` y `dismiss`. Sin ellas es un aviso `soft` y `neutral`, una superficie neutra con su borde; con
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
		content: 'min-w-0 flex-1',
		title: 'm-0 font-semibold',
		description: 'm-0 text-inherit',
		actions: messageActions,
		dismiss: [messageDismiss, messageDismissHover],
	},
	variants: messageSelection.variants,
	compoundVariants: [...messageSurfaces, ...messageCompounds('ui-surface-neutral border-ui-border bg-ui-surface text-ui-foreground')],
	defaultVariants: { variant: 'soft', color: 'neutral' },
})

/** Variantes de la receta de `UIAlert`, derivadas de `alertTheme`. */
export type AlertThemeProps = ThemeVariants<typeof alertTheme>

/** Tratamiento visual de un aviso o una notificación: `soft`, `surface`, `outline` o `solid`. */
export type UIMessageVariant = NonNullable<AlertThemeProps['variant']>

/** Color de un aviso o una notificación: `primary`, `secondary`, `neutral`, `success`, `info`, `warning`, `danger` o `auto`. */
export type UIMessageColor = NonNullable<AlertThemeProps['color']>
