/** What the loads of the page took before, by key, to estimate the next one. */
export interface LoadHistory {
	/** The recent average of a key or, without one, of every key with the same prefix; `undefined` without any. */
	expect(prefix: string, key: string): number | undefined
	record(prefix: string, key: string, value: number): void
	/** Writes what was recorded, once per navigation and not once per request. */
	save(): void
}

const storageKey = 'meeko-ui:load-history'
/** The least recently recorded keys leave first. */
const maximumEntries = 200
/** How much the last measure counts: a slow one moves the average without replacing it. */
const lastWeight = 0.3

function isMeasure(entry: unknown): entry is [string, number] {
	return Array.isArray(entry) && typeof entry[0] === 'string' && typeof entry[1] === 'number' && Number.isFinite(entry[1]) && entry[1] >= 0
}

/** Storage may be blocked, full or hold anything: the history then starts empty. */
function readEntries(storage: Storage | undefined): Array<[string, number]> {
	try {
		const stored: unknown = JSON.parse(storage?.getItem(storageKey) ?? '[]')
		return Array.isArray(stored) ? stored.filter(isMeasure).slice(-maximumEntries) : []
	} catch {
		return []
	}
}

/** The history of this tab, kept in `storage` across reloads. It holds route and endpoint patterns, never their values. */
export function createLoadHistory(storage: Storage | undefined): LoadHistory {
	const entries = new Map(readEntries(storage))
	return {
		expect(prefix, key) {
			const known = entries.get(`${prefix}:${key}`)
			if (known !== undefined) return known
			const similar = [...entries].filter(([name]) => name.startsWith(`${prefix}:`))
			return similar.length ? similar.reduce((sum, [, value]) => sum + value, 0) / similar.length : undefined
		},
		record(prefix, key, value) {
			const name = `${prefix}:${key}`
			const known = entries.get(name)
			entries.delete(name)
			entries.set(name, known === undefined ? value : known + (value - known) * lastWeight)
			if (entries.size > maximumEntries) entries.delete(entries.keys().next().value!)
		},
		save() {
			try {
				storage?.setItem(storageKey, JSON.stringify([...entries].map(([name, value]) => [name, Math.round(value * 1000) / 1000])))
			} catch {
				/* A blocked or full storage only loses the estimates of the next reload. */
			}
		},
	}
}
