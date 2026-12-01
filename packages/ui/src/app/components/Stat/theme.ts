// The look of <UIStat>: a big value between its label and its context, in a <dl> of the text of the page whose
// term is small soft text. A value never widens its column: it breaks anywhere. <UIDescriptionList> shares the
// list, the term and the value (../DescriptionList/theme.ts).
import type { ThemeVariants } from '../../utils/theme'

import { focusRing } from '../../theme/base/focus'
import { defineTheme } from '../../utils/theme'

/** A <dl> in the text of its context. */
export const dataList = 'm-0 grid min-w-0 font-sans text-md leading-normal font-regular text-ui-foreground [overflow-wrap:anywhere]'

/** The term of a <dl>. */
export const dataTerm = 'text-sm/[inherit] text-ui-muted'

/** A value, and its figures in columns. */
export const dataValue = 'm-0 tabular-nums'

/**
 * The text of a color with a meaning: step 11 of its tone, unless the surface it is on sets `--ui-status-text`
 * (styles/surfaces.css), as the colored ones do.
 */
const statusText = 'text-[color:var(--ui-status-text,var(--ui-tone-11))]'

/** The context under a value. */
export const dataDetail = [dataValue, dataTerm]

/**
 * Receta de `UIStat`, con los slots `base`, `label`, `hint`, `value`, `detail`, `change`, `delta`, `icon`, `period`,
 * `trend`, `action` y `link`. Con una variación, un periodo, un sparkline o un enlace es una cifra clave (`kpi`): su
 * `<dl>` es el contenedor de su modo compacto, por debajo del ancho de `--container-stat-narrow`. Sus variantes no
 * son props: el componente las decide por su contenido. `color` es el de la variación: `success` si va en la
 * dirección buena, `danger` si no y `neutral` sin cambio.
 *
 * @example
 * ```ts
 * import { statTheme } from '@meekojs/ui/theme'
 *
 * const { base, value } = statTheme({ kpi: true, color: 'success', direction: 'up' })
 * ```
 */
export const statTheme = defineTheme({
	slots: {
		base: [dataList, 'content-start gap-1'],
		label: dataTerm,
		/** The <UIHint> after the label, a space away from its text. */
		hint: 'ms-1',
		value: [dataValue, 'text-2xl/[inherit] font-semibold tracking-tight'],
		detail: dataDetail,
		/** The change and its period, on one line that wraps. */
		change: 'm-0 flex flex-wrap items-baseline gap-x-1.5 text-sm/[inherit] text-ui-muted',
		/** The arrow and the signed change, in the colour of its direction. */
		delta: 'inline-flex items-center gap-0.5 self-center font-medium tabular-nums',
		icon: '',
		period: '',
		trend: 'm-0 min-w-0',
		action: 'm-0 text-sm/[inherit]',
		link: ['rounded-xs font-medium text-ui-accent-text underline decoration-current underline-offset-(--ui-underline-offset) hover:text-ui-foreground', focusRing],
	},
	variants: {
		/**
		 * A key figure: the <dl> is a container, so its parts follow its width. Its intrinsic width stands in
		 * for that of its content, which a container does not give: in a row of flex items it keeps a size.
		 */
		kpi: {
			false: {},
			true: {
				base: '@container [contain-intrinsic-inline-size:var(--ui-stat-intrinsic-width)]',
				value: '@max-stat-narrow:text-xl/[inherit]',
			},
		},
		/**
		 * With a trend: the sparkline goes beside the value, in a second column as wide as its token; below
		 * --container-stat-narrow it takes a row of its own, under the change, and the empty column takes no space
		 * because the gap is its margin.
		 */
		chart: {
			false: {},
			true: {
				base: 'grid-cols-[minmax(0,1fr)_auto]',
				label: 'col-span-full',
				value: 'col-[1]',
				change: 'col-span-full',
				detail: 'col-span-full',
				trend: [
					'col-[2] row-[2] ms-4 w-(--ui-stat-trend-width) self-center',
					'@max-stat-narrow:col-span-full @max-stat-narrow:row-auto @max-stat-narrow:ms-0 @max-stat-narrow:w-auto',
				],
				action: 'col-span-full',
			},
		},
		/**
		 * Good, bad or neither: the direction of the change against the one that is good. On the page and on a neutral
		 * surface the good and the bad keep their own tone (`tone-success`, `tone-danger`, step 11); on a colored surface
		 * step 11 of another tone does not reach 4.5:1 (on a solid it can be the same color), so they take
		 * `--ui-status-text`, the text of that surface, and the arrow, the sign and the sentence for screen readers
		 * tell the direction. The neutral one is the text.
		 */
		color: {
			neutral: { delta: 'text-ui-foreground' },
			success: { delta: ['tone-success', statusText] },
			danger: { delta: ['tone-danger', statusText] },
		},
		/** The arrow of a flat change points to the end of the line, in either direction of the text. */
		direction: {
			up: {},
			down: {},
			flat: { icon: 'rtl:[scale:-1_1]' },
		},
	},
	defaultVariants: {
		kpi: false,
		chart: false,
		color: 'neutral',
		direction: 'flat',
	},
})

/** Variantes de la receta de `UIStat`, derivadas de `statTheme`. */
export type StatThemeProps = ThemeVariants<typeof statTheme>
