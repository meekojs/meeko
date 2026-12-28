// Runs locally the jobs of .github/workflows/ci.yml, and the gates only publish.yml adds, in sequence, without stopping at the first failure: a failing step
// in CI hides the ones after it in the same job, and each push then uncovers one more. Usage:
//
//   bun run ci:local                       every job
//   bun run ci:local --only checks,verify  some jobs (see --list)
//   bun run ci:local --skip performance    every job but some
//   bun run ci:local --no-build            reuse the current build
//   bun run ci:local --install             bun install --frozen-lockfile first, as CI
//
// A step that needs a tool this machine lacks (pwsh, bun, deno, Redis, PostgreSQL) or another OS is skipped and listed at the end. Logs go to
// .meeko/ci-local/. Windows and macOS runners remain CI's: timing and paths may still differ there.
import type { ChildProcess } from 'node:child_process'

import { spawn, spawnSync } from 'node:child_process'
import { createWriteStream, existsSync, readdirSync, readFileSync } from 'node:fs'
import { mkdir, rm } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const root = fileURLToPath(new URL('../', import.meta.url))
const minutes = (value: number) => value * 60_000

/** Whether `command` runs on this machine. */
function available(command: string) {
	return spawnSync(command, ['--version'], { shell: process.platform === 'win32', stdio: 'ignore' }).status === 0
}

/** Chromium of the Playwright that a package uses, as CI passes it in MEEKO_CHROME_PATH. */
function chromiumOf(folder: string): string | undefined {
	try {
		const playwright: { chromium: { executablePath(): string } } = createRequire(join(root, folder, 'package.json'))('playwright-core')
		return playwright.chromium.executablePath()
	} catch {
		return undefined
	}
}

type Requirement = 'bun' | 'deno' | 'postgres' | 'pwsh' | 'redis' | 'windows'
type Command = [string, ...string[]]

export interface Step {
	name: string
	command: Command | (() => Command)
	cwd?: string
	env?: () => NodeJS.ProcessEnv
	before?: () => Promise<unknown>
	needs?: Requirement[]
	/** What the step skips by itself. */
	partial?: { name: string; skipped: (env: NodeJS.ProcessEnv) => string | false | undefined }[]
	/** In minutes. */
	timeout?: number
}

export interface Job {
	id: string
	steps: Step[]
}

type StepStatus = 'passed' | 'failed' | 'timeout'

type StepResult = { label: string; status: 'skipped'; reason: string; setup?: undefined } | { label: string; status: StepStatus; log: string; setup: boolean; time: number }

/** `true`, or why the requirement is missing. */
const requirements: Record<Requirement, () => true | string> = {
	bun: () => available('bun') || 'bun no está instalado',
	deno: () => available('deno') || 'deno no está instalado',
	// Only the one the person exports: a development database, never one that the script picks.
	postgres: () => Boolean(process.env.DATABASE_URL) || 'DATABASE_URL no está definido (una base de desarrollo)',
	pwsh: () => available('pwsh') || 'pwsh (PowerShell 7) no está instalado',
	redis: () => Boolean(process.env.MEEKO_REDIS_URL) || 'MEEKO_REDIS_URL no está definido (p. ej. redis://127.0.0.1:6379)',
	windows: () => process.platform === 'win32' || 'sólo funciona en Windows (Start-Process -WindowStyle)',
}

const bun = (...args: string[]): Command => ['bun', ...args]
const uiChrome = () => ({ MEEKO_CHROME_PATH: chromiumOf('apps/ui') })
const i18nChrome = () => ({ MEEKO_CHROME_PATH: chromiumOf('apps/i18n') })
const siteChrome = () => ({ MEEKO_CHROME_PATH: chromiumOf('apps/meeko') })
const dashboardChrome = () => ({ MEEKO_CHROME_PATH: chromiumOf('apps/dashboard') })
const ciArtifacts = join(root, 'packages/meeko/.meeko/ci-artifacts')

