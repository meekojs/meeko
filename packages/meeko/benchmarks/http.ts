// Requests per second, latency and memory of the Node production server, measured on the
// production build of tests/fixtures/fullstack-consumer. Needs the package built (`pnpm run build`):
//   pnpm run benchmark:http --seconds 10 --runs 3 --pause 30
// Each scenario gets a fresh server, so its memory is its own. `--consumer` and `--entry` measure a
// build prepared elsewhere, e.g. a patched entry beside the original one for an A/B comparison.
import type { ChildProcess } from 'node:child_process'

import { execFile, spawn } from 'node:child_process'
import { once } from 'node:events'
import { existsSync } from 'node:fs'
import { cp, mkdir, readdir, readFile, realpath, symlink, writeFile } from 'node:fs/promises'
import { createServer } from 'node:net'
import { arch, cpus, platform } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'
import { fileURLToPath } from 'node:url'
import { parseArgs, promisify } from 'node:util'

import type { LoadResult } from './http-load'

import { createTempProject, linkRepositoryPackages } from '../tests/helpers/temp-project'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const workspace = resolve(root, '../..')
const fixture = join(root, 'tests/fixtures/fullstack-consumer')
const loadScript = join(root, 'benchmarks/http-load.ts')
const probeScript = join(root, 'benchmarks/http-memory-probe.ts')
const nodeEntry = '.meeko/output/node/index.mjs'
const host = '127.0.0.1'
/** Must match `collectMessage` of http-memory-probe.ts. */
const collectMessage = 'meeko-benchmark:collect'
const scenarioPaths = { api: '/api/users', users: '/users', static: '/status.txt' } as const
type ScenarioName = keyof typeof scenarioPaths
const isScenario = (name: string): name is ScenarioName => Object.hasOwn(scenarioPaths, name)

const buildTimeoutMs = 300_000
const readyTimeoutMs = 15_000
const readyPollMs = 100
/** Time the idle server gets to settle before the sample taken as "before". */
const settleMs = 2000
const collectWaitMs = 1500
const shutdownTimeoutMs = 5000
/** Margin of a load run over its own duration before it is taken as hung. */
const loadMarginMs = 30_000
const megabyte = 1024 * 1024

const { values } = parseArgs({
	options: {
		connections: { type: 'string', default: '64' },
		warmup: { type: 'string', default: '5' },
		seconds: { type: 'string', default: '10' },
		runs: { type: 'string', default: '3' },
		pause: { type: 'string', default: '30' },
		rate: { type: 'string' },
		scenarios: { type: 'string', default: Object.keys(scenarioPaths).join(',') },
		'heap-limit': { type: 'string', default: '8192' },
		consumer: { type: 'string' },
		entry: { type: 'string', default: nodeEntry },
		label: { type: 'string', default: 'current' },
		output: { type: 'string', default: join(root, '.meeko/performance/http.json') },
	},
})

function count(value: string, name: string, minimum: number): number {
	const parsed = Number(value)
	if (!Number.isSafeInteger(parsed) || parsed < minimum) throw new TypeError(`--${name} must be an integer of at least ${minimum}`)
	return parsed
}

const parameters = {
	connections: count(values.connections, 'connections', 1),
	warmupSeconds: count(values.warmup, 'warmup', 0),
	seconds: count(values.seconds, 'seconds', 1),
	runs: count(values.runs, 'runs', 1),
	pauseSeconds: count(values.pause, 'pause', 0),
	/** Requests per second sent across all connections; `null` sends as fast as the server answers. */
	rate: values.rate === undefined ? null : count(values.rate, 'rate', 1),
	heapLimitMb: count(values['heap-limit'], 'heap-limit', 16),
	entry: values.entry,
}
const scenarios = values.scenarios.split(',').map((name) => {
	if (!isScenario(name)) throw new TypeError(`Unknown scenario ${name}; use ${Object.keys(scenarioPaths).join(', ')}`)
	return name
})

interface MemorySample {
	readonly at: number
	readonly rss: number
	readonly heapUsed: number
	readonly heapTotal: number
	readonly external: number
	readonly collected: boolean
}

/** Megabytes at each point of a scenario. `AfterCollect` follows a forced collection at the end of the pause. */
interface MemoryReport {
	readonly rssBefore: number
	readonly rssPeak: number
	readonly rssAfterLoad: number
	readonly rssAfterPause: number
	readonly rssAfterCollect: number | null
	readonly heapUsedBefore: number
	readonly heapUsedPeak: number
	readonly heapUsedAfterLoad: number
	readonly heapUsedAfterPause: number
	readonly heapUsedAfterCollect: number | null
	readonly heapTotalPeak: number
}

interface ScenarioReport {
	readonly name: ScenarioName
	readonly path: string
	readonly warmup: LoadResult | null
	readonly runs: readonly LoadResult[]
	/** Medians of the runs; errors are totals and include the warm-up. */
	readonly requestsPerSecond: number
	readonly requestsPerSecondSpreadPercent: number
	readonly p50: number
	readonly p95: number
	readonly non2xx: number
	readonly socketErrors: number
	readonly memoryMb: MemoryReport
}

