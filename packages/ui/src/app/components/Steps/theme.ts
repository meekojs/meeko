// The look of <UISteps>: an ordered list (`<ol>`) of steps. `variant` chooses the presentation: `numbered` and `dots`
// draw a round indicator joined by connectors, `timeline` is their vertical version with a date, and `list` is the
// list of a process, with no indicators or connectors: a big numeral in the first column, the title and the
// description in the second and the snippet `aside` in the third, with rows separated by `border-ui-border`. The color
// comes from the shared catalog (`appearance()`), aimed at the `base` slot: `color` adds the class of its tone, and the
// status of each step (`stepsStatusTheme`: complete, current, upcoming) paints its indicator and its connector with the
// steps of that scale, which in `list` also colors the numeral. `orientation` only affects `numbered` and `dots` (the
// others are always vertical, and those two are vertical until `md`); `size` sets the side of the indicator
// (`--steps-indicator`) or the size of the numeral. A list of steps is static: it has no pointer states.
// `defineTheme` merges the classes with Tailwind Merge, so the `class` of the consumer wins over the one of the recipe.
import type { ThemeVariants } from '../../utils/theme'

import { appearance } from '../../theme/base/appearance'
import { defineTheme } from '../../utils/theme'

const { color } = appearance({ color: true }, { slot: 'base' }).variants

/**
 * Receta de `UISteps`, con los slots `base` (el `<ol>`), `item`, `connector`, `indicator`, `icon`, `dot`, `numeral`,
 * `content` (el texto, con el snippet `content` al final), `date`, `title`, `description` y `aside`. Sin variantes es una lista numerada `primary` de tamaño `md`,
 * horizontal desde `md`. El estado de cada paso pinta su indicador y su conector con {@link stepsStatusTheme}.
 *
 * @example
 * ```ts
 * import { stepsTheme } from '@meekojs/ui/theme'
 *
 * const { base, item, numeral } = stepsTheme({ variant: 'list', size: 'sm' })
 * ```
 */
export const stepsTheme = defineTheme({
	slots: {
		base: [
			'meeko-ui-component m-0 flex min-w-0 list-none flex-col p-0 font-sans text-ui-foreground',
			// Half of what the indicator is shorter than a line of the title: the indicator and the first line share their center.
			'[--steps-offset:max(var(--ui-space-1)*0,calc((var(--ui-space-5)_-_var(--steps-indicator))/2))]',
		],
		item: 'relative flex min-w-0 flex-wrap gap-3 pb-6 last:pb-0',
		connector: ['absolute w-0.5 rounded-full', 'start-[calc(var(--steps-indicator)/2_-_var(--ui-space-0-5)/2)] top-[calc(var(--steps-offset)_+_var(--steps-indicator)_+_var(--ui-space-1))] bottom-1'],
		indicator: ['relative mt-(--steps-offset) inline-flex size-(--steps-indicator) shrink-0 items-center justify-center', 'rounded-full border-(length:--ui-border-width) border-solid leading-none font-medium tabular-nums'],
		icon: 'size-[calc(var(--steps-indicator)*0.5)] shrink-0',
		dot: 'size-[40%] rounded-full bg-current',
		numeral: 'leading-none font-semibold text-tone-11 tabular-nums',
		content: 'flex min-w-0 flex-col gap-0.5 pt-[max(var(--ui-space-1)*0,calc((var(--steps-indicator)_-_var(--ui-space-5))/2))]',
		date: 'text-xs leading-4 text-ui-muted',
		title: 'text-sm leading-5 font-medium text-ui-foreground',
		description: 'text-ui-muted',
		/** What each step carries at its end: the snippet `aside`, in the third column of `list`. It goes to the next line when it does not fit. */
		aside: 'ms-auto flex max-w-full min-w-0 flex-wrap items-center gap-2',
	},
	variants: {
		color,
		orientation: {
			horizontal: {
				base: 'md:flex-row',
				item: 'md:flex-1 md:flex-col md:gap-2 md:pe-4 md:pb-0 md:last:pe-0',
				connector: 'md:start-[calc(var(--steps-indicator)_+_var(--ui-space-2))] md:end-2 md:top-[calc(var(--steps-indicator)/2_-_var(--ui-space-0-5)/2)] md:bottom-auto md:h-0.5 md:w-auto',
				indicator: 'md:mt-0',
				content: 'md:pt-0',
			},
			vertical: {},
		},
		size: {
			sm: { base: '[--steps-indicator:var(--ui-space-6)]', indicator: 'text-xs leading-none', description: 'text-xs leading-4', numeral: 'text-md' },
			md: { base: '[--steps-indicator:var(--ui-space-8)]', indicator: 'text-sm leading-none', description: 'text-sm leading-5', numeral: 'text-lg leading-none' },
		},
		variant: {
			numbered: {},
			dots: {},
			timeline: { item: 'pb-8' },
			// The list of a process: rows that touch, separated by a line, with the numeral in place of the indicator.
			list: {
				base: 'border-t-(length:--ui-border-width) border-solid border-ui-border',
				item: [
					'grid gap-x-5 gap-y-3 border-b-(length:--ui-border-width) border-solid border-ui-border p-5 last:p-5',
					'sm:grid-cols-[var(--ui-space-12)_minmax(0,1fr)_auto] sm:items-start',
				],
				content: 'gap-2 pt-0',
				title: 'text-lg leading-tight font-semibold',
				description: 'leading-6',
				aside: 'ms-0 sm:self-center',
			},
		},
	},
	compoundVariants: [
		{ variant: 'dots', size: 'sm', class: { base: '[--steps-indicator:calc(var(--ui-space-1)*3.5)]' } },
		{ variant: 'dots', size: 'md', class: { base: '[--steps-indicator:var(--ui-space-4)]' } },
		{ variant: 'list', size: 'sm', class: { title: 'text-md' } },
	],
	defaultVariants: { color: 'primary', orientation: 'horizontal', size: 'md', variant: 'numbered' },
})