/**
 * Jobs of ci.yml (their ids) and their steps, in the order of the workflow. `needs` names requirements; `timeout` is in
 * minutes; `partial` lists what a step skips by itself, each with the `skipped(env)` that gives the reason, so that the summary reports it as skipped too.
 */
export const jobs: Job[] = [
	{
		id: 'checks',
		steps: [
			{ name: 'lint', command: bun('run', 'lint') },
			{ name: 'check', command: bun('run', 'check') },
			{ name: 'check:apps', command: bun('run', 'check:apps') },
			// In CI only when `verify`, which runs them too, is skipped.
			{ name: 'tokens de diseño', command: bun('run', 'design:check') },
			{ name: 'skill para agentes', command: bun('run', 'skill:check') },
		],
	},
	{
		id: 'test-support',
		steps: [
			{ name: 'contratos de fixtures y procesos', command: ['node', '--test', 'scripts/test-support/test-support.test.ts'] },
			{ name: 'pruebas de scripts/ (en CI, el runner de Ubuntu)', command: bun('run', 'test:scripts') },
		],
	},
	{
		// Locally it compares with the merge base with origin/main, and the tags are the ones the clone has.
		id: 'changelog',
		steps: [{ name: 'entradas bajo versiones ya publicadas', command: ['node', 'scripts/changelog-check.ts'] }],
	},
	{
		id: 'core-tests',
		steps: [
			{ name: 'create-meeko', command: bun('run', 'test:packages') },
			{ name: 'web pública', command: bun('run', '--filter', 'meeko-site', 'test') },
			{ name: 'web de UI', command: bun('run', '--filter', 'meeko-ui-site', 'test') },
			{ name: 'contenido de la documentación', command: bun('run', '--filter', 'meeko-docs-content', 'test') },
			{ name: 'módulo de documentación', command: bun('run', '--filter', 'meeko-docs', 'test') },
			{ name: 'utilidades: check', command: bun('run', '--filter', '@meekojs/utils', 'check') },
			{ name: 'utilidades: test', command: bun('run', '--filter', '@meekojs/utils', 'test') },
			{ name: 'dashboard: check', command: bun('run', '--filter', 'meeko-dashboard', 'check') },
			{ name: 'dashboard: test', command: bun('run', '--filter', 'meeko-dashboard', 'test') },
			{ name: 'conformidad del adaptador Node', command: bun('run', 'conformance:node') },
		],
	},
	{
		id: 'core-browser',
		steps: [
			{ name: 'E2E de navegador del núcleo', command: bun('run', '--filter', '@meekojs/meeko', 'e2e:prepared'), timeout: 60 },
			{ name: 'E2E multimotor (pilot)', command: bun('run', 'pilot:e2e'), timeout: 45 },
			{ name: 'consumidor del tarball (package:smoke)', command: bun('run', 'package:smoke'), timeout: 45 },
			{ name: 'consumidor de los paquetes del workspace', command: bun('run', 'package:workspace-smoke'), timeout: 45 },
			{ name: 'empaquetar @meekojs/meeko', command: bun('pm', 'pack', '--destination', ciArtifacts), cwd: 'packages/meeko', before: () => rm(ciArtifacts, { force: true, recursive: true }) },
			{
				name: 'consumidor full-stack y navegador',
				command: () => ['pwsh', '-NoProfile', '-File', 'packages/meeko/tests/fullstack-consumer.ps1', '-Tarball', join(ciArtifacts, (existsSync(ciArtifacts) ? readdirSync(ciArtifacts) : []).find((file) => file.endsWith('.tgz')) ?? 'missing.tgz')],
				env: () => ({ MEEKO_BROWSER_CHANNEL: 'chromium' }),
				needs: ['pwsh', 'windows'],
				timeout: 45,
			},
		],
	},
	{
		id: 'verify',
		steps: [
			{
				name: 'verify:prepared (todos los shards)',
				command: bun('run', 'verify:prepared'),
				timeout: 90,
			},
		],
	},
	{
		id: 'site-browser',
		steps: [
			{ name: 'build del sitio i18n', command: bun('run', '--filter', 'meeko-i18n-site', 'build') },
			{ name: 'build del sitio UI', command: bun('run', '--filter', 'meeko-ui-site', 'build') },
			{ name: 'E2E del sitio i18n', command: bun('run', '--filter', 'meeko-i18n-site', 'test:e2e'), env: i18nChrome, timeout: 45 },
			{ name: 'E2E del sitio UI', command: bun('run', '--filter', 'meeko-ui-site', 'test:e2e'), env: uiChrome, timeout: 45 },
		],
	},
	{
		// web-quality.yml installs its own Chromium and Lighthouse CI; the version must be the one of that workflow.
		id: 'web-quality',
		steps: [
			{ name: 'build del sitio i18n con sus paquetes', command: bun('run', 'build', '--filter=meeko-i18n-site') },
			{ name: 'Lighthouse del sitio i18n', command: bun('x', '@lhci/cli@0.18.0', 'autorun'), cwd: 'apps/i18n', env: () => ({ CHROME_PATH: chromiumOf('apps/i18n') }), timeout: 10 },
		],
	},
	{
		id: 'performance',
		steps: [{ name: 'presupuestos de rendimiento', command: bun('run', '--filter', '@meekojs/meeko', 'benchmark:budget'), env: () => ({ MEEKO_BROWSER_CHANNEL: 'chromium' }), timeout: 30 }],
	},
	{
		// Builds origin/main in a temporary worktree and measures both; its budget is informational, as in CI.
		id: 'http-performance',
		steps: [{ name: 'peticiones por segundo frente a main', command: bun('run', '--filter', '@meekojs/meeko', 'benchmark:http:base'), timeout: 30 }],
	},
	{
		id: 'redis-integration',
		steps: [{ name: 'sesiones y auth reales en Redis', command: bun('test', '--timeout=120000', '--isolate', './tests/redis.integration.ts', './tests/auth-redis.integration.ts'), cwd: 'packages/meeko', needs: ['redis'] }],
	},
	{
		id: 'postgres-integration',
		steps: [
			{ name: 'contenido de la documentación con PostgreSQL', command: bun('run', '--filter', 'meeko-docs-content', 'test'), needs: ['postgres'] },
			{ name: 'dashboard: assets', command: bun('run', '--filter', 'meeko-dashboard', 'assets'), needs: ['postgres'] },
			{ name: 'dashboard con PostgreSQL', command: bun('run', '--filter', 'meeko-dashboard', 'test'), needs: ['postgres'] },
			{ name: 'web pública con PostgreSQL', command: bun('run', '--filter', 'meeko-site', 'test'), needs: ['postgres'] },
		],
	},
	{
		// The development database already has published documentation: only CI, whose database is empty, seeds it.
		id: 'database-browser',
		steps: [
			{ name: 'web pública: assets', command: bun('run', '--filter', 'meeko-site', 'assets'), needs: ['postgres'] },
			{ name: 'E2E de la web pública con PostgreSQL', command: bun('run', '--filter', 'meeko-site', 'test:e2e'), env: siteChrome, needs: ['postgres'], timeout: 30 },
			{ name: 'E2E del dashboard con PostgreSQL', command: bun('run', '--filter', 'meeko-dashboard', 'test:e2e'), env: dashboardChrome, needs: ['postgres'], timeout: 30 },
			{ name: 'E2E del sitio i18n con PostgreSQL', command: ['node', '--test', '--test-concurrency=2', 'apps/i18n/tests/metrics.e2e.ts', 'apps/i18n/tests/moderation.e2e.ts'], env: i18nChrome, needs: ['postgres'], timeout: 30 },
		],
	},
	{
		// One job in ci.yml, as there: each step skips itself without its runtime.
		id: 'runtimes',
		steps: [
			{ name: 'conformidad Bun', command: bun('run', 'conformance:bun'), env: () => ({ MEEKO_CONFORMANCE_REQUIRE: 'bun' }), needs: ['bun'] },
			{ name: 'conformidad Deno', command: bun('run', 'conformance:deno'), env: () => ({ MEEKO_CONFORMANCE_REQUIRE: 'deno' }), needs: ['deno'] },
			{ name: 'conformidad workerd', command: bun('run', 'conformance:workerd'), env: () => ({ MEEKO_CONFORMANCE_REQUIRE: 'workerd', WRANGLER_SEND_METRICS: 'false' }) },
		],
	},
	{
		// The publication rehearsal of ci.yml (`package-gates`, only in a PR that touches the publication chain) and
		// publish.yml run these, so the rest of CI passes without them and the release stops on them. The rest of
		// the gates of publish.yml are the jobs above; `--only package-gates` runs these two before tagging.
		// The `changes` job of ci.yml (which jobs a PR needs) has no local job: locally everything runs.
		id: 'package-gates',
		steps: [
			{ name: 'formato (format:check)', command: bun('run', 'format:check') },
			{
				name: 'empaquetar y comprobar los dos tarballs',
				command: () => ['pwsh', '-NoProfile', '-File', 'scripts/publish-packages.ps1', '-PackOnly', '-ArtifactDirectory', join(root, '.meeko/ci-local-tarballs')],
				before: () => rm(join(root, '.meeko/ci-local-tarballs'), { force: true, recursive: true }),
				needs: ['pwsh'],
			},
		],
	},
]