const megabytes = (bytes: number): number => Number((bytes / megabyte).toFixed(1))
const median = (numbers: readonly number[]): number => [...numbers].sort((a, b) => a - b)[Math.floor(numbers.length / 2)]!
/** The fixture is also written by PowerShell, which starts its JSON with a byte order mark. */
const withoutByteOrderMark = (text: string): string => (text.charCodeAt(0) === 0xfeff ? text.slice(1) : text)
const total = (numbers: readonly number[]): number => numbers.reduce((sum, value) => sum + value, 0)

/** Directory of an installed dependency of this package or, failing that, of another package of the workspace. */
async function workspaceDependency(name: string): Promise<string | undefined> {
	const owners = [root]
	for (const group of ['packages', 'apps']) {
		for (const entry of await readdir(join(workspace, group))) owners.push(join(workspace, group, entry))
	}
	const found = owners.map((owner) => join(owner, 'node_modules', ...name.split('/'))).find((path) => existsSync(path))
	return found && realpath(found)
}

/** Copies the fixture to a temporary project, links what it depends on and builds it for Node. */
async function prepareConsumer(): Promise<{ readonly directory: string; remove(): Promise<void> }> {
	if (!existsSync(join(root, 'dist/cli.js'))) throw new Error('The package is not built; run pnpm run build first')
	const project = await createTempProject('http-benchmark')
	try {
		await cp(fixture, project.root, { recursive: true })
		await linkRepositoryPackages(project.root)
		// The temporary root already mirrors this package's dependencies; the fixture's own ones, such
		// as its schema library, come from whichever workspace package installs them.
		const manifest = JSON.parse(withoutByteOrderMark(await readFile(join(fixture, 'package.json'), 'utf8'))) as { dependencies?: Record<string, string>; devDependencies?: Record<string, string> }
		for (const name of Object.keys({ ...manifest.dependencies, ...manifest.devDependencies })) {
			if (name === '@meekojs/meeko' || existsSync(join(root, 'node_modules', ...name.split('/')))) continue
			const target = await workspaceDependency(name)
			if (!target) throw new Error(`${name}, a dependency of the fixture, is not installed in the workspace`)
			const link = join(project.root, 'node_modules', ...name.split('/'))
			await mkdir(dirname(link), { recursive: true })
			await symlink(target, link, 'junction')
		}
		await promisify(execFile)(process.execPath, [join(root, 'dist/cli.js'), 'build', project.root], { timeout: buildTimeoutMs, env: { ...process.env, NODE_OPTIONS: `--max-old-space-size=${parameters.heapLimitMb}` } })
		return { directory: project.root, remove: project.remove }
	} catch (error) {
		await project.remove()
		throw error
	}
}

function freePort(): Promise<number> {
	return new Promise((done, fail) => {
		const server = createServer()
		server.once('error', fail)
		server.listen(0, host, () => {
			const address = server.address()
			server.close(() => (address && typeof address === 'object' ? done(address.port) : fail(new Error('No free port'))))
		})
	})
}

async function load(url: string, seconds: number): Promise<LoadResult> {
	const args = [loadScript, url, String(parameters.connections), String(seconds), ...(parameters.rate === null ? [] : [String(parameters.rate)])]
	const { stdout } = await promisify(execFile)(process.execPath, args, { timeout: seconds * 1000 + loadMarginMs })
	return JSON.parse(stdout) as LoadResult
}

async function stop(server: ChildProcess): Promise<void> {
	if (server.exitCode !== null || server.signalCode !== null) return
	const exited = once(server, 'exit')
	server.kill('SIGTERM')
	const killer = setTimeout(() => server.kill('SIGKILL'), shutdownTimeoutMs)
	await exited
	clearTimeout(killer)
}

