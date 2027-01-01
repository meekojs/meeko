import assert from 'node:assert/strict'
import { type ChildProcess, spawn } from 'node:child_process'
import { once } from 'node:events'
import { mkdir, writeFile } from 'node:fs/promises'
import { createServer } from 'node:net'
import { join } from 'node:path'
import test from 'node:test'
import WebSocket from 'ws'

import { devPortInUse, hmrPortFor, isPortFree, parseHmrOrigin, resolveDevPorts } from '../src/framework/dev-port.ts'
import { writeFrameworkApp } from './helpers/framework-app.ts'
import { linkRepositoryPackages, repositoryRoot, stopChild, tempProject } from './helpers/temp-project.ts'

/** A probe over a fixed set of busy `host:port` pairs. */
const busy = (...pairs: string[]) => {
	const taken = new Set(pairs)
	return async (port: number, host: string) => !taken.has(`${host}:${port}`)
}

test('without an explicit port dev takes the first free one from 4173 and derives HMR from it', async () => {
	assert.deepEqual(await resolveDevPorts({ host: '127.0.0.1', free: busy() }), { port: 4173, hmrPort: hmrPortFor(4173) })
	// Another meeko dev holds 4173 and its HMR port.
	assert.deepEqual(await resolveDevPorts({ host: '127.0.0.1', free: busy('127.0.0.1:4173', `127.0.0.1:${hmrPortFor(4173)}`) }), { port: 4174, hmrPort: hmrPortFor(4174), busy: 4173 })
	// A free HTTP port whose HMR port is taken is skipped as well.
	assert.deepEqual(await resolveDevPorts({ host: '127.0.0.1', free: busy(`127.0.0.1:${hmrPortFor(4173)}`) }), { port: 4174, hmrPort: hmrPortFor(4174), busy: 4173 })
	// MEEKO_HMR_PORT is used as is.
	assert.deepEqual(await resolveDevPorts({ host: '127.0.0.1', hmrPort: 9999, free: busy('127.0.0.1:4173', '127.0.0.1:9999') }), { port: 4174, hmrPort: 9999, busy: 4173 })
})

test('dev gives up with a clear message when the whole range is in use', async () => {
	await assert.rejects(resolveDevPorts({ host: '127.0.0.1', attempts: 3, free: async () => false }), (error: unknown) => {
		assert.ok(error instanceof Error)
		assert.equal((error as NodeJS.ErrnoException).code, 'EADDRINUSE')
		assert.match(error.message, /Los puertos 4173–4175 de 127\.0\.0\.1 ya están en uso; usa MEEKO_PORT=/)
		return true
	})
})

test('an explicit port is kept even when in use; only its HMR port moves', async () => {
	assert.deepEqual(await resolveDevPorts({ host: '127.0.0.1', port: 5000, free: busy('127.0.0.1:5000') }), { port: 5000, hmrPort: hmrPortFor(5000) })
	// The other server on 5000 holds the derived HMR port: dev reports the HTTP port, not Vite's WebSocket.
	assert.deepEqual(await resolveDevPorts({ host: '127.0.0.1', port: 5000, free: busy('127.0.0.1:5000', `127.0.0.1:${hmrPortFor(5000)}`) }), { port: 5000, hmrPort: hmrPortFor(5000) + 1 })
	assert.deepEqual(await resolveDevPorts({ host: '127.0.0.1', port: 5000, hmrPort: 6000, free: async () => false }), { port: 5000, hmrPort: 6000 })
})

test('the derived HMR port is never a privileged one', () => {
	for (let port = 0; port <= 65535; port++) {
		const derived = hmrPortFor(port)
		assert.ok(derived >= 1024 && derived <= 65535 && derived !== port, `${port} derives ${derived}`)
	}
})

test('the port probe sees a listening server', async () => {
	const server = createServer()
	server.listen(0, '127.0.0.1')
	await once(server, 'listening')
	const address = server.address()
	assert.ok(address && typeof address !== 'string')
	try {
		assert.equal(await isPortFree(address.port, '127.0.0.1'), false)
	} finally {
		server.close()
		await once(server, 'close')
	}
	assert.equal(await isPortFree(address.port, '127.0.0.1'), true)
})

test('a port in use names the port and how to fix it', () => {
	const cause = Object.assign(new Error('listen EADDRINUSE'), { code: 'EADDRINUSE' })
	const error = devPortInUse(4173, '127.0.0.1', cause)
	assert.equal((error as NodeJS.ErrnoException).code, 'EADDRINUSE')
	assert.equal(error.cause, cause)
	assert.equal(error.message, 'El puerto 4173 de 127.0.0.1 ya está en uso; usa MEEKO_PORT=<otro puerto> o cierra el otro meeko dev')
})

