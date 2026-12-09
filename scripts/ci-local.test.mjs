// pnpm ci:local is only useful while it runs what CI runs: a job or a script added to ci.yml must be added there too.
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { delimiter, join } from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'

import { executableOnPath, jobs, skippedParts } from './ci-local.mjs'

const workflow = readFileSync(new URL('../.github/workflows/ci.yml', import.meta.url), 'utf8').replaceAll('\r\n', '\n')

/** `package:script` of a pnpm invocation (`pnpm lint`, `pnpm run check`, `pnpm -F name run test`, `pnpm -F name exec`). */
function scriptOf(words) {
	const filter = words[0] === '-F' ? words[1] : ''
	const rest = filter ? words.slice(2) : words
	return `${filter}:${rest[0] === 'run' ? rest[1] : rest[0]}`
}

test('every job of ci.yml has a local job, except the aggregate check and the path filter', () => {
	// `changes` only decides which jobs a PR runs; locally every job runs.
	const ids = [...workflow.slice(workflow.indexOf('\njobs:\n')).matchAll(/^ {2}([\w-]+):\n/gm)].map((match) => match[1]).filter((id) => id !== 'test' && id !== 'changes')
	assert.ok(ids.length > 5, 'the jobs of ci.yml are found')
	assert.deepEqual(
		ids.filter((id) => !jobs.some((job) => job.id === id)),
		[],
	)
})

test('every pnpm script that ci.yml runs is run locally too', () => {
	const remote = new Set([...workflow.matchAll(/\bpnpm ((?:-F \S+ )?[\w:-]+(?: [\w:-]+)?)/g)].map((match) => scriptOf(match[1].split(' '))))
	const local = new Set(
		jobs
			.flatMap((job) => job.steps)
			.map((step) => (typeof step.command === 'function' ? step.command() : step.command))
			.map((command) => command.slice(command.indexOf('pnpm')))
			.filter((command) => command[0] === 'pnpm')
			.map((command) => scriptOf(command.slice(1))),
	)
	assert.ok(remote.has('meeko-i18n-site:test:e2e'), 'the scripts of ci.yml are found')
	assert.deepEqual(
		[...remote].filter((script) => !local.has(script)),
		[],
	)
})

/** A temporary folder to use as PATH, removed with the test. */
function toolFolder(t) {
	const folder = mkdtempSync(join(tmpdir(), 'meeko-ci-local-'))
	t.after(() => rmSync(folder, { force: true, recursive: true }))
	return folder
}

/** Writes a POSIX script named `name` in `folder`. */
function writeTool(folder, name, body, mode = 0o755) {
	writeFileSync(join(folder, name), `#!/bin/sh\n${body}\n`)
	chmodSync(join(folder, name), mode)
}

test('a tool is found in any folder of the path without being run', (t) => {
	const [empty, folder] = [toolFolder(t), toolFolder(t)]
	const mark = join(folder, 'started')
	// Like xvfb-run, it has no --version: asking would start it.
	writeTool(folder, 'xvfb-run', `touch "${mark}"`)
	assert.equal(executableOnPath('xvfb-run', [empty, folder].join(delimiter)), true)
	assert.equal(existsSync(mark), false, 'the tool must not run')
})

test('a tool that no folder of the path holds is missing', (t) => {
	assert.equal(executableOnPath('xvfb-run', toolFolder(t)), false)
	assert.equal(executableOnPath('xvfb-run', ''), false)
})

// Windows has no executable bit: every file there passes X_OK.
test('a file that cannot be executed is not a tool', { skip: process.platform === 'win32' }, (t) => {
	const folder = toolFolder(t)
	writeTool(folder, 'xvfb-run', 'exit 0', 0o644)
	assert.equal(executableOnPath('xvfb-run', folder), false)
})

test('a folder named as the tool is not the tool', (t) => {
	const folder = toolFolder(t)
	mkdirSync(join(folder, 'xvfb-run'))
	assert.equal(executableOnPath('xvfb-run', folder), false)
})

// Creating a link needs a privilege on Windows.
test('a link to an executable file is the tool', { skip: process.platform === 'win32' }, (t) => {
	const [target, folder] = [toolFolder(t), toolFolder(t)]
	writeTool(target, 'xvfb-run.real', 'exit 0')
	symlinkSync(join(target, 'xvfb-run.real'), join(folder, 'xvfb-run'))
	assert.equal(executableOnPath('xvfb-run', folder), true)
})

// The summary of ci:local and the test must agree: one lists the contracts as skipped exactly when the other skips
// itself. The fake pwsh is a POSIX script; the Ubuntu runner of the test-support job of ci.yml runs these cases.
for (const { name, pwsh, ci, outcome } of [
	{ name: 'is skipped without pwsh outside CI', pwsh: undefined, ci: false, outcome: 'skipped' },
	{ name: 'fails without pwsh in CI', pwsh: undefined, ci: true, outcome: 'fail' },
	{ name: 'fails when pwsh reports an error', pwsh: 'echo broken contract >&2; exit 1', ci: false, outcome: 'fail' },
	{ name: 'passes when pwsh succeeds', pwsh: 'exit 0', ci: false, outcome: 'pass' },
]) {
	test(`the release asset test ${name}, and the summary of ci:local says the same`, { skip: process.platform === 'win32', timeout: 60_000 }, (t) => {
		const folder = toolFolder(t)
		if (pwsh) writeTool(folder, 'pwsh', pwsh)
		const env = { ...process.env, PATH: folder }
		delete env.NODE_TEST_CONTEXT
		delete env.CI
		if (ci) env.CI = 'true'
		const [verify] = jobs.find((job) => job.id === 'verify').steps
		const listed = skippedParts(verify, env)
		const result = spawnSync(process.execPath, ['--test', '--test-reporter=tap', fileURLToPath(new URL('release-assets.test.ts', import.meta.url))], { encoding: 'utf8', env, timeout: 50_000 })
		const counts = Object.fromEntries([...result.stdout.matchAll(/^# (pass|fail|skipped) (\d+)$/gm)].map((match) => [match[1], Number(match[2])]))
		assert.deepEqual(counts, { pass: 0, fail: 0, skipped: 0, [outcome]: 1 }, result.stdout + result.stderr)
		assert.equal(result.status, outcome === 'fail' ? 1 : 0)
		assert.deepEqual(
			listed.map((part) => part.name),
			outcome === 'skipped' ? ['contratos de los assets de release (scripts/release-assets.test.ts)'] : [],
			'the summary lists the contracts as skipped only when the test skips itself',
		)
	})
}
