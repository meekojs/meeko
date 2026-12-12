const mebibyte = 1024 * 1024

/**
 * From this limit on V8 already gives the young generation {@link semiSpaceMb} or more, so the flag
 * would change nothing or shrink it. With 512 MiB or less it gives 2 MB: many requests outlive a
 * collection, are promoted and fill the old generation with garbage.
 */
const largeMemoryBytes = 1024 * mebibyte
/** The smallest limit measured, where a busy server peaked at 141 MiB. */
const smallMemoryBytes = 256 * mebibyte
/** Where the rate stopped growing under 512 MiB; a larger one only raises the peak of memory. */
const semiSpaceMb = 16

/** Flags with which whoever starts the process already sizes the heap. */
const heapFlag = /--(?:m(?:ax|in)[-_]semi[-_]space[-_]size|max[-_](?:old[-_]space|heap)[-_]size|optimize[-_]for[-_]size)/

/** What decides the flags of {@link nodeMemoryFlags}. */
export interface NodeMemory {
	/** Memory limit of the cgroup in bytes, as in `process.constrainedMemory()`: `0`, `undefined` or a huge one without a limit. */
	readonly limit: number | undefined
	/** Processes that share that limit. */
	readonly processes: number
	/** The flags Node started with, from its command line and from `NODE_OPTIONS`. */
	readonly given: readonly string[]
}

/** The V8 flags that suit a server under a memory limit; none without one, or when its flags already size the heap. */
export function nodeMemoryFlags({ limit, processes, given }: NodeMemory): string[] {
	// V8 sizes the heap of each process from the whole limit, but they all have to fit in it.
	if (!limit || limit >= largeMemoryBytes || limit / processes < smallMemoryBytes || given.some((flag) => heapFlag.test(flag))) return []
	return [`--max-semi-space-size=${semiSpaceMb}`]
}

/**
 * Replaces this process with the same command plus the flags of {@link nodeMemoryFlags}: V8 reads
 * them only when it starts. The PID, the environment and the standard streams stay, so whoever
 * supervises the process sees a single one. Does nothing when no flag is needed or the process
 * cannot be replaced: on Windows, or as the child of a process that talks to it through IPC, whose
 * channel would be lost.
 */
export function restartWithMemoryFlags(processes: number): void {
	if (process.platform !== 'linux' || typeof process.execve !== 'function' || typeof process.send === 'function') return
	const flags = nodeMemoryFlags({ limit: process.constrainedMemory(), processes, given: [...process.execArgv, process.env.NODE_OPTIONS ?? ''] })
	if (flags.length) process.execve(process.execPath, [process.execPath, ...flags, ...process.execArgv, ...process.argv.slice(1)])
}
