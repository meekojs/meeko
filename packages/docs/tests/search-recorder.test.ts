import assert from 'node:assert/strict'
import { mock, test } from 'node:test'

import { createSearchRecorder } from '../src/metrics/search-recorder'

/** Types some texts, each one so long after the one before, and returns what is counted. Each new text aborts the search of the previous one. */
function typed(texts: readonly [text: string, after: number][], end: (recorder: ReturnType<typeof createSearchRecorder>) => void) {
	mock.timers.enable({ apis: ['setTimeout'] })
	try {
		const counted: [query: string, results: number][] = []
		const recorder = createSearchRecorder({ record: (query, results) => counted.push([query, results]), settle: 1000 })
		let search = new AbortController()
		for (const [text, after] of texts) {
			mock.timers.tick(after)
			search.abort()
			search = new AbortController()
			recorder.found(text, 3, search.signal)
		}
		end(recorder)
		return counted
	} finally {
		mock.timers.reset()
	}
}

const wait = () => mock.timers.tick(1000)

test('a search is counted once, when the reader stops typing or closes it', () => {
	const pause = [['signal', 0]] as [string, number][]
	assert.deepEqual(typed(pause, wait), [['signal', 3]])
	assert.deepEqual(
		typed(pause, (recorder) => recorder.flush()),
		[['signal', 3]],
	)
	assert.deepEqual(
		typed(pause, (recorder) => {
			wait()
			recorder.flush()
		}),
		[['signal', 3]],
	)
	assert.deepEqual(
		typed(pause, (recorder) => {
			recorder.stop()
			wait()
		}),
		[],
	)
})

test('a text half written is not counted, nor what looks like personal data', () => {
	assert.deepEqual(
		typed(
			[
				['hydration of', 0],
				['hydration of islands', 900],
			],
			wait,
		),
		[['hydration of islands', 3]],
	)
	assert.deepEqual(
		typed(
			[
				['maria lopez', 0],
				['maria lopez garcia@example.com', 900],
			],
			wait,
		),
		[],
	)
})

test('the next letter forgets the text that was there, before the new one is searched', () => {
	const counted: string[] = []
	const recorder = createSearchRecorder({ record: (query) => counted.push(query) })
	const search = new AbortController()
	recorder.found('maria lopez', 0, search.signal)
	search.abort()
	recorder.flush()
	assert.deepEqual(counted, [])
})
