/** State of a setup value that is not a signal, such as a form, which HMR moves to the new version of the component. */
export interface HotStateful {
	readonly save: () => unknown
	/** Applies what `save` of the same kind of value returned in the previous version. */
	readonly restore: (state: never) => void
}

const states = new WeakMap<object, HotStateful>()

/** Declares the state of `target`, an object that the setup of a component may return. */
export function registerHotState(target: object, state: HotStateful): void {
	states.set(target, state)
}

export function hotStateOf(value: unknown): HotStateful | undefined {
	return typeof value === 'object' && value !== null ? states.get(value) : undefined
}

/** What {@link HotStateful.save} returned, with the value it came from. */
export class SavedHotState {
	constructor(
		readonly source: HotStateful,
		readonly state: unknown,
	) {}
}
