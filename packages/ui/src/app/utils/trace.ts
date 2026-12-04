// What <UITrace> works out from its steps: the stroke of an icon, the text that says the status of a step to a screen reader
// and the summary of the process, which a hidden region announces.
import type { UITraceStatus } from '../components/Trace/theme'
import type { UIMessages } from '../types/messages'

import { icons } from './icons'
import { fillMessage } from './messages'

/** The strokes of the markers, on a grid of 16 by 16: a dot for a step that waits and the marks of a finished one. */
export const traceIcons = {
	dot: 'M8 6.75a1.25 1.25 0 1 0 0 2.5 1.25 1.25 0 0 0 0-2.5Z',
	done: icons.check,
	error: icons.close,
} as const

/** The stroke of the icon of a step: the name of an icon of the package or the `d` of a path on the grid of 16 by 16. */
export function traceIconPath(icon: string): string {
	return Object.hasOwn(icons, icon) ? icons[icon as keyof typeof icons] : icon
}

/** The text that says the status of a step to a screen reader; none for a step without status. */
export function traceStatusText(status: UITraceStatus | undefined, text: UIMessages['trace']): string | undefined {
	return status === undefined ? undefined : text[status]
}

/**
 * The summary of the process: the step that fails (first), the one that runs («En curso: …, paso 2 de 5») or, when every
 * step has finished, that it is complete. Empty while nothing has started or when the steps have no status.
 */
export function traceSummary(items: readonly { readonly title: string; readonly status?: UITraceStatus | undefined }[], text: UIMessages['trace']): string {
	const failed = items.find((item) => item.status === 'error')
	if (failed) return fillMessage(text.summaryError, { title: failed.title })
	const running = items.findIndex((item) => item.status === 'running')
	if (running >= 0) return fillMessage(text.summaryRunning, { title: items[running]!.title, current: String(running + 1), total: String(items.length) })
	if (items.length > 0 && items.every((item) => item.status === 'done')) return fillMessage(text.summaryDone, { total: String(items.length) })
	return ''
}
