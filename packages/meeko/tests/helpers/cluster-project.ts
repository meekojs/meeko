import type { ChildProcess } from 'node:child_process'

import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { mkdir, symlink, writeFile } from 'node:fs/promises'
import { get } from 'node:http'
import { join } from 'node:path'

import { prepareFrameworkTypes } from '../../src/framework/check-project.ts'
import { initFrameworkProject } from '../../src/framework/init.ts'
import { buildProject } from '../../src/framework/project.ts'
import { nodeCommand } from './node-command.ts'
import { createTempProject, repositoryRoot, stopChild } from './temp-project.ts'

const pollTimeout = 20_000

/** A built application with `server.workers: 2`. */
export interface ClusterProject {
	readonly root: string
	readonly output: string
	remove(): Promise<void>
}

/**
 * Builds an application with `server.workers: 2`, an API route that answers with the PID of the
 * process that serves it, a task that logs the PID that runs it, a page with `cache.memory` that tells which process rendered it and a
 * Socket channel (production without socket.pubsub warns about LocalSocketPubSub).
 */
export async function buildClusterProject(adapter: 'node' | 'bun' | 'deno'): Promise<ClusterProject> {
	const project = await createTempProject(`cluster-${adapter}`)
	const root = project.root
	await initFrameworkProject(root)
	await writeFile(join(root, 'meeko.config.ts'), `import { defineMeekoConfig } from "@meekojs/meeko/framework";\n\nexport default defineMeekoConfig({ server: { adapter: "${adapter}", workers: 2 } });\n`)
	await mkdir(join(root, 'server', 'api'), { recursive: true })
	await mkdir(join(root, 'server', 'socket'), { recursive: true })
	await writeFile(join(root, 'server', 'runtime.ts'), 'import { defineServerRuntime } from "@meekojs/meeko/server";\n\nexport default defineServerRuntime(() => ({ sessions: false }));\n')
	await writeFile(join(root, 'server', 'api', 'pid.get.ts'), 'import { defineApiRoute } from "@meekojs/meeko/server";\n\nexport default defineApiRoute({ contentType: "response", handler: () => new Response(String(process.pid)) });\n')
	await mkdir(join(root, 'server', 'tasks'), { recursive: true })
	await writeFile(join(root, 'server', 'tasks', 'report.ts'), 'import { defineTask } from "@meekojs/meeko/server";\n\nexport default defineTask({ every: "1h", runAtStart: true, run: () => console.log(`task in ${process.pid}`) });\n')
	await mkdir(join(root, 'server', 'middleware'), { recursive: true })
	await writeFile(join(root, 'server', 'middleware', 'pid.ts'), 'import { defineServerMiddleware } from "@meekojs/meeko/server";\n\nexport default defineServerMiddleware(async (_request, next) => {\n\tconst response = await next();\n\tresponse.headers.set("x-pid", String(process.pid));\n\treturn response;\n});\n')
	// The page tells which process rendered it; its version comes with the request.
	await writeFile(
		join(root, 'app', 'pages', 'cached.meeko'),
		`<script server lang="ts">
export const route = definePage({ cache: { etag: ({ request }) => request.headers.get("x-version") ?? "1", memory: true } })
export const renderer = String(process.pid)
</script>
<template><p>renderer:{renderer}</p></template>
`,
	)
	await mkdir(join(root, 'shared', 'schemas'), { recursive: true })
	await writeFile(join(root, 'shared', 'schemas', 'text.ts'), "export const text = { '~standard': { version: 1 as const, vendor: 'test', types: undefined as unknown as { input: string; output: string }, validate: (value: unknown) => (typeof value === 'string' ? { value } : { issues: [{ message: 'text' }] }) } };\n")
	await writeFile(join(root, 'server', 'socket', 'echo.ts'), "import { defineSocketChannel } from '@meekojs/meeko/server';\nimport { text } from '../../shared/schemas/text.js';\nexport default defineSocketChannel({ clientToServer: { say: text }, serverToClient: { said: text }, handlers: { say: ({ payload, emit }) => emit('said', payload) } });\n")
	await mkdir(join(root, 'node_modules', '@meekojs'), { recursive: true })
	await symlink(repositoryRoot, join(root, 'node_modules', '@meekojs', 'meeko'), 'junction')
	await symlink(join(repositoryRoot, 'node_modules', 'vite'), join(root, 'node_modules', 'vite'), 'junction')
	await prepareFrameworkTypes(root)
	const { output } = await buildProject(root, { adapter })
	return { root, output, remove: () => project.remove() }
}

