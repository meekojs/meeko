import type { AddressInfo } from 'node:net'

import assert from 'node:assert/strict'
import { mkdir, writeFile } from 'node:fs/promises'
import { createServer } from 'node:http'
import { join } from 'node:path'
import test from 'node:test'

import { runLoad } from '../benchmarks/http-load.ts'
import { cgroupPathOf, eventsAfterExit, parseMemoryEvents, parseMemoryLimit, parseVariant } from '../benchmarks/http-memory-limit.ts'
import { directoryFingerprint, pairedRatio, retainedPerMillion, roundOrder } from '../benchmarks/http-statistics.ts'
import { createTempProject } from './helpers/temp-project.ts'

/** A local server with one path per kind of response the load generator must tell apart. */
async function localServer(context: { after(fn: () => Promise<void>): void }): Promise<string> {
	const body = 'ok'
	const server = createServer((request, response) => {
		if (request.url === '/sized') response.writeHead(200, { 'content-length': body.length }).end(body)
		else if (request.url === '/chunked') response.writeHead(200).end(body)
		else if (request.url === '/missing') response.writeHead(404, { 'content-length': 0 }).end()
		else request.socket.destroy()
	})
	await new Promise<void>((done) => server.listen(0, '127.0.0.1', done))
	context.after(
		() =>
			new Promise<void>((done) => {
				server.closeAllConnections()
				server.close(() => done())
			}),
	)
	return `http://127.0.0.1:${(server.address() as AddressInfo).port}`
}

const options = { connections: 4, seconds: 0.2 }

for (const path of ['/sized', '/chunked']) {
	test(`the load generator counts every 2xx response of ${path} with its latency`, async (context) => {
		const origin = await localServer(context)

		const result = await runLoad({ ...options, url: origin + path })

		assert.ok(result.requests > options.connections, `only ${result.requests} requests`)
		assert.deepEqual({ non2xx: result.non2xx, socketErrors: result.socketErrors }, { non2xx: 0, socketErrors: 0 })
		assert.ok(result.p50 > 0 && result.p50 <= result.p95 && result.p95 <= result.max)
	})
}

test('the load generator reports the responses outside 2xx by status', async (context) => {
	const origin = await localServer(context)

	const result = await runLoad({ ...options, url: `${origin}/missing` })

	assert.ok(result.requests > 0)
	assert.equal(result.non2xx, result.requests)
	assert.deepEqual(result.statuses, { 404: result.requests })
})

test('the load generator reports the connections the server drops with a request in flight', async (context) => {
	const origin = await localServer(context)

	const result = await runLoad({ ...options, url: `${origin}/dropped` })

	assert.deepEqual({ requests: result.requests, socketErrors: result.socketErrors }, { requests: 0, socketErrors: options.connections })
})

test('a paced run sends the requested rate instead of all the server can answer', async (context) => {
	const origin = await localServer(context)
	const rate = 100

	const result = await runLoad({ connections: 4, seconds: 0.5, rate, url: `${origin}/sized` })

	// Half a second at 100 requests per second: 50, give or take the timer resolution.
	assert.ok(result.requests >= 40 && result.requests <= 50, `sent ${result.requests} requests`)
	assert.equal(result.socketErrors, 0)
})

const mebibyte = 1024 * 1024

for (const [text, bytes] of [
	['512M', 512 * mebibyte],
	['1g', 1024 * mebibyte],
	[String(64 * mebibyte), 64 * mebibyte],
] as const) {
	test(`--memory-max reads ${text} as systemd does, in binary multiples`, () => {
		assert.equal(parseMemoryLimit(text).bytes, bytes)
	})
}

for (const text of ['512MB', '-1M', '1.5G', '8M', '']) {
	test(`--memory-max rejects ${JSON.stringify(text)}`, () => {
		assert.throws(() => parseMemoryLimit(text), /--memory-max/)
	})
}

