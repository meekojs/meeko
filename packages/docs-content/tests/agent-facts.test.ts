// The comparison of two sets of code facts: what the agent reports as added, removed and changed.
import assert from 'node:assert/strict'
import { describe, test } from 'node:test'

import { changedFactCount, codeFacts, diffFacts } from '../src/agent/facts'

describe('code facts', () => {
	for (const { name, previous, current, expected } of [
		{ name: 'the same facts', previous: { a: '1', b: '2' }, current: { b: '2', a: '1' }, expected: { added: [], removed: [], changed: [] } },
		{ name: 'a new fact', previous: { a: '1' }, current: { a: '1', 'cli:dev': '9' }, expected: { added: ['cli:dev'], removed: [], changed: [] } },
		{ name: 'a fact that is gone', previous: { a: '1', b: '2' }, current: { a: '1' }, expected: { added: [], removed: ['b'], changed: [] } },
		{ name: 'a fact whose hash changed', previous: { a: '1', b: '2' }, current: { a: '1', b: '3' }, expected: { added: [], removed: [], changed: ['b'] } },
		{ name: 'every kind at once, sorted', previous: { z: '1', y: '1', x: '1' }, current: { z: '2', w: '1', v: '1', y: '1' }, expected: { added: ['v', 'w'], removed: ['x'], changed: ['z'] } },
		{ name: 'an id named like a property of every object', previous: {}, current: { constructor: '1', toString: '2' }, expected: { added: ['constructor', 'toString'], removed: [], changed: [] } },
	]) {
		test(`diff of ${name}`, () => {
			const changes = diffFacts(previous, current)
			assert.deepEqual(changes, expected)
			assert.equal(changedFactCount(changes), expected.added.length + expected.removed.length + expected.changed.length)
		})
	}

	test('the fingerprint is one SHA-256 per fact, equal for equal texts', async () => {
		const facts = await codeFacts(
			new Map([
				['a', 'texto'],
				['b', 'texto'],
				['c', 'otro'],
			]),
		)
		assert.deepEqual(Object.keys(facts), ['a', 'b', 'c'])
		assert.match(facts.a!, /^[0-9a-f]{64}$/)
		assert.equal(facts.a, facts.b)
		assert.notEqual(facts.a, facts.c)
	})
})
