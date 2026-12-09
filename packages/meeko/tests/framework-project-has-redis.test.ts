import assert from 'node:assert/strict'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { Module } from 'node:module'
import { tmpdir } from 'node:os'
import { delimiter, join } from 'node:path'
import { afterEach, beforeEach, describe, test } from 'node:test'

import { projectHasRedis } from '../src/framework/app-manifest'

/** Node reads `NODE_PATH` only at startup: refresh the global paths that `require.resolve` consults. */
function setNodePath(value: string | undefined): void {
	if (value === undefined) delete process.env.NODE_PATH
	else process.env.NODE_PATH = value
	;(Module as unknown as { _initPaths(): void })._initPaths()
}

async function installRedis(modules: string): Promise<void> {
	await mkdir(join(modules, 'redis'), { recursive: true })
	await writeFile(join(modules, 'redis', 'package.json'), '{"name":"redis","main":"index.js"}')
	await writeFile(join(modules, 'redis', 'index.js'), '')
}

describe('projectHasRedis', () => {
	let sandbox: string
	let app: string
	let globalModules: string
	const originalNodePath = process.env.NODE_PATH

	beforeEach(async () => {
		sandbox = await mkdtemp(join(tmpdir(), 'meeko-redis-'))
		app = join(sandbox, 'workspace', 'app')
		globalModules = join(sandbox, 'linked-meeko', 'node_modules')
		await mkdir(app, { recursive: true })
		await writeFile(join(app, 'package.json'), '{"name":"app"}')
		await installRedis(globalModules)
		setNodePath(globalModules)
	})

	afterEach(async () => {
		setNodePath(originalNodePath)
		await rm(sandbox, { recursive: true, force: true })
	})

	test('ignores a redis that only NODE_PATH provides', () => {
		assert.ok(process.env.NODE_PATH?.split(delimiter).includes(globalModules))
		assert.equal(projectHasRedis(app), false)
	})

	test('detects redis installed in the app', async () => {
		await installRedis(join(app, 'node_modules'))
		assert.equal(projectHasRedis(app), true)
	})

	test('detects redis installed at the workspace root', async () => {
		await installRedis(join(sandbox, 'workspace', 'node_modules'))
		assert.equal(projectHasRedis(app), true)
	})
})
