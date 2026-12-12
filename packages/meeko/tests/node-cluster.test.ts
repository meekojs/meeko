import type { ChildProcess } from 'node:child_process'

import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { mkdir, symlink, writeFile } from 'node:fs/promises'
import { get } from 'node:http'
import { join } from 'node:path'
import { after, before, test } from 'node:test'

import { prepareFrameworkTypes } from '../src/framework/check-project.ts'
import { initFrameworkProject } from '../src/framework/init.ts'
import { buildProject } from '../src/framework/project.ts'
import { createTempProject, repositoryRoot, stopChild, type TempProject } from './helpers/temp-project.ts'

// One build with `server.workers: 2`, an API route that answers with the PID of the process that
// serves it and a Socket channel (production without socket.pubsub warns about LocalSocketPubSub).
// Each test starts its own server from that build.

const pollTimeout = 20_000
const socketWarning = /Los canales de Socket usan LocalSocketPubSub/g

let project: TempProject | undefined
let entry = ''
const running = new Set<ChildProcess>()

before(async () => {
	project = await createTempProject('node-cluster')
	const root = project.root
	await initFrameworkProject(root)
	await writeFile(join(root, 'meeko.config.ts'), 'import { defineMeekoConfig } from "@meekojs/meeko/framework";\n\nexport default defineMeekoConfig({ server: { adapter: "node", workers: 2 } });\n')
	await mkdir(join(root, 'server', 'api'), { recursive: true })
	await mkdir(join(root, 'server', 'socket'), { recursive: true })
	await writeFile(join(root, 'server', 'runtime.ts'), 'import { defineServerRuntime } from "@meekojs/meeko/server";\n\nexport default defineServerRuntime(() => ({ sessions: false }));\n')
	await writeFile(join(root, 'server', 'api', 'pid.get.ts'), 'import { defineApiRoute } from "@meekojs/meeko/server";\n\nexport default defineApiRoute({ contentType: "response", handler: () => new Response(String(process.pid)) });\n')
	await mkdir(join(root, 'server', 'tasks'), { recursive: true })
	await writeFile(join(root, 'server', 'tasks', 'report.ts'), 'import { defineTask } from "@meekojs/meeko/server";\n\nexport default defineTask({ every: "1h", runAtStart: true, run: () => console.log(`task in ${process.pid}`) });\n')
	await mkdir(join(root, 'shared', 'schemas'), { recursive: true })
	await writeFile(join(root, 'shared', 'schemas', 'text.ts'), "export const text = { '~standard': { version: 1 as const, vendor: 'test', types: undefined as unknown as { input: string; output: string }, validate: (value: unknown) => (typeof value === 'string' ? { value } : { issues: [{ message: 'text' }] }) } };\n")
	await writeFile(join(root, 'server', 'socket', 'echo.ts'), "import { defineSocketChannel } from '@meekojs/meeko/server';\nimport { text } from '../../shared/schemas/text.js';\nexport default defineSocketChannel({ clientToServer: { say: text }, serverToClient: { said: text }, handlers: { say: ({ payload, emit }) => emit('said', payload) } });\n")
	await mkdir(join(root, 'node_modules', '@meekojs'), { recursive: true })
	await symlink(repositoryRoot, join(root, 'node_modules', '@meekojs', 'meeko'), 'junction')
	await symlink(join(repositoryRoot, 'node_modules', 'vite'), join(root, 'node_modules', 'vite'), 'junction')
	await prepareFrameworkTypes(root)
	entry = join((await buildProject(root, { adapter: 'node' })).output, 'index.mjs')
})

after(async () => {
	await Promise.all([...running].map((child) => stopChild(child, 'SIGKILL')))
	await project?.remove()
})

/** Polls `check` until it returns a value; fails with `describe()` after {@link pollTimeout}. */
async function poll<T>(check: () => T | undefined | Promise<T | undefined>, describe: () => string): Promise<T> {
	const deadline = Date.now() + pollTimeout
	for (;;) {
		const value = await check()
		if (value !== undefined) return value
		if (Date.now() > deadline) throw new Error(describe())
		await new Promise((resolve) => setTimeout(resolve, 25))
	}
}

interface StartedServer {
	readonly child: ChildProcess
	readonly output: () => string
}

