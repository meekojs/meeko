import { isDateValue } from '@meekojs/ui/runtime'

import type { AnnouncementState, AnnouncementTone } from '../../shared/schemas/moderation'

export const tones: readonly AnnouncementTone[] = ['info', 'success', 'warning', 'danger']

// The names of the actions, tones and states are the catalog keys `moderation.actions.*`,
// `moderation.tones.*` and `moderation.states.*`; `danger` interrupts screen readers (`role="alert"`).

export const announcementStateTones: Readonly<Record<AnnouncementState, 'info' | undefined>> = { live: 'info', scheduled: undefined, ended: undefined, inactive: undefined }

const pad = (value: number) => String(value).padStart(2, '0')

/** The value of a `<UIDateInput mode="datetime">` for an ISO instant, in the browser's time. */
export function toLocalInput(iso: string | null): string {
	if (!iso) return ''
	const date = new Date(iso)
	if (Number.isNaN(date.getTime())) return ''
	return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`
}

/**
 * The ISO instant of a `<UIDateInput mode="datetime">`, read in the browser's time; `null` when empty or invalid. The
 * field leaves what it does not understand as it was written, such as a day without its hour, and `Date` would read
 * `01/02/2027` as the second of January.
 */
export function fromLocalInput(value: string): string | null {
	return isDateValue(value, 'datetime') ? new Date(value).toISOString() : null
}