test('memory.events is read as a counter per line', () => {
	const events = parseMemoryEvents('low 0\nhigh 12\nmax 52\noom 2\noom_kill 1\noom_group_kill 0\n')

	assert.deepEqual(events, { low: 0, high: 12, max: 52, oom: 2, oom_kill: 1, oom_group_kill: 0 })
})

test('the OOM kill of a group that is gone comes from what its parent counted meanwhile', () => {
	const events = eventsAfterExit({ high: 3, max: 40, oom: 0, oom_kill: 0 }, { high: 5, max: 7, oom: 1, oom_kill: 1 }, { high: 8, max: 50, oom: 3, oom_kill: 2 })

	assert.deepEqual(events, { high: 3, max: 43, oom: 2, oom_kill: 1 })
})

for (const [name, text, path] of [
	['cgroup v2', '0::/user.slice/app.slice/run-1.scope\n', '/user.slice/app.slice/run-1.scope'],
	['hybrid hierarchy', '12:memory:/legacy\n0::/unified.scope\n', '/unified.scope'],
	['cgroup v1 only', '12:memory:/legacy\n', null],
] as const) {
	test(`the cgroup of a process is its v2 entry (${name})`, () => {
		assert.equal(cgroupPathOf(text), path)
	})
}

for (const [option, expected] of [
	['semi16=--max-semi-space-size=16', { label: 'semi16', nodeOptions: ['--max-semi-space-size=16'] }],
	['both=--max-semi-space-size=32  --max-old-space-size=256', { label: 'both', nodeOptions: ['--max-semi-space-size=32', '--max-old-space-size=256'] }],
	['default=', { label: 'default', nodeOptions: [] }],
] as const) {
	test(`--variant ${option} is a label and its Node flags`, () => {
		assert.deepEqual(parseVariant(option), expected)
	})
}

for (const option of ['--max-semi-space-size=16', '=--max-semi-space-size=16', 'semi=16']) {
	test(`--variant rejects ${option}`, () => {
		assert.throws(() => parseVariant(option), /--variant/)
	})
}

test('two targets are compared round by round, so a round that slows both does not count', () => {
	const ratio = pairedRatio([900, 450, 1100], [1000, 500, 1000])

	assert.deepEqual(ratio, { median: 0.9, minimum: 0.9, maximum: 1.1 })
})

test('a round measures its targets in the opposite order of the previous one', () => {
	assert.deepEqual(
		[0, 1, 2].map((round) => roundOrder(3, round)),
		[
			[0, 1, 2],
			[2, 1, 0],
			[0, 1, 2],
		],
	)
})

for (const [name, heap, expected] of [
	['a heap that returns to its size retains nothing', [11, 11, 11], 0],
	['a heap that grows 2 MB each half million requests retains 4 MB per million', [11, 13, 15], 4],
] as const) {
	test(name, () => {
		const checkpoints = heap.map((heapUsedMb, index) => ({ requests: index * 500_000, heapUsedMb, rssMb: 100 }))

		assert.equal(retainedPerMillion(checkpoints), expected)
	})
}

test('the fingerprint of the fixture follows its files, not its line endings nor its generated output', async (context) => {
	const project = await createTempProject('http-fingerprint')
	context.after(() => project.remove())
	const write = async (folder: string, files: Record<string, string>): Promise<string> => {
		for (const [file, text] of Object.entries(files)) {
			const path = join(project.root, folder, file)
			await mkdir(join(path, '..'), { recursive: true })
			await writeFile(path, text)
		}
		return directoryFingerprint(join(project.root, folder))
	}

	const original = await write('original', { 'app/page.meeko': 'a\nb\n' })

	assert.equal(await write('windows', { 'app/page.meeko': 'a\r\nb\r\n', '.meeko/output/index.mjs': 'built' }), original)
	assert.notEqual(await write('edited', { 'app/page.meeko': 'a\nc\n' }), original)
	assert.notEqual(await write('renamed', { 'app/other.meeko': 'a\nb\n' }), original)
})
