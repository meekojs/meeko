import assert from 'node:assert/strict'
import { type ChildProcess, spawn } from 'node:child_process'
import { once } from 'node:events'
import { writeFile } from 'node:fs/promises'
import { type AddressInfo, connect, createServer, type Socket } from 'node:net'
import { networkInterfaces } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { WebSocket } from 'ws'

import { isPortFree } from '../src/framework/dev-port.ts'
import { initFrameworkProject } from '../src/framework/init.ts'
import { linkRepositoryPackages, overwriteFile, repositoryRoot, stopChild, tempProject } from './helpers/temp-project.ts'

// A real `meeko dev` on another machine behind a proxy that terminates TLS: the browser only
// reaches the proxy, which forwards to the loopback ports of dev.

const publicHost = 'box.tailnet.ts.net'

type Context = { after(fn: () => Promise<void>): void }

async function freePort(): Promise<number> {
	const server = createServer()
	server.listen(0, '127.0.0.1')
	await once(server, 'listening')
	const { port } = server.address() as AddressInfo
	server.close()
	await once(server, 'close')
	return port
}

/** A TCP proxy to `127.0.0.1:target`, which keeps the headers of the browser, `Host` included. */
async function proxyTo(context: Context, target: number): Promise<number> {
	const sockets = new Set<Socket>()
	const server = createServer((client) => {
		const upstream = connect(target, '127.0.0.1')
		for (const socket of [client, upstream]) {
			sockets.add(socket)
			socket.on('error', () => {
				client.destroy()
				upstream.destroy()
			})
		}
		client.pipe(upstream).pipe(client)
	})
	server.listen(0, '127.0.0.1')
	await once(server, 'listening')
	context.after(async () => {
		for (const socket of sockets) socket.destroy()
		server.close()
	})
	return (server.address() as AddressInfo).port
}

async function until(condition: () => boolean, message: () => string): Promise<void> {
	const start = Date.now()
	while (!condition()) {
		if (Date.now() - start > 30_000) throw new Error(message())
		await new Promise((done) => setTimeout(done, 25))
	}
}

/** Starts `meeko dev` on a new project; the test removes both. */
async function startDev(context: Context, env: (hmrPort: number) => Promise<Record<string, string>>): Promise<{ root: string; port: number; hmrPort: number; running: ChildProcess; output(): string }> {
	let child: ChildProcess | undefined
	const root = await tempProject(context, 'dev-hmr-origin', () => stopChild(child))
	await initFrameworkProject(root)
	await writeFile(join(root, '.env'), 'MEEKO_TEST_RESTART=1\n')
	await linkRepositoryPackages(root, ['@meekojs/meeko', 'vite'])
	const port = await freePort()
	const hmrPort = await freePort()
	const running = spawn(process.execPath, [join(repositoryRoot, 'dist', 'cli.js'), 'dev', root], {
		cwd: root,
		env: { ...process.env, PORT: String(port), MEEKO_HMR_PORT: String(hmrPort), MEEKO_LINK_WATCH: '0', MEEKO_EDITOR_BRIDGE: '0', ...(await env(hmrPort)) },
		stdio: ['ignore', 'pipe', 'pipe'],
		windowsHide: true,
	})
	child = running
	let output = ''
	running.stdout.on('data', (chunk: Buffer) => {
		output += chunk.toString()
	})
	running.stderr.on('data', (chunk: Buffer) => {
		output += chunk.toString()
	})
	await until(
		() => output.includes(`http://localhost:${port}\n`) || running.exitCode !== null,
		() => `meeko dev did not listen: ${output}`,
	)
	assert.equal(running.exitCode, null, output)
	return { root, port, hmrPort, running, output: () => output }
}