/** Polls `check` until it returns a value; fails with `describe()` after {@link pollTimeout}. */
export async function poll<T>(check: () => T | undefined | Promise<T | undefined>, describe: () => string): Promise<T> {
	const deadline = Date.now() + pollTimeout
	for (;;) {
		const value = await check()
		if (value !== undefined) return value
		if (Date.now() > deadline) throw new Error(describe())
		await new Promise((resolve) => setTimeout(resolve, 25))
	}
}

/** A server of its own process; `output` is everything it and its workers wrote. */
export interface StartedServer {
	readonly child: ChildProcess
	readonly output: () => string
}

const running = new Set<ChildProcess>()

/** Runs `command ...args` on a free port in `project`; `env` is added to the environment. */
export function run(project: ClusterProject, args: readonly string[], env: Record<string, string> = {}, command = nodeCommand): StartedServer {
	const child = spawn(command, args, {
		cwd: project.root,
		env: { ...process.env, MEEKO_PORT: '0', MEEKO_HOST: '127.0.0.1', ...env },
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

/** Stops the servers a failed test left running. */
export async function stopServers(): Promise<void> {
	await Promise.all([...running].map((child) => stopChild(child, 'SIGKILL')))
}

/** Waits for the listening line of `server` and returns it with its origin. */
export async function listening(server: StartedServer): Promise<StartedServer & { readonly origin: string }> {
	const port = await poll(
		() => {
			assert.equal(server.child.exitCode, null, `the server exited: ${server.output()}`)
			return /^http:\/\/localhost:(\d+)\n/m.exec(server.output())?.[1]
		},
		() => `the server did not listen: ${server.output()}`,
	)
	return { ...server, origin: `http://127.0.0.1:${port}` }
}

export interface Answer {
	/** The process that answered, from the `x-pid` header of the middleware. */
	readonly pid: number
	readonly body: string
}

/** The answer to `path` on a new connection, or `undefined` if none arrives. */
export function answerOf(origin: string, path: string, headers: Record<string, string> = {}): Promise<Answer | undefined> {
	return new Promise((resolve) => {
		const request = get(`${origin}${path}`, { agent: false, headers }, (response) => {
			let body = ''
			response.on('data', (chunk: Buffer) => (body += chunk.toString()))
			response.on('end', () => resolve(response.statusCode === 200 ? { pid: Number(response.headers['x-pid']), body } : undefined))
		})
		// A connection handed to a worker that just died is never answered.
		request.setTimeout(1_000, () => request.destroy())
		request.on('error', () => resolve(undefined))
	})
}

/** The PID of the process that answers `/api/pid` on a new connection, or `undefined` if none answers. */
export async function pidOf(origin: string): Promise<number | undefined> {
	const answer = await answerOf(origin, '/api/pid')
	return answer && Number(answer.body)
}

/** Polls new connections until `count` different processes have answered; returns their PIDs. */
export async function servingPids(origin: string, count: number, exclude: ReadonlySet<number> = new Set()): Promise<Set<number>> {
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

/** Whether the process `pid` still exists. */
export function isAlive(pid: number): boolean {
	try {
		process.kill(pid, 0)
		return true
	} catch {
		return false
	}
}

/** Requests the page with `cache.memory` until two processes answer: one rendered each version. */
export async function assertSharedPages(server: StartedServer & { readonly origin: string }): Promise<void> {
	for (const version of ['1', '2']) {
		const served = new Set<number>()
		const renderers = new Set<string>()
		await poll(
			async () => {
				const answer = await answerOf(server.origin, '/cached', { accept: 'text/html', 'x-version': version })
				if (!answer) return undefined
				served.add(answer.pid)
				renderers.add(/renderer:(?:<!--.*?-->)*(\d+)/.exec(answer.body)![1]!)
				return served.size === 2 ? true : undefined
			},
			() => `only ${served.size} processes answered: ${server.output()}`,
		)
		assert.equal(renderers.size, 1, `version ${version} was rendered by ${[...renderers].join(' and ')}`)
	}
}

/** One process runs `server/tasks`; killed, the worker that replaces it inherits them. */
export async function assertTasksInherited(server: StartedServer & { readonly origin: string }): Promise<void> {
	const taskPids = (): number[] => [...server.output().matchAll(/^task in (\d+)$/gm)].map((match) => Number(match[1]))
	const serving = await servingPids(server.origin, 2)
	assert.equal(taskPids().length, 1, server.output())
	const [owner] = taskPids()
	assert.ok(serving.has(owner!), 'a worker runs the task, not the primary')
	process.kill(owner!, 'SIGKILL')
	const heir = await poll(
		() => taskPids()[1],
		() => `no worker took over the tasks: ${server.output()}`,
	)
	assert.ok(!serving.has(heir), 'the replacement runs them, not the survivor too')
}
