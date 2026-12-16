// The look of <UIDiff>: one line per row, as wide as the longest (or broken at the width of the block with `wrap`), with the colour of its kind (`diffLine`). The
// kind of a line is decided by the component, so it lives in its own constant and never becomes a prop.
//
// Colors. Like <UICodeBlock>, the block is a neutral surface of its own (`ui-surface-neutral`): its added and removed
// lines are the soft step of `tone-success` and `tone-danger` over it, a pair chosen for a neutral background that
// would not read on a solid card. The empty message has no background and reads the context.
import type { ThemeVariants } from '../../utils/theme'

import { focusRing } from '../../theme/base/focus'
import { inProse } from '../../theme/base/prose'
import { defineTheme } from '../../utils/theme'

/**
 * Receta de `UIDiff`, con los slots `base`, `line` y `empty` y la variante `wrap`. El color de cada línea sale de `diffLine`.
 *
 * @example
 * ```ts
 * import { diffTheme } from '@meekojs/ui/theme'
 *
 * const { base, line } = diffTheme()
 * ```
 */
export const diffTheme = defineTheme({
	slots: {
		base: [
			'm-0 max-h-(--ui-code-max-height) overflow-auto rounded-lg border-(length:--ui-border-width) border-ui-border ui-surface-neutral bg-ui-surface py-2',
			'font-mono text-sm leading-normal whitespace-pre text-ui-muted',
			focusRing,
			inProse,
		],
		line: 'block min-h-lh w-fit min-w-full px-4',
		empty: 'm-0 font-sans text-md text-ui-muted',
	},
	variants: {
		wrap: {
			// Long lines break instead of scrolling sideways, as in <UICodeBlock>; each line spans the block so that its color does too.
			true: { base: 'whitespace-pre-wrap wrap-anywhere', line: 'w-full' },
			false: '',
		},
	},
})

/** Variantes de la receta de `UIDiff`, derivadas de `diffTheme`. */
export type DiffThemeProps = ThemeVariants<typeof diffTheme>

/** The colour of each kind of line of a diff; the context keeps the text of the block. */
export const diffLine = {
	add: 'tone-success bg-tone-3 text-ui-foreground',
	remove: 'tone-danger bg-tone-3 text-ui-foreground',
	hunk: 'bg-ui-accent-soft text-ui-accent-text',
	file: 'font-medium text-ui-muted',
	context: '',
} as const
