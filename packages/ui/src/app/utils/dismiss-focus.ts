// Where the focus goes when what holds it is dismissed: removing the node would drop it on <body>.

/** What the keyboard can reach, before looking at whether each one is hidden, disabled or out of the order of Tab. */
const reachable = 'a[href], button, input, select, textarea, summary, [tabindex], [contenteditable=""], [contenteditable="true"]'

/** The first element after `element` in the document that Tab reaches, outside of it; `undefined` if there is none. */
export function nextTabbable(element: Element): HTMLElement | undefined {
	for (const candidate of element.ownerDocument.querySelectorAll<HTMLElement>(reachable)) {
		// 4 is DOCUMENT_POSITION_FOLLOWING: the candidate comes after `element` and is not an ancestor of it.
		if (element.contains(candidate) || !(element.compareDocumentPosition(candidate) & 4)) continue
		if (candidate.tabIndex < 0 || candidate.matches(':disabled') || candidate.closest('[inert]') || !candidate.checkVisibility()) continue
		return candidate
	}
	return undefined
}

/** Gives the focus to `target` if it is inside `element`, which is about to go away. */
export function releaseFocus(element: Element, target: HTMLElement | null | undefined): void {
	if (target && element.contains(element.ownerDocument.activeElement)) target.focus()
}
