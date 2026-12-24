import assert from 'node:assert/strict'
import { once } from 'node:events'
import { mkdir, symlink, writeFile } from 'node:fs/promises'
import { get } from 'node:http'
import { join } from 'node:path'
import { after, before, test } from 'node:test'

import { prepareFrameworkTypes } from '../src/framework/check-project.ts'
import { initFrameworkProject } from '../src/framework/init.ts'
import { buildProject } from '../src/framework/project.ts'
import { listening, run as runIn, stopServers } from './helpers/cluster-project.ts'
import { createTempProject, repositoryRoot } from './helpers/temp-project.ts'

// One Node build with `server.shutdownTimeout: 300` and a route that takes 2 s.

let project: Awaited<ReturnType<typeof createTempProject>> | undefined
let output = ''

before(async () => {
	project = await createTempProject('shutdown-timeout')
	const root = project.root
	await initFrameworkProject(root)
	await writeFile(join(root, 'meeko.config.ts'), 'import { defineMeekoConfig } from "@meekojs/meeko/framework";\n\nexport default defineMeekoConfig({ server: { adapter: "node", shutdownTimeout: 300 } });\n')
	await mkdir(join(root, 'server', 'api'), { recursive: true })
	await writeFile(join(root, 'server', 'runtime.ts'), 'import { defineServerRuntime } from "@meekojs/meeko/server";\n\nexport default defineServerRuntime(() => ({ sessions: false }));\n')
	await writeFile(join(root, 'server', 'api', 'slow.get.ts'), 'import { defineApiRoute } from "@meekojs/meeko/server";\n\nexport default defineApiRoute({ contentType: "response", handler: async () => { await new Promise((resolve) => setTimeout(resolve, 2_000)); return new Response("done"); } });\n')
	await mkdir(join(root, 'node_modules', '@meekojs'), { recursive: true })
	await symlink(repositoryRoot, join(root, 'node_modules', '@meekojs', 'meeko'), 'junction')
	await symlink(join(repositoryRoot, 'node_modules', 'vite'), join(root, 'node_modules', 'vite'), 'junction')
	await prepareFrameworkTypes(root)
	output = (await buildProject(root, { adapter: 'node' })).output
})

after(async () => {
	await stopServers()
	await project?.remove()
})

/** Requests the slow route, sends SIGTERM once the server has it, and returns what the client got. */
async function terminateDuringRequest(env: Record<string, string>): Promise<string> {
	const server = await listening(runIn({ root: project!.root, output, remove: async () => {} }, [join(output, 'index.mjs')], env))
	const answer = new Promise<string>((resolve) => {
		get(`${server.origin}/api/slow`, { agent: false }, (response) => {
			let body = ''
			response.on('data', (chunk: Buffer) => (body += chunk.toString()))
			response.on('end', () => resolve(body))
			response.on('error', () => resolve('error'))
		}).on('error', () => resolve('error'))
	})
	await new Promise((resolve) => setTimeout(resolve, 500))
	server.child.kill('SIGTERM')
	const result = await answer
	if (server.child.exitCode === null) await once(server.child, 'exit')
	return result
}

test('server.shutdownTimeout closes a request that outlasts it after SIGTERM', { skip: process.platform === 'win32' && 'Windows has no catchable SIGTERM', timeout: 60_000 }, async () => {
	assert.equal(await terminateDuringRequest({}), 'error')
})

test('MEEKO_SHUTDOWN_TIMEOUT replaces server.shutdownTimeout, and the request finishes', { skip: process.platform === 'win32' && 'Windows has no catchable SIGTERM', timeout: 60_000 }, async () => {
	assert.equal(await terminateDuringRequest({ MEEKO_SHUTDOWN_TIMEOUT: '8000' }), 'done')
})
