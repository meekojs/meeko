// Preload of the server under test (`node --import`): reports its memory and the CPU time it has used
// to the benchmark over the IPC channel, at an interval and on request, after a full collection if
// the request asks for it. It imports nothing but Node, so Node loads
// it without a TypeScript loader that would change how the server resolves its own modules.
import { getHeapStatistics } from 'node:v8'

/** Messages the benchmark sends for a sample right now, the second one after a forced collection. Each answer carries the message. */
const sampleMessage = 'meeko-benchmark:sample'
const collectMessage = 'meeko-benchmark:collect'
const intervalMs = Number(process.env.MEEKO_BENCH_PROBE_MS ?? 250)
/** Fixed for the life of the process: given by --max-old-space-size or derived by V8 from the memory available. */
const heapSizeLimit = getHeapStatistics().heap_size_limit

if (process.send) {
	const sample = (answer?: string) => {
		const { rss, heapUsed, heapTotal, external } = process.memoryUsage()
		const { user, system } = process.cpuUsage()
		process.send?.({ meekoBenchmarkSample: { rss, heapUsed, heapTotal, external, heapSizeLimit, cpuMicroseconds: user + system, answer } })
	}
	sample()
	setInterval(sample, intervalMs).unref()
	process.on('message', (message) => {
		if (message === collectMessage) {
			// Twice: the first pass runs the finalizers that release what the second one frees.
			globalThis.gc?.()
			globalThis.gc?.()
		} else if (message !== sampleMessage) return
		sample(message)
	})
	// The listener above must not keep a server that is shutting down alive.
	process.channel?.unref()
}
