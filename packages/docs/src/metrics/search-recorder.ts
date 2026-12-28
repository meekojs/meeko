import { storedQuery } from './state'

interface SearchRecorderOptions {
	/** What the readers looked for, and how many there were. */
	record: (query: string, results: number) => void
	/** Without another letter in this time, they stopped typing. */
	settle?: number
}

/** Counts what the readers look for once per text that they finish: when they stop typing, or when they close the search. */
export function createSearchRecorder({ record, settle = 1200 }: SearchRecorderOptions) {
	let last: undefined | { query: string; results: number }
	let recorded = ''
	let timer: ReturnType<typeof setTimeout> | undefined

	const flush = (): void => {
		clearTimeout(timer)
		if (!last) return
		// A query that looks like personal data or a secret is never sent. The server drops it too.
		const query = storedQuery(last.query)
		if (query.length < 2 || query === recorded) return
		recorded = query
		record(query, last.results)
	}

	return {
		/** They closed the search. */
		flush,
		/**
		 * What a search found. Its signal is aborted by the next letter, also after the answer: what was there until then
		 * is a text half written, such as the name in front of an email, and it is not counted.
		 */
		found: (query: string, results: number, signal: AbortSignal): void => {
			if (signal.aborted) return
			last = { query, results }
			timer = setTimeout(flush, settle)
			signal.addEventListener(
				'abort',
				() => {
					clearTimeout(timer)
					last = undefined
				},
				{ once: true },
			)
		},
		/** Whoever shows the search is going away. */
		stop: (): void => clearTimeout(timer),
	}
}
