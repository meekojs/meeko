import assert from 'node:assert/strict'
import { execFile } from 'node:child_process'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { promisify } from 'node:util'

const run = promisify(execFile)
const manifestModule = new URL('../src/framework/app-manifest.ts', import.meta.url).href

/** A folder outside the repository, whose ancestors have no `node_modules` of their own. */
async function outsideFolder(context: { after(fn: () => Promise<void>): void }): Promise<string> {
	const folder = await mkdtemp(join(tmpdir(), 'meeko-redis-'))
	context.after(() => rm(folder, { force: true, recursive: true }))
	return folder
}

/** A folder with a `node_modules/redis` package. */
async function fakeRedis(folder: string): Promise<void> {
	await mkdir(join(folder, 'node_modules', 'redis'), { recursive: true })
	await writeFile(join(folder, 'node_modules', 'redis', 'package.json'), '{"name":"redis","main":"index.js"}')
	await writeFile(join(folder, 'node_modules', 'redis', 'index.js'), '')
}

/** `projectHasRedis(root)` in a fresh process, because Node reads `NODE_PATH` only at startup. */
async function hasRedis(root: string, nodePath: string | undefined): Promise<boolean> {
	const source = `import { projectHasRedis } from ${JSON.stringify(manifestModule)}; console.log(projectHasRedis(${JSON.stringify(root)}))`
	const env = { ...process.env }
	if (nodePath) env.NODE_PATH = nodePath
	else delete env.NODE_PATH
	const { stdout } = await run(process.execPath, ['--import', 'tsx', '--input-type=module', '-e', source], { env, timeout: 60_000 })
	return stdout.trim() === 'true'
}

test('projectHasRedis ignores redis found only through NODE_PATH', async (context) => {
	const root = await outsideFolder(context)
	const elsewhere = await outsideFolder(context)
	await writeFile(join(root, 'package.json'), '{"name":"app"}')
	await fakeRedis(elsewhere)

	assert.equal(await hasRedis(root, join(elsewhere, 'node_modules')), false)
})

test('projectHasRedis finds redis in a node_modules above the project', async (context) => {
	const parent = await outsideFolder(context)
	const root = join(parent, 'apps', 'site')
	await mkdir(root, { recursive: true })
	await fakeRedis(parent)

	assert.equal(await hasRedis(root, undefined), true)
})
