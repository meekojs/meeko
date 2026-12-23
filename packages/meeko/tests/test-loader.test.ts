import { build } from 'esbuild'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdir, writeFile } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import test from 'node:test'
import { pathToFileURL } from 'node:url'

import { nodeCommand } from './helpers/node-command.ts'
import { tempProject } from './helpers/temp-project.ts'

/** A project whose tests import with no extension, from directories and through aliases, as Meeko projects do. */
const files: Readonly<Record<string, string>> = {
	'package.json': JSON.stringify({ name: 'app', private: true, type: 'module', imports: { '#shared/*': './shared/*', '#server/*': './server/*' } }),
	'shared/brain/index.ts': 'export const brain = "index"\n',
	'shared/size.ts': 'export const size = 3\n',
	'server/db.ts': 'import { size } from "#shared/size"\nexport const rows = size * 2\n',
	'server/emitted.ts': 'export const emitted = "ts"\n',
	'tests/imports.test.ts': [
		'import assert from "node:assert/strict"',
		'import test from "node:test"',
		'import { brain } from "../shared/brain"',
		'import { size } from "../shared/size"',
		'import { rows } from "#server/db"',
		'import { emitted } from "../server/emitted.js"',
		'import { rows as again } from "~/server/db"',
		'import { brain as aliased } from "#shared/brain"',
		'test("resolves what Node cannot", () => {',
		'	assert.deepEqual([brain, size, rows, emitted, again, aliased], ["index", 3, 6, "ts", 6, "index"])',
		'})',
		'',
	].join('\n'),
	'tests/missing.test.ts': 'import "../shared/missing"\n',
}

async function writeProject(root: string): Promise<void> {
	for (const [name, content] of Object.entries(files)) {
		await mkdir(join(root, name, '..'), { recursive: true })
		await writeFile(join(root, name), content)
	}
}

test('the test loader resolves extensionless, directory and alias imports under node:test', { timeout: 60_000 }, async (context) => {
	const root = await tempProject(context, 'test-loader')
	await writeProject(root)
	// The package publishes compiled files; here they are bundled from the sources with the dependencies external.
	await build({ absWorkingDir: resolve('.'), entryPoints: ['src/test-loader.ts', 'src/test-loader/hooks.ts'], outdir: join(root, 'loader'), outbase: 'src', bundle: true, packages: 'external', platform: 'node', format: 'esm', logLevel: 'silent' })
	const loader = pathToFileURL(join(root, 'loader/test-loader.js')).href
	// Inside this suite's runner that variable would make the child run the file as a worker of ours.
	const env = { ...process.env }
	delete env.NODE_TEST_CONTEXT
	const run = (file: string) => spawnSync(nodeCommand, ['--import', loader, '--test', file], { cwd: root, encoding: 'utf8', timeout: 45_000, env })

	const passed = run('tests/imports.test.ts')
	assert.equal(passed.status, 0, passed.stdout + passed.stderr)
	assert.match(passed.stdout, /ℹ pass 1/)

	const failed = run('tests/missing.test.ts')
	assert.notEqual(failed.status, 0, 'an import that names no file still fails')
	assert.match(failed.stdout + failed.stderr, /ERR_MODULE_NOT_FOUND/)
})
