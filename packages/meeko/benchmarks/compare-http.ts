// Applies the `requests/s` budgets to a report of benchmarks/http.ts with several targets: compares
// `--target` with the first one by their paired ratio, and prints the rest, such as a second copy
// of the first build, as the noise of the machine:
//   node --import tsx benchmarks/compare-http.ts --report .meeko/performance/http.json --target change
// It fails on a regression whose budget is not `informational`.
import { appendFile, readFile } from 'node:fs/promises'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { parseArgs } from 'node:util'

import type { HttpBenchmarkReport } from './http'
import type { PairedRatio } from './http-statistics'
import type { PairedRates } from './performance-budget'

import { comparePairedRates, enforcedRegressions, performanceBudgets } from './performance-budget'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const { values } = parseArgs({
	options: {
		report: { type: 'string', default: resolve(root, '.meeko/performance/http.json') },
		budgets: { type: 'string', default: resolve(root, 'benchmarks/performance-budgets.json') },
		target: { type: 'string' },
		/** File the table is also added to, such as the summary of a GitHub Actions job. */
		summary: { type: 'string' },
	},
})
const report = JSON.parse(await readFile(values.report, 'utf8')) as HttpBenchmarkReport
const budgets = performanceBudgets(JSON.parse(await readFile(values.budgets, 'utf8')))
const [first, ...others] = report.targets
const checked = values.target ?? others.at(-1)?.label
if (!first || !others.some((target) => target.label === checked)) throw new TypeError(`The report has no target ${checked ?? ''} to compare with its first one`)

const percent = (ratio: number): string => `${ratio >= 1 ? '+' : ''}${((ratio - 1) * 100).toFixed(1)} %`
const range = ({ median, minimum, maximum }: PairedRatio): string => `${percent(median)} | ${percent(minimum)} … ${percent(maximum)}`
const rows: string[] = []
for (const target of others) {
	const scenarios = target.scenarios.map(({ name, requestsPerSecond, relativeToFirst }): PairedRates => ({ name, requestsPerSecond, relativeToFirst: relativeToFirst! }))
	const results = comparePairedRates(scenarios, budgets)
	for (const [index, { metric, ratio, budget, status }] of results.entries()) {
		const cpu = target.scenarios[index]!.cpuRelativeToFirst
		const verdict = target.label !== checked ? 'noise reference' : budget.informational ? `${status} (informational)` : status
		rows.push(`| ${target.label} / ${first.label} | ${metric} | ${range(ratio)} | ${cpu ? range(cpu) : '? | ?'} | -${budget.increasePercent} % | ${verdict} |`)
	}
	if (target.label === checked && enforcedRegressions(results).length) process.exitCode = 1
}
const table = [
	`Requests per second against ${first.label}, paired in ${report.parameters.rounds} alternating rounds on ${report.environment.cpu} (fixture ${report.fixtureHash.slice(0, 12)}):`,
	'',
	'| Targets | Metric | req/s | Range of the rounds | CPU per request | Range of the rounds | Budget | Result |',
	'| --- | --- | --- | --- | --- | --- | --- | --- |',
	...rows,
	'',
].join('\n')
process.stdout.write(table)
if (values.summary) await appendFile(values.summary, table)
