// Requests per second, latency and memory of the Node production server, measured on the
// production build of tests/fixtures/fullstack-consumer. Needs the package built (`pnpm run build`):
//   pnpm run benchmark:http --seconds 10 --runs 3 --pause 30
// Each scenario gets a fresh server, so its memory is its own. `--consumer` and `--entry` measure a
// build prepared elsewhere, e.g. a patched entry beside the original one for an A/B comparison.
//
// A/B of two builds of the package. The load of the machine drifts more between two moments than
// between two builds, so give each build its own consumer and alternate them in rounds, in the
// opposite order every other round; the report adds, for each build after the first, the median of
// its ratio to the first one in each round and the range of that ratio. Giving the first build twice
// (`--build base=../base --build control=../base`) shows the noise: a change within it is not one.
// On a busy machine, compare the CPU time per request, which other processes barely affect.
//   mkdir ../base && cp -r dist package.json ../base   # before the change
//   pnpm run build                                      # after it
//   node --import tsx benchmarks/http.ts --build base=../base --build change=. --rounds 3 --scenarios users,api --pause 0
// `--build [label=]<dir>` is a built @meekojs/meeko (its package.json and dist/), copied into a
// consumer of its own and built with its own CLI; `--consumer [label=]<dir>` repeats as well.
// `compare-http.ts` checks that ratio against performance-budgets.json, as CI does.
//
// Memory over time. `--soak <requests>` replaces `--runs`: each server answers at least that many
// requests in runs of `--seconds`, with a forced collection after each one. What is left then is
// retained, not garbage, and the report gives its growth per million requests:
//   node --import tsx benchmarks/http.ts --soak 1000000 --pause 0
//
// Memory as in a container. The server does not inherit NODE_OPTIONS and gets no heap size unless
// `--heap-limit <MB>` asks for one, so V8 sizes its heap from the memory it sees, as in production.
// `--memory-max 512M` runs it in a cgroup v2 of that size without swap (see http-memory-limit.ts;
// without systemd it warns and measures without a limit) and adds the peak of the group and its
// `memory.events` to the report. The RSS can exceed that peak: it also counts the pages of files
// shared with other processes, such as the Node binary, which the kernel charges to the group that
// read them first. For the size of a container, read the peak of the group. `--variant <label>=<node flags>` repeats and measures every target
// with each set of flags, alternated in the rounds like the targets:
//   node --import tsx benchmarks/http.ts --memory-max 512M --variant default= --variant semi16=--max-semi-space-size=16 --rounds 3
import type { ChildProcess } from 'node:child_process'

import { execFile, spawn } from 'node:child_process'
import { once } from 'node:events'
import { existsSync } from 'node:fs'
import { cp, mkdir, readdir, readFile, realpath, symlink, writeFile } from 'node:fs/promises'
import { createServer } from 'node:net'
import { arch, cpus, platform } from 'node:os'
import { basename, dirname, join, resolve } from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { parseArgs, promisify } from 'node:util'

import type { LoadResult } from './http-load'
import type { CgroupWatch, MemoryEvents, MemoryLimit, ServerVariant } from './http-memory-limit'
import type { MemoryCheckpoint, PairedRatio } from './http-statistics'

import { createTempProject } from '../tests/helpers/temp-project'
import { parseMemoryLimit, parseVariant, scopedCommand, scopeUnavailable, watchCgroup } from './http-memory-limit'
import { directoryFingerprint, median, pairedRatio, retainedPerMillion, roundOrder } from './http-statistics'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const workspace = resolve(root, '../..')
const fixture = join(root, 'tests/fixtures/fullstack-consumer')
const loadScript = join(root, 'benchmarks/http-load.ts')
// `--import` takes a URL: a bare `D:\...` path is read as the scheme `d:` on Windows.
const probeScript = pathToFileURL(join(root, 'benchmarks/http-memory-probe.ts')).href
const nodeEntry = '.meeko/output/node/index.mjs'
const host = '127.0.0.1'
/** Must match the messages of http-memory-probe.ts. */
const sampleMessage = 'meeko-benchmark:sample'
const collectMessage = 'meeko-benchmark:collect'
const scenarioPaths = { api: '/api/users', users: '/users', static: '/status.txt' } as const
type ScenarioName = keyof typeof scenarioPaths
const isScenario = (name: string): name is ScenarioName => Object.hasOwn(scenarioPaths, name)

