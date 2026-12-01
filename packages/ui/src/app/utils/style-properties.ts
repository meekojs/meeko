/**
 * Custom properties that a script writes on an element with the CSSOM (`--popover-offset`, `--ui-modal-depth`) next
 * to a `bind:style` that writes the whole `style` attribute (`--ui-surface-source`, the `surface` prop). A binding
 * that changes rewrites the attribute and takes the properties of the script with it: the helpers here write them
 * only when they differ and put them back, in the same microtask and so before any paint, when the attribute is
 * rewritten.
 */

/** Writes a custom property, or removes it with `null`, only if the element does not hold that value already. */
export function writeStyleProperty(element: HTMLElement, name: string, value: string | null): void {
	const current = element.style.getPropertyValue(name)
	if (value === null) {
		if (current !== '') element.style.removeProperty(name)
	} else if (current !== value) element.style.setProperty(name, value)
}

/**
 * Calls `restore` when the `style` attribute of the element changes, which is also what its own writes do: `restore`
 * must be idempotent (`writeStyleProperty`), or two of them would call each other for ever. Returns its release.
 */
export function onStyleRewrite(element: HTMLElement, restore: () => void): () => void {
	if (typeof MutationObserver === 'undefined') return () => {}
	const observer = new MutationObserver(restore)
	observer.observe(element, { attributes: true, attributeFilter: ['style'] })
	return () => observer.disconnect()
}
