// The lines of a unified diff, as the dashboard paints them.
import assert from 'node:assert/strict'
import { test } from 'node:test'

import { diffLines } from '../app/utils/diff'

test('each line of a diff says what it is, and only the header before the first hunk is meta', () => {
	const diff = ['--- a/guide.md', '+++ b/guide.md', '@@ -1,2 +1,2 @@', ' same', '-- a list item', '+++ not a header'].join('\n')
	assert.deepEqual(
		diffLines(diff).map(({ kind }) => kind),
		['meta', 'meta', 'hunk', 'same', 'del', 'add'],
	)
	assert.deepEqual(diffLines(''), [])
})
