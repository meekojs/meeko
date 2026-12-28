// How the Bun output closes: `Bun.serve` waits for the open responses and for the open WebSockets
// alike, and a WebSocket has no end of its own. The peers of `createBunServer` close first.

/** What this module uses of a `ServerWebSocket` of Bun. */
interface ClosableSocket {
	readonly readyState: number
	close(code?: number, reason?: string): void
}

/** What this module uses of the server that `Bun.serve` returns. */
interface StoppableServer {
	stop(closeActiveConnections?: boolean): void | Promise<void>
}

const goingAway = [1001, 'Server shutting down'] as const

/** The open Socket peers of one `createBunServer`. */
export class BunPeers {
	readonly #sockets = new Set<ClosableSocket>()
	#closing = false

	/** `false`, and the socket is closed, when the server is already closing: its upgrade was under way. */
	add(socket: ClosableSocket): boolean {
		if (this.#closing) {
			socket.close(...goingAway)
			return false
		}
		this.#sockets.add(socket)
		return true
	}

	delete(socket: ClosableSocket): void {
		this.#sockets.delete(socket)
	}

	close(): void {
		this.#closing = true
		for (const socket of [...this.#sockets]) if (socket.readyState <= 1) socket.close(...goingAway)
	}
}

/** The peers of each `websocket` handler of `createBunServer`, whose public type has no place for them. */
const registry = new WeakMap<object, BunPeers>()

export function registerBunPeers(websocket: object, peers: BunPeers): void {
	registry.set(websocket, peers)
}

/**
 * Stops accepting connections, closes the Socket peers with `1001`, waits up to `timeout`
 * milliseconds for the open responses and then cuts the ones that are left.
 */
export async function stopBunServer(server: StoppableServer, websocket: object, timeout: number): Promise<void> {
	const stopped = Promise.resolve(server.stop())
	registry.get(websocket)?.close()
	let deadline: ReturnType<typeof setTimeout> | undefined
	const expired = new Promise<void>((resolve) => (deadline = setTimeout(resolve, timeout)))
	try {
		await Promise.race([stopped, expired])
	} finally {
		clearTimeout(deadline)
		await server.stop(true)
	}
}
