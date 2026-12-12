// The globals of Bun or Deno (MEEKO_TEST_RUNTIME) that a build output uses, on top of Node: enough to
// run its processes and answer HTTP, without WebSocket. Loaded with --import before the output.
import childProcess from 'node:child_process'
import { readFile } from 'node:fs/promises'
import { createServer } from 'node:http'
import { syncBuiltinESMExports } from 'node:module'
import { Readable } from 'node:stream'

/**
 * Listens with node:http and answers with a Fetch handler, as `Bun.serve` and `Deno.serve` do.
 * Without a host Node binds at once, so the port is known when this returns, as in both runtimes.
 */
function listen({ port, reusePort }, handler) {
	const server = createServer(async (incoming, outgoing) => {
		const response = await handler(new Request(`http://${incoming.headers.host}${incoming.url}`, { method: incoming.method, headers: incoming.headers }))
		outgoing.writeHead(response.status, Object.fromEntries(response.headers))
		if (response.body) Readable.fromWeb(response.body).pipe(outgoing)
		else outgoing.end()
	})
	server.listen({ port, reusePort: reusePort === true })
	return server
}

const closeOf = (server) =>
	new Promise((resolve) => {
		server.close(() => resolve())
		server.closeAllConnections()
	})

if (process.env.MEEKO_TEST_RUNTIME === 'bun') {
	globalThis.Bun = {
		env: process.env,
		file: (path) => ({ text: () => readFile(path, 'utf8') }),
		serve(options) {
			const server = listen(options, (request) => options.fetch(request, { requestIP: () => null, upgrade: () => false }))
			return {
				port: server.address().port,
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
	childProcess.fork = (entry, args, { execArgv = [], ...options } = {}) => {
		const flags = execArgv[0] === 'run' ? execArgv.slice(1) : ['-A']
		return fork(entry, args, { ...options, execArgv: [], env: { ...(options.env ?? process.env), [flagsEnv]: flags.join(' ') } })
	}
	syncBuiltinESMExports()
	const flags = (process.env[flagsEnv] ?? '-A').split(' ')

	globalThis.addEventListener ??= () => {}
	globalThis.removeEventListener ??= () => {}
	globalThis.Deno = {
		env: { get: (name) => process.env[name], toObject: () => ({ ...process.env }) },
		build: { os: process.platform },
		permissions: { querySync: () => ({ state: 'prompt' }) },
		readTextFile: (path) => readFile(path, 'utf8'),
		exit: (code) => process.exit(code),
		addSignalListener: (signal, listener) => process.on(signal, listener),
		removeSignalListener: (signal, listener) => process.off(signal, listener),
		serve(options, handler) {
			// Deno ends the process here, without an exception to catch.
			if (options.reusePort && !flags.includes('--unstable-net')) {
				console.error("Unstable API 'Deno.listen({ reusePort: true })'. The `--unstable-net` flag must be provided.")
				process.exit(70)
			}
			const server = listen(options, (request) => handler(request, { remoteAddr: { hostname: '127.0.0.1' } }))
			return {
				addr: {
					hostname: options.hostname,
					port: server.address().port,
				},
				finished: new Promise((resolve) => server.once('close', resolve)),
				shutdown: () => closeOf(server),
			}
		},
	}
}
