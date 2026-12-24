import assert from 'node:assert/strict'
import childProcess from 'node:child_process'
import { readdir, readFile } from 'node:fs/promises'
import { join, relative } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'

import { checkInMemory, tscCommand, tscMemoryFlags } from '../src/typescript-cli'

const source = fileURLToPath(new URL('../src/', import.meta.url))

async function files(directory: string): Promise<string[]> {
	const entries = await readdir(directory, { withFileTypes: true })
	const nested = await Promise.all(entries.map((entry) => (entry.isDirectory() ? files(join(directory, entry.name)) : Promise.resolve(entry.name.endsWith('.ts') ? [join(directory, entry.name)] : []))))
	return nested.flat()
}

test('only typescript-cli.ts reaches the tsc launcher, which flashes a console window on Windows', async () => {
	const offenders: string[] = []
	for (const file of await files(source)) {
		if (file.endsWith('typescript-cli.ts')) continue
		const text = await readFile(file, 'utf8')
		if (/"bin",\s*"tsc"|bin\/tsc\b/.test(text)) offenders.push(relative(source, file))
	}
	assert.deepEqual(offenders, [])
})

test('tscCommand runs tsc.exe directly on Windows and the launcher through Node elsewhere', () => {
	const command = tscCommand(['--noEmit'])
	if (process.platform === 'win32') {
		assert.match(command.file, /tsc\.exe$/)
		assert.deepEqual(command.args, ['--noEmit'])
	} else {
		assert.equal(command.file, process.execPath)
		assert.match(command.args[0]!, /bin[\\/]tsc$/)
		assert.deepEqual(command.args.slice(1), ['--noEmit'])
	}
})

test('tscMemoryFlags turns MEEKO_TSC_CHECKERS and MEEKO_TSC_SINGLE_THREADED into tsc flags, and ignores anything invalid', () => {
	assert.deepEqual(tscMemoryFlags({}), [])
	assert.deepEqual(tscMemoryFlags({ MEEKO_TSC_CHECKERS: '2' }), ['--checkers', '2'])
	assert.deepEqual(tscMemoryFlags({ MEEKO_TSC_SINGLE_THREADED: '1' }), ['--singleThreaded'])
	assert.deepEqual(tscMemoryFlags({ MEEKO_TSC_SINGLE_THREADED: 'TRUE', MEEKO_TSC_CHECKERS: ' 4 ' }), ['--checkers', '4', '--singleThreaded'])
	for (const checkers of ['0', '-1', '1.5', 'many', '2; rm', '']) assert.deepEqual(tscMemoryFlags({ MEEKO_TSC_CHECKERS: checkers }), [], checkers)
	for (const single of ['0', 'false', 'yes', '']) assert.deepEqual(tscMemoryFlags({ MEEKO_TSC_SINGLE_THREADED: single }), [], single)
})

test('tscCommand adds the memory flags of the environment after its own arguments', () => {
	const before = { checkers: process.env.MEEKO_TSC_CHECKERS, single: process.env.MEEKO_TSC_SINGLE_THREADED }
	process.env.MEEKO_TSC_CHECKERS = '1'
	process.env.MEEKO_TSC_SINGLE_THREADED = '1'
	try {
		const args = tscCommand(['-p', 'a.json', '--noEmit']).args
		assert.deepEqual(args.slice(args.indexOf('-p')), ['-p', 'a.json', '--noEmit', '--checkers', '1', '--singleThreaded'])
	} finally {
		if (before.checkers === undefined) delete process.env.MEEKO_TSC_CHECKERS
		else process.env.MEEKO_TSC_CHECKERS = before.checkers
		if (before.single === undefined) delete process.env.MEEKO_TSC_SINGLE_THREADED
		else process.env.MEEKO_TSC_SINGLE_THREADED = before.single
	}
})

test('a check in memory fails when its compiler dies, instead of waiting for it forever', { timeout: 10_000 }, async () => {
	const { spawn } = childProcess
	childProcess.spawn = ((...args: Parameters<typeof spawn>) => {
		const child = spawn(...args)
		const stdin = child.stdin!
		const write = stdin.write.bind(stdin) as (...chunk: unknown[]) => boolean
		stdin.write = ((...chunk: unknown[]) => {
			const written = write(...chunk)
			child.kill('SIGKILL')
			return written
		}) as typeof stdin.write
		return child
	}) as typeof spawn
	try {
		const tsconfig = join(source, 'memory', 'tsconfig.json')
		await assert.rejects(checkInMemory(tsconfig, new Map([[tsconfig, '{ "files": [] }']]), source))
	} finally {
		childProcess.spawn = spawn
	}
})
