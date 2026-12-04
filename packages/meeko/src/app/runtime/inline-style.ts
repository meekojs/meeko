/**
 * Inline `style` of a binding (`bind:style`, the `style` of `bind="obj"`), written through CSSOM.
 *
 * SSR writes the attribute and hydration checks it as text. After that, each update parses the
 * previous and the next declarations and only calls `removeProperty` and `setProperty` for the
 * declarations of the binding (a changed custom property, or every other one of the text when one
 * of them changed): a property that another script set on the same element
 * (`style.setProperty('--x')`) survives, and a strict CSP (`style-src` without `'unsafe-inline'`), which blocks writing the
 * `style` attribute but not CSSOM, does not drop the change.
 */

/** Value and priority (`important` or empty) of one declaration. */
interface Declaration {
	readonly value: string
	readonly priority: string
}

/** Declarations by property name, in the order the text applies them. */
type Declarations = Map<string, Declaration>

const important = /!\s*important$/i

function addDeclaration(declarations: Declarations, text: string, colon: number): void {
	if (colon < 0) return
	let name = text.slice(0, colon).trim()
	let value = text.slice(colon + 1).trim()
	let priority = ''
	const flag = important.exec(value)
	if (flag) {
		value = value.slice(0, flag.index).trim()
		priority = 'important'
	}
	if (!name || !value) return
	// Custom properties keep their case; the rest of CSS names have none.
	if (!name.startsWith('--')) name = name.toLowerCase()
	const previous = declarations.get(name)
	if (previous?.priority && !priority) return
	// The last one wins and takes the place of the previous one, as in the browser.
	declarations.delete(name)
	declarations.set(name, { value, priority })
}

/**
 * Declarations of an inline `style` text. It splits on `;` and `:` only outside strings, comments,
 * escapes and parentheses (`url(data:…;base64,…)`, `"a;b"`), and keeps each value as written, so
 * a shorthand with `var()` stays a shorthand. The browser validates each value in `setProperty`.
 */
export function parseStyle(text: string | null): Declarations {
	const declarations: Declarations = new Map()
	if (!text) return declarations
	let segment = ''
	let colon = -1
	let quote = ''
	let depth = 0
	for (let index = 0; index < text.length; index++) {
		const char = text[index]!
		if (char === '\\') {
			segment += text.slice(index, index + 2)
			index++
			continue
		}
		if (quote) {
			if (char === quote) quote = ''
		} else if (char === '"' || char === "'") {
			quote = char
		} else if (char === '/' && text[index + 1] === '*') {
			const end = text.indexOf('*/', index + 2)
			index = end < 0 ? text.length : end + 1
			segment += ' '
			continue
		} else if (char === '(' || char === '[' || char === '{') {
			depth++
		} else if ((char === ')' || char === ']' || char === '}') && depth > 0) {
			depth--
		} else if (depth === 0 && char === ';') {
			addDeclaration(declarations, segment, colon)
			segment = ''
			colon = -1
			continue
		} else if (depth === 0 && char === ':' && colon < 0) {
			colon = segment.length
		}
		segment += char
	}
	addDeclaration(declarations, segment, colon)
	return declarations
}

/** A custom property never takes part in a shorthand: it is only itself. */
const isCustom = (name: string): boolean => name.startsWith('--')

function inlineStyle(target: Element): CSSStyleDeclaration | undefined {
	const style = (target as Partial<ElementCSSInlineStyle>).style
	return style && typeof style.setProperty === 'function' ? style : undefined
}

/**
 * Writer of the `style` of a binding on the hydrated `target`, whose attribute holds `initial`.
 * If the element has no inline declarations although `initial` has some, the browser did not apply
 * the attribute (a strict CSP blocks it): they are applied now through CSSOM, once. It returns the
 * update, which ignores the same text and touches only the declarations of the binding; with nothing
 * left inline, the attribute goes away, as it did when the whole text was written.
 */
export function styleWriter(target: Element, initial: string | null): (next: string | null) => void {
	const style = inlineStyle(target)
	let text = initial
	let current: Declarations | undefined
	// One read of `length` per binding with declarations: with the attribute applied it is not 0.
	if (style && initial && style.length === 0) {
		current = parseStyle(initial)
		for (const [name, { value, priority }] of current) style.setProperty(name, value, priority)
	}
	return (next) => {
		if (next === text) return
		if (!style) {
			if (next === null) target.removeAttribute('style')
			else target.setAttribute('style', next)
			text = next
			return
		}
		const previous = current ?? parseStyle(text)
		const declarations = parseStyle(next)
		text = next
		current = declarations
		// A custom property only changes itself. Any other one can be a shorthand or a longhand of
		// another declaration of the text, and the pairs do not share a prefix (`gap` and `row-gap`,
		// `font` and `line-height`, `inset` and `top`, `place-items` and `align-items`): when one of
		// them changes, all of them are written again in text order, as the text applies them.
		let reapply = false
		for (const name of previous.keys()) {
			if (declarations.has(name)) continue
			style.removeProperty(name)
			if (!isCustom(name)) reapply = true
		}
		for (const [name, { value, priority }] of declarations) {
			const before = previous.get(name)
			if (before?.value === value && before.priority === priority) continue
			if (isCustom(name)) style.setProperty(name, value, priority)
			else reapply = true
		}
		if (reapply) {
			for (const [name, { value, priority }] of declarations) {
				if (!isCustom(name)) style.setProperty(name, value, priority)
			}
		}
		if (style.length === 0) target.removeAttribute('style')
	}
}
