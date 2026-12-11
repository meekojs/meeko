// The input of a run of the documentation agent weighs the cache by its price, so a run that rereads
// a large conversation is not cut as one that sends as many new tokens.
import assert from 'node:assert/strict'
import { describe, test } from 'node:test'

import { inputTokenWeights, maxRunInputTokens, weightedInputTokens } from '../src/agent/run'

describe('weightedInputTokens', () => {
	const cases = [
		{ name: 'input without cache counts in full', usage: { inputTokens: 1000, cacheReadTokens: 0, cacheWriteTokens: 0 }, expected: 1000 },
		{ name: 'a read from the cache weighs a tenth', usage: { inputTokens: 0, cacheReadTokens: 1000, cacheWriteTokens: 0 }, expected: 100 },
		{ name: 'a write to the cache weighs a quarter more', usage: { inputTokens: 0, cacheReadTokens: 0, cacheWriteTokens: 1000 }, expected: 1250 },
	]
	for (const { name, usage, expected } of cases) test(name, () => assert.equal(weightedInputTokens(usage), expected))

	test('a run that read about 4M from the cache in 38 requests is under the limit', () => {
		const usage = { inputTokens: 40_000, cacheReadTokens: 4_000_000, cacheWriteTokens: 150_000 }
		assert.ok(weightedInputTokens(usage) < maxRunInputTokens, `${weightedInputTokens(usage)} tokens equivalent`)
	})

	test('the input without cache over the limit reaches it', () => {
		const usage = { inputTokens: maxRunInputTokens, cacheReadTokens: 0, cacheWriteTokens: 0 }
		assert.ok(weightedInputTokens(usage) >= maxRunInputTokens)
		assert.equal(inputTokenWeights.input, 1)
	})
})
