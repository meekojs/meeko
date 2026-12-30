/** Components already explained: one notice each, not one per change. */
const explained = new WeakSet<object>()

/**
 * Tells in development why a mounted component starts over when its parent changes its props: a
 * script that awaits data may have read them, and that data, only once. `location` is its tag.
 */
export function noticeRemount(component: object, previous: object, next: object, location: string): void {
	if ((component as { readonly hasDataAwait?: unknown }).hasDataAwait !== true || explained.has(component)) return
	explained.add(component)
	const changed = [...new Set([...Object.keys(previous), ...Object.keys(next)])].filter((name) => !Object.is(Reflect.get(previous, name), Reflect.get(next, name)))
	const cause = changed.length ? `new props (${changed.join(', ')})` : 'other content or models'
	console.warn(`[meeko] ${location}: ${cause} mounted this component again because its script awaits data. Its own signals keep their value, but the focus, the text of its fields without model and the state of its child components are lost, and onMounted runs again. To update it in place, request the data without await: const list = useApi(...), with <MeekoAwait for="list"> in the template`)
}