/** The parts of `step` that skip themselves with the environment `env`, each with the reason. */
export function skippedParts(step: Step, env: NodeJS.ProcessEnv = process.env) {
	return (step.partial ?? []).flatMap((part) => {
		const reason = part.skipped(env)
		return reason ? [{ name: part.name, reason }] : []
	})
}

/** Kills `child` and everything it started. */
function killTree(child: ChildProcess) {
	if (process.platform === 'win32') spawnSync('taskkill', ['/pid', String(child.pid), '/T', '/F'], { stdio: 'ignore' })
	else {
		try {
			if (child.pid !== undefined) process.kill(-child.pid, 'SIGKILL')
		} catch {
			child.kill('SIGKILL')
		}
	}
}

/** Runs one step with its output in `log`; resolves to `'passed'`, `'failed'` or `'timeout'`. */
function run(step: Step, log: string): Promise<StepStatus> {
	const [command, ...args] = typeof step.command === 'function' ? step.command() : step.command
	const env = { ...process.env, NODE_OPTIONS: process.env.NODE_OPTIONS ?? '--max-old-space-size=8192', ...step.env?.() }
	const out = createWriteStream(log)
	out.write(`$ ${[command, ...args].join(' ')}\n\n`)
	return new Promise((resolve) => {
		const child = spawn(command, args, { cwd: join(root, step.cwd ?? ''), detached: process.platform !== 'win32', env, shell: process.platform === 'win32', stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true })
		child.stdout.pipe(out, { end: false })
		child.stderr.pipe(out, { end: false })
		let timedOut = false
		const timer = setTimeout(
			() => {
				timedOut = true
				killTree(child)
			},
			minutes(step.timeout ?? 30),
		)
		const finish = (result: StepStatus) => {
			clearTimeout(timer)
			out.end(`\n[ci-local] ${result}\n`, () => resolve(result))
		}
		child.on('error', (error) => {
			out.write(`\n${error.stack ?? error}\n`)
			finish('failed')
		})
		child.on('close', (code) => finish(timedOut ? 'timeout' : code === 0 ? 'passed' : 'failed'))
	})
}

