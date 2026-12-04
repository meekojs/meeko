// Generado por scripts/build-appearance.mjs: no lo edites a mano. Cada clase se escribe completa para que Tailwind
// la encuentre al escanear; no construyas nombres de clase en tiempo de ejecución.
import type { HuePalette } from './types'

/** Nombres de las escalas de Radix Colors que se pueden usar como color crudo. */
export const hueNames = [
	'gray',
	'mauve',
	'slate',
	'sage',
	'olive',
	'sand',
	'tomato',
	'red',
	'ruby',
	'crimson',
	'pink',
	'plum',
	'purple',
	'violet',
	'iris',
	'indigo',
	'blue',
	'cyan',
	'teal',
	'jade',
	'green',
	'grass',
	'brown',
	'bronze',
	'gold',
	'sky',
	'mint',
	'lime',
	'yellow',
	'amber',
	'orange',
] as const

/**
 * Paleta de tonos crudos para `appearance()`. Habilítala de forma explícita con su segundo argumento: `color`
 * admite entonces estos nombres, que añaden la clase `tone-<nombre>` de `@meekojs/ui/hues`.
 *
 * @example
 * ```ts
 * import { appearance, defineTheme } from '@meekojs/ui/theme'
 * import { hues } from '@meekojs/ui/theme/hues'
 *
 * const tag = defineTheme({ ...appearance({ variant: ['soft'], color: ['primary', 'crimson'] }, { hues }) })
 * ```
 */
export const hues: HuePalette = { names: hueNames }
