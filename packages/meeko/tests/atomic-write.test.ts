import assert from 'node:assert/strict'
import { mkdtemp, readdir, readFile, rename, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'

import { writeFileAtomically } from '../src/framework/atomic-write'

function busy(code = 'EPERM'): NodeJS.ErrnoException {
	return Object.assign(new Error(`${code}: operation not permitted, rename`), { code })
}

async function withDirectory(run: (directory: string) => Promise<void>): Promise<void> {
	const directory = await mkdtemp(join(tmpdir(), 'meeko-atomic-'))
	try {
		await run(directory)
	} finally {
		await rm(directory, { recursive: true, force: true })
	}
}

test('writes a new file and its folder without leaving temporary files', async () => {
	await withDirectory(async (directory) => {
		const file = join(directory, 'nested', 'Avatar.d.meeko.ts')
		await writeFileAtomically(file, 'one\n')
		assert.equal(await readFile(file, 'utf8'), 'one\n')
		assert.deepEqual(await readdir(join(directory, 'nested')), ['Avatar.d.meeko.ts'])
	})
})

test('does not rename over a destination that already has the contents', async () => {
	await withDirectory(async (directory) => {
		const file = join(directory, 'Avatar.d.meeko.ts')
		await writeFile(file, 'same\n')
		await writeFileAtomically(file, 'same\n', {
			rename: async () => {
				throw new Error('must not rename')
			},
		})
		assert.equal(await readFile(file, 'utf8'), 'same\n')
	})
})

test('retries a rename that finds the destination busy until it works', async () => {
	await withDirectory(async (directory) => {
		const file = join(directory, 'Avatar.d.meeko.ts')
		await writeFile(file, 'old\n')
		let calls = 0
		await writeFileAtomically(file, 'new\n', {
			rename: (from, to) => {
				if (++calls < 3) return Promise.reject(busy(calls === 1 ? 'EPERM' : 'EBUSY'))
				return rename(from, to)
			},
		})
		assert.equal(calls, 3)
		assert.equal(await readFile(file, 'utf8'), 'new\n')
		assert.deepEqual(await readdir(directory), ['Avatar.d.meeko.ts'])
	})
})

test('accepts a busy destination that another process left with the same contents', async () => {
	await withDirectory(async (directory) => {
		const file = join(directory, 'Avatar.d.meeko.ts')
		await writeFile(file, 'old\n')
		await writeFileAtomically(file, 'new\n', {
			rename: async () => {
				// The other writer wins the race with the same text, and keeps the destination open.
				await writeFile(file, 'new\n')
				throw busy('EACCES')
			},
		})
		assert.equal(await readFile(file, 'utf8'), 'new\n')
		assert.deepEqual(await readdir(directory), ['Avatar.d.meeko.ts'])
	})
})

test('throws a destination that stays busy with other contents, after the retries', async () => {
	await withDirectory(async (directory) => {
		const file = join(directory, 'Avatar.d.meeko.ts')
		await writeFile(file, 'old\n')
		let calls = 0
		await assert.rejects(
			writeFileAtomically(file, 'new\n', {
				retries: 2,
				rename: () => {
					calls++
					return Promise.reject(busy())
				},
			}),
			{ code: 'EPERM' },
		)
		assert.equal(calls, 3)
		assert.equal(await readFile(file, 'utf8'), 'old\n')
		assert.deepEqual(await readdir(directory), ['Avatar.d.meeko.ts'])
	})
})

test('does not retry an error that is not a busy file', async () => {
	await withDirectory(async (directory) => {
		const file = join(directory, 'Avatar.d.meeko.ts')
		let calls = 0
		await assert.rejects(
			writeFileAtomically(file, 'new\n', {
				rename: () => {
					calls++
					return Promise.reject(busy('ENOSPC'))
				},
			}),
			{ code: 'ENOSPC' },
		)
		assert.equal(calls, 1)
		assert.deepEqual(await readdir(directory), [])
	})
})

test('concurrent writers of the same text leave one file and no temporary files', async () => {
	await withDirectory(async (directory) => {
		const file = join(directory, 'Avatar.d.meeko.ts')
		await Promise.all(Array.from({ length: 16 }, () => writeFileAtomically(file, 'shared\n')))
		assert.equal(await readFile(file, 'utf8'), 'shared\n')
		assert.deepEqual(await readdir(directory), ['Avatar.d.meeko.ts'])
	})
})
