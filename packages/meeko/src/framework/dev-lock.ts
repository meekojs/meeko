import { spawnSync } from 'node:child_process'
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'

import type { DevelopmentServerRecord } from '../shared/devtools-bridge-protocol'

/** The process of `meeko dev` that serves a project, under its `.meeko/dev/`. */
export const developmentLockFile = join('.meeko', 'dev', 'server.json')

type DevelopmentLock = Readonly<DevelopmentServerRecord>

/** Records this process already removes when it exits. */
const claimed = new Set<string>()

/** Whether a process with `pid` is running; `EPERM` means it runs as another user. */
function isRunning(pid: number): boolean {
	try {
		process.kill(pid, 0)
		return true
	} catch (error) {
		return (error as NodeJS.ErrnoException).code === 'EPERM'
	}
}

/** Slack for the start time of a process, which `ps` only gives in whole seconds. */
const startToleranceMs = 5000

/** When the process `pid` started, in epoch milliseconds, or `undefined` when the system does not say. */
function processStartTime(pid: number): number | undefined {
	try {
		if (process.platform === 'win32') {
			const result = spawnSync('powershell', ['-NoProfile', '-Command', `(Get-Process -Id ${pid}).StartTime.ToUniversalTime().ToString('o')`], { encoding: 'utf8', timeout: 5000, windowsHide: true })
			const time = Date.parse(result.stdout.trim())
			return Number.isNaN(time) ? undefined : time
		}
		const result = spawnSync('ps', ['-o', 'etime=', '-p', String(pid)], { encoding: 'utf8', timeout: 5000, windowsHide: true })
		// `[[dd-]hh:]mm:ss` since the process started.
		const match = /^\s*(?:(\d+)-)?(?:(\d+):)?(\d+):(\d+)\s*$/.exec(result.stdout)
		if (!match) return undefined
		const [days, hours, minutes, seconds] = [match[1], match[2], match[3], match[4]].map((part) => Number(part ?? 0)) as [number, number, number, number]
		return Date.now() - (((days * 24 + hours) * 60 + minutes) * 60 + seconds) * 1000
	} catch {
		return undefined
	}
}

/**
 * Whether the running process `lock.pid` is the one that wrote `lock`. The system reuses PIDs, so a
 * process that started after the record was written is another one. When its start time is unknown
 * it counts as the same, which keeps the warning.
 */
function ownsLock(lock: DevelopmentLock): boolean {
	const recorded = Date.parse(lock.startedAt)
	if (Number.isNaN(recorded)) return true
	const started = processStartTime(lock.pid)
	return started === undefined || started <= recorded + startToleranceMs
}

function readLock(file: string): DevelopmentLock | undefined {
	try {
		const lock = JSON.parse(readFileSync(file, 'utf8')) as Partial<DevelopmentLock>
		return typeof lock.pid === 'number' && Number.isInteger(lock.pid) && lock.pid > 0 ? (lock as DevelopmentLock) : undefined
	} catch {
		return undefined
	}
}

/**
 * Records this process as the `meeko dev` of `projectRoot` and warns when another one that is still
 * running already serves it: both rewrite `.meeko/`, so each start reloads the other's SSR entries.
 * It only warns, because two servers of one project can be intended. The record stays the first
 * one's and leaves with its process; one left by a killed process names a process that no longer
 * runs, or that started after the record was written (its PID was reused), and is replaced.
 *
 * With `exclusive` (`MEEKO_DEV_EXCLUSIVE=1`) it does not serve a project another dev holds: it returns
 * `false` after the warning, and the caller stops.
 *
 * @returns `false` only when `exclusive` and another running dev holds the project.
 */
export function claimDevelopmentProject(projectRoot: string, warn: (message: string) => void = (message) => process.stderr.write(`${message}\n`), options: { readonly exclusive?: boolean } = {}): boolean {
	const file = resolve(projectRoot, developmentLockFile)
	const other = readLock(file)
	if (other && other.pid !== process.pid && isRunning(other.pid) && ownsLock(other)) {
		warn(`[meeko] Otro meeko dev (PID ${other.pid}) ya sirve este proyecto: los dos reescriben .meeko/ y cada arranque recarga las entradas del otro. Detenga uno de los dos.`)
		// The record stays the first one's: a later start still warns, and this one leaving does not erase it.
		return !options.exclusive
	}
	try {
		mkdirSync(dirname(file), { recursive: true })
		writeFileSync(file, `${JSON.stringify({ pid: process.pid, startedAt: new Date().toISOString() } satisfies DevelopmentLock)}\n`, 'utf8')
	} catch {
		// Without the record a later dev cannot warn; serving does not depend on it.
		return true
	}
	if (claimed.has(file)) return true
	claimed.add(file)
	process.once('exit', () => {
		if (readLock(file)?.pid !== process.pid) return
		try {
			rmSync(file, { force: true })
		} catch {
			/* The process is leaving anyway. */
		}
	})
	return true
}

/**
 * Notes in this process's record that it publishes no live values for the editor, and `reason`, so
 * the editor can say so instead of waiting for a descriptor. Only this process's own record changes:
 * a second dev of the project, which does not hold it, leaves the first one's alone.
 */
export function recordEditorBridgeOff(projectRoot: string, reason: string): void {
	const file = resolve(projectRoot, developmentLockFile)
	const lock = readLock(file)
	if (lock?.pid !== process.pid) return
	try {
		writeFileSync(file, `${JSON.stringify({ ...lock, editorBridge: false, editorBridgeReason: reason } satisfies DevelopmentServerRecord)}\n`, 'utf8')
	} catch {
		// The editor then shows the bridge as disconnected; serving does not depend on it.
	}
}
