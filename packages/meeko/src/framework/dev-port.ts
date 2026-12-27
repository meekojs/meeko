import type { Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import type { Duplex } from 'node:stream'

import { createServer as createHttpServer } from 'node:http'
import { createServer } from 'node:net'

/** Port `meeko dev` tries first when neither `PORT` nor `server.port` names one. */
export const defaultDevPort = 4173
/** Ports `meeko dev` tries, from the default one up, before giving up. */
export const devPortAttempts = 20
/** Host of Vite's HMR WebSocket server in `meeko dev`. */
export const devHmrHost = '127.0.0.1'
/** First port that a process without privileges can listen on. */
const firstUserPort = 1024
const lastPort = 65535
/** Distance from the HTTP port to its HMR port. */
const hmrPortOffset = 32768

/**
 * Port of Vite's HMR WebSocket for an app on `port`: derived from it, so that concurrent
 * projects do not share Vite's default 24678. Past the last port it goes on from the first one
 * that needs no privileges.
 */
export function hmrPortFor(port: number): number {
	const derived = port + hmrPortOffset
	return derived <= lastPort ? derived : derived - lastPort - 1 + firstUserPort
}

/** Whether a TCP server could listen on `port` of `host` now. Other errors (an unknown host) reject. */
export function isPortFree(port: number, host: string): Promise<boolean> {
	return new Promise((done, fail) => {
		const probe = createServer()
		probe.unref()
		probe.once('error', (error: NodeJS.ErrnoException) => {
			if (error.code === 'EADDRINUSE' || error.code === 'EACCES') done(false)
			else fail(error)
		})
		probe.listen({ port, host, exclusive: true }, () => probe.close(() => done(true)))
	})
}

/** A port that {@link holdFreePort} keeps from other processes. */
export interface HeldPort {
	readonly port: number
	/** Lets the port go, right before the server listens on it; idempotent. */
	release(): Promise<void>
}

/**
 * Takes a port of `host` that the system chooses, and keeps it while `meeko dev` starts: its number
 * is needed (portless, the Socket origin) well before the HTTP server listens.
 */
export async function holdFreePort(host: string): Promise<HeldPort> {
	const holder = createServer()
	holder.unref()
	await new Promise<void>((done, fail) => {
		holder.once('error', fail)
		holder.listen({ port: 0, host, exclusive: true }, done)
	})
	let released: Promise<void> | undefined
	return {
		port: (holder.address() as AddressInfo).port,
		release: () => (released ??= new Promise((done) => holder.close(() => done()))),
	}
}

/** Address of Vite's HMR WebSocket as the browser reaches it, in the names of Vite's `server.hmr`. */
export interface HmrOrigin {
	readonly protocol: 'ws' | 'wss'
	readonly host: string
	readonly clientPort: number
}

/**
 * Reads `MEEKO_HMR_ORIGIN`; `undefined` without it. The error does not repeat the value, which may
 * hold a password.
 */
export function parseHmrOrigin(value: string | undefined): HmrOrigin | undefined {
	if (!value) return undefined
	const url = URL.canParse(value) ? new URL(value) : undefined
	const protocol = url?.protocol === 'ws:' ? 'ws' : url?.protocol === 'wss:' ? 'wss' : undefined
	if (!url || !protocol || url.username || url.password || url.pathname !== '/' || url.search || url.hash || url.port === '0') {
		throw new TypeError('MEEKO_HMR_ORIGIN debe ser un origen ws: o wss: sin usuario, ruta, query ni fragmento, como "wss://dev.example.test:4174"')
	}
	return { protocol, host: url.hostname, clientPort: Number(url.port) || (protocol === 'wss' ? 443 : 80) }
}

/**
 * The server of Vite's HMR WebSocket for an {@link HmrOrigin}, on loopback only. Vite listens on
 * `server.hmr.host`, which is also the host the browser asks for, unless it gets a server.
 */
export function listenHmrServer(port: number, onError: (error: Error) => void): { readonly server: Server; close(): Promise<void> } {
	const upgraded = new Set<Duplex>()
	const server = createHttpServer((_request, response) => {
		response.writeHead(426, { 'content-type': 'text/plain; charset=utf-8' })
		response.end('Upgrade Required')
	})
	server.on('error', onError)
	// `close` waits for these, and Vite leaves open the ones whose protocol is not its own.
	server.on('upgrade', (_request, socket) => {
		upgraded.add(socket)
		socket.once('close', () => upgraded.delete(socket))
	})
	server.listen(port, devHmrHost)
	return {
		server,
		close: () =>
			new Promise((done) => {
				server.close(() => done())
				server.closeAllConnections()
				for (const socket of upgraded) socket.destroy()
			}),
	}
}

/** Ports `meeko dev` listens on; see {@link resolveDevPorts}. */
export interface DevPorts {
	/** Port of the HTTP server. */
	readonly port: number
	/** Port of Vite's HMR WebSocket. */
	readonly hmrPort: number
	/** The port `meeko dev` wanted when it had to take a later one, because that one was in use. */
	readonly busy?: number
}

export interface DevPortRequest {
	/** Host of the HTTP server. */
	readonly host: string
	/** Port named by `PORT` or `server.port`, never 0 (see {@link holdFreePort}): used as is, even when in use, so listening fails clearly. */
	readonly port?: number
	/** Port named by `MEEKO_HMR_PORT`: used as is. */
	readonly hmrPort?: number
	/** First port tried without an explicit one. */
	readonly first?: number
	/** Ports tried without an explicit one. */
	readonly attempts?: number
	/** Probe; tests replace it. */
	readonly free?: (port: number, host: string) => Promise<boolean>
}

/**
 * Chooses the ports of `meeko dev`. Without an explicit port it takes the first port from
 * {@link defaultDevPort} up whose HTTP port and derived HMR port are free, as Vite does; a
 * second `meeko dev` then starts beside the first instead of failing. An explicit port is kept,
 * and its derived HMR port too unless something else holds it, when the next free one is taken.
 * Fails with a Spanish message when no port in the range is free.
 */
export async function resolveDevPorts(request: DevPortRequest): Promise<DevPorts> {
	const free = request.free ?? isPortFree
	const hmrFor = async (port: number): Promise<number | undefined> => {
		if (request.hmrPort !== undefined) return request.hmrPort
		const derived = hmrPortFor(port)
		return (await free(derived, devHmrHost)) ? derived : undefined
	}
	if (request.port !== undefined) {
		let hmrPort = await hmrFor(request.port)
		// The HMR port is an internal detail: another process holding it (often the other `meeko dev`
		// on this port, which listening then reports) does not stop the app.
		const derived = hmrPortFor(request.port)
		const last = Math.min(lastPort, derived + (request.attempts ?? devPortAttempts))
		for (let candidate = derived + 1; hmrPort === undefined && candidate <= last; candidate++) {
			if (await free(candidate, devHmrHost)) hmrPort = candidate
		}
		return { port: request.port, hmrPort: hmrPort ?? hmrPortFor(request.port) }
	}
	const first = request.first ?? defaultDevPort
	const attempts = request.attempts ?? devPortAttempts
	for (let port = first; port < first + attempts && port <= lastPort; port++) {
		if (!(await free(port, request.host))) continue
		const hmrPort = await hmrFor(port)
		if (hmrPort === undefined) continue
		return port === first ? { port, hmrPort } : { port, hmrPort, busy: first }
	}
	throw Object.assign(new Error(`Los puertos ${first}–${first + attempts - 1} de ${request.host} ya están en uso; usa MEEKO_PORT=<puerto> o cierra otro meeko dev`), { code: 'EADDRINUSE' })
}

/** The error of a `meeko dev` whose HTTP port is taken, with the original error as its cause. */
export function devPortInUse(port: number, host: string, cause: unknown): Error {
	return Object.assign(new Error(`El puerto ${port} de ${host} ya está en uso; usa MEEKO_PORT=<otro puerto> o cierra el otro meeko dev`, { cause }), { code: 'EADDRINUSE' })
}
