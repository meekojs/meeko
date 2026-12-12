// The shards of the UI browser job run on separate runners: a file that none of them picks is never
// tested, and nothing else would notice.
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'

import { assignShards, browserTestFiles, buildWeights, parseShard, readWeights, siteBuildSeconds, sitesRead, updatedWeights } from './ui-browser-shards.mjs'

const repository = new URL('../', import.meta.url)
const script = fileURLToPath(new URL('ui-browser-shards.mjs', import.meta.url))
const load = (files, weights) => files.reduce((sum, file) => sum + weights[file], 0)

for (const total of [1, 3, 5]) {
	test(`${total} shard(s) list every browser test file exactly once`, () => {
		const listed = Array.from({ length: total }, (_, index) => {
			const result = spawnSync(process.execPath, [script, `${index + 1}/${total}`, '--list'], { encoding: 'utf8', timeout: 30_000 })
			assert.equal(result.status, 0, result.stderr)
			return result.stdout.split('\n').filter(Boolean)
		})
		assert.deepEqual(listed.flat().sort(), browserTestFiles())
	})
}

test('the heaviest files are spread so that every shard carries a similar load', () => {
	const weights = { a: 60, b: 40, c: 40, d: 20, e: 20 }
	const shards = assignShards(Object.keys(weights), weights, 3)
	assert.deepEqual(
		shards.map((files) => load(files, weights)),
		[60, 60, 60],
	)
})

test('a file without a weight counts as the median and the order of the files does not change the result', () => {
	const weights = { a: 90, b: 10, c: 50 }
	const shards = assignShards(['new', 'c', 'b', 'a'], weights, 2)
	assert.deepEqual(shards, [
		['a', 'b'],
		['c', 'new'],
	])
	assert.deepEqual(assignShards(['a', 'b', 'c', 'new'], weights, 2), shards)
})

test('more shards than files leaves the extra shards empty', () => {
	assert.deepEqual(assignShards(['a'], { a: 1 }, 3), [['a'], [], []])
})

for (const value of ['0/3', '4/3', '1/0', 'bad', undefined]) {
	test(`the shard ${value} is rejected`, () => {
		assert.throws(() => parseShard(value), /index\/total/)
	})
}

test('every weight belongs to a file of the suite', () => {
	const stale = Object.keys(readWeights()).filter((file) => !existsSync(new URL(file, repository)))
	assert.deepEqual(stale, [], 'remove the weights of the files that no longer exist')
})

test('each shard builds only the sites that its own files read, and the build counts in its load', () => {
	const files = browserTestFiles()
	const shards = assignShards(files, readWeights(), 3, buildWeights(files))
	const listed = Array.from({ length: 3 }, (_, index) =>
		spawnSync(process.execPath, [script, `${index + 1}/3`, '--list', '--sites'], { encoding: 'utf8', timeout: 30_000 })
			.stdout.split('\n')
			.filter(Boolean),
	)
	assert.deepEqual(
		listed,
		shards.map((shard) => sitesRead(shard)),
		'the script lists the same sites',
	)
	assert.deepEqual([...new Set(listed.flat())].sort(), Object.keys(siteBuildSeconds), 'every site has a known cost')
	const weights = readWeights()
	const loads = shards.map((shard) => shard.reduce((sum, file) => sum + (weights[file] ?? 0), 0) + sitesRead(shard).reduce((sum, site) => sum + siteBuildSeconds[site], 0))
	assert.ok(Math.max(...loads) - Math.min(...loads) <= Math.max(...Object.values(weights)), `the load of the shards is level: ${loads}`)
})

test('a site is built only for the files that read its output', () => {
	const root = mkdtempSync(join(tmpdir(), 'ui-shards-'))
	try {
		mkdirSync(join(root, 'apps/a'), { recursive: true })
		writeFileSync(join(root, 'apps/a/package.json'), JSON.stringify({ name: 'site-a' }))
		writeFileSync(join(root, 'reads.mjs'), "readFile('../../apps/a/.meeko/output/index.js')")
		writeFileSync(join(root, 'runs.mjs'), "startDevServer({ root: '../../apps/a/' })")
		const rootUrl = new URL(`file://${root}/`)
		assert.deepEqual(sitesRead(['reads.mjs', 'runs.mjs'], rootUrl), ['site-a'])
		assert.deepEqual(sitesRead(['runs.mjs'], rootUrl), [])
		mkdirSync(join(root, 'apps/a/tests'))
		writeFileSync(join(root, 'apps/a/tests/own.e2e.mjs'), "spawn(node, [cli, 'start'])")
		assert.deepEqual(sitesRead(['apps/a/tests/own.e2e.mjs'], rootUrl), ['site-a'], 'the tests of a site serve its output')
	} finally {
		rmSync(root, { recursive: true, force: true })
	}
})

test('the weights are the mean of the durations of the runs, keep what was not observed and drop what no longer exists', () => {
	const current = { a: 10, b: 20, gone: 5 }
	const reports = [{ a: 30, c: 0.2 }, { a: 50 }]
	assert.deepEqual(updatedWeights(current, reports, ['a', 'b', 'c']), { a: 40, b: 20, c: 1 })
})

test('--durations writes the seconds of every file of the shard through the reporter', () => {
	const root = mkdtempSync(join(tmpdir(), 'ui-durations-'))
	try {
		writeFileSync(join(root, 'one.e2e.mjs'), "import test from 'node:test'\ntest('wait', () => new Promise((done) => setTimeout(done, 250)))\n")
		const reporter = new URL('ui-browser-durations-reporter.mjs', import.meta.url).href
		const result = spawnSync(process.execPath, ['--test', '--test-reporter=spec', '--test-reporter-destination=stdout', `--test-reporter=${reporter}`, '--test-reporter-destination=durations.json', 'one.e2e.mjs'], { cwd: root, encoding: 'utf8', env: { ...process.env, NODE_TEST_CONTEXT: undefined }, timeout: 30_000 })
		assert.equal(result.status, 0, result.stdout + result.stderr)
		const durations = JSON.parse(readFileSync(join(root, 'durations.json'), 'utf8'))
		assert.deepEqual(Object.keys(durations), ['one.e2e.mjs'])
		assert.ok(durations['one.e2e.mjs'] >= 0.2)
	} finally {
		rmSync(root, { recursive: true, force: true })
	}
})
