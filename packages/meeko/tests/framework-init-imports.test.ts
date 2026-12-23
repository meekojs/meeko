import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import test from 'node:test'

import { buildProjectAliases } from '../src/framework/aliases.ts'
import { checkFrameworkProject } from '../src/framework/check-project.ts'
import { initFrameworkProject } from '../src/framework/init.ts'
import { nodeCommand } from './helpers/node-command.ts'
import { linkRepositoryPackages, tempProject } from './helpers/temp-project.ts'

const subpathImports = { '#shared/*': './shared/*', '#server/*': './server/*', '#app/*': './app/*' }

async function write(root: string, files: Record<string, string>): Promise<void> {
	for (const [path, contents] of Object.entries(files)) {
		const file = join(root, ...path.split('/'))
		await mkdir(dirname(file), { recursive: true })
		await writeFile(file, contents)
	}
}

async function manifestImports(root: string): Promise<unknown> {
	return (JSON.parse(await readFile(join(root, 'package.json'), 'utf8')) as { imports?: unknown }).imports
}

/** The text that `buildProjectAliases` prints to stderr for `root` (and `layers`), and the prefixes it keeps. */
function aliasesOf(root: string, layers: string[] = []): { warnings: string; prefixes: string[] } {
	const write = process.stderr.write
	const chunks: string[] = []
	process.stderr.write = ((chunk: string | Uint8Array) => {
		chunks.push(String(chunk))
		return true
	}) as typeof process.stderr.write
	try {
		const { aliases } = buildProjectAliases(root, [root, ...layers], undefined, true)
		return { warnings: chunks.join(''), prefixes: aliases.map((alias) => alias.prefix) }
	} finally {
		process.stderr.write = write
	}
}

test('init-framework declares #shared/, #server/ and #app/ in package.json imports without Meeko warning about them', async (context) => {
	const root = await tempProject(context, 'init-imports')
	await initFrameworkProject(root)
	assert.deepEqual(await manifestImports(root), subpathImports)
	const { warnings, prefixes } = aliasesOf(root)
	assert.equal(warnings, '')
	assert.deepEqual(
		['#shared/', '#server/', '#app/'].filter((prefix) => !prefixes.includes(prefix)),
		[],
	)
})

test('a layer makes the imports of init-framework shadow the aliases again: they would hide the layer files', async (context) => {
	const root = await tempProject(context, 'init-imports-layer')
	await initFrameworkProject(root)
	const { warnings, prefixes } = aliasesOf(root, [join(root, 'layers', 'base')])
	assert.match(warnings, /package\.json declara "imports" con "#shared\/\*", que coincide con el alias #shared\/ de Meeko/)
	assert.deepEqual(
		prefixes.filter((prefix) => prefix.startsWith('#')),
		[],
	)
})

test('init-framework keeps the imports of an existing package.json and adds only the missing ones', async (context) => {
	const root = await tempProject(context, 'init-imports-existing')
	await write(root, { 'package.json': `${JSON.stringify({ imports: { '#shared/*': './lib/shared/*', '#own/*': './own/*' } })}\n` })
	await initFrameworkProject(root)
	assert.deepEqual(await manifestImports(root), { '#shared/*': './lib/shared/*', '#own/*': './own/*', '#server/*': './server/*', '#app/*': './app/*' })
})

test('a project from init-framework runs tests through #shared/, #server/ and #app/ with node --test and meeko check agrees', { timeout: 240_000 }, async (context) => {
	const root = await tempProject(context, 'init-imports-node-test')
	await initFrameworkProject(root)
	await linkRepositoryPackages(root)
	await write(root, {
		'shared/greeting.ts': 'export const greeting = (name: string): string => `Hola ${name}`;\n',
		'server/core/shout.ts': 'export const shout = (text: string): string => text.toUpperCase();\n',
		'app/utils/exclaim.ts': 'export const exclaim = (text: string): string => `${text}!`;\n',
		'tests/shared/greeting.test.ts': [
			'import assert from "node:assert/strict";',
			'import test from "node:test";',
			'import { greeting } from "#shared/greeting.ts";',
			'import { shout } from "#server/core/shout.ts";',
			'import { exclaim } from "#app/utils/exclaim.ts";',
			'',
			'test("the aliases resolve", () => {',
			'  assert.equal(exclaim(shout(greeting("ada"))), "HOLA ADA!");',
			'});',
			'',
		].join('\n'),
	})
	// Inside this suite's runner that variable would make the child run the file as a worker of ours.
	const env = { ...process.env }
	delete env.NODE_TEST_CONTEXT
	const run = spawnSync(nodeCommand, ['--test', 'tests/shared/greeting.test.ts'], { cwd: root, encoding: 'utf8', env })
	assert.equal(run.status, 0, `${run.stdout}${run.stderr}`)
	// What runs in Node also type-checks: the same specifiers, extension included.
	await checkFrameworkProject(root)
})
