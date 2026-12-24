// The only module that talks to the outside world: runs `gh` (never through a shell)
// and queries the public npm registry.
import { execFile } from 'node:child_process'

const TIMEOUT_MS = 30_000
const MAX_ATTEMPTS = 3
const BACKOFF_MS = [1000, 3000]
// GitHub asks to wait at least a minute after a secondary rate limit when it sends no retry-after (#663).
const RATE_LIMIT_BACKOFF_MS = [60_000, 120_000]
const NPM_REGISTRY = 'https://registry.npmjs.org'

const TRANSIENT_RE = /unexpected EOF|connection reset|TLS handshake|ETIMEDOUT|ECONNRESET|ECONNREFUSED|EAI_AGAIN|socket hang up|HTTP 5\d\d|\b50[0234]\b|timed out/i
// `gh project` reports a rate-limited owner lookup as «unknown owner type»; the owner is fixed, so it is transient.
const RATE_LIMIT_RE = /secondary rate limit|rate limit|unknown owner type/i
const SCOPE_RE = /missing required scopes|not been granted the required scopes|requires? .*scope/i

interface GhErrorInfo {
	stderr?: string
	code?: string | number
	args?: string[]
	timedOut?: boolean
}
interface RunOptions {
	input?: string
	retry?: boolean
}

export class GhError extends Error {
	readonly stderr: string
	readonly code: string | number | undefined
	readonly args: string[]
	readonly timedOut: boolean

	constructor(message: string, info: GhErrorInfo = {}) {
		super(message)
		this.name = 'GhError'
		this.stderr = info.stderr ?? ''
		this.code = info.code
		this.args = info.args ?? []
		this.timedOut = info.timedOut ?? false
	}
}

export class MissingScopeError extends GhError {
	constructor(stderr: string, args: string[]) {
		super('Falta un scope de GitHub. Ejecuta: gh auth refresh -h github.com -s project', { stderr, args })
		this.name = 'MissingScopeError'
	}
}

export function isTransient(err: GhError) {
	return err.timedOut || TRANSIENT_RE.test(`${err.code ?? ''} ${err.stderr}`) || RATE_LIMIT_RE.test(err.stderr)
}

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms))

function execOnce(args: string[], input?: string): Promise<{ stdout: string; stderr: string }> {
	return new Promise((resolve, reject) => {
		const child = execFile('gh', args, { timeout: TIMEOUT_MS, maxBuffer: 64 * 1024 * 1024, windowsHide: true }, (error, stdout, stderr) => {
			if (!error) return resolve({ stdout, stderr })
			const timedOut = Boolean(error.killed) || error.code === 'ETIMEDOUT'
			const text = `${stderr}\n${stdout}`.trim()
			if (SCOPE_RE.test(text)) return reject(new MissingScopeError(text, args))
			reject(new GhError(text || error.message, { stderr: text || error.message, code: error.code ?? undefined, args, timedOut }))
		})
		child.stdin?.on('error', () => {})
		child.stdin?.end(input ?? '')
	})
}

/**
 * Runs `gh` with an args array. Retries transient failures (timeouts, 5xx, rate limits)
 * unless `retry` is false (used for non-idempotent writes such as `issue create`).
 * @returns stdout
 */
export async function run(args: string[], { input, retry = true }: RunOptions = {}): Promise<string> {
	const attempts = retry ? MAX_ATTEMPTS : 1
	for (let attempt = 1; ; attempt++) {
		try {
			return (await execOnce(args, input)).stdout
		} catch (err) {
			if (!(err instanceof GhError) || err instanceof MissingScopeError || attempt >= attempts || !isTransient(err)) throw err
			const table = RATE_LIMIT_RE.test(err.stderr) ? RATE_LIMIT_BACKOFF_MS : BACKOFF_MS
			await sleep(table[attempt - 1] ?? table.at(-1) ?? 0)
		}
	}
}

/** Runs `gh` and parses stdout as JSON, or gives `null` when it prints nothing. `T` is what the caller asked `gh` for. */
export async function runJson<T>(args: string[], options?: RunOptions): Promise<T | null> {
	const out = await run(args, options)
	return out.trim() ? (JSON.parse(out) as T) : null
}

/** Like `runJson`, for an answer that can never be empty. */
export async function requireJson<T>(args: string[], options?: RunOptions): Promise<T> {
	const data = await runJson<T>(args, options)
	if (data === null) throw new GhError(`gh no devolvió datos: ${args.slice(0, 2).join(' ')}`, { args })
	return data
}

/** `gh api <path>` returning parsed JSON. */
export function api<T>(path: string, extra: string[] = [], options?: RunOptions): Promise<T> {
	return requireJson<T>(['api', path, ...extra], options)
}

/** Lists a REST collection, following pages up to `maxPages`. */
export async function apiPages<T>(path: string, maxPages = 3): Promise<T[]> {
	const sep = path.includes('?') ? '&' : '?'
	const all: T[] = []
	for (let page = 1; page <= maxPages; page++) {
		const items = await api<T[]>(`${path}${sep}per_page=100&page=${page}`)
		all.push(...items)
		if (items.length < 100) break
	}
	return all
}

/** Granted OAuth scopes from `gh api -i user`. */
export async function getScopes(): Promise<string[]> {
	const out = await run(['api', '-i', 'user'])
	const line = out.split(/\r?\n/).find((l) => /^x-oauth-scopes:/i.test(l))
	return line
		? line
				.slice(line.indexOf(':') + 1)
				.split(',')
				.map((s) => s.trim())
				.filter(Boolean)
		: []
}

async function fetchJson<T>(url: string): Promise<T | null> {
	try {
		const res = await fetch(url, { signal: AbortSignal.timeout(15_000), headers: { accept: 'application/json' } })
		return res.ok ? ((await res.json()) as T) : null
	} catch {
		return null
	}
}

/** Latest published version of an npm package, or null on any failure. */
export async function npmLatest(pkg: string) {
	const data = await fetchJson<{ version?: string }>(`${NPM_REGISTRY}/${pkg.replace('/', '%2f')}/latest`)
	return data?.version ?? null
}

/** Whether `pkg@version` exists on npm (null if the registry could not be reached). */
export async function npmVersionExists(pkg: string, version: string) {
	try {
		const res = await fetch(`${NPM_REGISTRY}/${pkg.replace('/', '%2f')}/${encodeURIComponent(version)}`, { signal: AbortSignal.timeout(15_000) })
		if (res.status === 404) return false
		return res.ok ? true : null
	} catch {
		return null
	}
}
