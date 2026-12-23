// bun run ci:local is only useful while it runs what CI runs: a job or a script added to ci.yml must be added there too.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'

import { jobs } from './ci-local.ts'

const workflow = readFileSync(new URL('../.github/workflows/ci.yml', import.meta.url), 'utf8').replaceAll('\r\n', '\n')

/** `package:script` of the arguments of `bun run` (`lint`, `--filter name test`, `--cwd folder tsx`). */
function scriptOf(words: string[]) {
	return words[0]!.startsWith('--') ? `${words[1]}:${words[2]}` : `:${words[0]}`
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

test('every bun script that ci.yml runs is run locally too', () => {
	const remote = new Set([...workflow.matchAll(/\bbun run ((?:--(?:filter|cwd) \S+ )?[\w:-]+)/g)].map((match) => scriptOf(match[1]!.split(' '))))
	const local = new Set(
		jobs
			.flatMap((job) => job.steps)
			.map((step) => (typeof step.command === 'function' ? step.command() : step.command))
			.map((command) => command.slice(command.indexOf('bun')))
			.filter((command) => command[0] === 'bun' && command[1] === 'run')
			.map((command) => scriptOf(command.slice(2))),
	)
	assert.ok(remote.has('meeko-i18n-site:test:e2e'), 'the scripts of ci.yml are found')
	assert.deepEqual(
		[...remote].filter((script) => !local.has(script)),
		[],
	)
})
