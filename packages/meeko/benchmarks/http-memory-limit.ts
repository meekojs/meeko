// Runs the server of benchmarks/http.ts inside a cgroup v2 with a memory limit, as a container
// would, and reads what the group used. The group is a transient scope of the user's systemd
// (`systemd-run --user --scope`): it needs a systemd session (on WSL, `systemd=true` in
// /etc/wsl.conf) and the memory controller delegated to the user, which systemd does by default.
import { execFile } from 'node:child_process'
import { readFile } from 'node:fs/promises'
import { dirname } from 'node:path'
import { promisify } from 'node:util'

const units = { '': 1, K: 1024, M: 1024 ** 2, G: 1024 ** 3, T: 1024 ** 4 } as const
const memorySizePattern = /^(\d+)([KMGT]?)$/i
const cgroupRoot = '/sys/fs/cgroup'
const probeTimeoutMs = 10_000
const megabyte = 1024 * 1024

/** A memory limit as systemd takes it (`512M`) and in bytes. */
export interface MemoryLimit {
	readonly text: string
	readonly bytes: number
}

/** `<integer>[K|M|G|T]`, binary multiples as in systemd; a limit below 16 MiB cannot start Node. */
export function parseMemoryLimit(text: string): MemoryLimit {
	const match = memorySizePattern.exec(text.trim())
	const bytes = match ? Number(match[1]) * units[match[2]!.toUpperCase() as keyof typeof units] : Number.NaN
	if (!Number.isSafeInteger(bytes) || bytes < 16 * megabyte) throw new TypeError(`--memory-max must be a size such as 512M or 1G of at least 16M, not ${text}`)
	return { text: text.trim().toUpperCase(), bytes }
}

/** Counters of `memory.events`: `low`, `high`, `max`, `oom`, `oom_kill`, `oom_group_kill`. */
export type MemoryEvents = Readonly<Record<string, number>>

/** Parses the `<key> <count>` lines of `memory.events`. */
export function parseMemoryEvents(text: string): MemoryEvents {
	const events: Record<string, number> = {}
	for (const line of text.split('\n')) {
		const [key, value, ...rest] = line.trim().split(/\s+/)
		if (key && value !== undefined && rest.length === 0 && /^\d+$/.test(value)) events[key] = Number(value)
	}
	return events
}

/** Path, under /sys/fs/cgroup, of the cgroup v2 of a process from its `/proc/<pid>/cgroup`; `null` without one. */
export function cgroupPathOf(procCgroup: string): string | null {
	const line = procCgroup.split('\n').find((entry) => entry.startsWith('0::'))
	return line ? line.slice(3).trim() || null : null
}

/** A variant of the server's command line: `<label>=<node flags separated by spaces>`. */
export interface ServerVariant {
	readonly label: string
	readonly nodeOptions: readonly string[]
}

export function parseVariant(option: string): ServerVariant {
	const separator = option.indexOf('=')
	const label = separator > 0 ? option.slice(0, separator) : ''
	if (!label) throw new TypeError(`--variant must be <label>=<node flags>, such as semi16=--max-semi-space-size=16, not ${option}`)
	const nodeOptions = option
		.slice(separator + 1)
		.split(/\s+/)
		.filter(Boolean)
	const stray = nodeOptions.find((flag) => !flag.startsWith('-'))
	if (stray !== undefined) throw new TypeError(`--variant ${label} must only hold Node flags, not ${stray}`)
	return { label, nodeOptions }
}

/** The command that runs `command` in a new scope limited to `limit`, without swap; `--collect` drops the unit even when the OOM killer fails it. */
export function scopedCommand(limit: MemoryLimit, command: string, args: readonly string[]): { readonly command: string; readonly args: readonly string[] } {
	return { command: 'systemd-run', args: ['--user', '--scope', '--quiet', '--collect', '-p', `MemoryMax=${limit.text}`, '-p', 'MemorySwapMax=0', '--', command, ...args] }
}

/** Why a scope limited to `limit` cannot be created here, or `null` when it can. */
export async function scopeUnavailable(limit: MemoryLimit): Promise<string | null> {
	const { command, args } = scopedCommand(limit, 'true', [])
	try {
		await promisify(execFile)(command, args, { timeout: probeTimeoutMs })
		return null
	} catch (error) {
		const { stderr, message } = error as { stderr?: string; message: string }
		return (stderr?.trim() || message).split('\n')[0]!
	}
}

/** What the group of a process has used: the peak of `memory.peak` and the counters of `memory.events`. */
export interface CgroupMemory {
	/** `null` when the process exited before the first reading. */
	readonly peakBytes: number | null
	readonly events: MemoryEvents
}

/**
 * The counters of a group that is gone: its last reading, raised by what its parent counted since
 * the group started. A group disappears with its process, so the reading that would show the OOM
 * kill never happens; the parent's `memory.events` is hierarchical and keeps it, together with what
 * any sibling counted meanwhile.
 */
export function eventsAfterExit(last: MemoryEvents, parentBefore: MemoryEvents, parentAfter: MemoryEvents): MemoryEvents {
	const events: Record<string, number> = { ...last }
	for (const [key, after] of Object.entries(parentAfter)) events[key] = Math.max(events[key] ?? 0, after - (parentBefore[key] ?? 0))
	return events
}

const readEvents = (directory: string): Promise<MemoryEvents | null> => readFile(`${directory}/memory.events`, 'utf8').then(parseMemoryEvents, () => null)

/** Reads the group; `null` once it is gone, which happens as soon as its process exits. */
async function readCgroupMemory(directory: string): Promise<{ readonly peakBytes: number; readonly events: MemoryEvents } | null> {
	const [peak, events] = await Promise.all([readFile(`${directory}/memory.peak`, 'utf8').catch(() => null), readEvents(directory)])
	return peak === null || events === null ? null : { peakBytes: Number(peak.trim()), events }
}

/** Reads the cgroup of a running process every `intervalMs` until `stop()`, which returns what it used. */
export interface CgroupWatch {
	stop(): Promise<CgroupMemory>
}

/** Watches the cgroup of `pid`; `null` when the process has none or already exited. */
export async function watchCgroup(pid: number, intervalMs: number): Promise<CgroupWatch | null> {
	const path = await readFile(`/proc/${pid}/cgroup`, 'utf8').then(cgroupPathOf, () => null)
	if (path === null) return null
	const directory = `${cgroupRoot}${path}`
	const parent = dirname(directory)
	const parentBefore = (await readEvents(parent)) ?? {}
	let last: CgroupMemory = { peakBytes: null, events: {} }
	const read = async (): Promise<boolean> => {
		const current = await readCgroupMemory(directory)
		if (current) last = current
		return current !== null
	}
	await read()
	const timer = setInterval(() => void read(), intervalMs)
	const finish = async (): Promise<CgroupMemory> => {
		clearInterval(timer)
		if (await read()) return last
		return { peakBytes: last.peakBytes, events: eventsAfterExit(last.events, parentBefore, (await readEvents(parent)) ?? parentBefore) }
	}
	let stopped: Promise<CgroupMemory> | undefined
	// Once: the benchmark stops it after the pause and again on its way out, whatever happened.
	return { stop: () => (stopped ??= finish()) }
}
