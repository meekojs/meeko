// The browser tests of the sites read the build of some applications. Nothing builds them for those tests but the
// job that runs them, and a failure there only shows up after the rest of a 45-minute job.
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join, matchesGlob } from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'

const repository = new URL('../', import.meta.url)
const read = (path: string) => readFileSync(new URL(path, repository), 'utf8').replaceAll('\r\n', '\n')

/** The `site-browser` job of ci.yml. */
function siteBrowserJob() {
	const job = read('.github/workflows/ci.yml')
		.split('\n  site-browser:\n')[1]
		?.split(/\n {2}(?:#|[\w-]+:)/)[0]
	assert.ok(job, 'the workflow keeps the site-browser job')
	return job
}

/** The text of a step of the workflow, up to the next step. */
function stepOf(workflow: string, name: string) {
	const start = workflow.indexOf(`- name: ${name}\n`)
	assert.notEqual(start, -1, `the workflow has a step named ${name}`)
	const end = workflow.indexOf('\n      - ', start)
	return end === -1 ? workflow.slice(start) : workflow.slice(start, end)
}

test('the browser job of the sites builds every application whose output their tests read before it runs them', () => {
	const job = siteBrowserJob()
	const suites = [...job.matchAll(/bun run --filter (meeko-[\w-]+) test:e2e/g)].map((match) => match[1])
	const manifestOf = (app: string) => JSON.parse(read(`apps/${app}/package.json`))
	const sites = readdirSync(new URL('apps/', repository)).filter((app) => suites.includes(manifestOf(app).name))
	assert.equal(sites.length, suites.length, 'every suite is of an application')
	// The tests serve the output of the site itself; a test may read the one of another too.
	const applications = new Set(
		sites.flatMap((app) => [
			app,
			...readdirSync(new URL(`apps/${app}/tests/`, repository))
				.filter((file) => file.endsWith('.e2e.ts'))
				.flatMap((file) => [...read(`apps/${app}/tests/${file}`).matchAll(/apps\/([\w-]+)\/\.meeko\/output/g)].map((match) => match[1]!)),
		]),
	)
	assert.ok(applications.has('i18n') && applications.has('ui'))
	const build = stepOf(job, 'Build the sites')
	for (const app of applications) assert.ok(build.includes(`bun run --filter ${manifestOf(app).name} build`), `the job builds apps/${app}`)
	assert.ok(job.indexOf('Build the sites') < job.indexOf(' test:e2e'))
	assert.doesNotMatch(build, /^ {8}if:/m, 'every part of the matrix builds them')
})

test('the parts of the browser job of the sites run every suite, and every file of the UI one, exactly once', () => {
	const job = siteBrowserJob()
	assert.match(job, /^ {6}fail-fast: false$/m)
	assert.match(job, /^ {8}shard: \[1, 2, 3\]$/m)
	assert.match(job, /name: meeko-site-browser-logs-\$\{\{ matrix\.shard \}\}\n/, 'each part uploads its own artifact')
	assert.deepEqual(
		[...job.matchAll(/bun run --filter (meeko-[\w-]+) test:e2e/g)].map((match) => match[1]),
		['meeko-i18n-site', 'meeko-ui-site'],
	)
	// The i18n suite is whole, in one part.
	assert.match(stepOf(job, 'i18n public site E2E'), /^ {8}if: matrix\.shard == 1$/m)
	// The UI one is split by files among all the parts, each with its log folder: the i18n step does not run in all.
	const ui = stepOf(job, 'UI public site E2E')
	assert.doesNotMatch(ui, /^ {8}if:/m)
	assert.match(ui, /^ {10}MEEKO_E2E_FLAGS: --test-shard=\$\{\{ matrix\.shard \}\}\/3$/m)
	assert.match(ui, /New-Item -ItemType Directory -Force \.meeko\/ci-logs[\s\S]*Tee-Object/)
})

// A script that ignored the variable would run the whole suite in every part; one that lost files would skip them.
test('the test:e2e script of apps/ui runs each file in one shard, and every file without shards', () => {
	const parent = fileURLToPath(new URL('.meeko/', repository))
	mkdirSync(parent, { recursive: true })
	const fixture = mkdtempSync(join(parent, 'e2e-shards-'))
	const files = readdirSync(new URL('apps/ui/tests/', repository)).filter((file) => file.endsWith('.e2e.ts'))
	const environment = { ...process.env }
	delete environment.NODE_TEST_CONTEXT
	delete environment.MEEKO_E2E_FLAGS
	const executed = (flags?: string) => {
		writeFileSync(join(fixture, 'executed.txt'), '')
		const env = flags ? { ...environment, MEEKO_E2E_FLAGS: flags } : environment
		const result = spawnSync(process.execPath, ['run', 'test:e2e'], { cwd: fixture, env, timeout: 30_000, encoding: 'utf8' })
		assert.equal(result.status, 0, result.error?.message ?? `${result.stdout}\n${result.stderr}`)
		return readFileSync(join(fixture, 'executed.txt'), 'utf8').split('\n').filter(Boolean)
	}
	try {
		const { scripts } = JSON.parse(read('apps/ui/package.json'))
		writeFileSync(join(fixture, 'package.json'), JSON.stringify({ type: 'module', scripts: { 'test:e2e': scripts['test:e2e'] } }))
		mkdirSync(join(fixture, 'tests'))
		for (const file of files) writeFileSync(join(fixture, 'tests', file), `import { appendFileSync } from 'node:fs'; appendFileSync('executed.txt', '${file}\\n')`)
		assert.deepEqual(executed().sort(), [...files].sort())
		const shards = [1, 2, 3].map((shard) => executed(`--test-shard=${shard}/3`))
		assert.ok(shards.every((shard) => shard.length > 0 && shard.length < files.length))
		assert.deepEqual(shards.flat().sort(), [...files].sort())
	} finally {
		rmSync(fixture, { recursive: true, force: true })
	}
})

test('each matrix of shards runs every shard of its total', () => {
	for (const file of ['ci.yml', 'publish.yml']) {
		const workflow = read(`.github/workflows/${file}`)
		for (const [, list, rest] of workflow.matchAll(/\n {8}shard: \[([\d, ]+)\]\n([\s\S]*?)(?=\n {2}[\w-]+:\n|$)/g)) {
			const shards = list!.split(', ').map(Number)
			const totals = new Set([...rest!.matchAll(/\$\{\{ matrix\.shard \}\}\/(\d+)/g)].map((match) => Number(match[1])))
			assert.deepEqual([...totals], [shards.length], `${file}: shards ${list}`)
			assert.deepEqual(
				shards,
				shards.map((_, index) => index + 1),
			)
		}
	}
})

test('the required CI test check waits for every parallel test job and for the path filter', () => {
	const workflow = read('.github/workflows/ci.yml')
	const gate = workflow.split('\n  test:\n')[1]?.split('\n  performance:\n')[0]
	assert.ok(gate, 'the workflow keeps the required test check')
	assert.match(gate, /needs: \[changes, core-tests, core-browser, site-browser, checks, test-support, verify, runtimes, postgres-integration, database-browser, web-quality, changelog\]/)
	assert.match(gate, /if: always\(\)/)
	for (const result of ['changes', 'core-tests', 'core-browser', 'site-browser', 'checks', 'test-support', 'verify', 'runtimes', 'postgres-integration', 'database-browser', 'web-quality', 'changelog']) {
		const variable = gate.match(new RegExp(`(\\w+): \\$\\{\\{ needs\\.${result}\\.result \\}\\}`))?.[1]
		assert.ok(variable, `${result} must contribute to the test result`)
		if (result !== 'changes') assert.match(gate, new RegExp(`for job in [^;]*\\b${variable}\\b`), `the gate checks ${variable}`)
	}
	// A job skipped by the path filter passes; a failed or cancelled one does not. The filter itself must succeed:
	// if it fails every other job is skipped, and `test` would turn green without having tested anything.
	assert.match(gate, /test "\$CHANGES" = success/)
	assert.match(gate, /success \| skipped\) ;;/)
})

/** The outputs of the `changes` job that are true for a pull request with these files, as `paths-filter` decides them. */
function outputsFor(workflow: string, files: readonly string[]): Set<string> {
	const job = workflow.split('\n  changes:\n')[1]!.split('\n  core-tests:\n')[0]!
	const patterns = new Map<string, string[]>()
	let current: string[] = []
	for (const line of job.split('filters: |\n')[1]!.split('\n')) {
		const name = /^ {12}(\w+):/.exec(line)?.[1]
		if (name) patterns.set(name, (current = []))
		const item = /^ {14}- (?:'(.+)'|\*(\w+))$/.exec(line)
		if (item) current.push(...(item[1] === undefined ? patterns.get(item[2]!)! : [item[1]]))
	}
	const matches = (name: string) => {
		const [excluded, included] = [true, false].map((negative) => patterns.get(name)!.filter((pattern) => pattern.startsWith('!') === negative))
		return files.some((file) => included!.some((pattern) => matchesGlob(file, pattern)) && !excluded!.some((pattern) => matchesGlob(file, pattern.slice(1))))
	}
	const outputs = [...job.matchAll(/^ {6}(\w+): \$\{\{ github\.event_name != 'pull_request' (.*)\}\}$/gm)]
	return new Set(outputs.filter(([, , condition]) => [...condition!.matchAll(/steps\.filter\.outputs\.(\w+)/g)].some((match) => matches(match[1]!))).map((match) => match[1]!))
}

test('a pull request runs only the jobs that its files can break', () => {
	const workflow = read('.github/workflows/ci.yml')
	for (const [file, expected] of [
		// The sites and the documentation do not run the tests of the core.
		['apps/dashboard/app/pages/index.meeko', ['checks', 'web']],
		['apps/ui/app/pages/index.meeko', ['checks', 'sites', 'web']],
		['packages/docs/src/docs.css', ['checks', 'sites', 'web']],
		['packages/docs-content/src/content/api-groups.ts', ['checks', 'sites', 'web']],
		// The core runs everything but the publication, the sites included: they use the one of the workspace.
		['packages/meeko/src/cli.ts', ['checks', 'core', 'performance', 'runtimes', 'sites', 'verify']],
		['packages/meeko/tests/cli-cwd.test.ts', ['checks', 'core', 'verify']],
		// The base of Lighthouse changes what the sites are measured against.
		['packages/meeko/lighthouse.json', ['checks', 'core', 'sites', 'verify']],
		['packages/create-meeko/src/index.ts', ['checks', 'core', 'verify']],
		['docs/testing.md', ['prose']],
		['plugins/meeko/skills/meeko/SKILL.md', ['checks']],
		['bun.lock', ['changelog', 'checks', 'core', 'performance', 'publish', 'runtimes', 'sites', 'verify', 'web']],
	] as const)
		assert.deepEqual([...outputsFor(workflow, [file])].sort(), expected, file)
	// One file of the core among those of a site is enough.
	assert.ok(outputsFor(workflow, ['apps/ui/app/app.meeko', 'packages/meeko/src/cli.ts']).has('core'))
})

test('the PostgreSQL job gives the database to the whole suites that need it', () => {
	const job = read('.github/workflows/ci.yml')
		.split('\n  postgres-integration:\n')[1]
		?.split(/\n {2}(?:#|[\w-]+:)/)[0]
	assert.ok(job, 'the workflow keeps the postgres-integration job')
	// Without DATABASE_URL the database tests are skipped and the job would pass without testing anything.
	assert.match(job, /^ {4}env:\n {6}DATABASE_URL: postgresql:\/\/\S+@127\.0\.0\.1:5432\/\w+$/m)
	assert.match(job, /^ {8}image: postgres:17$/m)
	assert.match(job, /--health-cmd "pg_isready /)
	assert.deepEqual(
		[...job.matchAll(/bun run --filter (meeko-[\w-]+) test\b/g)].map((match) => match[1]),
		['meeko-docs-content', 'meeko-dashboard', 'meeko-site'],
	)
	assert.doesNotMatch(job, /test:e2e/)
})

test('the browser suites that need a database get one with published documentation', () => {
	const job = read('.github/workflows/ci.yml')
		.split('\n  database-browser:\n')[1]
		?.split(/\n {2}(?:#|[\w-]+:)/)[0]
	assert.ok(job, 'the workflow keeps the database-browser job')
	// Without DATABASE_URL these tests are skipped and the job would pass without testing anything.
	assert.match(job, /^ {4}env:\n {6}DATABASE_URL: postgresql:\/\/\S+@127\.0\.0\.1:5432\/\w+$/m)
	assert.match(job, /^ {4}if: needs\.changes\.outputs\.web == 'true' \|\| needs\.changes\.outputs\.sites == 'true'$/m)
	assert.deepEqual(
		[...job.matchAll(/bun run --filter (meeko-[\w-]+) test:e2e/g)].map((match) => match[1]),
		['meeko-site', 'meeko-dashboard'],
	)
	assert.ok(job.indexOf('support/seed-site.ts') < job.indexOf('test:e2e'), 'the documentation is published before the suites')
	// Every suite of apps/i18n that reads DATABASE_URL, which `site-browser` does not define.
	const suites = readdirSync(new URL('apps/i18n/tests/', repository)).filter((file) => file.endsWith('.e2e.ts') && read(`apps/i18n/tests/${file}`).includes('DATABASE_URL'))
	assert.deepEqual(
		[...job.matchAll(/apps\/i18n\/tests\/([\w-]+\.e2e\.ts)/g)].map((match) => match[1]),
		suites.sort(),
	)
})

test('the PostgreSQL job runs for the sites, the documentation and the server of the core', () => {
	const workflow = read('.github/workflows/ci.yml')
	assert.match(workflow, /\n {2}postgres-integration:\n(?: {4}.*\n)*? {4}if: needs\.changes\.outputs\.web == 'true' \|\| needs\.changes\.outputs\.runtimes == 'true'\n/)
	for (const [file, runs] of [
		['apps/dashboard/server/runtime.ts', true],
		['apps/meeko/server/content/mcp.ts', true],
		['packages/docs-content/src/db/pool.ts', true],
		['packages/meeko/src/server/index.ts', true],
		['bun.lock', true],
		['docs/testing.md', false],
		['packages/create-meeko/src/index.ts', false],
	] as const) {
		const outputs = outputsFor(workflow, [file])
		assert.equal(outputs.has('web') || outputs.has('runtimes'), runs, file)
	}
})

test('the checks that read the sites run when `verify`, which includes them, is skipped', () => {
	const step = stepOf(read('.github/workflows/ci.yml'), 'Design tokens and agent skill')
	assert.match(step, /if: needs\.changes\.outputs\.verify != 'true'\n {8}run: bun run design:check && bun run skill:check/)
})

test('the tests of scripts/ run on the Ubuntu runner of test-support, which includes the Linux regressions of ci:local', () => {
	const workflow = read('.github/workflows/ci.yml')
	const job = workflow.split('\n  test-support:\n')[1]?.split(/\n {2}[\w-]+:\n/)[0]
	assert.ok(job, 'the workflow keeps the test-support job')
	assert.match(job, /os: \[windows-latest, ubuntu-24\.04\]/)
	assert.match(stepOf(job, 'Scripts tests'), /if: runner\.os == 'Linux'\n {8}run: bun run test:scripts/)
})

test('the checks that main requires report on every pull request', () => {
	const workflow = read('.github/workflows/ci.yml')
	/** The text of a job, up to the next one. */
	const job = (name: string) => workflow.slice(workflow.indexOf(`\n  ${name}:\n`) + 1).split(/\n {2}[\w-]+:\n/)[0]!
	// No workflow-level path filter: a required check of a workflow that never starts is never reported.
	assert.doesNotMatch(workflow.slice(0, workflow.indexOf('\njobs:\n')), /^\s+paths(?:-ignore)?:/m)
	assert.match(job('test'), /^ {4}if: always\(\)$/m)
	// `redis-integration` is required too: the job always starts and only its steps follow the filter.
	assert.doesNotMatch(job('redis-integration'), /^ {4}if:/m)
	assert.match(job('redis-integration'), /if: needs\.changes\.outputs\.runtimes == 'true'/)
})

test('a pull request runs the verification once: publish.yml does not run on pull_request', () => {
	assert.doesNotMatch(read('.github/workflows/publish.yml'), /^\s+pull_request:/m)
	assert.match(read('.github/workflows/ci.yml'), /^ {2}pull_request:$/m)
})

test('workspace setup keeps frozen installs and reusable build/cache behind explicit inputs', () => {
	const action = read('.github/actions/setup-workspace/action.yml')
	assert.match(action, /oven-sh\/setup-bun@[0-9a-f]{40} # v2\./)
	assert.match(read('package.json'), /"packageManager": "bun@\d+\.\d+\.\d+"/)
	assert.match(action, /bun-version-file: package\.json/, 'CI installs the Bun version declared by the workspace')
	assert.match(action, /actions\/setup-node@[0-9a-f]{40} # v7\./)
	assert.match(action, /node-version: '24'/)
	assert.match(action, /bun install --frozen-lockfile/)
	assert.match(action, /if: inputs\.build == 'true'\n {6}uses: \.\/\.github\/actions\/build-workspace/)
	for (const name of ['ci', 'publish']) {
		assert.match(read(`.github/workflows/${name}.yml`), /uses: \.\/\.github\/actions\/setup-workspace/)
	}
})

test('Bun downloads the packages to the drive of the repository instead of restoring a cache', () => {
	const action = read('.github/actions/setup-workspace/action.yml')
	assert.doesNotMatch(action, /install\/cache|bun-cache\n/, 'restoring the packages takes longer than downloading them')
	const cacheDir = action.indexOf("BUN_INSTALL_CACHE_DIR=$(Join-Path $env:RUNNER_TEMP 'bun-cache')")
	assert.ok(cacheDir > 0, 'on Windows the default folder is on the slow drive')
	assert.ok(cacheDir < action.indexOf('bun install --frozen-lockfile'), 'the folder is set before installing')
})

test('the Turborepo cache is saved only by a job that builds, and restored by all', () => {
	const setup = read('.github/actions/setup-workspace/action.yml')
	const build = read('.github/actions/build-workspace/action.yml')
	// `actions/cache` would save in the last step of every job, and the first to finish (one that built nothing) would own the key.
	assert.doesNotMatch(setup, /uses: actions\/cache@[^\n]*\n {6}with:\n {8}path: \.turbo/)
	assert.match(setup, /uses: actions\/cache\/restore@[0-9a-f]{40}[^\n]*\n {6}with:\n {8}path: \.turbo/)
	assert.match(setup, /turbo-cache-key: \$\{\{ steps\.turbo\.outputs\.key \}\}\$\{\{ github\.sha \}\}/)
	assert.match(build, /uses: actions\/cache\/save@[0-9a-f]{40}[^\n]*\n {6}with:\n {8}key: \$\{\{ inputs\.turbo-cache-key \}\}\n {8}path: \.turbo/)
})

test('npm OIDC publication cannot invoke workspace setup or build code', () => {
	const workflow = read('.github/workflows/publish.yml')
	const publish = workflow.split('\n  publish:\n')[1]?.split('\n  github-release:\n')[0]
	assert.ok(publish, 'the isolated npm publish job exists')
	assert.match(publish, /id-token: write/)
	assert.doesNotMatch(publish, /setup-workspace|setup-bun|\bbun (?:run|install|pm)\b|build-workspace/)
	assert.match(publish, /actions\/setup-node@[0-9a-f]{40} # v7\./)
})

test('the notice of the npm approval can neither publish nor hold the publication', () => {
	const workflow = read('.github/workflows/publish.yml')
	/** The text of a job, up to the next one. */
	const job = (name: string) => {
		const text = workflow.split(`\n  ${name}:\n`)[1]?.split(/\n {2}[\w-]+:\n/)[0]
		assert.ok(text, `the workflow keeps the ${name} job`)
		return text
	}
	for (const name of ['request-approval', 'close-approval-request']) {
		assert.match(job(name), /permissions:\n {6}issues: write\n {4}steps:/, name)
		assert.match(job(name), /if: github\.ref_type == 'tag'/, name)
	}
	// `gh issue list --author app/github-actions` finds nothing: the notice would be duplicated and never closed.
	for (const name of ['request-approval', 'close-approval-request']) assert.match(job(name), /gh issue list --state open --author 'github-actions\[bot\]'/, name)
	for (const name of ['publish', 'github-release']) assert.doesNotMatch(job(name), /needs:.*approval/, name)
})

test('verify shards use prepared artifacts after the shared build', () => {
	for (const name of ['ci', 'publish']) {
		const workflow = read(`.github/workflows/${name}.yml`)
		const verify = workflow.split('\n  verify:\n')[1]?.split(/\n {2}[\w-]+:\n/)[0]
		assert.ok(verify, `${name} keeps the verify job`)
		assert.match(verify, /uses: \.\/\.github\/actions\/setup-workspace\n {8}with:\n {10}build: 'true'/)
		assert.match(verify, /bun run verify:prepared/)
		assert.doesNotMatch(verify, /bun run verify(?:\s|$)/m)
	}
})

test('core shards execute every file exactly once and reject invalid shard indices', () => {
	const parent = fileURLToPath(new URL('packages/meeko/.meeko/', repository))
	mkdirSync(parent, { recursive: true })
	const fixture = mkdtempSync(join(parent, 'sharding-'))
	const runner = fileURLToPath(new URL('packages/meeko/scripts/run-tests.ts', repository))
	const environment = { ...process.env }
	delete environment.NODE_TEST_CONTEXT
	try {
		mkdirSync(join(fixture, 'tests'))
		for (let index = 0; index < 6; index++) {
			writeFileSync(join(fixture, 'tests', `${index}.test.ts`), `import { appendFileSync } from 'node:fs'; appendFileSync('executed.txt', '${index}\\n')`)
		}
		for (const shard of ['1/3', '2/3', '3/3']) {
			const result = spawnSync(process.execPath, [runner], { cwd: fixture, env: { ...environment, MEEKO_TEST_SHARD: shard }, timeout: 30_000, encoding: 'utf8' })
			assert.equal(result.status, 0, result.error?.message ?? `${result.stdout}\n${result.stderr}`)
		}
		assert.deepEqual(readFileSync(join(fixture, 'executed.txt'), 'utf8').trim().split('\n').sort(), ['0', '1', '2', '3', '4', '5'])
		for (const shard of ['0/3', '4/3', '1/0', 'bad']) {
			const result = spawnSync(process.execPath, [runner], { cwd: fixture, env: { ...environment, MEEKO_TEST_SHARD: shard }, timeout: 30_000, encoding: 'utf8' })
			assert.notEqual(result.status, 0)
			assert.match(result.stderr, /MEEKO_TEST_SHARD must/)
		}
	} finally {
		rmSync(fixture, { recursive: true, force: true })
	}
})

test('no job of a workflow writes a log to .meeko/ci-logs before it creates the folder', () => {
	for (const file of ['ci.yml', 'publish.yml']) {
		const workflow = read(`.github/workflows/${file}`)
		const body = workflow.slice(workflow.indexOf('\njobs:\n'))
		const starts = [...body.matchAll(/^ {2}[\w-]+:\n/gm)].map((match) => match.index)
		for (const [index, start] of starts.entries()) {
			const job = body.slice(start, starts[index + 1])
			const write = job.search(/(?:Tee-Object -FilePath|\| tee) \.meeko\/ci-logs\//)
			if (write === -1) continue
			const create = job.search(/(?:New-Item -ItemType Directory -Force|mkdir -p) \.meeko\/ci-logs\b/)
			assert.ok(create !== -1 && create < write, `${file}, ${job.slice(2, job.indexOf(':'))}: the folder must exist before the first log`)
		}
	}
})

test('npm runs outside the checkout, whose configuration it must not read', () => {
	const publish = read('.github/workflows/publish.yml')
	const install = publish.indexOf('npm install --global npm@')
	const before = publish.slice(publish.lastIndexOf('run: |', install), install)
	assert.match(before, /Push-Location -LiteralPath \$env:RUNNER_TEMP/, 'npm updates itself from the runner temp folder')
	const script = read('scripts/publish-packages.ps1')
	assert.deepEqual(
		script.split('\n').filter((line) => /&\s*npm\b/.test(line)),
		[],
		'publish-packages.ps1 calls npm only through Invoke-Npm',
	)
	// npm.ps1 rebuilds its arguments from the calling statement: inside a function it would run npm without them.
	assert.match(script, /'npm\.cmd'[^\n]*\n[^\n]*Get-Command \$name -CommandType Application/, 'Invoke-Npm runs npm.cmd on Windows, not npm.ps1')
})

/** The scripts of the `run` steps of a workflow, inline or in a block. */
function runScripts(workflow: string): string[] {
	return [...workflow.matchAll(/^( +)(?:- )?run: (?:\|\n((?:(?:\1 .*)?\n)+)|(.+))$/gm)].map((match) => match[2] ?? match[3]!)
}

// Other repositories call it: whatever it runs comes from their inputs and their code.
test('the reusable web quality workflow gives nothing away to whoever calls it', () => {
	const workflow = read('.github/workflows/web-quality.yml')
	assert.match(workflow, /^ {2}workflow_call:$/m)
	assert.match(workflow, /^permissions:\n {2}contents: read\n\n/m)
	assert.equal(workflow.match(/^ *permissions:/gm)?.length, 1, 'no job widens them')
	assert.doesNotMatch(workflow, /pull_request_target|secrets[.:]/)
	assert.match(workflow, /persist-credentials: false/)
	for (const [, action] of workflow.matchAll(/^ *(?:- )?uses: (\S+)/gm)) {
		// An action or a script of this repository would not exist in the one that calls.
		if (!action!.startsWith('meekojs/')) assert.match(action!, /^[\w-]+\/[\w-]+(\/[\w-]+)?@[0-9a-f]{40}$/)
	}
	const scripts = runScripts(workflow)
	assert.equal(scripts.length, workflow.match(/^ +(?:- )?run: /gm)!.length, 'every run step is checked')
	for (const script of scripts) assert.doesNotMatch(script, /\$\{\{/, 'inputs reach the shell through env')
	assert.deepEqual(
		[workflow, read('scripts/ci-local.ts'), read('docs/ci-performance.md')].map((text) => /@lhci\/cli@([\w.^~-]+)/.exec(text)?.[1]),
		['0.18.0', '0.18.0', '0.18.0'],
		'an exact version, the same in CI, locally and in the documentation',
	)
})

// `lhci autorun` skips the upload, or asserts with its own preset, when the project's file names neither section.
test('the Lighthouse configuration of i18n extends the base and runs the same with a local autorun', () => {
	const { ci } = JSON.parse(read('apps/i18n/lighthouserc.json'))
	assert.ok(ci.assert && ci.upload)
	const base = JSON.parse(read(`packages/meeko/${ci.extends.replace('node_modules/@meekojs/meeko/', '')}`)).ci
	assert.equal(base.upload.target, 'filesystem')
})
