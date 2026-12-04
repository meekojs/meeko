// The model of <UIAccordion>, apart from the component so that its rules can be tested: which sections are open, and
// what a `toggle` event of a <details> makes of the model.

/** The open values of a model, whatever its shape: an exclusive accordion keeps only the first one. */
export function accordionOpen(model: unknown, multiple: boolean): ReadonlySet<string> {
	if (model === null || model === undefined || model === '') return new Set()
	const values = Array.isArray(model) ? (model as unknown[]).filter((value): value is string => typeof value === 'string') : typeof model === 'string' ? [model] : []
	return new Set(multiple ? values : values.slice(0, 1))
}

/**
 * The model after the `toggle` event of the section `value`, which `open` says if it is now open, or the same model
 * if nothing changes. In an exclusive accordion the browser closes the open section when another opens, and that
 * section also reports it: it only clears the model if no other one is open, so the new choice is not undone.
 */
export function accordionToggle(model: unknown, value: string, open: boolean, multiple: boolean, othersOpen: boolean): string | string[] | null {
	const current = accordionOpen(model, multiple)
	if (multiple) {
		if (current.has(value) === open) return model as string[]
		return open ? [...current, value] : [...current].filter((other) => other !== value)
	}
	if (open) return current.has(value) ? (model as string) : value
	return current.has(value) && !othersOpen ? null : (model as string | null)
}