for (const { from, env, config } of [
	{ from: 'MEEKO_PORT', env: { MEEKO_PORT: '0' }, config: '{}' },
	{ from: 'server.port', env: {}, config: "{ server: { adapter: 'bun', port: 0 } }" },
]) {
	test(`meeko dev with port 0 in ${from} prints the port it listens on, and its Socket accepts that origin`, { timeout: 60_000 }, async (context) => {
		let child: ChildProcess | undefined
		const root = await tempProject(context, 'dev-port-zero', () => stopChild(child))
		await writeFrameworkApp(root)
		await linkRepositoryPackages(root, ['@meekojs/meeko', 'vite'])
		await writeFile(join(root, 'meeko.config.ts'), `import { defineMeekoConfig } from '@meekojs/meeko/framework'\nexport default defineMeekoConfig(${config})\n`)
		await mkdir(join(root, 'server', 'socket'), { recursive: true })
		await writeFile(join(root, 'server', 'socket', 'chat.ts'), "import { defineSocketChannel } from '@meekojs/meeko/server'\nexport default defineSocketChannel({ clientToServer: {}, serverToClient: {}, handlers: {} })\n")
		const { PORT: _port, MEEKO_PORT: _meekoPort, MEEKO_HMR_PORT: _hmrPort, MEEKO_PUBLIC_ORIGIN: _origin, ...inherited } = process.env
		const running = spawn(process.execPath, [join(repositoryRoot, 'dist', 'cli.js'), 'dev', root], { cwd: root, env: { ...inherited, ...env, MEEKO_LINK_WATCH: '0' }, stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true })
		child = running
		let logs = ''
		const origin = await new Promise<string>((done, fail) => {
			const read = (chunk: Buffer): void => {
				logs += chunk.toString()
				const printed = /^(http:\/\/localhost:\d+)$/m.exec(logs)?.[1]
				if (printed) done(printed)
			}
			running.stdout.on('data', read)
			running.stderr.on('data', read)
			running.once('exit', () => fail(new Error(`meeko dev did not listen: ${logs}`)))
		})
		const { port } = new URL(origin)
		assert.ok(Number(port) > 0 && port !== '4173', logs)
		assert.equal((await fetch(`http://127.0.0.1:${port}/`)).status, 200, logs)
		const peer = new WebSocket(`ws://127.0.0.1:${port}/_meeko/socket/chat`, { headers: { origin } })
		await once(peer, 'open')
		peer.close()
		await once(peer, 'close')
	})
}

test('a second meeko dev of the same project warns while the first runs, and not after it stopped', async (context) => {
	const { claimDevelopmentProject, developmentLockFile } = await import('../src/framework/dev-lock.ts')
	const { tempProject } = await import('./helpers/temp-project.ts')
	const { mkdir: makeDirectory, readFile: read, writeFile: write } = await import('node:fs/promises')
	const { dirname: parent, join: joinPath } = await import('node:path')
	const { spawnSync } = await import('node:child_process')
	const { pathToFileURL } = await import('node:url')
	const root = await tempProject(context, 'dev-lock')
	const lock = joinPath(root, developmentLockFile)
	const warnings: string[] = []
	claimDevelopmentProject(root, (message) => warnings.push(message))
	assert.equal(warnings.length, 0, 'the first dev of the project')
	assert.equal(JSON.parse(await read(lock, 'utf8')).pid, process.pid)
	claimDevelopmentProject(root, (message) => warnings.push(message))
	assert.equal(warnings.length, 0, 'this same process again')
	// Another process that is running: the parent of this test.
	await makeDirectory(parent(lock), { recursive: true })
	await write(lock, JSON.stringify({ pid: process.ppid, startedAt: new Date().toISOString() }))
	claimDevelopmentProject(root, (message) => warnings.push(message))
	assert.equal(warnings.length, 1)
	assert.ok(warnings[0]!.startsWith(`[meeko] Otro meeko dev (PID ${process.ppid}) ya sirve este proyecto`), warnings[0])
	assert.equal(JSON.parse(await read(lock, 'utf8')).pid, process.ppid, 'the first dev keeps the record')
	// A second dev that leaves does not erase the first one's record.
	const second = spawnSync(process.execPath, ['--import', 'tsx', '-e', `import(${JSON.stringify(pathToFileURL(joinPath(process.cwd(), 'src/framework/dev-lock.ts')).href)}).then(({ claimDevelopmentProject }) => claimDevelopmentProject(${JSON.stringify(root)}, () => {}))`], { encoding: 'utf8' })
	assert.equal(second.status, 0, second.stderr)
	assert.equal(JSON.parse(await read(lock, 'utf8')).pid, process.ppid, 'the second dev leaving does not erase it')
	// A process that already exited, such as a dev killed without its cleanup.
	const exited = spawnSync(process.execPath, ['-e', 'console.log(process.pid)'], { encoding: 'utf8' })
	await write(lock, JSON.stringify({ pid: Number(exited.stdout.trim()), startedAt: new Date().toISOString() }))
	claimDevelopmentProject(root, (message) => warnings.push(message))
	assert.equal(warnings.length, 1, 'a stale record does not warn')
	// A running process that started after the record was written: its PID was reused.
	const reused = spawn(process.execPath, ['-e', 'setTimeout(() => {}, 60000)'], { stdio: 'ignore' })
	try {
		await once(reused, 'spawn')
		await write(lock, JSON.stringify({ pid: reused.pid, startedAt: new Date(Date.now() - 3_600_000).toISOString() }))
		claimDevelopmentProject(root, (message) => warnings.push(message))
		assert.equal(warnings.length, 1, 'a record older than the process that holds its PID does not warn')
		assert.equal(JSON.parse(await read(lock, 'utf8')).pid, process.pid, 'the old record is replaced')
		// The same process with a record written after it started still warns.
		await write(lock, JSON.stringify({ pid: reused.pid, startedAt: new Date(Date.now() + 60_000).toISOString() }))
		claimDevelopmentProject(root, (message) => warnings.push(message))
		assert.equal(warnings.length, 2, 'a record written after the process started warns')
	} finally {
		reused.kill()
	}
})

