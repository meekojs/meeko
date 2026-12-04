import type { ThemeVariants } from '../../utils/theme'

import { defineTheme } from '../../utils/theme'

/**
 * The look of <UILocaleSuggestion>: a raised panel (styles/surfaces.css: its buttons and its link read its colors) that
 * floats at the end of the screen, and enters with @starting-style. A phone keeps the two choices in one row: the link already says what the message says,
 * which stays for a screen reader.
 */
export const localeSuggestionTheme = defineTheme({
	slots: {
		base: [
			'fixed end-5 bottom-5 z-(--ui-z-floating) grid grid-cols-[auto_minmax(0,1fr)] [align-items:start] gap-x-3 gap-y-1.5',
			'w-[min(var(--ui-floating-panel-width),calc(100vw-var(--ui-space-8)))] p-4',
			'ui-surface-raised rounded-lg border-(length:--ui-border-width) border-ui-border-strong bg-ui-surface [box-shadow:var(--ui-shadow-lg)]',
			'font-sans text-md leading-normal text-ui-foreground',
			'transition-[opacity,translate] duration-(--ui-duration-slow) ease-out motion-reduce:transition-none motion-reduce:duration-0',
			'starting:[translate:0_var(--ui-space-3)] starting:opacity-(--ui-opacity-hidden)',
			'max-phone:inset-x-4 max-phone:bottom-4 max-phone:w-auto max-phone:grid-cols-[minmax(0,1fr)] max-phone:p-2',
		],
		icon: 'mt-0.5 text-ui-accent-text max-phone:hidden',
		message: [
			'm-0 text-pretty',
			'max-phone:absolute max-phone:size-(--ui-border-width) max-phone:overflow-hidden max-phone:whitespace-nowrap max-phone:[clip-path:inset(50%)]',
		],
		actions: 'col-start-2 mt-1.5 flex flex-wrap gap-2 max-phone:col-start-1 max-phone:mt-0',
		// The two choices, buttons of Button/theme: on a phone they share the row, at a smaller text size.
		go: 'max-phone:flex-auto max-phone:text-sm',
		stay: 'max-phone:flex-auto max-phone:text-sm',
	},
})

/** Variantes de la receta `localeSuggestionTheme`, derivadas de ella. */
export type LocaleSuggestionThemeProps = ThemeVariants<typeof localeSuggestionTheme>
