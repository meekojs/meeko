/** What takes the focus inside a control made of several elements, such as a date field. */
const focusable = 'input:not([type=hidden]), select, textarea, button, [tabindex]'

/**
 * Moves the focus to the control of a form field and brings it to the middle of the view, so its label and its message
 * are visible and a sticky header does not cover it. The control is the one with the `id` of the field or, for a
 * group of radios, the checked one of its `name` or the first. Returns `false` when nothing could take the focus.
 *
 * @example
 * ```ts
 * if (focusField(form, field.id, field.name)) event.preventDefault()
 * ```
 */
export function focusField(root: ParentNode, id: string, name: string): boolean {
	const named = [...root.querySelectorAll<HTMLInputElement>('input, select, textarea, button')].filter((control) => control.name === name && control.type !== 'hidden')
	const own = root.querySelector<HTMLElement>(`#${CSS.escape(id)}`)
	const candidates = [own, ...(own?.querySelectorAll<HTMLElement>(focusable) ?? []), ...named.filter((control) => control.checked), ...named]
	for (const candidate of candidates) {
		if (!candidate) continue
		candidate.focus({ preventScroll: true })
		if (candidate.ownerDocument.activeElement !== candidate) continue
		candidate.scrollIntoView({ block: 'center' })
		return true
	}
	return false
}
