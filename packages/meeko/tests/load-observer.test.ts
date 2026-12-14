import assert from 'node:assert/strict'
import test from 'node:test'

import type { AppLoad } from '../src/app/runtime/load-observer.ts'

import { combineLoadObservers } from '../src/app/runtime/load-observer.ts'

const load: AppLoad = { kind: 'data', key: 'GET /api/notes', refreshing: false }

test('without observers there is nothing to announce', () => {
	assert.equal(combineLoadObservers([]), undefined)
})

test('each observer hears the end once, and one that throws does not affect the others', (context) => {
	const logged = context.mock.method(console, 'error', () => {})
	const ends: unknown[][] = []
	const start = combineLoadObservers([
		() => {
			throw new Error('start')
		},
		() => () => {
			throw new Error('end')
		},
		() => {},
		() => (result, error) => void ends.push([result, error]),
	])!
	const failure = new Error('offline')
	const end = start(load)
	end('error', failure)
	end('done')
	assert.deepEqual(ends, [['error', failure]])
	assert.equal(logged.mock.callCount(), 2)
})
