// The shards of the UI browser job run on separate runners: a file that none of them picks is never
// tested, and nothing else would notice.
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import test from 'node:test'
import { fileURLToPath } from 'node:url'

import { assignShards, browserTestFiles, parseShard, readWeights } from './ui-browser-shards.mjs'

const repository = new URL('../', import.meta.url)
const script = fileURLToPath(new URL('ui-browser-shards.mjs', import.meta.url))
const load = (files, weights) => files.reduce((sum, file) => sum + weights[file], 0)

for (const total of [1, 3, 5]) {
	test(`${total} shard(s) list every browser test file exactly once`, () => {
		const listed = Array.from({ length: total }, (_, index) => {
			const result = spawnSync(process.execPath, [script, `${index + 1}/${total}`, '--list'], { encoding: 'utf8', timeout: 30_000 })
			assert.equal(result.status, 0, result.stderr)
			return result.stdout.split('\n').filter(Boolean)
		})
		assert.deepEqual(listed.flat().sort(), browserTestFiles())
	})
}

test('the heaviest files are spread so that every shard carries a similar load', () => {
	const weights = { a: 60, b: 40, c: 40, d: 20, e: 20 }
	const shards = assignShards(Object.keys(weights), weights, 3)
	assert.deepEqual(
		shards.map((files) => load(files, weights)),
		[60, 60, 60],
	)
})

test('a file without a weight counts as the median and the order of the files does not change the result', () => {
	const weights = { a: 90, b: 10, c: 50 }
	const shards = assignShards(['new', 'c', 'b', 'a'], weights, 2)
	assert.deepEqual(shards, [
		['a', 'b'],
		['c', 'new'],
	])
	assert.deepEqual(assignShards(['a', 'b', 'c', 'new'], weights, 2), shards)
})

test('more shards than files leaves the extra shards empty', () => {
	assert.deepEqual(assignShards(['a'], { a: 1 }, 3), [['a'], [], []])
})

for (const value of ['0/3', '4/3', '1/0', 'bad', undefined]) {
	test(`the shard ${value} is rejected`, () => {
		assert.throws(() => parseShard(value), /index\/total/)
	})
}

test('every weight belongs to a file of the suite', () => {
	const stale = Object.keys(readWeights()).filter((file) => !existsSync(new URL(file, repository)))
	assert.deepEqual(stale, [], 'remove the weights of the files that no longer exist')
})
