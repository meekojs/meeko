import assert from 'node:assert/strict'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'

import type { MeekoAdapterName } from '../src/modules/define-meeko-config.ts'

import { warnMissingSessionStore } from '../src/framework/build-project.ts'

const warningsOf = (root: string, adapter: MeekoAdapterName, env: Record<string, string> = {}): string[] => {
	const written: string[] = []
	warnMissingSessionStore(root, adapter, env, (text) => written.push(text))
	return written
}

test('a build without server/runtime.ts and MEEKO_REDIS_URL warns about the production start and names sessions: false', async () => {
	const root = await mkdtemp(join(tmpdir(), 'meeko-session-warning-'))
	try {
		for (const adapter of ['node', 'bun', 'deno'] as const) {
			const [warning, ...rest] = warningsOf(root, adapter)
			assert.deepEqual(rest, [], adapter)
			assert.match(warning!, /server\/runtime\.ts.*MEEKO_REDIS_URL.*sessions: false/s, adapter)
		}
	} finally {
		await rm(root, { recursive: true, force: true })
	}
})

test('the session store warning stays quiet with a runtime file, MEEKO_REDIS_URL or an output without its own server', async () => {
	const root = await mkdtemp(join(tmpdir(), 'meeko-session-warning-'))
	try {
		assert.deepEqual(warningsOf(root, 'node', { MEEKO_REDIS_URL: 'redis://localhost' }), [])
		assert.deepEqual(warningsOf(root, 'cloudflare'), [])
		assert.deepEqual(warningsOf(root, 'static'), [])
		await mkdir(join(root, 'server'))
		await writeFile(join(root, 'server', 'runtime.ts'), 'export default () => ({ sessions: false })\n')
		assert.deepEqual(warningsOf(root, 'node'), [])
	} finally {
		await rm(root, { recursive: true, force: true })
	}
})
