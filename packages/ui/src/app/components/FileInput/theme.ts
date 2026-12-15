// The look of <UIFileInput>: a dashed zone that is the label of a native <input type="file"> laid over it, unseen, so that
// the browser opens its dialog and takes the files dropped on it, and the focus and the keys are the input's. The zone shows
// an icon and one or two lines of text, or only the icon in its compact form, a square for a grid of thumbnails. Dragging
// files over it, the zone takes the accent; a disabled one is dimmed, and an invalid one takes the invalid border.
import type { ThemeVariants } from '../../utils/theme'

import { defineTheme } from '../../utils/theme'
import { fieldError } from '../Field/theme'

/**
 * Receta de `UIFileInput`, con los slots `base` (la raíz, que contiene la zona y su mensaje de error), `zone` (el
 * `<label>` punteado), `input` (el `<input type="file">`, que cubre la zona sin verse), `icon`, `label`, `description`
 * y `error`, y la variante `compact` (una zona cuadrada con sólo el icono). Con `data-dragging`, que el componente pone mientras hay
 * archivos encima, la zona toma el acento. El anillo de foco es el del `<input>`, pintado en la zona; el borde inválido, el de `aria-invalid`.
 *
 * @since 2.2.0
 * @example
 * ```ts
 * import { fileInputTheme } from '@meekojs/ui/theme'
 *
 * const { zone, label } = fileInputTheme({ compact: true })
 * ```
 */
export const fileInputTheme = defineTheme({
	slots: {
		base: 'grid gap-1.5 font-sans text-ui-foreground',
		zone: [
			'group relative flex flex-col items-center justify-center gap-1 rounded-lg border-(length:--ui-border-width) border-dashed border-ui-border-strong bg-ui-control p-4 text-center',
			'transition-[background-color,border-color] duration-(--ui-duration-fast) ease-[ease] motion-reduce:transition-none motion-reduce:duration-0',
			'hover:not-has-disabled:bg-ui-control-hover has-aria-invalid:border-ui-invalid',
			// Files over the zone (`data-dragging`, which the component sets): the accent, over the invalid border too.
			'data-dragging:border-ui-accent data-dragging:bg-ui-accent-soft',
			// The line of `focusRing` (theme/base/focus.ts), on the zone that holds the focused input, without its halo.
			'has-focus-visible:outline-(length:--ui-focus-ring-width) has-focus-visible:outline-solid has-focus-visible:outline-ui-focus has-focus-visible:outline-offset-(--ui-focus-ring-offset)',
			'has-disabled:cursor-not-allowed has-disabled:opacity-(--ui-opacity-disabled)',
		],
		// It covers the zone: a click, the keys and a drop reach the native control. The cursor is the one of its zone.
		input: 'absolute inset-0 size-full cursor-pointer opacity-(--ui-opacity-hidden) disabled:cursor-[inherit]',
		icon: 'text-ui-muted',
		label: 'text-sm/[inherit] font-medium',
		description: 'text-sm/[inherit] text-ui-muted',
		error: fieldError,
	},
	variants: {
		compact: {
			true: { zone: 'size-(--ui-file-input-compact-size) p-0', label: 'sr-only', description: 'sr-only' },
			false: {},
		},
	},
	defaultVariants: { compact: false },
})

/** Variantes de la receta de `UIFileInput`, derivadas de `fileInputTheme`: `compact`. */
export type FileInputThemeProps = ThemeVariants<typeof fileInputTheme>
