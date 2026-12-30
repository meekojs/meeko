import { build } from 'esbuild'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdir, writeFile } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import test, { type TestContext } from 'node:test'
import { pathToFileURL } from 'node:url'

import { nodeCommand } from './helpers/node-command.ts'
import { linkRepositoryPackages, tempProject } from './helpers/temp-project.ts'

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
	// Files that count on the autoimports of the application.
	'server/utils/fail.ts': 'export const fail = (code: string): never => {\n\tthrow new ApiError(code, 400)\n}\n',
	'server/rpc/probe.ts': ['export default defineRpc({', '	handler: ({ context }) => (isSmall(context.requestId.length) ? "small" : fail("NOPE")),', '})', '', 'export const located = (): never => {', '	throw new Error("line 6")', '}', ''].join('\n'),
	'shared/utils/size.ts': 'export const isSmall = (value: number): boolean => value < limit()\nconst limit = (): number => 3\n',
	'app/components/Card.meeko': '<template><p>Card</p></template>\n',
	'app/composables/usePath.ts': 'const path = signal("/")\nexport const usePath = (): string => path.value\nexport const card = (): unknown => Card\n',
	// What `meeko check` writes for a module whose autoimports only its configuration knows.
	'modules/audit/runtime.ts': 'export const audit = (event: string): string => `audited ${event}`\n',
	'.meeko/types/autoimports/server.d.ts': 'declare global {\n  const audit: typeof import("../../../modules/audit/runtime.js")["audit"];\n}\nexport {};\n',
	'server/services/orders.ts': 'export const order = (): string => audit("order")\n',
	'tests/autoimports.test.ts': [
		'import assert from "node:assert/strict"',
		'import test from "node:test"',
		'import { createRequestContext, executeRpc, MemorySessionStore, SessionManager } from "@meekojs/meeko/server"',
		'import probe, { located } from "../server/rpc/probe"',
		'import { order } from "../server/services/orders"',
		'import { usePath } from "../app/composables/usePath"',
		'test("server, shared and app modules have their autoimports", async () => {',
		'	const sessions = new SessionManager({ store: new MemorySessionStore(), secure: false })',
		'	const request = new Request("https://example.test/", { headers: { origin: "https://example.test" } })',
		'	const context = createRequestContext(request, {}, await sessions.load(request))',
		'	await assert.rejects(executeRpc(probe, undefined, context, sessions), { code: "NOPE", status: 400 })',
		'	assert.equal(usePath(), "/")',
		'	assert.equal(order(), "audited order")',
		'})',
		'test("an error keeps its line", () => {',
		'	assert.throws(located, (error: Error) => /probe\\.ts:6:/.test(error.stack ?? ""))',
		'})',
		'test("a test file has none", () => {',
		'	assert.throws(() => (globalThis as { fail?: () => void }).fail!(), TypeError)',
		'})',
		'',
	].join('\n'),
}

async function writeProject(root: string): Promise<void> {
	for (const [name, content] of Object.entries(files)) {
		await mkdir(join(root, name, '..'), { recursive: true })
		await writeFile(join(root, name), content)
	}
}

/** The project of the tests, with the loader as the package publishes it: compiled from the sources. */
async function projectWithLoader(context: TestContext): Promise<{ root: string; loader: string }> {
	const root = await tempProject(context, 'test-loader')
	await writeProject(root)
	await linkRepositoryPackages(root)
	await build({ absWorkingDir: resolve('.'), entryPoints: ['src/test-loader.ts', 'src/test-loader/hooks.ts'], outdir: join(root, 'loader'), outbase: 'src', bundle: true, packages: 'external', platform: 'node', format: 'esm', logLevel: 'silent' })
	return { root, loader: join(root, 'loader/test-loader.js') }
}

test('the test loader resolves imports as the project does and adds its autoimports under node:test', { timeout: 60_000 }, async (context) => {
	const project = await projectWithLoader(context)
	const { root } = project
	const loader = pathToFileURL(project.loader).href
	// Inside this suite's runner that variable would make the child run the file as a worker of ours.
	const env = { ...process.env }
	delete env.NODE_TEST_CONTEXT
	const run = (file: string) => spawnSync(nodeCommand, ['--import', loader, '--test', file], { cwd: root, encoding: 'utf8', timeout: 45_000, env })

	const passed = run('tests/imports.test.ts')
	assert.equal(passed.status, 0, passed.stdout + passed.stderr)
	assert.match(passed.stdout, /ℹ pass 1/)

	const autoimported = run('tests/autoimports.test.ts')
	assert.equal(autoimported.status, 0, autoimported.stdout + autoimported.stderr)
	assert.match(autoimported.stdout, /ℹ pass 3/)

	const failed = run('tests/missing.test.ts')
	assert.notEqual(failed.status, 0, 'an import that names no file still fails')
	assert.match(failed.stdout + failed.stderr, /ERR_MODULE_NOT_FOUND/)
})

test('the test loader works as a preload of bunfig.toml, for bun test and for scripts', { timeout: 60_000, skip: !process.versions['bun'] }, async (context) => {
	const { root } = await projectWithLoader(context)
	await writeFile(join(root, 'bunfig.toml'), 'preload = ["./loader/test-loader.js"]\n\n[test]\npreload = ["./loader/test-loader.js"]\n')
	await writeFile(join(root, 'script.ts'), 'import { rows } from "~/server/db"\nimport { order } from "./server/services/orders"\nconsole.log(rows, order())\n')
	const env = { ...process.env }
	delete env.NODE_TEST_CONTEXT
	const run = (...args: string[]) => spawnSync(process.execPath, args, { cwd: root, encoding: 'utf8', timeout: 45_000, env })

	const passed = run('test', './tests/imports.test.ts', './tests/autoimports.test.ts')
	assert.equal(passed.status, 0, passed.stdout + passed.stderr)
	assert.match(passed.stderr, /\b4 pass\b/)

	const script = run('run', 'script.ts')
	assert.equal(script.status, 0, script.stdout + script.stderr)
	assert.equal(script.stdout, '6 audited order\n')

	const failed = run('test', './tests/missing.test.ts')
	assert.notEqual(failed.status, 0, 'an import that names no file still fails')
})
