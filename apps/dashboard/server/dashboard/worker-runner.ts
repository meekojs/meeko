// A worker process that answers one request at a time over IPC (scripts/worker.mjs): the render and
// the documentation tools compile the package with TypeScript and grow by hundreds of megabytes, so
// the dashboard's server never loads them. The worker is retired when its memory grows past a limit
// or after a number of requests, and stopped after a while without them.
import type { ChildProcess } from 'node:child_process'

import { ApiError } from '@meekojs/meeko/server'
import { fork } from 'node:child_process'

/** Options of {@link WorkerRunner}. */
export interface WorkerRunnerOptions {
	/** The worker script: `node <script>` with an IPC channel. */
	readonly script: string
	readonly cwd: string
	readonly env: Readonly<Record<string, string | undefined>>
	/** A request that takes longer kills the worker; 60 s by default. */
	readonly timeoutMs?: number
	/** The worker stops after this long without requests; 5 min by default. */
	readonly idleMs?: number
	/** Requests before the worker is replaced; 40 by default. */
	readonly maxRequests?: number
	/** Resident memory, in bytes, after which the worker is replaced; 1.5 GB by default. */
	readonly maxRssBytes?: number
	/** Starts the worker instead of `fork`, for tests. */
	readonly forkWorker?: (env: Record<string, string>) => ChildProcess
}

/** What makes a kind of worker its own: the prefix of its error codes and what happens to a request that has to wait. */
export interface WorkerPolicy {
	/** Prefix of the codes `_CLOSED`, `_TIMEOUT`, `_FAILED`, `_SUPERSEDED` and `_BUSY`. */
	readonly code: string
	/** `latest`: a newer request replaces the one that waits. A number: that many wait in order, and one more is refused. */
	readonly waiting: 'latest' | number
}

interface Pending<Request, Result> {
	readonly id: number
	readonly request: Request
	readonly resolve: (result: Result) => void
	readonly reject: (error: unknown) => void
}

interface Worker {
	readonly child: ChildProcess
	requests: number
	retire: boolean
	stderr: string[]
}

type Reply<Result> = { readonly id: number; readonly ok: true; readonly result: Result; readonly rss: number } | { readonly id: number; readonly ok: false; readonly error: string; readonly rss: number }

/** Sends requests to one worker process at a time. */
export class WorkerRunner<Request extends object, Result> {
	readonly #options: WorkerRunnerOptions
	readonly #policy: WorkerPolicy
	#worker: Worker | null = null
	#running: (Pending<Request, Result> & { readonly worker: Worker; readonly timer: ReturnType<typeof setTimeout> }) | null = null
	#waiting: Pending<Request, Result>[] = []
	#idle: ReturnType<typeof setTimeout> | undefined
	#nextId = 1
	#closed = false
	/** Workers started since the dashboard started, for tests and the logs. */
	started = 0

	constructor(options: WorkerRunnerOptions, policy: WorkerPolicy) {
		this.#options = options
		this.#policy = policy
	}

	/** The process id of the worker, or `null` when none runs. */
	get pid(): number | null {
		return this.#worker?.child.pid ?? null
	}