const buildTimeoutMs = 300_000
const readyTimeoutMs = 15_000
const readyPollMs = 100
/** Time the idle server gets to settle before the sample taken as "before". */
const settleMs = 2000
/** Time the server gets to answer a request for a sample. */
const sampleTimeoutMs = 10_000
const samplePollMs = 10
const shutdownTimeoutMs = 5000
/** Margin of a load run over its own duration before it is taken as hung. */
const loadMarginMs = 30_000
const megabyte = 1024 * 1024
/** Heap of the CLI that builds each consumer, which is not measured. */
const buildHeapLimitMb = 8192
/** Interval between two readings of the server's cgroup, which disappears as soon as the server exits. */
const cgroupPollMs = 250

const { values } = parseArgs({
	options: {
		connections: { type: 'string', default: '64' },
		warmup: { type: 'string', default: '5' },
		seconds: { type: 'string', default: '10' },
		runs: { type: 'string', default: '3' },
		soak: { type: 'string' },
		pause: { type: 'string', default: '30' },
		rate: { type: 'string' },
		scenarios: { type: 'string', default: Object.keys(scenarioPaths).join(',') },
		'heap-limit': { type: 'string' },
		'memory-max': { type: 'string' },
		variant: { type: 'string', multiple: true, default: [] },
		build: { type: 'string', multiple: true, default: [] },
		consumer: { type: 'string', multiple: true, default: [] },
		rounds: { type: 'string', default: '1' },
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
	/** Requests each server answers before it stops, instead of `runs`; `null` without `--soak`. */
	soakRequests: values.soak === undefined ? null : count(values.soak, 'soak', 1),
	pauseSeconds: count(values.pause, 'pause', 0),
	/** Requests per second sent across all connections; `null` sends as fast as the server answers. */
	rate: values.rate === undefined ? null : count(values.rate, 'rate', 1),
	/** `--max-old-space-size` of the server; `null` lets V8 derive it from the memory available. */
	heapLimitMb: values['heap-limit'] === undefined ? null : count(values['heap-limit'], 'heap-limit', 16),
	/** Memory limit of the server's cgroup; `null` without one, also when it could not be applied. */
	memoryMax: null as MemoryLimit | null,
	/** Times each scenario of each target is measured, alternating the targets within a round. */
	rounds: count(values.rounds, 'rounds', 1),
	entry: values.entry,
}
const requestedMemoryMax = values['memory-max'] === undefined ? null : parseMemoryLimit(values['memory-max'])
if (requestedMemoryMax) {
	const reason = await scopeUnavailable(requestedMemoryMax)
	if (reason === null) parameters.memoryMax = requestedMemoryMax
	else process.stderr.write(`--memory-max ${requestedMemoryMax.text} needs systemd-run --user with a cgroup v2 (${reason}); measuring without a memory limit.\n`)
}
const variants: readonly ServerVariant[] = values.variant.length ? values.variant.map(parseVariant) : [{ label: '', nodeOptions: [] }]
const scenarios = values.scenarios.split(',').map((name) => {
	if (!isScenario(name)) throw new TypeError(`Unknown scenario ${name}; use ${Object.keys(scenarioPaths).join(', ')}`)
	return name
})

/** What one column of the comparison measures: a build to prepare a consumer for, or a prepared consumer. */
interface Target {
	readonly label: string
	readonly kind: 'build' | 'consumer'
	readonly directory: string
}

/** `[label=]<dir>`; without a label, a single target takes `--label` and several their folder names. */
function targetsOf(kind: Target['kind'], options: readonly string[], single: boolean): Target[] {
	return options.map((option) => {
		const separator = option.indexOf('=')
		const directory = resolve(separator > 0 ? option.slice(separator + 1) : option)
		return { kind, directory, label: separator > 0 ? option.slice(0, separator) : single ? values.label : basename(directory) }
	})
}

const given = values.build.length + values.consumer.length
// Without targets, the build of this package, as before there were several.
const targets: readonly Target[] = given ? [...targetsOf('build', values.build, given === 1), ...targetsOf('consumer', values.consumer, given === 1)] : [{ label: values.label, kind: 'build', directory: root }]
/** Each target with each variant, in that order; the variant's label follows the target's when there are several targets. */
const columns: readonly (Target & { readonly target: number; readonly nodeOptions: readonly string[] })[] = targets.flatMap((target, index) => variants.map((variant) => ({ ...target, target: index, nodeOptions: variant.nodeOptions, label: !variant.label ? target.label : targets.length === 1 ? variant.label : `${target.label}/${variant.label}` })))
const repeated = columns.map((target) => target.label).find((label, index, labels) => labels.indexOf(label) !== index)
if (repeated !== undefined) throw new TypeError(`Two targets are labelled ${repeated}; name them with label=<dir>`)

interface ServerSample {
	readonly at: number
	readonly rss: number
	readonly heapUsed: number
	readonly heapTotal: number
	readonly external: number
	readonly heapSizeLimit: number
	/** User and system time of the server process since it started. */
	readonly cpuMicroseconds: number
	/** The message this sample answers; none on those sent at an interval. */
	readonly answer?: string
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
	/** Old-space limit the server ran with, given or derived by V8. */
	readonly heapSizeLimit: number
}

/** The server's cgroup under `--memory-max`, read after the pause or, if the server died, at its last reading. */
interface CgroupReport {
	readonly memoryMax: string
	/** `null` when the server exited before the first reading. */
	readonly peakMb: number | null
	readonly events: MemoryEvents
}

/** One measurement of a scenario: a fresh server, its warm-up and its runs. */
export interface ScenarioReport {
	readonly name: ScenarioName
	readonly path: string
	readonly warmup: LoadResult | null
	readonly runs: readonly LoadResult[]
	/** Medians of the runs; errors are totals and include the warm-up. */
	readonly requestsPerSecond: number
	readonly requestsPerSecondSpreadPercent: number
	/** CPU time of the server per request of the runs: unlike the rate, it hardly depends on what else the machine is doing. `null` if the server died. */
	readonly cpuMicrosecondsPerRequest: number | null
	readonly p50: number
	readonly p95: number
	readonly p99: number
	readonly non2xx: number
	readonly socketErrors: number
	readonly memoryMb: MemoryReport
	/** The memory retained along a `--soak`, first after the warm-up and then after each run; `null` without it. */
	readonly soak: { readonly checkpoints: readonly MemoryCheckpoint[]; readonly retainedMbPerMillion: number } | null
	readonly cgroup: CgroupReport | null
	/** How the server ended before it was stopped, e.g. `SIGKILL` from the OOM killer; `null` if it did not. */
	readonly serverExit: string | null
}

/** A scenario of a target over every round. */
export interface ScenarioSummary {
	readonly name: ScenarioName
	readonly path: string
	/** Median of the medians of the rounds. */
	readonly requestsPerSecond: number
	/** This target's requests per second divided by the first target's in each round; `null` for the first one. */
	readonly relativeToFirst: PairedRatio | null
	/** Median of the rounds; `null` if a server died. */
	readonly cpuMicrosecondsPerRequest: number | null
	readonly cpuRelativeToFirst: PairedRatio | null
	readonly rounds: readonly ScenarioReport[]
}

/** What `--output` holds. */
export interface HttpBenchmarkReport {
	readonly schema: 4
	readonly fixture: string
	/** Fingerprint of the files of the fixture: reports that differ in it measured different work. */
	readonly fixtureHash: string
	readonly date: string
	readonly environment: Readonly<Record<string, string | number>>
	readonly parameters: typeof parameters
	readonly targets: readonly (Target & { readonly nodeOptions: readonly string[]; readonly scenarios: readonly ScenarioSummary[] })[]
}

const megabytes = (bytes: number): number => Number((bytes / megabyte).toFixed(1))
/** The fixture is also written by PowerShell, which starts its JSON with a byte order mark. */
const withoutByteOrderMark = (text: string): string => (text.charCodeAt(0) === 0xfeff ? text.slice(1) : text)
const known = (numbers: readonly (number | null)[]): numbers is readonly number[] => !numbers.includes(null)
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

/**
 * Copies the fixture to a temporary project with a copy of `build` as its `@meekojs/meeko`, links
 * what else it depends on and builds it for Node with the CLI of `build`. A copy, not a link: Node
 * resolves the dependencies of the copy from the temporary root, which mirrors this package's, and
 * the build measured stays the one there was when the benchmark started.
 */
async function prepareConsumer(build: string): Promise<{ readonly directory: string; remove(): Promise<void> }> {
	if (!existsSync(join(build, 'dist/cli.js'))) throw new Error(`${build} is not a built @meekojs/meeko; run pnpm run build first`)
	const project = await createTempProject('http-benchmark')
	try {
		await cp(fixture, project.root, { recursive: true })
		const meeko = join(project.root, 'node_modules/@meekojs/meeko')
		await cp(join(build, 'package.json'), join(meeko, 'package.json'))
		await cp(join(build, 'dist'), join(meeko, 'dist'), { recursive: true })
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
		await promisify(execFile)(process.execPath, [join(meeko, 'dist/cli.js'), 'build', project.root], { timeout: buildTimeoutMs, env: { ...process.env, NODE_OPTIONS: `--max-old-space-size=${parameters.heapLimitMb ?? buildHeapLimitMb}` } })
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
async function measure(name: ScenarioName, consumer: string, nodeOptions: readonly string[]): Promise<ScenarioReport> {
	const port = await freePort()
	const url = `http://${host}:${port}${scenarioPaths[name]}`
	const samples: ServerSample[] = []
	const heap = parameters.heapLimitMb === null ? [] : [`--max-old-space-size=${parameters.heapLimitMb}`]
	const node = { command: process.execPath, args: ['--expose-gc', ...heap, ...nodeOptions, '--import', probeScript, resolve(consumer, parameters.entry)] }
	// `systemd-run --scope` execs the command in place: the child is Node itself, with its IPC channel.
	const { command, args } = parameters.memoryMax ? scopedCommand(parameters.memoryMax, node.command, node.args) : node
	// The NODE_OPTIONS of whoever runs the benchmark would fix the heap V8 is meant to size.
	const { NODE_OPTIONS: _, ...environment } = process.env
	const server = spawn(command, args, {
		cwd: consumer,
		env: { ...environment, NODE_ENV: 'production', MEEKO_HOST: host, MEEKO_PORT: String(port) },
		stdio: ['ignore', 'ignore', 'inherit', 'ipc'],
	})
	let cgroup: CgroupWatch | null = null
	server.on('message', (message: { meekoBenchmarkSample?: Omit<ServerSample, 'at'> }) => {
		if (message.meekoBenchmarkSample) samples.push({ at: Date.now(), ...message.meekoBenchmarkSample })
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
		if (parameters.memoryMax && server.pid !== undefined) cgroup = await watchCgroup(server.pid, cgroupPollMs)
		await sleep(settleMs)
		const last = (): ServerSample => {
			const sample = samples.at(-1)
			if (!sample) throw new Error('The server sent no memory sample')
			return sample
		}
		const alive = () => server.exitCode === null && server.signalCode === null
		/** Asks the server for a sample right now; `null` if it is gone. */
		const ask = async (message: string): Promise<ServerSample | null> => {
			if (!alive()) return null
			const previous = samples.length
			server.send(message)
			for (const deadline = Date.now() + sampleTimeoutMs; alive() && Date.now() < deadline; await sleep(samplePollMs)) {
				const answer = samples.slice(previous).find((sample) => sample.answer === message)
				if (answer) return answer
			}
			return null
		}
		/** CPU time the server spent on the measured runs: neither its start, its warm-up nor the forced collections. */
		let cpuMicroseconds = 0
		const measuredLoad = async (): Promise<LoadResult> => {
			const start = await ask(sampleMessage)
			const run = await load(url, parameters.seconds)
			const end = await ask(sampleMessage)
			cpuMicroseconds += start && end ? end.cpuMicroseconds - start.cpuMicroseconds : Number.NaN
			return run
		}
		const before = last()
		const loadStart = Date.now()
		const warmup = parameters.warmupSeconds > 0 ? await load(url, parameters.warmupSeconds) : null
		const runs: LoadResult[] = []
		const checkpoints: MemoryCheckpoint[] = []
		if (parameters.soakRequests === null) for (let run = 0; run < parameters.runs; run++) runs.push(await measuredLoad())
		else {
			let requests = 0
			const checkpoint = async () => {
				const sample = await ask(collectMessage)
				if (sample) checkpoints.push({ requests, heapUsedMb: megabytes(sample.heapUsed), rssMb: megabytes(sample.rss) })
			}
			await checkpoint()
			while (requests < parameters.soakRequests && alive()) {
				const run = await measuredLoad()
				if (run.requests === 0) throw new Error(`The server stopped answering ${url} after ${requests} requests`)
				requests += run.requests
				runs.push(run)
				await checkpoint()
			}
		}
		const afterLoad = last()
		const during = samples.filter((sample) => sample.at >= loadStart)
		await sleep(parameters.pauseSeconds * 1000)
		const afterPause = last()
		const collected = await ask(collectMessage)
		const group = await cgroup?.stop()
		const rates = runs.map((run) => run.requestsPerSecond)
		const counted = warmup ? [warmup, ...runs] : runs
		return {
			name,
			path: scenarioPaths[name],
			warmup,
			runs,
			requestsPerSecond: Math.round(median(rates)),
			requestsPerSecondSpreadPercent: Number((((Math.max(...rates) - Math.min(...rates)) / median(rates)) * 100).toFixed(1)),
			cpuMicrosecondsPerRequest: Number.isNaN(cpuMicroseconds) ? null : Number((cpuMicroseconds / total(runs.map((run) => run.requests))).toFixed(2)),
			p50: Number(median(runs.map((run) => run.p50)).toFixed(3)),
			p95: Number(median(runs.map((run) => run.p95)).toFixed(3)),
			p99: Number(median(runs.map((run) => run.p99)).toFixed(3)),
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
				heapSizeLimit: megabytes(before.heapSizeLimit),
			},
			soak: parameters.soakRequests === null ? null : { checkpoints, retainedMbPerMillion: retainedPerMillion(checkpoints) },
			cgroup: parameters.memoryMax && group ? { memoryMax: parameters.memoryMax.text, peakMb: group.peakBytes === null ? null : megabytes(group.peakBytes), events: group.events } : null,
			serverExit: alive() ? null : String(server.signalCode ?? server.exitCode),
		}
	} finally {
		await cgroup?.stop()
		await stop(server)
		process.off('exit', stopOnExit)
	}
}

/** `memory.events` counters other than zero, or `-` when the limit never acted. */
const eventsText = (events: MemoryEvents): string =>
	Object.entries(events)
		.filter(([, value]) => value > 0)
		.map(([key, value]) => `${key} ${value}`)
		.join(', ') || '-'

function row(label: string, round: number, { name, runs, requestsPerSecond, cpuMicrosecondsPerRequest, p50, p95, p99, non2xx, socketErrors, memoryMb: memory, cgroup, serverExit }: ScenarioReport): string {
	const cells = [
		label,
		round + 1,
		name,
		runs.map((run) => run.requestsPerSecond).join(' / '),
		requestsPerSecond,
		cpuMicrosecondsPerRequest ?? '?',
		p50,
		p95,
		p99,
		`${non2xx} / ${socketErrors}${serverExit === null ? '' : `, exited ${serverExit}`}`,
		`${memory.rssBefore} → ${memory.rssPeak} → ${memory.rssAfterLoad} → ${memory.rssAfterPause}`,
		`${memory.heapUsedBefore} → ${memory.heapUsedPeak} → ${memory.heapUsedAfterLoad} → ${memory.heapUsedAfterPause}`,
		memory.heapSizeLimit,
		cgroup ? `${cgroup.peakMb ?? '?'} / ${eventsText(cgroup.events)}` : '-',
	]
	return `| ${cells.join(' | ')} |`
}

const percent = (ratio: number): string => `${ratio >= 1 ? '+' : ''}${((ratio - 1) * 100).toFixed(1)} %`
const paired = (ratio: PairedRatio | null): string => (ratio === null ? ' | ' : `${percent(ratio.median)} | ${percent(ratio.minimum)} … ${percent(ratio.maximum)}`)

const prepared: { readonly directory: string; remove(): Promise<void> }[] = []
/** Measurements by target, then by scenario, one per round. */
const measured = columns.map(() => new Map<ScenarioName, ScenarioReport[]>(scenarios.map((name) => [name, []])))
try {
	const consumers: string[] = []
	for (const target of targets) {
		if (target.kind === 'consumer') consumers.push(target.directory)
		else {
			const consumer = await prepareConsumer(target.directory)
			prepared.push(consumer)
			consumers.push(consumer.directory)
		}
	}
	// The targets alternate within each round, so a drift of the machine reaches all of them alike.
	for (let round = 0; round < parameters.rounds; round++) {
		for (const name of scenarios) {
			for (const index of roundOrder(columns.length, round)) {
				const column = columns[index]!
				measured[index]!.get(name)!.push(await measure(name, consumers[column.target]!, column.nodeOptions))
			}
		}
	}
} finally {
	for (const consumer of prepared) await consumer.remove()
}

const summaries = columns.map(({ target: _, ...column }, index) => ({
	...column,
	scenarios: scenarios.map((name): ScenarioSummary => {
		const rounds = measured[index]!.get(name)!
		const first = measured[0]!.get(name)!
		const relative = (read: (round: ScenarioReport) => number | null): PairedRatio | null => {
			const own = rounds.map(read)
			const reference = first.map(read)
			return index === 0 || !known(own) || !known(reference) ? null : pairedRatio(own, reference)
		}
		const cpu = rounds.map((round) => round.cpuMicrosecondsPerRequest)
		return {
			name,
			path: scenarioPaths[name],
			requestsPerSecond: Math.round(median(rounds.map((round) => round.requestsPerSecond))),
			relativeToFirst: relative((round) => round.requestsPerSecond),
			cpuMicrosecondsPerRequest: known(cpu) ? Number(median(cpu).toFixed(2)) : null,
			cpuRelativeToFirst: relative((round) => round.cpuMicrosecondsPerRequest),
			rounds,
		}
	}),
}))
const report: HttpBenchmarkReport = {
	schema: 4,
	fixture: 'tests/fixtures/fullstack-consumer',
	fixtureHash: await directoryFingerprint(fixture),
	date: new Date().toISOString(),
	environment: { node: process.version, platform: platform(), arch: arch(), cpu: cpus()[0]?.model ?? 'unknown', cpus: cpus().length },
	parameters,
	targets: summaries,
}
const output = resolve(values.output)
await mkdir(dirname(output), { recursive: true })
await writeFile(output, `${JSON.stringify(report, null, '\t')}\n`)

/** One row per `--soak`: what each server retained after every run, and how fast it grew. */
function soakTable(): string[] {
	if (parameters.soakRequests === null) return []
	const rows = summaries.flatMap((target) =>
		target.scenarios.flatMap((scenario) =>
			scenario.rounds.map(({ soak }, round) => {
				const checkpoints = soak?.checkpoints ?? []
				return `| ${target.label} | ${round + 1} | ${scenario.name} | ${checkpoints.at(-1)?.requests ?? 0} | ${checkpoints.map((checkpoint) => checkpoint.heapUsedMb).join(' → ')} | ${checkpoints.map((checkpoint) => checkpoint.rssMb).join(' → ')} | ${soak?.retainedMbPerMillion ?? ''} |`
			}),
		),
	)
	return ['| Target | Round | Scenario | Requests | Heap MB after each collection | RSS MB after each collection | Heap retained, MB per million requests |', '| --- | --- | --- | --- | --- | --- | --- |', ...rows, '']
}

const pace = parameters.rate === null ? 'as fast as answered' : `${parameters.rate} req/s`
const all = summaries.flatMap((target) => target.scenarios.flatMap((scenario) => scenario.rounds))
process.stdout.write(
	[
		`${columns.map((column) => column.label).join(' vs ')}: Node ${process.version}, heap ${parameters.heapLimitMb === null ? 'sized by V8' : `${parameters.heapLimitMb} MB`}, ${parameters.memoryMax ? `cgroup of ${parameters.memoryMax.text} without swap` : 'no memory limit'}, ${parameters.connections} connections, ${pace}, warm-up ${parameters.warmupSeconds} s, ${parameters.soakRequests === null ? `${parameters.runs} × ${parameters.seconds} s` : `runs of ${parameters.seconds} s up to ${parameters.soakRequests} requests`}, pause ${parameters.pauseSeconds} s, ${parameters.rounds} round(s)`,
		'',
		'| Target | Round | Scenario | req/s per run | req/s median | CPU µs/request | p50 ms | p95 ms | p99 ms | non-2xx / socket errors | RSS MB: before → peak → after load → after pause | Heap used MB: before → peak → after load → after pause | Heap limit MB | cgroup peak MB / memory.events |',
		'| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |',
		...Array.from({ length: parameters.rounds }, (_, round) => summaries.flatMap((target) => target.scenarios.map((scenario) => row(target.label, round, scenario.rounds[round]!)))).flat(),
		'',
		'| Target | Scenario | req/s median of the rounds | vs first target, median of the rounds | range of the rounds | CPU µs/request | vs first target | range of the rounds |',
		'| --- | --- | --- | --- | --- | --- | --- | --- |',
		...summaries.flatMap((target) => target.scenarios.map((scenario) => `| ${target.label} | ${scenario.name} | ${scenario.requestsPerSecond} | ${paired(scenario.relativeToFirst)} | ${scenario.cpuMicrosecondsPerRequest ?? '?'} | ${paired(scenario.cpuRelativeToFirst)} |`)),
		'',
		...soakTable(),
		...(parameters.memoryMax ? ['The RSS also counts file pages shared with other processes, such as the Node binary, so it can exceed the peak of the cgroup; that peak is what the limit of a container applies to.', ''] : []),
		`Report: ${output}`,
		'',
	].join('\n'),
)
// A run with failed requests measures something else: make it visible to whoever scripts this.
if (all.some((scenario) => scenario.non2xx > 0 || scenario.socketErrors > 0 || scenario.serverExit !== null)) {
	process.stderr.write('Some requests failed; see non2xx, statuses and socketErrors in the report.\n')
	process.exitCode = 1
}
