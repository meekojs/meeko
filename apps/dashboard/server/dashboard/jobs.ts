// Imports, publications and health checks run in a child process (scripts/content-job.mjs): the
// render keeps the overlay of revisions and its caches in module state, and it compiles the package
// with TypeScript, so a long-lived dashboard never loads it. One import or publication runs at a
// time, one health check, and one run of the documentation agent: three slots that never wait for each other.
import type { ChildProcess } from 'node:child_process'

import { ApiError } from '@meekojs/meeko/server'
import { staleRunMinutes } from 'meeko-docs-content/db'
import { spawn } from 'node:child_process'

import type { HealthReport, Job, JobFacts, JobKind, Jobs, StartJob } from '../../shared/schemas/dashboard'

/** The slots of the runner: an import and a publication share `content`; the health check and the agent have their own. */
export type JobSlot = 'agent' | 'content' | 'health'

/** A job to start: what the screen sends, and who publishes for a publication. */
export type JobRequest = Exclude<StartJob, { kind: 'publish' }> | (Extract<StartJob, { kind: 'publish' }> & { readonly publishedBy: string })

/** Prefix of the last line a job prints: its result as JSON. */
export const resultMarker = '@@dashboard-result '

/** What a job reports on its last line. */
export interface JobResult {
	/** One technical line in English, for the logs. */
	readonly summary: string
	/** The result as data, which the screen says in its language. */
	readonly facts?: JobFacts
	readonly health?: HealthReport
	/** The publication lost to another change of the active snapshot. */
	readonly conflict?: boolean
}

/** Options of {@link JobRunner}. */
export interface JobRunnerOptions {
	/** The script that runs a job: `node <script> <kind>`. */
	readonly script: string
	readonly cwd: string
	/** Environment of the child, such as `DATABASE_URL` and `DASHBOARD_DATABASE_SCHEMA`. */
	readonly env: Readonly<Record<string, string | undefined>>
	/** A job that runs longer is killed and fails; 10 minutes by default. */
	readonly timeoutMs?: number
	/** The same for a run of the agent, which converses with the Claude API for tens of minutes; {@link agentTimeoutMs} by default. */
	readonly agentTimeoutMs?: number
	/** Lines of output kept per job; 400 by default. */
	readonly maxLines?: number
	/** Runs a job's command instead of `node`, for tests. */
	readonly spawnJob?: (kind: JobKind, env: Record<string, string>) => ChildProcess
}

interface Running {
	readonly job: MutableJob
	readonly child: ChildProcess
	readonly done: Promise<void>
}

type MutableJob = { -readonly [K in keyof Job]: K extends 'output' ? string[] : Job[K] }

/**
 * How long a run of the agent may take before the runner kills it: two thirds of `staleRunMinutes`
 * (the time after which another run takes a silent one for dead). The agent stops its conversation
 * at half of it, and its last request, the gate and the publication fit in the rest.
 */
export const agentTimeoutMs = ((staleRunMinutes * 2) / 3) * 60_000

/** The slot a kind of job runs in. */
export const slotOf = (kind: JobKind): JobSlot => (kind === 'health' ? 'health' : kind === 'agent' ? 'agent' : 'content')

/** Runs the jobs of the dashboard and keeps the last one of each slot. */
export class JobRunner {
	readonly #options: JobRunnerOptions
	readonly #last: Record<JobSlot, MutableJob | null> = { content: null, health: null, agent: null }
	readonly #running = new Map<JobSlot, Running>()
	#nextId = 1
	#health: HealthReport | null = null
	#closed = false

	constructor(options: JobRunnerOptions) {
		this.#options = options
	}

