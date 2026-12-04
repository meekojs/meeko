import type { ThemeVariants } from '../../utils/theme'

import { focusRing } from '../../theme/base/focus'
import { defineTheme } from '../../utils/theme'

/** No transition when the reader asks for less motion. */
const still = 'motion-reduce:transition-none motion-reduce:duration-0'

/** The look of <UIBreadcrumb>: an ordered list whose steps a slash divides. */
export const breadcrumbTheme = defineTheme({
	slots: {
		base: 'font-sans text-sm/[inherit] text-ui-muted',
		list: 'm-0 flex list-none flex-wrap items-center gap-x-1.5 gap-y-1 p-0',
		item: "inline-flex min-w-0 items-center gap-1.5 not-first:before:opacity-(--ui-opacity-subtle) not-first:before:content-['/'_/_'']",
		link: [
			'rounded-xs text-inherit no-underline decoration-current hover:text-ui-foreground hover:underline hover:underline-offset-(--ui-underline-offset)',
			'transition-[color] duration-(--ui-duration-fast) ease-[ease]',
			still,
			focusRing,
		],
		current: 'aria-[current=page]:font-medium aria-[current=page]:text-ui-foreground',
	},
})

/** Variantes de la receta `breadcrumbTheme`, derivadas de ella. */
export type BreadcrumbThemeProps = ThemeVariants<typeof breadcrumbTheme>
