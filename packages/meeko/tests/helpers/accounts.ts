import assert from 'node:assert/strict'

import { ApiError } from '../../src/framework-server.ts'

/** A password that the default policy accepts. */
export const goodPassword = 'correct horse battery staple'

/** A hasher whose hash is readable, that counts its calls and can pretend an old hash is outdated. */
export function hasher() {
	const calls = { hash: 0, verify: [] as string[] }
	return {
		calls,
		hash: async (password: string) => {
			calls.hash++
			return `v2:${password}`
		},
		verify: async (password: string, hash: string) => {
			calls.verify.push(hash)
			return hash === `v2:${password}` || hash === `v1:${password}`
		},
		needsRehash: (hash: string) => hash.startsWith('v1:'),
	}
}

/** The `ApiError` that `promise` rejects with, after checking its status and code. */
export async function expectApiError(promise: Promise<unknown>, status: number, code: string): Promise<ApiError> {
	try {
		await promise
	} catch (error) {
		assert.ok(error instanceof ApiError, String(error))
		assert.equal(error.status, status)
		assert.equal(error.code, code)
		return error
	}
	assert.fail('it did not throw')
}