/** Where the script of Vite's client, as the browser loads it, opens its WebSocket. */
async function browserClient(port: number): Promise<{ protocol: string; host: string; port: number; token: string }> {
	const source = await (await fetch(`http://127.0.0.1:${port}/@vite/client`)).text()
	const read = (pattern: RegExp): unknown => {
		const value = pattern.exec(source)?.[1]
		assert.ok(value, `${String(pattern)} is not in /@vite/client`)
		return JSON.parse(value)
	}
	return {
		protocol: read(/const socketProtocol = ("[^"]*"|null)/) as string,
		host: read(/const socketHost = `\$\{("[^"]*"|null)/) as string,
		port: read(/const hmrPort = (\d+|null)/) as number,
		token: read(/const wsToken = ("[^"]*")/) as string,
	}
}

/** The first message of an HMR WebSocket, or `refused` when the handshake fails. */
function handshake(port: number, query: string, host: string): Promise<string> {
	return new Promise((done) => {
		const socket = new WebSocket(`ws://127.0.0.1:${port}/${query}`, 'vite-hmr', { headers: { host, origin: `https://${publicHost}` }, handshakeTimeout: 5_000 })
		socket.once('message', (data) => {
			done(String(data))
			socket.close()
		})
		socket.once('error', () => done('refused'))
	})
}

const connected = JSON.stringify({ type: 'connected' })

test('with MEEKO_HMR_ORIGIN the browser reaches HMR through a proxy, also after a Vite restart', { timeout: 120_000 }, async (context) => {
	let proxyPort = 0
	const dev = await startDev(context, async (hmrPort) => {
		proxyPort = await proxyTo(context, hmrPort)
		return { MEEKO_HMR_ORIGIN: `wss://${publicHost}:${proxyPort}` }
	})
	const throughProxy = async (): Promise<void> => {
		const client = await browserClient(dev.port)
		assert.deepEqual({ protocol: client.protocol, host: client.host, port: client.port }, { protocol: 'wss', host: publicHost, port: proxyPort })
		assert.equal(await handshake(proxyPort, `?token=${client.token}`, `${publicHost}:${proxyPort}`), connected, dev.output())
		// Vite's checks of the token and of the host stay.
		assert.equal(await handshake(proxyPort, '?token=wrong', `${publicHost}:${proxyPort}`), 'refused')
		assert.equal(await handshake(proxyPort, `?token=${client.token}`, 'evil.example'), 'refused')
	}
	await throughProxy()
	// Only loopback listens: the port stays free on the addresses of the network.
	for (const { family, internal, address } of Object.values(networkInterfaces()).flatMap((entries) => entries ?? [])) {
		if (family === 'IPv4' && !internal) assert.equal(await isPortFree(dev.hmrPort, address), true, address)
	}
	await overwriteFile(join(dev.root, '.env'), 'MEEKO_TEST_RESTART=2\n')
	await until(
		() => dev.output().includes('server restarted'),
		() => `Vite did not restart: ${dev.output()}`,
	)
	await throughProxy()
	// Vite leaves open a WebSocket that is not its own, which any page of the browser can ask for.
	const foreign = connect(dev.hmrPort, '127.0.0.1')
	foreign.on('error', () => {})
	context.after(async () => void foreign.destroy())
	await once(foreign, 'connect')
	foreign.write(`GET / HTTP/1.1\r\nHost: 127.0.0.1:${dev.hmrPort}\r\nConnection: Upgrade\r\nUpgrade: websocket\r\nSec-WebSocket-Version: 13\r\nSec-WebSocket-Key: dGhlIHNhbXBsZSBub25jZQ==\r\n\r\n`)
	// A round trip on the same port: the server has read the upgrade by then.
	await (await fetch(`http://127.0.0.1:${dev.hmrPort}/`)).text()
	dev.running.kill('SIGINT')
	await until(
		() => dev.running.exitCode !== null || dev.running.signalCode !== null,
		() => `meeko dev did not stop: ${dev.output()}`,
	)
})

test('without MEEKO_HMR_ORIGIN the browser connects to the loopback HMR port', { timeout: 120_000 }, async (context) => {
	const dev = await startDev(context, async () => ({ MEEKO_HMR_ORIGIN: '' }))
	const client = await browserClient(dev.port)
	assert.deepEqual({ protocol: client.protocol, host: client.host, port: client.port }, { protocol: 'ws', host: '127.0.0.1', port: dev.hmrPort })
	assert.equal(await handshake(dev.hmrPort, `?token=${client.token}`, `127.0.0.1:${dev.hmrPort}`), connected, dev.output())
})