/**
 * The colors of the indicator and of the connector of a step by its status: `complete` (the solid of the tone, and the
 * connector that leaves it, also in the tone), `current` (the soft tone with a border of the tone) and `upcoming`
 * (a neutral circle). Not a variant of `stepsTheme`, so that the props of `UISteps` do not offer it: each step has its own.
 */
export const stepsStatusTheme = defineTheme({
	slots: {
		connector: '',
		indicator: '',
	},
	variants: {
		status: {
			complete: { connector: 'bg-tone-9', indicator: 'border-transparent bg-tone-9 text-tone-contrast' },
			current: { connector: 'bg-ui-border', indicator: 'border-tone-9 bg-tone-3 text-tone-11' },
			upcoming: { connector: 'bg-ui-border', indicator: 'border-ui-border-strong bg-ui-surface text-ui-muted' },
		},
	},
	defaultVariants: { status: 'upcoming' },
})

/** Variantes de la receta de `UISteps`, derivadas de `stepsTheme`. */
export type StepsThemeProps = ThemeVariants<typeof stepsTheme>

/** Presentación de la lista de pasos: `numbered`, `dots`, `timeline` o `list`. */
export type UIStepsVariant = NonNullable<StepsThemeProps['variant']>
/** Dirección de `numbered` y `dots`: `horizontal` (desde `md`) o `vertical`. */
export type UIStepsOrientation = NonNullable<StepsThemeProps['orientation']>
/** Tamaño del indicador o del numeral: `sm` o `md`. */
export type UIStepsSize = NonNullable<StepsThemeProps['size']>
/** Color de la lista de pasos: `primary`, `secondary`, `neutral`, `success`, `info`, `warning`, `danger` o `auto`, el acento de la superficie en la que está. */
export type UIStepsColor = NonNullable<StepsThemeProps['color']>
/** Estado de un paso dentro del proceso: `complete`, `current` o `upcoming`. */
export type UIStepsStatus = NonNullable<ThemeVariants<typeof stepsStatusTheme>['status']>