/** The last lines of `log`, for the summary. */
function tail(log: string) {
	return readFileSync(log, 'utf8').trimEnd().split('\n').slice(-25).join('\n')
}

function parse(argv: string[]) {
	const options: { build: boolean; install: boolean; list: boolean; only: Set<string> | undefined; skip: Set<string> } = { build: true, install: false, list: false, only: undefined, skip: new Set() }
	for (let index = 0; index < argv.length; index++) {
		const argument = argv[index]
		const value = () => (argv[++index] ?? '').split(',').filter(Boolean)
		if (argument === '--only') options.only = new Set(value())
		else if (argument === '--skip') for (const id of value()) options.skip.add(id)
		else if (argument === '--no-build') options.build = false
		else if (argument === '--install') options.install = true
		else if (argument === '--list') options.list = true
		else throw new Error(`Opción desconocida: ${argument}`)
	}
	for (const id of [...(options.only ?? []), ...options.skip]) if (!jobs.some((job) => job.id === id)) throw new Error(`No hay un job ${id}; véase --list`)
	return options
}

const format = (milliseconds: number) => `${Math.floor(milliseconds / 60_000)}m${String(Math.round((milliseconds % 60_000) / 1000)).padStart(2, '0')}s`

async function main() {
	const options = parse(process.argv.slice(2))
	if (options.list) {
		for (const job of jobs) console.log(`${job.id}\n${job.steps.map((step) => `  - ${step.name}${step.needs ? ` (necesita ${step.needs.join(', ')})` : ''}`).join('\n')}`)
		return
	}
	const selected = jobs.filter((job) => (!options.only || options.only.has(job.id)) && !options.skip.has(job.id))
	const logs = join(root, '.meeko/ci-local')
	await rm(logs, { force: true, recursive: true })
	await mkdir(logs, { recursive: true })
	const setup: Step[] = [...(options.install ? [{ name: 'bun install --frozen-lockfile', command: bun('install', '--frozen-lockfile') }] : []), ...(options.build ? [{ name: 'bun run build:packages', command: bun('run', 'build:packages'), timeout: 30 }] : [])]
	const plan = [...setup.map((step) => ({ job: 'setup', step })), ...selected.flatMap((job) => job.steps.map((step) => ({ job: job.id, step })))]
	const results: StepResult[] = []
	const started = Date.now()
	for (const [index, { job, step }] of plan.entries()) {
		const label = `${job} › ${step.name}`
		const missing = (step.needs ?? []).map((need) => requirements[need]()).filter((value) => value !== true)
		if (missing.length) {
			results.push({ label, status: 'skipped', reason: missing.join('; ') })
			console.log(`○ ${label}: omitido (${missing.join('; ')})`)
			continue
		}
		const failedSetup = results.some((result) => result.setup && result.status !== 'passed')
		if (failedSetup) {
			results.push({ label, status: 'skipped', reason: 'falló la preparación' })
			continue
		}
		const log = join(logs, `${String(index + 1).padStart(2, '0')}-${job}-${step.name.replace(/[^\w]+/g, '-').replace(/^-|-$/g, '')}.log`)
		process.stdout.write(`▶ ${label} … `)
		const start = Date.now()
		await step.before?.()
		const status = await run(step, log)
		results.push({ label, log, setup: job === 'setup', status, time: Date.now() - start })
		console.log(`${status === 'passed' ? '✔' : '✖'} ${status === 'passed' ? '' : status + ' '}(${format(Date.now() - start)})`)
		for (const part of skippedParts(step)) {
			results.push({ label: `${label} › ${part.name}`, status: 'skipped', reason: part.reason })
			console.log(`○ ${label} › ${part.name}: omitido (${part.reason})`)
		}
	}
	const failed = results.flatMap((result) => (result.status === 'failed' || result.status === 'timeout' ? [result] : []))
	const skipped = results.filter((result) => result.status === 'skipped')
	console.log(`\n${results.length - failed.length - skipped.length} correctos, ${failed.length} fallidos, ${skipped.length} omitidos en ${format(Date.now() - started)}. Registros: ${logs}`)
	for (const result of failed) console.log(`\n✖ ${result.label} (${result.status}) — ${result.log}\n${tail(result.log)}`)
	if (skipped.length) console.log(`\nOmitidos (la CI sí los ejecuta):\n${skipped.map((result) => `  ○ ${result.label}: ${result.reason}`).join('\n')}`)
	process.exitCode = failed.length ? 1 : 0
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await main()
