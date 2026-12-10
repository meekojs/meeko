// The input limit of a run counts the cache by its price, not by its size: an uncached run keeps
// the same ceiling, and a run that reads most of its input from the cache gets more turns.
import assert from 'node:assert/strict'
import { describe, test } from 'node:test'

import { cacheReadWeight, cacheWriteWeight, maxRunInputTokens, weightedInputTokens } from '../src/agent/run'

const usage = (inputTokens: number, cacheReadTokens: number, cacheWriteTokens: number) => ({ inputTokens, outputTokens: 999, cacheReadTokens, cacheWriteTokens })

describe('the price-weighted input of a run', () => {
	const cases = [
		{ name: 'uncached input counts whole', usage: usage(1_000, 0, 0), expected: 1_000 },
		{ name: 'a cache read counts at its price', usage: usage(0, 1_000, 0), expected: 1_000 * cacheReadWeight },
		{ name: 'a cache write counts at its price', usage: usage(0, 0, 1_000), expected: 1_000 * cacheWriteWeight },
		{ name: 'the three add up, and output tokens do not count', usage: usage(100, 50, 4), expected: 100 + 50 * cacheReadWeight + 4 * cacheWriteWeight },
	]
	for (const { name, usage, expected } of cases) {
		test(name, () => {
			assert.equal(weightedInputTokens(usage), expected)
		})
	}

	test('a run that reads 4M tokens from the cache is far from the limit, and an uncached one reaches it', () => {
		assert.ok(weightedInputTokens(usage(0, 4_000_000, 0)) < maxRunInputTokens / 2)
		assert.equal(weightedInputTokens(usage(maxRunInputTokens, 0, 0)), maxRunInputTokens)
	})
})
