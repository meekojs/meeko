// Keep-alive HTTP/1.1 load generator over raw sockets, without dependencies. `benchmarks/http.ts`
// runs it in its own process, so it never shares a core with the server it measures:
//   node benchmarks/http-load.ts <url> <connections> <seconds> [requests per second]
// It imports nothing but Node, so Node runs it without a TypeScript loader.
import { connect } from 'node:net'
import { performance } from 'node:perf_hooks'
import { fileURLToPath } from 'node:url'

/** What to request and for how long. */
export interface LoadOptions {
	readonly url: string
	/** Keep-alive connections, each with one request in flight at most. */
	readonly connections: number
	readonly seconds: number
	/** Requests per second to send across all connections; without it each connection sends as fast as the server answers. */
	readonly rate?: number
}

/** Result of one run. Latencies are in milliseconds, from writing the request to reading its last byte. */
export interface LoadResult {
	readonly requests: number
	readonly seconds: number
	readonly requestsPerSecond: number
	readonly p50: number
	readonly p95: number
	readonly p99: number
	readonly max: number
	/** Responses outside 2xx, also counted in `requests`. */
	readonly non2xx: number
	readonly statuses: Readonly<Record<string, number>>
	/** Connections that failed or closed with a request in flight. */
	readonly socketErrors: number
	readonly bytes: number
}

const headerEnd = Buffer.from('\r\n\r\n')
const lastChunk = Buffer.from('0\r\n\r\n')
/** Time a response in flight gets to finish once the run is over. */
const drainMs = 5000
/** How often a paced run checks whether a request is due. */
const paceMs = 1

function percentile(sorted: Float64Array, fraction: number): number {
	if (sorted.length === 0) return 0
	return Number(sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * fraction))]!.toFixed(3))
}

/** Sends `GET` requests to `url` over `connections` keep-alive sockets for `seconds`. */
export function runLoad({ url, connections, seconds, rate }: LoadOptions): Promise<LoadResult> {
	const target = new URL(url)
	const request = Buffer.from(`GET ${target.pathname}${target.search} HTTP/1.1\r\nHost: ${target.host}\r\nAccept: */*\r\nConnection: keep-alive\r\n\r\n`)
	const statuses: Record<string, number> = {}
	let latencies = new Float64Array(1 << 16)
	let requests = 0
	let sent = 0
	let non2xx = 0
	let socketErrors = 0
	let bytes = 0
	let open = 0
	const startedAt = performance.now()
	const deadline = startedAt + seconds * 1000
	/** Paced runs only: connections waiting for their next request to be due. */
	const idle: (() => void)[] = []

	return new Promise((resolve) => {
		const pump = () => {
			if (performance.now() >= deadline) {
				for (const close of idle.splice(0)) close()
				return
			}
			const due = Math.floor(((performance.now() - startedAt) / 1000) * (rate ?? 0))
			while (sent < due && idle.length > 0) idle.pop()!()
		}
		const pacer = rate === undefined ? undefined : setInterval(pump, paceMs)
		const finish = () => {
			clearInterval(pacer)
			clearTimeout(drain)
			const elapsed = (performance.now() - startedAt) / 1000
			const sorted = latencies.subarray(0, requests).sort()
			resolve({
				requests,
				seconds: Number(elapsed.toFixed(3)),
				requestsPerSecond: Math.round(requests / elapsed),
				p50: percentile(sorted, 0.5),
				p95: percentile(sorted, 0.95),
				p99: percentile(sorted, 0.99),
				max: percentile(sorted, 1),
				non2xx,
				statuses,
				socketErrors,
				bytes,
			})
		}
		const sockets = Array.from({ length: connections }, () => {
			const socket = connect({ host: target.hostname, port: Number(target.port) || 80, noDelay: true })
			let chunks: Buffer[] = []
			let size = 0
			let sentAt = 0
			let inFlight = false
			let failed = false
			/** Bytes of the response once its headers are in; -1 before that, -2 when chunked. */
			let expected = -1
			let status = 0
			open++
			const write = () => {
				if (performance.now() >= deadline) return void socket.end()
				sent++
				inFlight = true
				sentAt = performance.now()
				socket.write(request)
			}
			// A paced connection waits its turn; `pump` calls back with the request or with the close.
			const next = () => {
				if (rate === undefined) return write()
				idle.push(write)
				pump()
			}
			const complete = () => {
				if (requests === latencies.length) {
					const grown = new Float64Array(latencies.length * 2)
					grown.set(latencies)
					latencies = grown
				}
				latencies[requests++] = performance.now() - sentAt
				if (status < 200 || status > 299) {
					non2xx++
					statuses[status] = (statuses[status] ?? 0) + 1
				}
				bytes += size
				chunks = []
				size = 0
				expected = -1
				inFlight = false
				next()
			}
			const fail = () => {
				if (failed) return
				failed = true
				socketErrors++
			}
			socket.on('connect', next)
			socket.on('data', (chunk: Buffer) => {
				chunks.push(chunk)
				size += chunk.length
				const received = chunks.length === 1 ? chunk : Buffer.concat(chunks)
				if (expected === -1) {
					const end = received.indexOf(headerEnd)
					if (end === -1) return
					const head = received.toString('latin1', 0, end)
					status = Number(head.slice(9, 12))
					const length = /\r\ncontent-length: *(\d+)/i.exec(head)
					if (length) expected = end + headerEnd.length + Number(length[1])
					else expected = /\r\ntransfer-encoding: *chunked/i.test(head) ? -2 : end + headerEnd.length
				}
				if (expected === -2 ? received.subarray(-lastChunk.length).equals(lastChunk) : size >= expected) complete()
			})
			socket.on('error', fail)
			socket.on('close', () => {
				if (inFlight) fail()
				if (--open === 0) finish()
			})
			return socket
		})
		// A server that stops answering must not hang the run.
		const drain = setTimeout(
			() => {
				for (const socket of sockets) socket.destroy()
			},
			seconds * 1000 + drainMs,
		)
	})
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
	const [url, connections, seconds, rate] = process.argv.slice(2)
	if (!url || !connections || !seconds) throw new TypeError('Usage: http-load.ts <url> <connections> <seconds> [requests per second]')
	process.stdout.write(`${JSON.stringify(await runLoad({ url, connections: Number(connections), seconds: Number(seconds), ...(rate ? { rate: Number(rate) } : {}) }))}\n`)
}