	/** The last job of each slot, running or finished. */
	status(): Jobs {
		const copy = (job: MutableJob | null) => job && { ...job, output: [...job.output] }
		return { content: copy(this.#last.content), health: copy(this.#last.health), agent: copy(this.#last.agent) }
	}

	/** The report of the last health check that succeeded in this process. */
	healthReport(): HealthReport | null {
		return this.#health
	}

	/**
	 * Starts a job. Throws `409 JOB_RUNNING` while another of its slot runs: an import and a
	 * publication never overlap. A publication is signed by `publishedBy`, the user of the session.
	 * A run of the agent has its own slot: it can run during an import or a publication, and the
	 * content lock of the package serialises the snapshot it publishes at its end.
	 */
	start(input: JobRequest): Job {
		if (this.#closed) throw new ApiError('JOBS_CLOSED', 503, 'The dashboard is shutting down')
		const slot = slotOf(input.kind)
		if (this.#running.has(slot)) throw new ApiError(slot === 'agent' ? 'AGENT_RUNNING' : 'JOB_RUNNING', 409, `A ${slot} job is already running`)
		const env: Record<string, string> = {}
		for (const [key, value] of Object.entries(this.#options.env)) if (value !== undefined) env[key] = value
		env.NODE_OPTIONS = '--max-old-space-size=8192'
		if (input.kind === 'publish') {
			env.DASHBOARD_PUBLISHED_BY = input.publishedBy
			if (input.note) env.DASHBOARD_PUBLISH_NOTE = input.note
			else delete env.DASHBOARD_PUBLISH_NOTE
		}
		if (input.kind === 'agent') {
			if (input.dryRun) env.DASHBOARD_AGENT_DRY_RUN = '1'
			else delete env.DASHBOARD_AGENT_DRY_RUN
		}
		const publication = input.kind === 'publish' ? { publishedBy: input.publishedBy, note: input.note || null } : { publishedBy: null, note: null }
		const job: MutableJob = { id: this.#nextId++, kind: input.kind, status: 'running', startedAt: new Date().toISOString(), finishedAt: null, exitCode: null, output: [], dropped: 0, summary: null, facts: null, conflict: false, ...publication }
		// The IPC channel ties the child to this process: the child ends when it closes, so a crash or
		// a kill of the dashboard never leaves an import or a publication running (scripts/parent-guard.mjs).
		const child = this.#options.spawnJob?.(input.kind, env) ?? spawn(process.execPath, [this.#options.script, input.kind], { cwd: this.#options.cwd, env, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe', 'ipc'] })
		this.#last[slot] = job
		const done = this.#watch(slot, job, child)
		this.#running.set(slot, { job, child, done })
		return { ...job, output: [...job.output] }
	}

	/** Resolves when the running job of `kind`'s slot ends, at once if none runs. */
	async settled(kind: JobKind): Promise<void> {
		await this.#running.get(slotOf(kind))?.done
	}

	/** Kills the running jobs and waits for them, as the server does when it stops. */
	async close(): Promise<void> {
		this.#closed = true
		const running = [...this.#running.values()]
		for (const { child } of running) child.kill()
		await Promise.all(running.map(({ done }) => done))
	}

	#append(job: MutableJob, text: string): void {
		const max = this.#options.maxLines ?? 400
		for (const line of text.split(/\r?\n/)) {
			if (!line) continue
			if (line.startsWith(resultMarker)) {
				try {
					const result = JSON.parse(line.slice(resultMarker.length)) as JobResult
					job.summary = typeof result.summary === 'string' ? result.summary : null
					job.facts = result.facts && typeof result.facts === 'object' && typeof result.facts.kind === 'string' ? result.facts : null
					if (result.health) this.#health = result.health
					if (result.conflict === true) job.conflict = true
				} catch {
					job.output.push(line)
				}
				continue
			}
			job.output.push(line.length > 2000 ? `${line.slice(0, 2000)}…` : line)
		}
		if (job.output.length > max) {
			job.dropped += job.output.length - max
			job.output.splice(0, job.output.length - max)
		}
	}

	#watch(slot: JobSlot, job: MutableJob, child: ChildProcess): Promise<void> {
		return new Promise((resolve) => {
			const buffers = { stdout: '', stderr: '' }
			const read = (stream: 'stdout' | 'stderr') => (chunk: Buffer | string) => {
				buffers[stream] += String(chunk)
				const end = buffers[stream].lastIndexOf('\n')
				if (end < 0) return
				this.#append(job, buffers[stream].slice(0, end))
				buffers[stream] = buffers[stream].slice(end + 1)
			}
			child.stdout?.on('data', read('stdout'))
			child.stderr?.on('data', read('stderr'))
			let timedOut = false
			const limit = slot === 'agent' ? (this.#options.agentTimeoutMs ?? agentTimeoutMs) : (this.#options.timeoutMs ?? 600_000)
			const timer = setTimeout(() => {
				timedOut = true
				child.kill()
			}, limit)
			timer.unref()
			let finished = false
			const finish = (code: number | null, failure?: Error) => {
				if (finished) return
				finished = true
				clearTimeout(timer)
				this.#append(job, `${buffers.stdout}\n${buffers.stderr}`)
				if (failure) this.#append(job, `The process could not start: ${failure.message}`)
				if (timedOut) this.#append(job, 'Timed out: the process was stopped.')
				job.exitCode = code
				job.status = code === 0 && !timedOut && !failure ? 'succeeded' : 'failed'
				job.finishedAt = new Date().toISOString()
				this.#running.delete(slot)
				resolve()
			}
			child.once('error', (error) => finish(null, error))
			child.once('close', (code) => finish(code))
		})
	}
}