	/** Answers a request, after the ones that wait before it. */
	send(request: Request): Promise<Result> {
		if (this.#closed) return Promise.reject(this.#error('CLOSED', 503, 'The dashboard is shutting down'))
		return new Promise<Result>((resolve, reject) => {
			const { waiting } = this.#policy
			if (waiting === 'latest') {
				for (const replaced of this.#waiting) replaced.reject(this.#error('SUPERSEDED', 409, 'A newer request replaced this one'))
				this.#waiting = []
			} else if (this.#waiting.length >= waiting) {
				reject(this.#error('BUSY', 429, 'Too many requests wait for the worker'))
				return
			}
			this.#waiting.push({ id: this.#nextId++, request, resolve, reject })
			this.#next()
		})
	}

	/** Stops the worker; requests in flight fail. */
	async close(): Promise<void> {
		this.#closed = true
		clearTimeout(this.#idle)
		for (const pending of this.#waiting) pending.reject(this.#error('CLOSED', 503, 'The dashboard is shutting down'))
		this.#waiting = []
		const worker = this.#worker
		if (worker) await this.#stop(worker)
	}

	#error(reason: string, status: number, message: string): ApiError {
		return new ApiError(`${this.#policy.code}_${reason}`, status, { message })
	}

	#next(): void {
		if (this.#running || this.#closed) return
		const pending = this.#waiting.shift()
		if (!pending) return
		clearTimeout(this.#idle)
		const worker = this.#worker ?? this.#start()
		const timer = setTimeout(() => {
			if (this.#running?.id !== pending.id) return
			this.#running = null
			pending.reject(this.#error('TIMEOUT', 504, 'The worker took too long'))
			void this.#stop(worker).then(() => this.#next())
		}, this.#options.timeoutMs ?? 60_000)
		timer.unref()
		this.#running = { ...pending, worker, timer }
		worker.child.send({ id: pending.id, ...pending.request })
	}

	#start(): Worker {
		const env: Record<string, string> = {}
		for (const [key, value] of Object.entries(this.#options.env)) if (value !== undefined) env[key] = value
		env.NODE_OPTIONS = '--max-old-space-size=8192'
		const child = this.#options.forkWorker?.(env) ?? fork(this.#options.script, [], { cwd: this.#options.cwd, env, execArgv: ['--expose-gc'], stdio: ['ignore', 'pipe', 'pipe', 'ipc'], serialization: 'json', windowsHide: true })
		const worker: Worker = { child, requests: 0, retire: false, stderr: [] }
		this.#worker = worker
		this.started++
		child.stderr?.on('data', (chunk: Buffer | string) => {
			worker.stderr.push(...String(chunk).split(/\r?\n/).filter(Boolean))
			if (worker.stderr.length > 40) worker.stderr.splice(0, worker.stderr.length - 40)
		})
		child.stdout?.resume()
		child.on('message', (message: Reply<Result> | { ready: true }) => {
			if (!('id' in message)) return
			this.#reply(worker, message)
		})
		child.once('exit', (code) => {
			if (this.#worker === worker) this.#worker = null
			// Only the request this worker was answering: a retired worker exits while the next one works.
			const running = this.#running
			if (running?.worker === worker) {
				clearTimeout(running.timer)
				this.#running = null
				const detail = worker.stderr.slice(-5).join('\n')
				running.reject(this.#error('FAILED', 500, `The worker exited with code ${code}${detail ? `: ${detail}` : ''}`))
				this.#next()
			}
		})
		return worker
	}

	#reply(worker: Worker, reply: Reply<Result>): void {
		const running = this.#running
		if (!running || running.worker !== worker || running.id !== reply.id) return
		clearTimeout(running.timer)
		this.#running = null
		worker.requests++
		if (reply.rss > (this.#options.maxRssBytes ?? 1_500_000_000) || worker.requests >= (this.#options.maxRequests ?? 40)) worker.retire = true
		if (reply.ok) running.resolve(reply.result)
		// The worker refused the input, such as a file that is not a source of its kind.
		else running.reject(new ApiError(`${this.#policy.code}_FAILED`, 422, { message: reply.error, issues: [{ path: '', message: reply.error }] }))
		if (worker.retire) void this.#stop(worker)
		if (this.#waiting.length) this.#next()
		else this.#scheduleIdle()
	}

	#scheduleIdle(): void {
		clearTimeout(this.#idle)
		const worker = this.#worker
		if (!worker) return
		this.#idle = setTimeout(() => void this.#stop(worker), this.#options.idleMs ?? 300_000)
		this.#idle.unref()
	}

	#stop(worker: Worker): Promise<void> {
		if (this.#worker === worker) this.#worker = null
		const { child } = worker
		if (child.exitCode !== null || child.signalCode !== null) return Promise.resolve()
		return new Promise((resolve) => {
			child.once('exit', () => resolve())
			child.kill()
		})
	}
}
