import assert from 'node:assert/strict'
import test from 'node:test'

import type { MeekoAdapterName, MeekoConfig } from '../src/modules/define-meeko-config.ts'

import { warnIgnoredWorkers } from '../src/framework/build-project.ts'

const nodeWithWorkers: MeekoConfig = { server: { adapter: 'node', workers: 4 } }
const nodeWithoutWorkers: MeekoConfig = { server: { adapter: 'node' } }

const warningsOf = (config: MeekoConfig, adapter: MeekoAdapterName): string[] => {
	const written: string[] = []
	warnIgnoredWorkers(config, adapter, (text) => written.push(text))
	return written
}

test('server.workers warns when --adapter picks an output that ignores it', () => {
	for (const adapter of ['cloudflare', 'static'] as const) {
		const [warning, ...rest] = warningsOf(nodeWithWorkers, adapter)
		assert.deepEqual(rest, [], adapter)
		assert.match(warning!, new RegExp(`server\\.workers \\(4\\).*adaptador ${adapter}.*se ignora`), adapter)
	}
})

test('server.workers stays quiet when the output starts its own processes or nothing sets it', () => {
	for (const adapter of ['node', 'bun', 'deno'] as const) assert.deepEqual(warningsOf(nodeWithWorkers, adapter), [], adapter)
	assert.deepEqual(warningsOf(nodeWithoutWorkers, 'cloudflare'), [])
	assert.deepEqual(warningsOf({}, 'static'), [])
})
