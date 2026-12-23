import type { TestContext } from 'node:test'

import assert from 'node:assert/strict'
import test from 'node:test'

import type { ServerApp, ServerAppOptions, TaskDefinition } from '../src/framework-server.ts'

import { createServerApp, defineServerRuntime, defineTask } from '../src/framework-server.ts'

/** Lets the promises of a fired timer settle; `setImmediate` is not mocked. */
const settle = () => new Promise((resolve) => setImmediate(resolve))

interface Harness {
	readonly app: ServerApp
	readonly errors: unknown[]
	/** Advances the mocked clock and waits for what it started. */
	tick(milliseconds: number): Promise<void>
}

async function start(t: TestContext, task: TaskDefinition<never> | object, options: Partial<ServerAppOptions> = {}): Promise<Harness> {
	t.mock.timers.enable({ apis: ['setTimeout', 'Date'], now: 1_000_000 })
	t.mock.method(console, 'error', () => {})
	const errors: unknown[] = []
	const app = await createServerApp({
		manifest: { version: 1, routes: [], server: { api: [], rpc: [], tasks: [{ kind: 'task', file: '/server/tasks/purge.ts', name: 'purge' }] }, routeMiddleware: [], serverMiddleware: [], client: { entry: '/entry.js', css: [], preload: [] } },
		production: false,
		load: () => Promise.resolve({ default: task }),
		runtime: defineServerRuntime(() => ({ sessions: false, services: (request) => ({ path: new URL(request.url).pathname }), onError: (error) => void errors.push(error) })) as never,
		...options,
	})
	const tick = async (milliseconds: number): Promise<void> => {
		t.mock.timers.tick(milliseconds)
		await settle()
	}
	await settle()
	return { app, errors, tick }
}

test('a task runs every interval with its services until the application closes', async (t) => {
	const runs: unknown[] = []
	const { app, tick } = await start(t, defineTask<{ path: string }>({ every: '10s', run: ({ name, platform, services }) => void runs.push([name, platform.name, services.path]) }))
	await tick(9_999)
	assert.equal(runs.length, 0)
	await tick(1)
	await tick(10_000)
	assert.deepEqual(runs, Array(2).fill(['purge', process.versions.bun ? 'bun' : 'node', '/_meeko/tasks/purge']))

	await app.close()
	await tick(60_000)
	assert.equal(runs.length, 2)
})

test('a slow task does not overlap itself and skips the turns it missed', async (t) => {
	const finish: (() => void)[] = []
	const { app, tick } = await start(t, defineTask({ every: '10s', runAtStart: true, run: () => new Promise<void>((resolve) => finish.push(resolve)) }))
	await tick(0)
	assert.equal(finish.length, 1)
	await tick(25_000)
	assert.equal(finish.length, 1)
	finish[0]!()
	await settle()
	// Two turns were missed: the next one is the third, at 30 s.
	await tick(4_999)
	assert.equal(finish.length, 1)
	await tick(1)
	assert.equal(finish.length, 2)
	finish[1]!()
	await app.close()
})

test('a failed run reaches onError and does not stop the next one', async (t) => {
	const failure = new Error('database is down')
	let runs = 0
	const { app, errors, tick } = await start(
		t,
		defineTask({
			every: '10s',
			run: () => {
				if (++runs === 1) throw failure
			},
		}),
	)
	await tick(10_000)
	await tick(10_000)
	assert.deepEqual([runs, errors], [2, [failure]])
	await app.close()
})

test('close aborts the signal and waits for the running task before it closes the runtime', async (t) => {
	const events: string[] = []
	const { app, tick } = await start(
		t,
		defineTask({
			every: '10s',
			run: async ({ signal }) => {
				await new Promise((resolve) => signal.addEventListener('abort', resolve))
				await settle()
				events.push('task finished')
			},
		}),
		{ runtime: defineServerRuntime(() => ({ sessions: false, close: () => void events.push('runtime closed') })) as never },
	)
	await tick(10_000)
	await app.close()
	assert.deepEqual(events, ['task finished', 'runtime closed'])
})

test('tasks do not start while prerendering, with MEEKO_TASKS=0 or on Cloudflare Workers', async (t) => {
	const platform = (name: 'node' | 'cloudflare', env: Record<string, string> = {}) => ({ platform: { name, env, waitUntil() {} } })
	for (const options of [{ prerendering: true }, platform('node', { MEEKO_TASKS: '0' }), platform('cloudflare')] as Partial<ServerAppOptions>[]) {
		t.mock.method(console, 'warn', () => {})
		let runs = 0
		const { app, tick } = await start(t, defineTask({ every: '10s', runAtStart: true, run: () => void runs++ }), options)
		await tick(30_000)
		assert.equal(runs, 0, JSON.stringify(options))
		await app.close()
		t.mock.timers.reset()
		t.mock.restoreAll()
	}
})

test('a module that is not a valid task stops the startup with its file', async (t) => {
	for (const task of [{ every: '1h' }, { every: '500ms', run() {} }, { every: '30d', run() {} }, { every: 'hourly', run() {} }]) {
		await assert.rejects(start(t, task), /\/server\/tasks\/purge\.ts/, JSON.stringify(task))
		t.mock.timers.reset()
		t.mock.restoreAll()
	}
})
