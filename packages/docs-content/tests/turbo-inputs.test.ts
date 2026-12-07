// Turborepo caches `meeko-docs-content#test`: a repository file that the tests read outside this
// package and its dependencies must be one of the task's inputs in turbo.json, or editing it would
// replay a stale result. The documents decide which files the link check reads (a link to a
// README, a rule of the ESLint plugin…), so a link to another corner of the repository has to fail
// here, not leave the cache wrong. The documents are the database's, not files: the check runs over
// the fixture documents, and what it reads from the repository is code.
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import { syncBuiltinESMExports } from 'node:module'
import { isAbsolute, join, matchesGlob, relative, sep } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'

import { repositoryRoot } from '../src/content/repository'
import { documentationHealthOf } from '../src/health'
import { fixtureDocuments } from './support/database'

const packageFolder = fileURLToPath(new URL('..', import.meta.url))

/** The `inputs` of the `test` task in this package's turbo.json, as globs from the repository root. */
function testInputs(root: string): string[] {
	// turbo.json admits `//` comments; only whole comment lines are used, and `"//"` is a value.
	const text = fs
		.readFileSync(join(packageFolder, 'turbo.json'), 'utf8')
		.split('\n')
		.filter((line) => !line.trimStart().startsWith('//'))
		.join('\n')
	const inputs = (JSON.parse(text) as { tasks: { test: { inputs: string[] } } }).tasks.test.inputs
	const own = relative(root, packageFolder).split(sep).join('/')
	return inputs.filter((input) => input !== '$TURBO_DEFAULT$').map((input) => (input.startsWith('$TURBO_ROOT$/') ? input.slice('$TURBO_ROOT$/'.length) : `${own}/${input}`))
}

/**
 * Folders whose files already reach the task hash: this package (`$TURBO_DEFAULT$`) and the
 * workspace packages it depends on, whose `build` the task depends on (`test` → `build` → `^build`).
 */
function coveredFolders(root: string): string[] {
	const manifest = JSON.parse(fs.readFileSync(join(packageFolder, 'package.json'), 'utf8')) as Record<string, Record<string, string> | undefined>
	const internal = Object.entries({ ...manifest.dependencies, ...manifest.devDependencies })
		.filter(([, spec]) => spec.startsWith('workspace:'))
		.map(([name]) =>
			relative(root, fs.realpathSync(join(packageFolder, 'node_modules', ...name.split('/'))))
				.split(sep)
				.join('/'),
		)
	return [relative(root, packageFolder).split(sep).join('/'), ...internal]
}

/** Runs `run` while recording the paths it passes to the synchronous file system functions. */
async function recordingReads(run: () => Promise<unknown>): Promise<Set<string>> {
	const paths = new Set<string>()
	const names = ['existsSync', 'readFileSync', 'statSync', 'readdirSync'] as const
	const originals = names.map((name) => fs[name])
	for (const [index, name] of names.entries()) {
		const original = originals[index] as (path: unknown, ...rest: unknown[]) => unknown
		;(fs as unknown as Record<string, unknown>)[name] = function (this: unknown, path: unknown, ...rest: unknown[]) {
			if (typeof path === 'string') paths.add(path)
			else if (path instanceof URL) paths.add(fileURLToPath(path))
			return original.call(this, path, ...rest)
		}
	}
	// The modules import these functions by name: the bindings follow the patched object.
	syncBuiltinESMExports()
	try {
		await run()
	} finally {
		for (const [index, name] of names.entries()) (fs as unknown as Record<string, unknown>)[name] = originals[index]
		syncBuiltinESMExports()
	}
	return paths
}

test('the files the documentation health check reads are inputs of the cached test task', { timeout: 180_000 }, async () => {
	const root = repositoryRoot()
	const read = await recordingReads(() => documentationHealthOf(fixtureDocuments()))
	const tracked = new Set(spawnSync('git', ['--no-optional-locks', 'ls-files', '-z'], { cwd: root, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, windowsHide: true }).stdout.split('\0'))
	const covered = coveredFolders(root)
	const inputs = testInputs(root)
	const files = [...read]
		.map((path) => (isAbsolute(path) ? relative(root, path) : path).split(sep).join('/'))
		// Files Git tracks, which are the ones Turborepo hashes: not node_modules, builds or missing link targets.
		.filter((file) => tracked.has(file))
	assert.ok(
		files.some((file) => file.startsWith('packages/meeko/src/')),
		'the check read the code it documents',
	)
	assert.ok(!files.some((file) => /^docs\/.+\.md$/.test(file)), 'no document is read from the repository')
	const missing = [...new Set(files)].filter((file) => !covered.some((folder) => file.startsWith(`${folder}/`)) && !inputs.some((glob) => matchesGlob(file, glob))).sort()
	assert.deepEqual(missing, [], 'add them to the inputs of `test` in packages/docs-content/turbo.json')
})
