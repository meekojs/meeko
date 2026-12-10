import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import test from 'node:test'

import { migrateUiSource } from '../src/framework/ui-migration.ts'

const repository = resolve('.')
const fixtures = join(repository, 'tests', 'fixtures', 'ui-migration')
const before = await readFile(join(fixtures, 'before.meeko'), 'utf8')
const after = await readFile(join(fixtures, 'after.meeko'), 'utf8')

// Runs the CLI from source so the suite does not depend on a built dist/.
function cli(...args: string[]) {
	return spawnSync(process.execPath, ['--import', 'tsx', join(repository, 'src', 'cli.ts'), ...args], { cwd: repository, encoding: 'utf8' })
}

/** A project with the fixture, a `.ts` that imports a renamed type and a dependency that must stay untouched. */
async function project(context: test.TestContext): Promise<string> {
	const root = await mkdtemp(join(tmpdir(), 'meeko-ui-migration-'))
	context.after(() => rm(root, { recursive: true, force: true }))
	const files: Record<string, string> = {
		'app/pages/index.meeko': before,
		'app/status.ts': "import type { UITone } from '@meekojs/ui'\n\nexport const tone: UITone = 'danger'\n",
		'node_modules/dependency/Old.meeko': before,
	}
	for (const [path, content] of Object.entries(files)) {
		await mkdir(dirname(join(root, path)), { recursive: true })
		await writeFile(join(root, path), content)
	}
	return root
}

test('migrates the 1.11 appearance of UI to 1.12 and keeps the rest of the file', () => {
	const result = migrateUiSource(before, 'before.meeko')
	assert.equal(result.code, after)
	assert.deepEqual(
		result.manual.map((issue) => issue.line),
		[3, 8, 25, 42, 42, 45],
		'removed exports, tone in objects, bind:variant, appearance that repeats a prop and the native size',
	)
	assert.match(result.manual[2]!.message, /^UIButton bind:variant: /)
})

test('a migrated file does not change again', () => {
	const result = migrateUiSource(after, 'after.meeko')
	assert.equal(result.code, after)
	assert.deepEqual(result.changes, [])
})

test('meeko migrate ui-1.12 --dry-run reports per file without writing, and without it writes', async (context) => {
	const root = await project(context)
	const dry = cli('migrate', 'ui-1.12', root, '--dry-run')
	assert.equal(dry.status, 0, dry.stderr)
	assert.match(dry.stdout, /^app\/pages\/index\.meeko: 25 cambios\n {2}2: import: UITone → UIMessageColor\n/)
	assert.match(dry.stdout, /^app\/status\.ts: 2 cambios$/m)
	assert.match(dry.stdout, /^ {2}app\/pages\/index\.meeko:25: UIButton bind:variant: /m)
	assert.match(dry.stdout, /2 archivos se migrarían \(27 cambios\); 6 puntos para revisar a mano\. --dry-run: no se escribió nada\.\n$/)
	assert.doesNotMatch(dry.stdout, /node_modules/)
	assert.equal(await readFile(join(root, 'app/pages/index.meeko'), 'utf8'), before)

	const run = cli('migrate', 'ui-1.12', root)
	assert.equal(run.status, 0, run.stderr)
	assert.equal(await readFile(join(root, 'app/pages/index.meeko'), 'utf8'), after)
	assert.equal(await readFile(join(root, 'app/status.ts'), 'utf8'), "import type { UIMessageColor } from '@meekojs/ui'\n\nexport const tone: UIMessageColor = 'danger'\n")
	assert.equal(await readFile(join(root, 'node_modules/dependency/Old.meeko'), 'utf8'), before)
})

test('meeko migrate names the available migration when it is missing or unknown', () => {
	for (const args of [['migrate'], ['migrate', 'ui-2.0']]) {
		const result = cli(...args)
		assert.equal(result.status, 1)
		assert.match(result.stderr, /ui-1\.12/)
	}
})