/** How the output starts: the forked workers run the same command again. */
type Launcher = 'node' | 'meeko start'

// On Windows `node:cluster` defaults to SCHED_NONE and the OS hands every connection to one worker;
// round-robin makes both processes answer, which is what these tests check.
const clusterSchedulingEnv: Record<string, string> = process.platform === 'win32' ? { NODE_CLUSTER_SCHED_POLICY: 'rr' } : {}

/** Runs the built output in a new process on a free port; `env` is added to the environment. */
function run(env: Record<string, string> = {}, launcher: Launcher = 'node'): StartedServer {
	const args = launcher === 'node' ? [entry] : [join(repositoryRoot, 'dist', 'cli.js'), 'start', project!.root]
	const child = spawn(process.execPath, args, {
		cwd: project!.root,
		env: { ...process.env, MEEKO_PORT: '0', MEEKO_HOST: '127.0.0.1', ...clusterSchedulingEnv, ...env },
		stdio: ['ignore', 'pipe', 'pipe'],
		windowsHide: true,
	})
	running.add(child)
	child.once('exit', () => running.delete(child))
	let logs = ''
	child.stdout?.on('data', (chunk: Buffer) => (logs += chunk.toString()))
	child.stderr?.on('data', (chunk: Buffer) => (logs += chunk.toString()))
	return { child, output: () => logs }
}

/** Starts the output and waits for its listening line; returns its origin. */
async function start(launcher?: Launcher): Promise<StartedServer & { readonly origin: string }> {
	const server = run({}, launcher)
	const port = await poll(
		() => {
			assert.equal(server.child.exitCode, null, `the server exited: ${server.output()}`)
			return /^http:\/\/localhost:(\d+)\n/m.exec(server.output())?.[1]
		},
		() => `the server did not listen: ${server.output()}`,
	)
	return { ...server, origin: `http://127.0.0.1:${port}` }
}

/** The PID of the process that answers `/api/pid` on a new connection, or `undefined` if none answers. */
function pidOf(origin: string): Promise<number | undefined> {
	return new Promise((resolve) => {
		const request = get(`${origin}/api/pid`, { agent: false }, (response) => {
			let body = ''
			response.on('data', (chunk: Buffer) => (body += chunk.toString()))
			response.on('end', () => resolve(response.statusCode === 200 ? Number(body) : undefined))
		})
		// A connection handed to a worker that just died is never answered.
		request.setTimeout(1_000, () => request.destroy())
		request.on('error', () => resolve(undefined))
	})
}

/** Polls new connections until `count` different processes have answered; returns their PIDs. */
async function servingPids(origin: string, count: number, exclude: ReadonlySet<number> = new Set()): Promise<Set<number>> {
	const seen = new Set<number>()
	return poll(
		async () => {
			const pid = await pidOf(origin)
			if (pid !== undefined && !exclude.has(pid)) seen.add(pid)
			return seen.size >= count ? seen : undefined
		},
		() => `only ${seen.size} of ${count} processes answered`,
	)
}

function isAlive(pid: number): boolean {
	try {
		process.kill(pid, 0)
		return true
	} catch {
		return false
	}
}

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
	const taskPids = () => [...server.output().matchAll(/^task in (\d+)$/gm)].map((match) => Number(match[1]))
	await servingPids(server.origin, 2)
	assert.equal(taskPids().length, 1, server.output())
	const [owner] = taskPids()
	process.kill(owner!, 'SIGKILL')
	const heir = await poll(
		() => taskPids()[1],
		() => `no worker took over the tasks: ${server.output()}`,
	)
	assert.notEqual(heir, owner)
	await stopChild(server.child, 'SIGTERM')
})

test('meeko task runs one task by name from the source and from the build, and fails with the list for an unknown one', { timeout: 120_000 }, async () => {
	const task = async (...args: string[]): Promise<{ code: number | null; output: string }> => {
		const child = spawn(process.execPath, [join(repositoryRoot, 'dist', 'cli.js'), 'task', ...args], { cwd: project!.root, stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true })
		running.add(child)
		let output = ''
		for (const stream of [child.stdout, child.stderr]) stream.on('data', (chunk: Buffer) => (output += chunk.toString()))
		const [code] = (await once(child, 'close')) as [number | null]
		running.delete(child)
		return { code, output }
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
