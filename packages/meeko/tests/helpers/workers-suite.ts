import assert from 'node:assert/strict'
import { once } from 'node:events'
import { join } from 'node:path'
import { after, describe, test } from 'node:test'

import { adapterEntry } from '../../src/framework/build-outputs.ts'
import { assertSharedPages, assertTasksInherited, buildClusterProject, type ClusterProject, isAlive, listening, poll, run, servingPids, type StartedServer, stopServers } from './cluster-project.ts'
import { stopChild } from './temp-project.ts'

const onlyLinux = process.platform !== 'linux' && 'SO_REUSEPORT only balances connections on Linux'

/** The program that runs an output: `command ...args <entry>`, with `env` added to its environment. */
export interface OutputLauncher {
	readonly command: string
	readonly args?: readonly string[]
	readonly env?: Record<string, string>
	/** Why the program cannot run here. */
	readonly skip?: string | undefined
}

/** The behaviour of `server.workers: 2` in the Bun or Deno output, started with `launcher`. */
export function workersSuite(adapter: 'bun' | 'deno', launcher: OutputLauncher): void {
	describe(`server.workers of the ${adapter} output`, { skip: launcher.skip ?? onlyLinux, timeout: 180_000 }, () => {
		let project: ClusterProject | undefined
		const prepared = (): Promise<ClusterProject> => (project ? Promise.resolve(project) : buildClusterProject(adapter).then((built) => (project = built)))
		after(async () => {
			await stopServers()
			await project?.remove()
		})
		const output = async (env: Record<string, string> = {}): Promise<StartedServer> => {
			const built = await prepared()
			return run(built, [...(launcher.args ?? []), join(built.root, adapterEntry(adapter))], { NO_COLOR: '1', ...launcher.env, ...env }, launcher.command)
		}
		const start = async (env?: Record<string, string>): ReturnType<typeof listening> => listening(await output(env))

		test('serves one port from two processes, writes the startup lines once and shares the pages of cache.memory', async () => {
			const server = await start()
			const pids = await servingPids(server.origin, 2)
			assert.ok(!pids.has(server.child.pid!), 'the primary process does not serve requests')
			await assertSharedPages(server)
			const logs = server.output()
			assert.equal(logs.match(/^http:\/\/localhost:/gm)?.length, 1, logs)
			assert.match(logs, /2 procesos atienden las peticiones/)
			assert.equal(logs.match(/Los canales de Socket usan LocalSocketPubSub/g)?.length, 1, logs)
			const exited = once(server.child, 'exit')
			server.child.kill('SIGTERM')
			assert.deepEqual(await exited, [0, null], server.output())
			assert.deepEqual([...pids].filter(isAlive), [])
		})

		test('MEEKO_WORKERS=1 serves from the process itself', async () => {
			const server = await start({ MEEKO_WORKERS: '1' })
			assert.deepEqual([...(await servingPids(server.origin, 1))], [server.child.pid])
			await stopChild(server.child, 'SIGTERM')
		})

		test('replaces a worker that crashes, and the workers close when their primary is killed', async () => {
			const server = await start()
			const [crashed] = await servingPids(server.origin, 2)
			process.kill(crashed!, 'SIGKILL')
			const pids = await servingPids(server.origin, 2, new Set([crashed!]))
			await stopChild(server.child, 'SIGKILL')
			await poll(
				() => ([...pids].some(isAlive) ? undefined : true),
				() => 'the workers outlived their primary',
			)
		})

		test('one worker runs the tasks of server/tasks, and its replacement inherits them', async () => {
			const server = await start()
			await assertTasksInherited(server)
			await stopChild(server.child, 'SIGTERM')
		})

		test('a worker that fails to start stops the rest with code 1', async () => {
			const server = await output({ MEEKO_TRUST_PROXY: 'sometimes' })
			const [code] = (await once(server.child, 'exit')) as [number | null]
			assert.equal(code, 1, server.output())
			assert.doesNotMatch(server.output(), /arranca otro/)
		})
	})
}
