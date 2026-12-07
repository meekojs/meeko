// The look of <UIComposer>: the box to write the next message of a conversation. It is one field, as the one of
// <UIInputGroup>: the group recipe paints the border, the background, the focus ring (when what has the focus is the text
// area, not a button of the toolbar, which has its own ring), the invalid border and the dimming of a disabled field, and
// the text area inside it gives up its own. The box is a grid of one column with three rows that span it, the
// attachments above, the text area and the toolbar below. The text area grows with its text, between `--ui-composer-rows`
// and `--ui-composer-max-rows` lines: the browsers that know `field-sizing: content` do it with no script, and the
// others get the height from the component, which sets it on `input`. The padding above and below the text is the same
// in the minimum and maximum height (`--ui-composer-pad-y`), so that the rows are rows of text.
import type { ThemeVariants } from '../../utils/theme'

import { appearance } from '../../theme/base/appearance'
import { defineTheme } from '../../utils/theme'

const selection = appearance({ radius: true }, { slot: 'field' })

/**
 * Receta de `UIComposer`, con los slots `base` (el `<form>`), `field` (la caja con borde, la de un campo de
 * `inputGroupTheme`), `attachments`, `input` (el `<textarea>`), `toolbar`, `actions`, `submit` y `footer` (fuera del
 * borde), y las variantes `size` (`sm`, `md` o `lg`) y `radius`. La altura del `<textarea>` sale de las variables
 * `--ui-composer-rows` y `--ui-composer-max-rows`, que pone el componente en `field`.
 *
 * @example
 * ```ts
 * import { composerTheme } from '@meekojs/ui/theme'
 *
 * const { field, input } = composerTheme({ size: 'lg', radius: 'xl' })
 * ```
 */
export const composerTheme = defineTheme({
	slots: {
		base: 'block w-full font-sans text-ui-foreground',
		field: '',
		attachments: 'col-span-full flex flex-wrap items-center gap-2',
		input: [
			'col-span-full min-w-0 resize-none overflow-y-auto',
			// Border, background, ring and dimming are the box's (see the group recipe).
			'border-0 bg-transparent! focus-visible:ring-0 focus-visible:outline-none disabled:opacity-100',
			// As tall as its text, between the rows asked for; the line is the one of the text area itself (`lh`).
			'field-sizing-content py-(--ui-composer-pad-y)',
			'min-h-[calc(var(--ui-composer-rows,1)*1lh_+_var(--ui-composer-pad-y)*2)] max-h-[calc(var(--ui-composer-max-rows,8)*1lh_+_var(--ui-composer-pad-y)*2)]',
		],
		toolbar: 'col-span-full flex items-center gap-1.5',
		actions: 'flex min-w-0 flex-1 flex-wrap items-center gap-1',
		submit: 'ms-auto flex flex-none items-center gap-1',
		footer: 'm-0 mt-2 px-1 text-sm/[inherit] text-ui-muted',
	},
	variants: {
		...selection.variants,
		size: {
			sm: { field: '[--ui-composer-pad-y:var(--ui-space-1-5)]', attachments: 'px-2 pt-2', input: 'ps-2 pe-2 text-(length:--ui-input-font-size-sm)', toolbar: 'px-1 pb-1' },
			md: { field: '[--ui-composer-pad-y:var(--ui-space-2)]', attachments: 'px-3 pt-3', input: 'ps-3 pe-3 text-(length:--ui-input-font-size)', toolbar: 'px-1.5 pb-1.5' },
			lg: { field: '[--ui-composer-pad-y:var(--ui-space-3)]', attachments: 'px-4 pt-4', input: 'ps-4 pe-4 text-(length:--ui-input-font-size)', toolbar: 'px-2 pb-2' },
		},
	},
	defaultVariants: { size: 'md', radius: 'lg' },
})

/** Variantes de la receta de `UIComposer`, derivadas de `composerTheme`. */
export type ComposerThemeProps = ThemeVariants<typeof composerTheme>

/** Tamaño de una caja de envío: `sm`, `md` o `lg`. */
export type UIComposerSize = NonNullable<ComposerThemeProps['size']>

/** Radio del contorno de una caja de envío, de `none` a `full`. */
export type UIComposerRadius = NonNullable<ComposerThemeProps['radius']>
