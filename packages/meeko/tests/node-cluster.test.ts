import assert from 'node:assert/strict'
import { once } from 'node:events'
import { join } from 'node:path'
import { after, before, test } from 'node:test'

import { assertSharedPages, assertTasksInherited, buildClusterProject, type ClusterProject, isAlive, listening, run as runIn, servingPids, type StartedServer, stopServers } from './helpers/cluster-project.ts'
import { repositoryRoot, stopChild } from './helpers/temp-project.ts'

// One Node build with `server.workers: 2`; each test starts its own server from it.

const socketWarning = /Los canales de Socket usan LocalSocketPubSub/g

let project: ClusterProject | undefined

before(async () => {
	project = await buildClusterProject('node')
})

after(async () => {
	await stopServers()
	await project?.remove()
})

/** How the output starts: the forked workers run the same command again. */
type Launcher = 'node' | 'meeko start'

// On Windows `node:cluster` defaults to SCHED_NONE and the OS hands every connection to one worker;
// round-robin makes both processes answer, which is what these tests check.
const clusterSchedulingEnv: Record<string, string> = process.platform === 'win32' ? { NODE_CLUSTER_SCHED_POLICY: 'rr' } : {}

/** Runs the built output in a new process on a free port; `env` is added to the environment. */
function run(env: Record<string, string> = {}, launcher: Launcher = 'node'): StartedServer {
	const args = launcher === 'node' ? [join(project!.output, 'index.mjs')] : [join(repositoryRoot, 'dist', 'cli.js'), 'start', project!.root]
	return runIn(project!, args, { ...clusterSchedulingEnv, ...env })
}

const start = (launcher?: Launcher): ReturnType<typeof listening> => listening(run({}, launcher))

for (const launcher of ['node', 'meeko start'] as const) {
	test(`server.workers: 2 serves one port from two processes with ${launcher} and prints the startup lines and the LocalSocketPubSub warning once`, { timeout: 60_000 }, async () => {
		const server = await start(launcher)
		const pids = await servingPids(server.origin, 2)
		assert.ok(!pids.has(server.child.pid!), 'the primary process does not serve requests')
		const logs = server.output()
		assert.equal(logs.match(/^http:\/\/localhost:/gm)?.length, 1, logs)
		assert.equal(logs.match(socketWarning)?.length, 1, logs)
		await stopChild(server.child, 'SIGTERM')
	})
}

test('the processes share the copies of cache.memory: one renders each version and the others serve it', { timeout: 60_000 }, async () => {
	const server = await start()
	await assertSharedPages(server)
	await stopChild(server.child, 'SIGTERM')
})

// Windows has no catchable SIGTERM: `kill('SIGTERM')` ends the process at once, so the orderly close cannot run there.
test('SIGTERM to the primary closes every worker before it exits with code 0', { skip: process.platform === 'win32' && 'Windows has no catchable SIGTERM', timeout: 60_000 }, async () => {
	const server = await start()
	const pids = await servingPids(server.origin, 2)
	const exited = once(server.child, 'exit')
	server.child.kill('SIGTERM')
	const [code, signal] = (await exited) as [number | null, NodeJS.Signals | null]
	assert.deepEqual({ code, signal }, { code: 0, signal: null }, server.output())
	assert.deepEqual([...pids].filter(isAlive), [])
})

test('a worker that crashes is replaced by a new process', { timeout: 60_000 }, async () => {
	const server = await start()
	const pids = await servingPids(server.origin, 2)
	const [crashed] = pids
	process.kill(crashed!, 'SIGKILL')
	// The survivor and the replacement answer; the crashed PID never does again.
	const replaced = await servingPids(server.origin, 2, new Set([crashed!]))
	assert.equal([...replaced].filter((pid) => !pids.has(pid)).length, 1)
	assert.match(server.output(), new RegExp(`El proceso ${crashed} terminó`))
	await stopChild(server.child, 'SIGTERM')
})

test('one worker runs the tasks of server/tasks, and its replacement inherits them', { timeout: 60_000 }, async () => {
	const server = await start()
	await assertTasksInherited(server)
	await stopChild(server.child, 'SIGTERM')
})

test('meeko task runs one task by name from the source and from the build, and fails with the list for an unknown one', { timeout: 120_000 }, async () => {
	const task = async (...args: string[]): Promise<{ code: number | null; output: string }> => {
		const { child, output } = runIn(project!, [join(repositoryRoot, 'dist', 'cli.js'), 'task', ...args])
		const [code] = (await once(child, 'close')) as [number | null]
		return { code, output: output() }
	}
	for (const args of [['report'], ['report', project!.root, '--build']]) {
		const result = await task(...args)
		assert.equal(result.code, 0, result.output)
		// Once: the schedule of runAtStart does not start here.
		assert.equal(result.output.match(/^task in \d+$/gm)?.length, 1, result.output)
	}
	const unknown = await task('nope')
	assert.deepEqual([unknown.code, unknown.output], [1, 'No existe la tarea nope. Tareas de server/tasks: report\n'])
})

test('a worker that fails to start stops the cluster with code 1 instead of restarting it', { timeout: 60_000 }, async () => {
	// A mistyped MEEKO_TRUST_PROXY stops serveNode before it listens.
	const server = run({ MEEKO_TRUST_PROXY: 'sometimes' })
	const [code] = (await once(server.child, 'exit')) as [number | null]
	assert.equal(code, 1, server.output())
	assert.doesNotMatch(server.output(), /arranca otro/)
	assert.doesNotMatch(server.output(), /^http:\/\/localhost:/m)
})
