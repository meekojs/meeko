import assert from 'node:assert/strict'
import { test } from 'node:test'

import { meekoShutdownTimeout } from '../src/server/runtime/env.ts'

test('meekoShutdownTimeout uses the configured value unless MEEKO_SHUTDOWN_TIMEOUT is set', () => {
	assert.equal(meekoShutdownTimeout({}, undefined), undefined)
	assert.equal(meekoShutdownTimeout({}, 120_000), 120_000)
	assert.equal(meekoShutdownTimeout({ MEEKO_SHUTDOWN_TIMEOUT: '  ' }, 5_000), 5_000)
	assert.equal(meekoShutdownTimeout({ MEEKO_SHUTDOWN_TIMEOUT: '30000' }, 120_000), 30_000)
	assert.equal(meekoShutdownTimeout({ MEEKO_SHUTDOWN_TIMEOUT: '0' }, 120_000), 0)
	assert.equal(meekoShutdownTimeout({ MEEKO_SHUTDOWN_TIMEOUT: '30000' }, undefined), 30_000)
})

test('meekoShutdownTimeout rejects a value that is not milliseconds', () => {
	for (const value of ['-1', '1.5', '10s', 'abc', '2147483648', '99999999999']) {
		assert.throws(() => meekoShutdownTimeout({ MEEKO_SHUTDOWN_TIMEOUT: value }, undefined), /MEEKO_SHUTDOWN_TIMEOUT must be an integer of milliseconds/, value)
	}
})
