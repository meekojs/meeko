import type { ServerModuleLoader, TaskEndpoint } from '../runtime/discovery'
import type { TaskDefinition } from './define-task'

import { clusterTasksEnv, envString, isClusterWorker, parseDuration, warnOnce } from '../runtime/env'

const minIntervalMs = 1_000
/** The longest delay of `setTimeout` is 2^31 - 1 ms: 24.8 days. */
const maxIntervalMs = 24 * 86_400_000

interface SchedulerOptions {
	readonly tasks: readonly TaskEndpoint[]
	readonly load: ServerModuleLoader
	readonly execute: (name: string, definition: TaskDefinition, signal: AbortSignal) => Promise<void>
	readonly onError: (error: unknown, name: string) => void
}

/** The periodic tasks of one application. */
export interface TaskScheduler {
	/** Checks every task and starts their timers. */
	start(): Promise<void>
	/** Runs one now and rejects with its error. */
	run(name: string): Promise<void>
	/** Stops the timers, aborts the signal of the running tasks and waits for them. */
	close(): Promise<void>
}

/** Whether this process runs the tasks: one worker of `server.workers`, never Workers nor `MEEKO_TASKS=0`. */
export function tasksEnabled(platform: string, env: unknown): boolean {
	if (platform === 'cloudflare') {
		warnOnce('tasks:cloudflare', '[meeko] Las tareas de server/tasks no se ejecutan en Cloudflare Workers, que no mantiene un proceso en marcha. Use Cron Triggers.')
		return false
	}
	const setting = envString(env, 'MEEKO_TASKS')
	if (setting === '0' || setting === 'false') return false
	return !isClusterWorker() || envString(globalThis.process?.env, clusterTasksEnv) === '1'
}

function intervalOf(definition: TaskDefinition, file: string): number {
	const every = parseDuration(definition.every, `${file}: every`)
	if (every < minIntervalMs || every > maxIntervalMs) throw new RangeError(`${file}: every must be between 1s and 24d`)
	return every
}

export function createTaskScheduler({ execute, load, onError, tasks }: SchedulerOptions): TaskScheduler {
	const closing = new AbortController()
	const timers = new Map<string, ReturnType<typeof setTimeout>>()
	const running = new Map<string, Promise<void>>()

	const definitionOf = async ({ file }: TaskEndpoint): Promise<TaskDefinition> => {
		const definition = ((await load(file)) as { readonly default?: Partial<TaskDefinition> } | undefined)?.default
		if (!definition || typeof definition !== 'object' || typeof definition.run !== 'function') throw new TypeError(`${file} must default-export defineTask({ every, run })`)
		return definition as TaskDefinition
	}
	const run = (name: string, definition: TaskDefinition): Promise<void> => {
		if (running.has(name)) return Promise.reject(new Error(`Task ${name} is already running`))
		const work = execute(name, definition, closing.signal).finally(() => running.delete(name))
		running.set(name, work)
		return work
	}
	const schedule = (task: TaskEndpoint, every: number, due: number): void => {
		if (closing.signal.aborted) return
		// A clock set back must not postpone the task more than one interval.
		const delay = Math.min(every, Math.max(0, due - Date.now()))
		const timer = setTimeout(() => void turn(task, every, due), delay)
		// Only the server keeps the process alive. Bun and Deno accept it too; a timer there may be a number.
		if (typeof timer === 'object') timer.unref()
		timers.set(task.name, timer)
	}
	/** One run and the next timer. It starts after the run ends, so a task never overlaps itself. */
	const turn = async (task: TaskEndpoint, interval: number, due: number): Promise<void> => {
		let every = interval
		try {
			// Read again on each turn: in development the file may have changed.
			const definition = await definitionOf(task)
			every = intervalOf(definition, task.file)
			if (!closing.signal.aborted) await run(task.name, definition)
		} catch (error) {
			onError(error, task.name)
		}
		// Keeps the cadence; turns missed while it ran or the machine slept are skipped, not piled up.
		schedule(task, every, due + every * Math.max(1, Math.ceil((Date.now() - due) / every)))
	}

	return {
		async start() {
			const checked = await Promise.all(
				tasks.map(async (task) => {
					const definition = await definitionOf(task)
					return { task, every: intervalOf(definition, task.file), atStart: definition.runAtStart === true }
				}),
			)
			const now = Date.now()
			for (const { atStart, every, task } of checked) schedule(task, every, atStart ? now : now + every)
		},
		async run(name) {
			const task = tasks.find((entry) => entry.name === name)
			if (!task) throw new Error(`Unknown task: ${name}`)
			await run(name, await definitionOf(task))
		},
		async close() {
			closing.abort(new Error('The server is closing'))
			for (const timer of timers.values()) clearTimeout(timer)
			await Promise.allSettled(running.values())
		},
	}
}
