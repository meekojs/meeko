// The look of <UICommandPalette>: a trigger with the look of a search field, and a dialog with a field, a status
// and a list of rows. The dialog is the one of <UIModal> (`modalSurface`), placed higher and wider. The
// `trigger` and `item` snippets are the app's markup: the trigger paints a direct <svg> as the icon, a direct
// <span> with <kbd> as the shortcut and any other direct <span> as the label; a row paints <strong> as the title
// and <small> as the excerpt; the dialog paints every <mark> as what was found.
import type { ThemeVariants } from '../../utils/theme'

import { focusRing } from '../../theme/base/focus'
import { defineTheme } from '../../utils/theme'
import { modalInsets, modalSurface } from '../Modal/theme'

/** A key of a shortcut, in the trigger and in the close button. */
const kbd = [
	'[&_kbd]:rounded-xs [&_kbd]:border-(length:--ui-border-width) [&_kbd]:border-solid [&_kbd]:border-ui-border [&_kbd]:bg-ui-panel [&_kbd]:px-1 [&_kbd]:py-0',
	'[&_kbd]:font-mono [&_kbd]:text-xs [&_kbd]:leading-normal [&_kbd]:font-medium',
]

/** The search icon, in the trigger and in the field. */
const icon = 'size-(--ui-command-icon-size) flex-none fill-none stroke-current [stroke-linecap:round] [stroke-width:var(--ui-command-icon-stroke)]'

/**
 * Receta de `UICommandPalette`, con los slots `trigger`, `base` (el `<dialog>`), `field`, `icon`, `input`, `close`
 * (`Esc`, o una ✕ con puntero táctil o en móvil), `status`, `list` y `row`. El diálogo es el de `UIModal`, más alto y más ancho.
 *
 * @example
 * ```ts
 * import { commandPaletteTheme } from '@meekojs/ui/theme'
 *
 * const { trigger, row } = commandPaletteTheme()
 * ```
 */
export const commandPaletteTheme = defineTheme({
	slots: {
		/** The trigger: a phone keeps the icon, since the label and the shortcut do not fit and it has no keyboard for them. */
		trigger: [
			'box-border inline-flex min-h-(--ui-control-height-md) min-w-(--ui-command-trigger-width) cursor-pointer items-center gap-2 py-0 pr-1 pl-2',
			'rounded-md border-(length:--ui-border-width) border-solid border-ui-border-strong bg-ui-control hover:bg-ui-control-hover',
			'font-sans text-control-md leading-snug font-regular text-ui-muted hover:text-ui-foreground',
			'transition-[background-color,color] duration-(--ui-duration-fast) ease-[ease] motion-reduce:transition-none motion-reduce:duration-0',
			focusRing,
			...kbd,
			'[&>svg]:size-(--ui-command-icon-size) [&>svg]:flex-none [&>svg]:fill-none [&>svg]:stroke-current [&>svg]:[stroke-linecap:round] [&>svg]:[stroke-width:var(--ui-command-icon-stroke)]',
			'[&>span:not(:has(kbd))]:flex-1 [&>span:not(:has(kbd))]:text-start [&>span:has(kbd)]:inline-flex [&>span:has(kbd)]:gap-0.5',
			'max-compact:w-(--ui-control-height-md) max-compact:min-w-0 max-compact:justify-center max-compact:border-transparent max-compact:bg-transparent max-compact:p-0',
			'max-compact:[&>span:has(kbd)]:hidden max-compact:[&>span:not(:has(kbd))]:hidden',
		],
		/** The dialog of <UIModal>, near the top of the page and inside the safe area of the device; `mark` is what was found. */
		base: [
			modalInsets,
			...modalSurface,
			'mx-auto mt-[max(var(--ui-command-offset),var(--modal-inset-y))] mb-auto',
			'w-[min(var(--ui-command-width),calc(100vw-var(--ui-space-8)-2*var(--modal-inset-x)))] max-h-[min(var(--ui-command-max-height),calc(100dvh-var(--ui-space-16)-2*var(--modal-inset-y)))]',
			'[&_mark]:rounded-xs [&_mark]:bg-ui-accent-soft [&_mark]:text-ui-accent-text',
		],
		/** The field has no outline of its own: its line shows where the keyboard is. */
		field: [
			'flex flex-none items-center gap-3 px-4 py-3 text-ui-muted',
			'border-b-(length:--ui-border-width) [border-bottom-style:solid] border-b-ui-border has-[input:focus-visible]:border-b-ui-focus',
			'transition-[border-color] duration-(--ui-duration-fast) ease-[ease] motion-reduce:transition-none motion-reduce:duration-0',
		],
		icon,
		input: [
			'min-w-0 flex-1 bg-transparent [border:0] [outline:0]',
			'font-sans text-lg leading-normal font-regular text-ui-foreground caret-ui-accent placeholder:text-ui-placeholder',
			'[&::-webkit-search-cancel-button]:hidden',
		],
		// A keyboard has the Esc key; a finger or a phone has no such key, so the close button is a cross there (the two are in the markup, so nothing flickers on hydration).
		close: [
			'inline-flex flex-none cursor-pointer items-center justify-center rounded-sm [border:0] bg-transparent p-0',
			...kbd,
			'hover:[&_kbd]:text-ui-foreground [&>svg]:hidden',
			'pointer-coarse:size-(--ui-control-height-lg) pointer-coarse:[&>kbd]:hidden pointer-coarse:[&>svg]:block',
			'max-compact:size-(--ui-control-height-lg) max-compact:[&>kbd]:hidden max-compact:[&>svg]:block',
			focusRing,
		],
		status: 'flex-none text-sm leading-relaxed text-ui-muted not-empty:p-4',
		list: 'm-0 min-h-0 flex-1 list-none overflow-y-auto overscroll-contain p-1.5',
		/** A row: indented under its parent, and with the keyboard ring when it is the active one. */
		row: [
			'box-border block w-full cursor-pointer px-3 py-2 data-[depth=1]:ms-4 data-[depth=1]:w-[calc(100%-var(--ui-space-4))]',
			'rounded-sm [border:0] bg-transparent hover:bg-ui-active aria-selected:bg-ui-active aria-selected:[box-shadow:var(--ui-option-active-ring)]',
			'[font:inherit] text-start text-ui-foreground [text-decoration:none]',
			'[&_strong]:block [&_strong]:font-medium',
			'[&_small]:mt-0.5 [&_small]:block [&_small]:text-sm [&_small]:leading-normal [&_small]:text-ui-muted',
		],
	},
})

/** Variantes de la receta de `UICommandPalette`, derivadas de `commandPaletteTheme`. */
export type CommandPaletteThemeProps = ThemeVariants<typeof commandPaletteTheme>
