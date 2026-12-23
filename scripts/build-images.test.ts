import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { chmodSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { after, describe, test } from 'node:test'

const script = new URL('../deploy/build-images.sh', import.meta.url).pathname
const revision = 'a'.repeat(40)
const digest = `sha256:${'b'.repeat(64)}`
const folder = mkdtempSync(join(tmpdir(), 'meeko-build-images-'))
after(() => rmSync(folder, { force: true, recursive: true }))

// A `docker` that only records `buildx build` calls (one line each) and, when asked, fails the ones that read a cache.
writeFileSync(
	join(folder, 'docker'),
	`#!/usr/bin/env bash
if [[ $2 == imagetools ]]; then echo ${digest}; exit 0; fi
if [[ $1 == image ]]; then echo 1000000; exit 0; fi
echo "$*" >>"$FAKE_LOG"
[[ $FAKE_FAIL == always ]] && exit 1
[[ $FAKE_FAIL == cached && "$*" == *--cache-from* ]] && exit 1
exit 0
`,
)
chmodSync(join(folder, 'docker'), 0o755)

/** Runs the script with the fake docker and returns what it did. */
function run(args: string[], env: Record<string, string> = {}) {
	const log = join(folder, `log-${Math.random().toString(36).slice(2)}`)
	writeFileSync(log, '')
	const output = join(folder, `output-${Math.random().toString(36).slice(2)}`)
	writeFileSync(output, '')
	const result = spawnSync('bash', [script, revision, ...args], {
		encoding: 'utf8',
		env: { PATH: `${folder}:${process.env.PATH}`, FAKE_LOG: log, GITHUB_OUTPUT: output, ...env },
	})
	return { builds: readFileSync(log, 'utf8').split('\n').filter(Boolean), output: readFileSync(output, 'utf8'), status: result.status }
}

describe('deploy/build-images.sh layer cache', { skip: process.platform === 'win32' && 'needs bash' }, () => {
	test('without IMAGE_CACHE no build touches a cache', () => {
		const { builds, status } = run(['--push', 'ghcr.io/x/y', 'meeko'])
		assert.equal(status, 0)
		assert.equal(builds.length, 1)
		assert.doesNotMatch(builds[0]!, /--cache-/)
	})

	const cacheCases: [string, string[], Record<string, string>, string[]][] = [
		['validating only reads the cache of the target', ['content'], {}, ['--cache-from type=registry,ref=ghcr.io/x/cache:content']],
		['publishing without IMAGE_CACHE_WRITE only reads it', ['--push', 'p', 'content'], {}, ['--cache-from type=registry,ref=ghcr.io/x/cache:content']],
		[
			'publishing from main writes it and a failed write is ignored',
			['--push', 'p', 'content'],
			{ IMAGE_CACHE_WRITE: 'true' },
			['--cache-from type=registry,ref=ghcr.io/x/cache:content', '--cache-to type=registry,ref=ghcr.io/x/cache:content,mode=max,ignore-error=true'],
		],
		['validating never writes it, even when asked', ['content'], { IMAGE_CACHE_WRITE: 'true' }, ['--cache-from type=registry,ref=ghcr.io/x/cache:content']],
	]
	for (const [name, args, env, expected] of cacheCases) {
		test(name, () => {
			const { builds, status } = run(args, { IMAGE_CACHE: 'ghcr.io/x/cache', ...env })
			assert.equal(status, 0)
			assert.equal(builds.length, 1)
			for (const flag of expected) assert.ok(builds[0]!.includes(flag), `${flag} in ${builds[0]}`)
			assert.equal(builds[0]!.includes('--cache-to'), expected.length > 1)
		})
	}

	test('a build that fails with the cache is repeated without it and the delivery goes on', () => {
		const { builds, output, status } = run(['--push', 'ghcr.io/x/y', 'meeko', 'content'], { IMAGE_CACHE: 'ghcr.io/x/cache', IMAGE_CACHE_WRITE: 'true', FAKE_FAIL: 'cached' })
		assert.equal(status, 0)
		assert.equal(builds.length, 4, 'each target is built twice: with and without the cache')
		assert.deepEqual(
			builds.map((build) => build.includes('--cache-')),
			[true, false, true, false],
		)
		assert.match(output, /meeko@sha256:b{64}\ncontent@sha256:b{64}\n/)
	})

	test('a build that fails without the cache fails the delivery before the next image', () => {
		const { builds, output, status } = run(['--push', 'ghcr.io/x/y', 'meeko', 'content'], { IMAGE_CACHE: 'ghcr.io/x/cache', FAKE_FAIL: 'always' })
		assert.equal(status, 1)
		assert.equal(builds.length, 2, 'the cached try and the plain one, and nothing after it')
		assert.equal(output, '', 'no image list is published')
	})
})
