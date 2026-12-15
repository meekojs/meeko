import { createContext, inject, onCleanup, provide } from '@meekojs/meeko'

/** What a `<UIField>` publishes to the controls inside it: the id of its control and the ids that describe it. Both are read on every access, so they follow the props of the field. */
export interface FieldContext {
	/** The ids of the description or error, the hint and the counter, separated by spaces; `undefined` when the field shows none. */
	readonly describedBy: () => string | undefined
	/** The id of the control of the field; empty when the field has none. */
	readonly id: () => string
}

const fieldKey = createContext<FieldContext>('@meekojs/ui/field')

/**
 * The fields of the page, in the browser only. Up to Meeko 2.1 the content that a field receives hydrates in the root of the
 * page that wrote it, out of the tree of the field (meeko#468), so `inject` finds the field in SSR and not when the page
 * hydrates: the control looks for it here, by the id they share. It goes away when the peer range starts at 2.2. The server
 * keeps no registry: requests would share it.
 */
const mounted = new Set<FieldContext>()

/** Publishes a field to the controls inside it. Call it during the setup of `<UIField>`. */
export function provideFieldContext(context: FieldContext): void {
	provide(fieldKey, context)
	if (typeof document === 'undefined') return
	mounted.add(context)
	onCleanup(() => mounted.delete(context))
}

/** What a control asks of its field: the ids that describe it, given the id of the control. */
export type FieldDescription = (id: string | undefined) => string | undefined

/**
 * What the `<UIField>` around a control says describes it: the function takes the id of the control, and gives the ids that
 * describe it if that is the id of the control of the field (a control inside it with another id, one nested in a popup, is
 * not it), or `undefined`. Call it during the setup of a control.
 *
 * @example
 * ```ts
 * const describedByField = useFieldDescription()
 * const ids = describedByField(control.id.value) // 'mail-hint' or undefined
 * ```
 */
export function useFieldDescription(): FieldDescription {
	let enclosing: FieldContext | undefined
	try {
		enclosing = inject(fieldKey)
	} catch {
		enclosing = undefined
	}
	return (id) => {
		if (id === undefined) return undefined
		const field = enclosing ?? [...mounted].find((candidate) => candidate.id() === id)
		return field && field.id() === id ? field.describedBy() : undefined
	}
}
