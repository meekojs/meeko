// The look of <UILocaleSwitcher>. Each property is set by one part only. It paints no background: it reads the colors of
// the surface it is on.
import type { ThemeVariants } from '../../utils/theme'

import { focusRingInset } from '../../theme/base/focus'
import { defineTheme } from '../../utils/theme'

/** The look of <UILocaleSwitcher>: the codes of the languages in a frame as tall as a control. */
export const localeSwitcherTheme = defineTheme({
	slots: {
		base: [
			'box-border inline-flex h-(--ui-control-height-md) flex-none items-center [justify-self:start] gap-0.5',
			'rounded-md border-(length:--ui-border-width) border-ui-border p-0.5 font-sans',
		],
		link: [
			'grid h-full min-w-8 place-items-center rounded-sm px-1.5',
			'text-md font-medium text-ui-muted no-underline decoration-current hover:text-ui-foreground',
			'[&[aria-current]]:bg-ui-active [&[aria-current]]:text-ui-foreground',
			'transition-[background-color,color] duration-(--ui-duration-fast) ease-[ease] motion-reduce:transition-none motion-reduce:duration-0',
			focusRingInset,
		],
	},
})

/** Variantes de la receta `localeSwitcherTheme`, derivadas de ella. */
export type LocaleSwitcherThemeProps = ThemeVariants<typeof localeSwitcherTheme>
