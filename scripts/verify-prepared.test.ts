import assert from 'node:assert/strict'
import test from 'node:test'

import { planVerification } from './verify-prepared.ts'

const commands = (shard?: string) => planVerification(shard).map((args) => args.join(' '))

test('without a shard it runs the whole verification', () => {
	assert.deepEqual(commands(undefined), ['run test:scripts', 'run design:check', 'run skill:check', 'run --filter @meekojs/meeko verify:prepared'])
})

test('the first shard runs what does not depend on the shard and the others only their core tests', () => {
	assert.deepEqual(commands('1/3'), commands(undefined))
	for (const shard of ['2/3', '3/3']) assert.deepEqual(commands(shard), ['run --filter @meekojs/meeko test:prepared'])
})

for (const shard of ['0/3', '4/3', '1/0', 'bad']) {
	test(`the shard ${shard} is rejected`, () => {
		assert.throws(() => planVerification(shard), /MEEKO_TEST_SHARD must/)
	})
}
