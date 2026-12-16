import { modalFrozen } from '../components/Modal/theme'

/** What a copy would show empty or start again: with any of them the dialog leaves as it is. */
const uncopyable = 'iframe,video,audio,object,embed'

/** What keeps the layout of the dialog for its children, which now hang from the copy. */
const layout = ['display', 'flexDirection', 'gap', 'padding'] as const

/** The state of a control, a canvas and a scrolled box, which `cloneNode` leaves behind. */
function copyState(from: Element, to: Element): void {
	if (from instanceof HTMLSelectElement) {
		const options = (to as HTMLSelectElement).options
		for (const [index, option] of [...from.options].entries()) options[index]!.selected = option.selected
	} else if (from instanceof HTMLInputElement) (to as HTMLInputElement).indeterminate = from.indeterminate
	else if (from instanceof HTMLCanvasElement && from.width && from.height) (to as HTMLCanvasElement).getContext('2d')?.drawImage(from, 0, 0)
}

/**
 * Covers a dialog that is about to leave with a still copy of what it shows, and keeps its size: what the application
 * changes as it closes (a form that resets, a record that goes away) stays out of sight until the exit ends. The content
 * itself is not touched. Returns what removes the copy, or `undefined` when the dialog cannot be copied faithfully.
 */
export function freezeDialog(element: HTMLDialogElement): (() => void) | undefined {
	if (element.querySelector(uncopyable)) return undefined
	const { offsetWidth, offsetHeight } = element
	const styles = getComputedStyle(element)
	const copy = element.ownerDocument.createElement('div')
	for (const property of layout) copy.style[property] = styles[property]
	copy.className = modalFrozen
	copy.inert = true
	copy.setAttribute('aria-hidden', 'true')
	const scrolled: Array<[Element, number, number]> = []
	const discarded: Element[] = []
	for (const child of element.children) {
		// The host of the toasts lives in the top modal, and goes on over the copy.
		if (child.hasAttribute('popover')) continue
		const clone = child.cloneNode(true) as Element
		const originals = [child, ...child.querySelectorAll('*')]
		for (const [index, target] of [clone, ...clone.querySelectorAll('*')].entries()) {
			const original = originals[index]!
			copyState(original, target)
			if (original.scrollTop || original.scrollLeft) scrolled.push([target, original.scrollTop, original.scrollLeft])
			// A copied control must not join the form or the radio group of the real one.
			target.removeAttribute('name')
			target.removeAttribute('form')
			if (target.localName === 'dialog') discarded.push(target)
		}
		copy.append(clone)
	}
	for (const target of discarded) target.remove()
	const { width, height } = element.style
	element.style.width = `${offsetWidth}px`
	element.style.height = `${offsetHeight}px`
	element.append(copy)
	for (const [target, top, left] of scrolled) {
		target.scrollTop = top
		target.scrollLeft = left
	}
	return () => {
		copy.remove()
		element.style.width = width
		element.style.height = height
	}
}
