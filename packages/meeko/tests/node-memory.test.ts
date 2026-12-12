import assert from 'node:assert/strict'
import { execFile } from 'node:child_process'
import test from 'node:test'
import { promisify } from 'node:util'

import { nodeMemoryFlags } from '../src/server/runtime/node-memory.ts'

const mebibyte = 1024 * 1024
const unlimited = 2 ** 64

test('sizes the young generation only under a memory limit that nobody has accounted for', () => {
	const flags = (limitMb: number, processes = 1, given: readonly string[] = []) => nodeMemoryFlags({ limit: limitMb * mebibyte, processes, given })
	const semiSpace = ['--max-semi-space-size=16']

	assert.deepEqual(flags(512), semiSpace)
	assert.deepEqual(flags(768, 3, ['--import=tsx', '--enable-source-maps']), semiSpace)

	assert.deepEqual(flags(0), [], 'no cgroup')
	assert.deepEqual(flags(unlimited / mebibyte), [], 'cgroup without a limit')
	assert.deepEqual(flags(1024), [], 'V8 already picks that size')
	assert.deepEqual(flags(2048, 4), [], 'V8 picks it from the whole limit, not from the share of each process')
	assert.deepEqual(flags(128), [], 'no room for it')
	assert.deepEqual(flags(512, 4), [], 'no room for it in each process')
	for (const given of ['--max-semi-space-size=8', '--max_semi_space_size=8', '--max-old-space-size=300', '--max-heap-size=300', '--trace-gc --min-semi-space-size=4']) assert.deepEqual(flags(512, 1, [given]), [], given)
})

test('a limited process restarts once in place with its flags, arguments and environment', { skip: process.platform !== 'linux' || typeof process.execve !== 'function' }, async () => {
	const module = new URL('../src/server/runtime/node-memory.ts', import.meta.url).href
	// Both starts print: the same PID twice shows that the process was replaced, not spawned.
	const script = `
		const { restartWithMemoryFlags } = await import(${JSON.stringify(module)})
		process.constrainedMemory = () => ${512 * mebibyte}
		const { writeSync } = await import('node:fs')
		writeSync(1, JSON.stringify({ pid: process.pid, flags: process.execArgv.filter((flag) => flag.startsWith('--max-semi')), argument: process.argv.at(-1), inherited: process.env.MEEKO_TEST_INHERITED }) + '\\n')
		restartWithMemoryFlags(1)
	`
	const { NODE_OPTIONS: _options, ...env } = process.env
	const { stdout } = await promisify(execFile)(process.execPath, ['--import', 'tsx', '--input-type=module', '--eval', script, 'last'], { env: { ...env, MEEKO_TEST_INHERITED: 'yes' }, timeout: 30_000 })
	const [first, second, ...rest] = stdout
		.trim()
		.split('\n')
		.map((line) => JSON.parse(line) as Record<string, unknown>)
	assert.deepEqual(rest, [])
	assert.deepEqual(first?.flags, [])
	assert.deepEqual(second, { ...first, flags: ['--max-semi-space-size=16'], argument: 'last', inherited: 'yes' })
})