/** Starts a server, loads one path and reports the load and the memory of the server around it. */
async function measure(name: ScenarioName, consumer: string): Promise<ScenarioReport> {
	const port = await freePort()
	const url = `http://${host}:${port}${scenarioPaths[name]}`
	const samples: MemorySample[] = []
	const server = spawn(process.execPath, ['--expose-gc', `--max-old-space-size=${parameters.heapLimitMb}`, '--import', probeScript, resolve(consumer, parameters.entry)], {
		cwd: consumer,
		env: { ...process.env, NODE_ENV: 'production', MEEKO_HOST: host, MEEKO_PORT: String(port) },
		stdio: ['ignore', 'ignore', 'inherit', 'ipc'],
	})
	server.on('message', (message: { meekoBenchmarkMemory?: Omit<MemorySample, 'at'> }) => {
		if (message.meekoBenchmarkMemory) samples.push({ at: Date.now(), ...message.meekoBenchmarkMemory })
	})
	const stopOnExit = () => server.kill('SIGKILL')
	process.once('exit', stopOnExit)
	try {
		for (const deadline = Date.now() + readyTimeoutMs; ; await sleep(readyPollMs)) {
			if (server.exitCode !== null) throw new Error(`The server exited with code ${server.exitCode} before answering ${url}`)
			if (
				await fetch(url).then(
					(response) => response.arrayBuffer().then(() => response.ok),
					() => false,
				)
			)
				break
			if (Date.now() > deadline) throw new Error(`The server did not answer ${url} in ${readyTimeoutMs} ms`)
		}
		await sleep(settleMs)
		const last = (): MemorySample => {
			const sample = samples.at(-1)
			if (!sample) throw new Error('The server sent no memory sample')
			return sample
		}
		const before = last()
		const loadStart = Date.now()
		const warmup = parameters.warmupSeconds > 0 ? await load(url, parameters.warmupSeconds) : null
		const runs: LoadResult[] = []
		for (let run = 0; run < parameters.runs; run++) runs.push(await load(url, parameters.seconds))
		const afterLoad = last()
		const during = samples.filter((sample) => sample.at >= loadStart)
		await sleep(parameters.pauseSeconds * 1000)
		const afterPause = last()
		server.send(collectMessage)
		await sleep(collectWaitMs)
		const collected = samples.filter((sample) => sample.collected).at(-1)
		const rates = runs.map((run) => run.requestsPerSecond)
		const counted = warmup ? [warmup, ...runs] : runs
		return {
			name,
			path: scenarioPaths[name],
			warmup,
			runs,
			requestsPerSecond: median(rates),
			requestsPerSecondSpreadPercent: Number((((Math.max(...rates) - Math.min(...rates)) / median(rates)) * 100).toFixed(1)),
			p50: median(runs.map((run) => run.p50)),
			p95: median(runs.map((run) => run.p95)),
			non2xx: total(counted.map((run) => run.non2xx)),
			socketErrors: total(counted.map((run) => run.socketErrors)),
			memoryMb: {
				rssBefore: megabytes(before.rss),
				rssPeak: megabytes(Math.max(...during.map((sample) => sample.rss))),
				rssAfterLoad: megabytes(afterLoad.rss),
				rssAfterPause: megabytes(afterPause.rss),
				rssAfterCollect: collected ? megabytes(collected.rss) : null,
				heapUsedBefore: megabytes(before.heapUsed),
				heapUsedPeak: megabytes(Math.max(...during.map((sample) => sample.heapUsed))),
				heapUsedAfterLoad: megabytes(afterLoad.heapUsed),
				heapUsedAfterPause: megabytes(afterPause.heapUsed),
				heapUsedAfterCollect: collected ? megabytes(collected.heapUsed) : null,
				heapTotalPeak: megabytes(Math.max(...during.map((sample) => sample.heapTotal))),
			},
		}
	} finally {
		await stop(server)
		process.off('exit', stopOnExit)
	}
}

function row({ name, runs, requestsPerSecond, p50, p95, non2xx, socketErrors, memoryMb: memory }: ScenarioReport): string {
	const cells = [
		name,
		runs.map((run) => run.requestsPerSecond).join(' / '),
		requestsPerSecond,
		p50,
		p95,
		`${non2xx} / ${socketErrors}`,
		`${memory.rssBefore} → ${memory.rssPeak} → ${memory.rssAfterLoad} → ${memory.rssAfterPause}`,
		`${memory.heapUsedBefore} → ${memory.heapUsedPeak} → ${memory.heapUsedAfterLoad} → ${memory.heapUsedAfterPause}`,
	]
	return `| ${cells.join(' | ')} |`
}

const prepared = values.consumer ? undefined : await prepareConsumer()
const consumer = resolve(values.consumer ?? prepared!.directory)
const reports: ScenarioReport[] = []
try {
	for (const name of scenarios) reports.push(await measure(name, consumer))
} finally {
	await prepared?.remove()
}

const report = {
	schema: 1,
	fixture: 'tests/fixtures/fullstack-consumer',
	label: values.label,
	date: new Date().toISOString(),
	environment: { node: process.version, platform: platform(), arch: arch(), cpu: cpus()[0]?.model ?? 'unknown', cpus: cpus().length },
	parameters,
	scenarios: reports,
}
const output = resolve(values.output)
await mkdir(dirname(output), { recursive: true })
await writeFile(output, `${JSON.stringify(report, null, '\t')}\n`)

const pace = parameters.rate === null ? 'as fast as answered' : `${parameters.rate} req/s`
process.stdout.write(
	[
		`${values.label}: Node ${process.version}, ${parameters.connections} connections, ${pace}, warm-up ${parameters.warmupSeconds} s, ${parameters.runs} × ${parameters.seconds} s, pause ${parameters.pauseSeconds} s`,
		'',
		'| Scenario | req/s per run | req/s median | p50 ms | p95 ms | non-2xx / socket errors | RSS MB: before → peak → after load → after pause | Heap used MB: before → peak → after load → after pause |',
		'| --- | --- | --- | --- | --- | --- | --- | --- |',
		...reports.map(row),
		'',
		`Report: ${output}`,
		'',
	].join('\n'),
)
// A run with failed requests measures something else: make it visible to whoever scripts this.
if (reports.some((scenario) => scenario.non2xx > 0 || scenario.socketErrors > 0)) {
	process.stderr.write('Some requests failed; see non2xx, statuses and socketErrors in the report.\n')
	process.exitCode = 1
}
