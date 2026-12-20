// The size and rewrite guard of the publication gate, without a database: the alignment padding of
// a table is not content, so compacting a large table is not an edit that empties the document.
import assert from 'node:assert/strict'
import { describe, test } from 'node:test'

import { guardProblems } from '../src/agent/gate'
import { compactTables } from '../src/agent/tables'

const padded = (rows: readonly (readonly [string, string])[], width: number) => [`| ${'Code'.padEnd(width)} | Meaning |`, `| ${'-'.repeat(width)} | ------- |`, ...rows.map(([a, b]) => `| ${a.padEnd(width)} | ${b} |`)].join('\n')

describe('the guard of the gate', () => {
	const rows = Array.from({ length: 40 }, (_, index) => [`MEEK${100 + index}`, 'Short'] as const)
	const stored = `# Stability\n\n${padded(rows, 400)}\n\nAfter the table.\n`

	test('compacting the padding of a table and adding rows passes', () => {
		const proposed = `# Stability\n\n${compactTables(padded([...rows, ['MEEK155', 'New']], 400))}\n\nAfter the table.\n`
		assert.ok(proposed.length < stored.length * 0.6, 'the padding is most of the stored text')
		assert.deepEqual(guardProblems('docs/stability.md', 'guide', proposed, stored), [])
	})

	test('removing real content still fails', () => {
		const problems = guardProblems('docs/stability.md', 'guide', '# Stability\n\nOnly this.\n', stored)
		assert.match(problems[0]!, /keeps only \d+% of the current length/)
	})
})
