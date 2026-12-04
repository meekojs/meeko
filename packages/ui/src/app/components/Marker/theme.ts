// The look of <UIMarker>: a status line or a system note inside a conversation. `default` is small muted text with its
// icon, `border` a row with a border and `separator` a text between two lines, the recipe of <UISeparator> with a
// label. A marker is not a surface: it reads the muted text and the border of its context and declares nothing.
import type { ThemeVariants } from '../../utils/theme'

import { defineTheme } from '../../utils/theme'
import { separatorTheme } from '../Separator/theme'

/**
 * Receta de `UIMarker`: `variant` (`default`, `border` o `separator`), con los slots `base`, `icon`, `label` y `dots`.
 * Sin ella es `default`: texto pequeño atenuado y centrado, con su icono. `border` lo mete en una fila con borde y
 * `separator` lo centra entre dos líneas, con la receta de `UISeparator` con etiqueta.
 *
 * @example
 * ```ts
 * import { markerTheme } from '@meekojs/ui/theme'
 *
 * const { base, label } = markerTheme({ variant: 'separator' })
 * ```
 */
export const markerTheme = defineTheme({
	slots: {
		base: 'meeko-ui-component m-0 box-border flex w-full min-w-0 items-center justify-center gap-2 font-sans text-sm leading-snug text-ui-muted',
		/** The icon: decorative, as tall as the text, drawn with lines. */
		icon: 'inline-flex size-(--ui-icon-size-sm) shrink-0 items-center justify-center [&>svg]:size-full [&>svg]:fill-none [&>svg]:stroke-current [&>svg]:[stroke-linecap:round] [&>svg]:[stroke-linejoin:round] [&>svg]:[stroke-width:var(--ui-icon-stroke-width)]',
		label: 'min-w-0 text-center wrap-anywhere',
		/** The three dots of a live marker: they beat one after the other, and stand still with `prefers-reduced-motion`. */
		dots: [
			'inline-flex shrink-0 items-center gap-1',
			'[&>span]:size-(--ui-marker-dot-size) [&>span]:rounded-full [&>span]:bg-current [&>span]:animate-[ui-marker-dot_var(--ui-marker-dot-duration)_var(--ui-ease-in-out)_infinite_alternate] motion-reduce:[&>span]:animate-none',
			'[&>span:nth-child(2)]:[animation-delay:calc(var(--ui-marker-dot-duration)/3)] [&>span:nth-child(3)]:[animation-delay:calc(var(--ui-marker-dot-duration)*2/3)]',
		],
	},
	variants: {
		variant: {
			default: {},
			border: { base: 'rounded-lg border-(length:--ui-border-width) border-solid border-ui-border px-3 py-2' },
			separator: { base: separatorTheme({ orientation: 'horizontal', labeled: true }).base(), label: 'whitespace-normal' },
		},
	},
	defaultVariants: { variant: 'default' },
})

/** Variantes de la receta de `UIMarker`, derivadas de `markerTheme`. */
export type MarkerThemeProps = ThemeVariants<typeof markerTheme>

/** Tratamiento visual de un marcador: `default`, `border` o `separator`. */
export type UIMarkerVariant = NonNullable<MarkerThemeProps['variant']>