test('an exclusive meeko dev is refused while another one serves the project, and a normal one still starts', async (context) => {
	const { claimDevelopmentProject, developmentLockFile } = await import('../src/framework/dev-lock.ts')
	const { tempProject } = await import('./helpers/temp-project.ts')
	const { mkdir: makeDirectory, readFile: read, writeFile: write } = await import('node:fs/promises')
	const { dirname: parent, join: joinPath } = await import('node:path')
	const root = await tempProject(context, 'dev-lock-exclusive')
	const lock = joinPath(root, developmentLockFile)
	await makeDirectory(parent(lock), { recursive: true })
	await write(lock, JSON.stringify({ pid: process.ppid, startedAt: new Date().toISOString() }))
	const warnings: string[] = []
	assert.equal(
		claimDevelopmentProject(root, (message) => warnings.push(message), { exclusive: true }),
		false,
	)
	assert.equal(warnings.length, 1)
	assert.equal(JSON.parse(await read(lock, 'utf8')).pid, process.ppid, 'the refused dev leaves the record alone')
	assert.equal(
		claimDevelopmentProject(root, (message) => warnings.push(message)),
		true,
		'without exclusive it only warns',
	)
	await write(lock, JSON.stringify({ pid: 2 ** 22 + 12345, startedAt: new Date().toISOString() }))
	assert.equal(
		claimDevelopmentProject(root, () => {}, { exclusive: true }),
		true,
		'a stale record does not refuse',
	)
})

test('a meeko dev without editor bridge notes it in its own record, and only in its own', async (context) => {
	const { claimDevelopmentProject, developmentLockFile, recordEditorBridgeOff } = await import('../src/framework/dev-lock.ts')
	const { tempProject } = await import('./helpers/temp-project.ts')
	const { readFile: read, writeFile: write } = await import('node:fs/promises')
	const { join: joinPath } = await import('node:path')
	const root = await tempProject(context, 'dev-lock-bridge')
	const lock = joinPath(root, developmentLockFile)
	claimDevelopmentProject(root, () => {})
	const claimed = JSON.parse(await read(lock, 'utf8')) as Record<string, unknown>
	recordEditorBridgeOff(root, 'MEEKO_EDITOR_BRIDGE=0')
	assert.deepEqual(JSON.parse(await read(lock, 'utf8')), { ...claimed, editorBridge: false, editorBridgeReason: 'MEEKO_EDITOR_BRIDGE=0' })
	// Another dev's record, such as the first one of the project, stays as it is.
	const other = { pid: process.ppid, startedAt: new Date().toISOString() }
	await write(lock, JSON.stringify(other))
	recordEditorBridgeOff(root, 'MEEKO_EDITOR_BRIDGE=0')
	assert.deepEqual(JSON.parse(await read(lock, 'utf8')), other)
})

test('MEEKO_HMR_ORIGIN names the protocol, host and port the browser uses', () => {
	for (const [value, expected] of [
		[undefined, undefined],
		['', undefined],
		['wss://dev.example.test:4174', { protocol: 'wss', host: 'dev.example.test', clientPort: 4174 }],
		['wss://dev.example.test', { protocol: 'wss', host: 'dev.example.test', clientPort: 443 }],
		['ws://[::1]/', { protocol: 'ws', host: '[::1]', clientPort: 80 }],
	] as const) {
		assert.deepEqual(parseHmrOrigin(value), expected, String(value))
	}
})

test('an invalid MEEKO_HMR_ORIGIN fails without repeating the value, which may hold a password', () => {
	for (const value of ['https://dev.example.test', 'dev.example.test:4174', 'wss://', 'wss://user:secret@dev.example.test', 'wss://dev.example.test/hmr', 'wss://dev.example.test?token=secret', 'wss://dev.example.test#secret', 'ws://dev.example.test:0']) {
		assert.throws(
			() => parseHmrOrigin(value),
			(error: unknown) => error instanceof TypeError && /^MEEKO_HMR_ORIGIN debe ser un origen ws: o wss:/.test(error.message) && !error.message.includes('secret'),
			value,
		)
	}
})
