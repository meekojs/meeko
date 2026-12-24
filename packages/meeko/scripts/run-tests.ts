import { spawnSync } from 'node:child_process'
import { globSync, readFileSync } from 'node:fs'
import { availableParallelism } from 'node:os'

// `bun scripts/run-tests.ts` runs the suite with `bun test`, and `node scripts/run-tests.ts` with
// `node --test`, which is what the users of Meeko have. Each test file runs isolated from the others
// (its own global in Bun, its own process in Node), so files without shared resources run in
// parallel. Those that bind fixed ports, launch Chrome or start development servers run one after
// another, as before: they compete for ports, memory and CPU.

// Cada shard vive en su propio runner: las pruebas conservan su aislamiento por archivo.
const shard = process.env.MEEKO_TEST_SHARD
if (shard && (!/^[1-9]\d*\/[1-9]\d*$/.test(shard) || Number(shard.split('/')[0]) > Number(shard.split('/')[1]))) {
	throw new Error('MEEKO_TEST_SHARD must have the form index/total, with 1 <= index <= total')
}

/**
 * Parallel processes; `MEEKO_TEST_CONCURRENCY=1` runs every file in series. Bun gets at least two from 4 cores up, which
 * is what the Windows runners of CI have: there it cuts this group by about a quarter (#866). Node is not measured.
 */
const cores = availableParallelism()
const minimum = process.versions.bun && cores >= 4 ? 2 : 1
const concurrency = Number(process.env.MEEKO_TEST_CONCURRENCY ?? Math.max(minimum, Math.min(4, Math.floor(cores / 4))))
if (!Number.isInteger(concurrency) || concurrency < 1) throw new Error('MEEKO_TEST_CONCURRENCY must be a positive integer')

// `./`: without it, `bun test` takes the path for a filter.
const files = globSync('tests/*.test.ts')
	.sort()
	.map((file) => `./${file}`)
if (files.length === 0) throw new Error('No core test files found')

/** What makes a file share resources with others: a fixed port, Chrome, or a development or production server. */
const shared = /\b(?:port|PORT)\b[^\n]{0,40}\b\d{4,5}\b|localhost:\d{4,5}|chromium\.launch|startDevelopmentServer|createDevServer|meeko dev\b|\bspawn\(/
const serial = files.filter((file) => shared.test(readFileSync(file, 'utf8')))
const parallel = files.filter((file) => !serial.includes(file))

function run(list: readonly string[], processes: number): number {
	if (list.length === 0) return 0
	const runner = process.versions.bun
		? // Without a limit of its own a test has 5 s, and `node --test` gives none.
			['test', '--timeout=120000', processes > 1 ? `--parallel=${processes}` : '--isolate', ...(shard ? [`--shard=${shard}`] : [])]
		: ['--import', 'tsx', '--test', `--test-concurrency=${processes}`, ...(shard ? [`--test-shard=${shard}`] : [])]
	const result = spawnSync(process.execPath, [...runner, ...list], {
		stdio: 'inherit',
		windowsHide: true,
		timeout: 60 * 60 * 1000,
	})
	if (result.error) throw result.error
	return result.status ?? 1
}

// Both groups run even when the first fails, so one run reports every failure.
const statuses = [run(parallel, concurrency), run(serial, 1)]
process.exit(statuses.find((status) => status !== 0) ?? 0)
