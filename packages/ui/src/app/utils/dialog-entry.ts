// The history entry of an open dialog: Back closes the dialog instead of leaving the page. Its navigations are shallow, so
// the page stays mounted and where the reader has it.
import { navigate } from '@meekojs/meeko/framework'

/** The member of `history.state` that marks an entry as the one that a dialog added, with the name of that dialog. */
const ENTRY = 'meekoModal'

/** Whether the current entry is the one that {@link pushDialogEntry} added for `name`: the page without the dialog is one step back. */
export function isDialogEntry(name: string | number): boolean {
	return (history.state as Record<string, unknown> | null)?.[ENTRY] === name
}

/** Adds an entry for the dialog `name` with `url`, which is the one of the page or differs only in its query. */
export async function pushDialogEntry(name: string | number, url: string = location.href): Promise<void> {
	if (!(await navigate(url, { shallow: true }))) return
	const state: unknown = history.state
	history.replaceState({ ...(typeof state === 'object' && state !== null ? state : {}), [ENTRY]: name }, '')
}
