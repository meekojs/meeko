import assert from 'node:assert/strict'
import { once } from 'node:events'
import { mkdir, symlink, writeFile } from 'node:fs/promises'
import { get } from 'node:http'
import { join } from 'node:path'
import { after, before, describe, test } from 'node:test'

import { adapterEntry } from '../src/framework/build-outputs.ts'
import { prepareFrameworkTypes } from '../src/framework/check-project.ts'
import { buildProject } from '../src/framework/project.ts'
import { closed, connect, opened } from './conformance/assertions.ts'
import { missingRuntime, runtimeCommand } from './conformance/harness.ts'
import { listening, run as runIn, type StartedServer, stopServers } from './helpers/cluster-project.ts'
import { writeFrameworkApp } from './helpers/framework-app.ts'
import { createTempProject, repositoryRoot } from './helpers/temp-project.ts'

const noSignals = process.platform === 'win32' && 'Windows has no catchable SIGTERM'

after(stopServers)

for (const adapter of ['node', 'bun'] as const) {
	// One build with `server.port: 0`, `server.shutdownTimeout: 300`, a route that takes 2 s and a Socket channel.
	describe(`server.shutdownTimeout of the ${adapter} output`, { skip: missingRuntime(adapter) ?? noSignals, timeout: 120_000 }, () => {
		let project: Awaited<ReturnType<typeof createTempProject>>

		before(async () => {
			project = await createTempProject(`shutdown-timeout-${adapter}`)
			const root = project.root
			await writeFrameworkApp(root)
			await writeFile(join(root, 'meeko.config.ts'), `import { defineMeekoConfig } from "@meekojs/meeko/framework";\n\nexport default defineMeekoConfig({ server: { adapter: "${adapter}", port: 0, shutdownTimeout: 300 } });\n`)
			await mkdir(join(root, 'server', 'api'), { recursive: true })
			await mkdir(join(root, 'server', 'socket'), { recursive: true })
			await writeFile(join(root, 'server', 'runtime.ts'), 'import { defineServerRuntime } from "@meekojs/meeko/server";\n\nexport default defineServerRuntime(() => ({ sessions: false, close: () => console.log("application closed") }));\n')
			await writeFile(join(root, 'server', 'api', 'slow.get.ts'), 'import { defineApiRoute } from "@meekojs/meeko/server";\n\nexport default defineApiRoute({ contentType: "response", handler: async () => { await new Promise((resolve) => setTimeout(resolve, 2_000)); return new Response("done"); } });\n')
			await writeFile(join(root, 'server', 'socket', 'news.ts'), 'import { defineSocketChannel } from "@meekojs/meeko/server";\n\nexport default defineSocketChannel({ clientToServer: {}, serverToClient: {}, handlers: {} });\n')
			await mkdir(join(root, 'node_modules', '@meekojs'), { recursive: true })
			await symlink(repositoryRoot, join(root, 'node_modules', '@meekojs', 'meeko'), 'junction')
			await symlink(join(repositoryRoot, 'node_modules', 'vite'), join(root, 'node_modules', 'vite'), 'junction')
			await prepareFrameworkTypes(root)
			await buildProject(root, { adapter })
		})

		after(async () => {
			await stopServers()
			await project?.remove()
		})

		/** The empty `MEEKO_PORT` leaves the port to the configuration. */
		const start = (env: Record<string, string>): ReturnType<typeof listening> => {
			const entry = join(project.root, adapterEntry(adapter))
			return listening(runIn({ root: project.root, output: project.root, remove: async () => {} }, [entry], { MEEKO_PORT: '', ...env }, runtimeCommand(adapter)))
		}

		/** Sends SIGTERM and waits for the exit, which must be clean and after closing the application. */
		const terminate = async ({ child, output }: StartedServer): Promise<void> => {
			const exited = once(child, 'exit')
			child.kill('SIGTERM')
			assert.deepEqual(await exited, [0, null], output())
			assert.match(output(), /application closed/)
		}

		/** Requests the slow route, sends SIGTERM once the server has it, and returns what the client got. */
		const terminateDuringRequest = async (env: Record<string, string>): Promise<string> => {
			const server = await start(env)
			const answer = new Promise<string>((resolve) => {
				get(`${server.origin}/api/slow`, { agent: false }, (response) => {
					let body = ''
					response.on('data', (chunk: Buffer) => (body += chunk.toString()))
					response.on('end', () => resolve(body))
					response.on('error', () => resolve('error'))
				}).on('error', () => resolve('error'))
			})
			await new Promise((resolve) => setTimeout(resolve, 500))
			await terminate(server)
			return answer
		}

		test('listens on server.port', async () => {
			const { child, origin } = await start({})
			child.kill('SIGKILL')
			assert.notEqual(new URL(origin).port, '4173')
		})

		test('closes a request that outlasts it after SIGTERM', async () => {
			assert.equal(await terminateDuringRequest({}), 'error')
		})

		test('MEEKO_SHUTDOWN_TIMEOUT replaces it, and the request finishes', async () => {
			assert.equal(await terminateDuringRequest({ MEEKO_SHUTDOWN_TIMEOUT: '8000' }), 'done')
		})

		test('an open WebSocket closes and does not hold the shutdown', async () => {
			const server = await start({ MEEKO_SHUTDOWN_TIMEOUT: '30000' })
			const peer = await opened(connect(server.origin, 'news'))
			const code = closed(peer)
			const startedAt = Date.now()
			await terminate(server)
			// Node drops the connection; Bun says that the server is going away.
			assert.equal(await code, adapter === 'bun' ? 1001 : 1006)
			assert.ok(Date.now() - startedAt < 10_000, `the shutdown took ${Date.now() - startedAt} ms`)
		})
	})
}
