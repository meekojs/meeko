// The look of <UITrace>: the steps of a process as a timeline. Each step has a marker (a circle with the icon of its status) and
// a line that joins it to the next one, in a rail at the side of its text. The status paints the marker and the title with the
// tones of the catalog (`tone-primary` for what is running, `tone-success`, `tone-danger`); a pending step is muted, and a
// step with no status is neutral. A step that folds is a native <details> with the summary and the chevron of
// <UIDisclosure>. The rail runs the whole height of its step, so the lines of two steps touch.
import type { ThemeVariants } from '../../utils/theme'

import { focusRing } from '../../theme/base/focus'
import { defineTheme } from '../../utils/theme'

/** The classes of the marker of a running step whose icon is its own (without the spinner): it pulses, and stands still with reduced motion. */
export const traceMarkerPulse = 'animate-pulse motion-reduce:animate-none'

/**
 * Receta de `UITrace`, con los slots `base`, `list`, `item`, `rail`, `marker`, `line`, `body`, `row`, `title`, `link`,
 * `description`, `summary`, `chevron`, `detail`, `action` y `live`. El estado de cada paso pinta su marcador y su título con
 * {@link traceStatusTheme}. El marcador mide `--ui-trace-marker-size`.
 *
 * @example
 * ```ts
 * import { traceTheme } from '@meekojs/ui/theme'
 *
 * const { marker, title } = traceTheme()
 * ```
 */
export const traceTheme = defineTheme({
	slots: {
		base: 'min-w-0 font-sans text-ui-foreground',
		list: 'm-0 flex list-none flex-col p-0',
		item: 'group/step flex min-w-0 gap-3',
		/** The column of the marker and of the line under it. */
		rail: 'flex flex-none flex-col items-center',
		marker: 'flex size-(--ui-trace-marker-size) flex-none items-center justify-center rounded-full border-(length:--ui-border-width) border-solid',
		/** The line to the next step: it fills the rail, and the last step has none. */
		line: 'my-1 min-h-3 w-(--ui-border-width) flex-1 rounded-full bg-ui-border group-last/step:hidden',
		body: 'min-w-0 flex-1 pt-0.5 pb-4 group-last/step:pb-0',
		/** The title row of a step that folds and has a destination: the details and, beside them, the button that opens it. */
		row: 'flex items-start gap-2',
		title: 'm-0 flex min-w-0 flex-wrap items-baseline gap-x-1 text-md leading-snug font-medium',
		/** The link or the button of a title, with the look of the text and a line under it that hovering darkens. */
		link: 'cursor-pointer border-0 bg-transparent p-0 text-start font-[inherit] text-inherit underline decoration-ui-border underline-offset-2 hover:decoration-current focus-visible:rounded-xs',
		description: 'm-0 text-sm leading-normal text-ui-muted',
		summary: ['flex cursor-pointer list-none items-start gap-1.5 rounded-sm [&::-webkit-details-marker]:hidden', focusRing],
		chevron: 'mt-1 flex-none',
		detail: 'mt-2 text-sm leading-normal',
		action: 'flex-none',
		/** The summary of the process, for a screen reader: it changes when a step starts, fails or the process ends. */
		live: 'sr-only',
	},
})

/**
 * The colors of a step by its status, for its marker and its title: `none` (a step without status, neutral), `pending`
 * (muted), `running` (`tone-primary`: what is active), `done` (`tone-success`) and `error` (`tone-danger`). Not a variant
 * of `traceTheme`, so that the props of `UITrace` do not offer it: each step has its own.
 */
export const traceStatusTheme = defineTheme({
	slots: {
		marker: '',
		title: '',
	},
	variants: {
		status: {
			none: { marker: 'border-ui-border bg-ui-surface text-ui-subtle' },
			pending: { marker: 'border-ui-border bg-ui-surface text-ui-subtle', title: 'text-ui-muted' },
			running: { marker: 'tone-primary border-tone-7 bg-tone-3 text-tone-11' },
			done: { marker: 'tone-success border-tone-7 bg-tone-3 text-tone-11' },
			error: { marker: 'tone-danger border-tone-7 bg-tone-3 text-tone-11', title: 'tone-danger text-tone-11' },
		},
	},
	defaultVariants: { status: 'none' },
})

/** Variantes de la receta de `UITrace`, derivadas de `traceTheme`. */
export type TraceThemeProps = ThemeVariants<typeof traceTheme>

/** Estado de un paso: `pending`, `running`, `done` o `error`. */
export type UITraceStatus = Exclude<NonNullable<ThemeVariants<typeof traceStatusTheme>['status']>, 'none'>
