// The look of <UIAlert>, whose box, actions and close button <UIToast> shares (../../theme/base/message.ts). The color comes from
// the shared catalog (`appearance()`), aimed at the `base` slot: each pair of `variant` and `color` is one compound
// variant with the steps of its scale. A message is not a control, so it drops the pointer states of the catalog.
// The default `soft` keeps the border of step 7 that a message always had, and the neutral one is the surface of
// the page. `defineTheme` merges the classes with Tailwind Merge, so the `class` of the consumer wins over the one
// of the recipe.
import type { ThemeVariants } from '../../utils/theme'

import { messageActions, messageBox, messageCompounds, messageDismiss, messageSelection } from '../../theme/base/message'
import { defineTheme } from '../../utils/theme'

/**
 * Receta de `UIAlert`: `variant` y `color`, con los slots `base`, `icon`, `content`, `title`, `description`,
 * `actions` y `dismiss`. Sin ellas es un aviso `soft` y `neutral`, la superficie de la página con su borde; con
 * otro color, el fondo suave de su escala con el borde del paso 7.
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
		dismiss: messageDismiss,
	},
	variants: messageSelection.variants,
	compoundVariants: messageCompounds('border-border bg-surface text-text'),
	defaultVariants: { variant: 'soft', color: 'neutral' },
})

/** Variantes de la receta de `UIAlert`, derivadas de `alertTheme`. */
export type AlertThemeProps = ThemeVariants<typeof alertTheme>

/** Tratamiento visual de un aviso o una notificación: `soft`, `surface`, `outline` o `solid`. */
export type UIMessageVariant = NonNullable<AlertThemeProps['variant']>

/** Color semántico de un aviso o una notificación: `primary`, `secondary`, `neutral`, `success`, `info`, `warning` o `danger`. */
export type UIMessageColor = NonNullable<AlertThemeProps['color']>
