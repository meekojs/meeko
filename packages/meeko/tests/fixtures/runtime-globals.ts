// The globals of Bun or Deno (MEEKO_TEST_RUNTIME) that a build output uses, on top of Node: enough to
// run its processes and answer HTTP, without WebSocket. Loaded with --import before the output.
import type { ChildProcess, ForkOptions } from 'node:child_process'
import type { Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import type { ReadableStream } from 'node:stream/web'

import childProcess from 'node:child_process'
import { readFile } from 'node:fs/promises'
import { createServer } from 'node:http'
import { syncBuiltinESMExports } from 'node:module'
import { Readable } from 'node:stream'

interface ListenOptions {
	readonly port: number
	readonly hostname?: string
	readonly reusePort?: boolean
}

type Handler<Context> = (request: Request, context: Context) => Response | Promise<Response>

/** The parts of the globals of each runtime that a build output uses. */
const runtimeGlobals = globalThis as unknown as Record<'Bun' | 'Deno' | 'addEventListener' | 'removeEventListener', unknown>

/**
 * Listens with node:http and answers with a Fetch handler, as `Bun.serve` and `Deno.serve` do.
 * Without a host Node binds at once, so the port is known when this returns, as in both runtimes.
 */
function listen({ port, reusePort }: ListenOptions, handler: (request: Request) => Response | Promise<Response>): Server {
	const server = createServer(async (incoming, outgoing) => {
		const response = await handler(new Request(`http://${incoming.headers.host}${incoming.url}`, { method: incoming.method ?? 'GET', headers: incoming.headers as Record<string, string> }))
		outgoing.writeHead(response.status, Object.fromEntries(response.headers))
		if (response.body) Readable.fromWeb(response.body as ReadableStream).pipe(outgoing)
		else outgoing.end()
	})
	server.listen({ port, reusePort: reusePort === true })
	return server
}

const portOf = (server: Server) => (server.address() as AddressInfo).port

const closeOf = (server: Server) =>
	new Promise<void>((resolve) => {
		server.close(() => resolve())
		server.closeAllConnections()
	})

if (process.env.MEEKO_TEST_RUNTIME === 'bun') {
	runtimeGlobals.Bun = {
		env: process.env,
		file: (path: string) => ({ text: () => readFile(path, 'utf8') }),
		serve(options: ListenOptions & { fetch: Handler<{ requestIP(): null; upgrade(): boolean }> }) {
			const server = listen(options, (request) => options.fetch(request, { requestIP: () => null, upgrade: () => false }))
			return {
				port: portOf(server),
				stop: () => closeOf(server),
			}
		},
	}
}

if (process.env.MEEKO_TEST_RUNTIME === 'deno') {
	// `fork` of Deno: an execArgv that starts with `run` is the Deno command line of the child as it is,
	// and any other becomes `deno run -A`. Node cannot take those flags, so they travel in a variable.
	const flagsEnv = 'MEEKO_TEST_DENO_FLAGS'
	const { fork } = childProcess
	childProcess.fork = ((entry: string, args: readonly string[], { execArgv = [], ...options }: ForkOptions = {}): ChildProcess => {
		const flags = execArgv[0] === 'run' ? execArgv.slice(1) : ['-A']
		return fork(entry, args, { ...options, execArgv: [], env: { ...(options.env ?? process.env), [flagsEnv]: flags.join(' ') } })
	}) as typeof fork
	syncBuiltinESMExports()
	const flags = (process.env[flagsEnv] ?? '-A').split(' ')

	runtimeGlobals.addEventListener ??= () => {}
	runtimeGlobals.removeEventListener ??= () => {}
	runtimeGlobals.Deno = {
		env: { get: (name: string) => process.env[name], toObject: () => ({ ...process.env }) },
		build: { os: process.platform },
		permissions: { querySync: () => ({ state: 'prompt' }) },
		readTextFile: (path: string) => readFile(path, 'utf8'),
		exit: (code?: number) => process.exit(code),
		addSignalListener: (signal: NodeJS.Signals, listener: () => void) => process.on(signal, listener),
		removeSignalListener: (signal: NodeJS.Signals, listener: () => void) => process.off(signal, listener),
		serve(options: ListenOptions, handler: Handler<{ remoteAddr: { hostname: string } }>) {
			// Deno ends the process here, without an exception to catch.
			if (options.reusePort && !flags.includes('--unstable-net')) {
				console.error("Unstable API 'Deno.listen({ reusePort: true })'. The `--unstable-net` flag must be provided.")
				process.exit(70)
			}
			const server = listen(options, (request) => handler(request, { remoteAddr: { hostname: '127.0.0.1' } }))
			return {
				addr: {
					hostname: options.hostname,
					port: portOf(server),
				},
				finished: new Promise<void>((resolve) => server.once('close', () => resolve())),
				shutdown: () => closeOf(server),
			}
		},
	}
}
