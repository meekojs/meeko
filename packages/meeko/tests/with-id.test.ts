import assert from 'node:assert/strict'
import test from 'node:test'

import type { Schema } from '../src/framework-server.ts'

import { defineRpc, withId } from '../src/framework-server.ts'
import { withId as frameworkWithId } from '../src/framework.ts'

type Equals<A, B> = (<V>() => V extends A ? 1 : 2) extends <V>() => V extends B ? 1 : 2 ? true : false
function expectType<_T extends true>(): void {}

type Rename = { name: string }
type Move = { folder: string }

/** A strict object schema: it rejects keys it does not know, as `v.strictObject` does. */
function strict<T extends object>(keys: readonly (keyof T & string)[], async = false): Schema<T, T> {
	const validate = (value: unknown) => {
		const record = (value ?? {}) as Record<string, unknown>
		const unknown = Object.keys(record).filter((key) => !keys.includes(key as keyof T & string))
		if (unknown.length) return { issues: unknown.map((key) => ({ message: `Unknown key ${key}`, path: [key] })) }
		const missing = keys.filter((key) => typeof record[key] !== 'string')
		return missing.length ? { issues: missing.map((key) => ({ message: `Expected ${key}`, path: [key] })) } : { value: record as T }
	}
	return { '~standard': { version: 1, validate: async ? async (value) => validate(value) : validate } }
}

/** A union of two bodies whose output trims the strings, as a schema with a transform. */
const renameOrMove: Schema<Rename | Move> = {
	'~standard': {
		version: 1,
		validate: (value) => {
			const record = value as Record<string, unknown>
			if (typeof record.name === 'string') return { value: { name: record.name.trim() } }
			if (typeof record.folder === 'string') return { value: { folder: record.folder.trim() } }
			return { issues: [{ message: 'Expected a name or a folder' }] }
		},
	},
}

async function check(schema: Schema, value: unknown): Promise<unknown> {
	const result = await schema['~standard'].validate(value)
	return 'issues' in result && result.issues ? { issues: result.issues } : (result as { value: unknown }).value
}

test('withId validates the id and hands the rest of the entry to the body schema', async () => {
	const cases: ReadonlyArray<[string, Schema, unknown, unknown]> = [
		['a strict body', withId(strict<Rename>(['name'])), { id: 'n1', name: 'Ada' }, { id: 'n1', name: 'Ada' }],
		['an async body', withId(strict<Rename>(['name'], true)), { id: 'n1', name: 'Ada' }, { id: 'n1', name: 'Ada' }],
		['a union body with its output', withId(renameOrMove), { id: 'n1', folder: ' inbox ' }, { id: 'n1', folder: 'inbox' }],
		['an issue of the body', withId(strict<Rename>(['name'])), { id: 'n1' }, { issues: [{ message: 'Expected name', path: ['name'] }] }],
		['a missing id', withId(strict<Rename>(['name'])), { name: 'Ada' }, { issues: [{ message: 'Invalid id: Expected a non-empty string', path: ['id'] }] }],
		['an empty id', withId(strict<Rename>(['name'])), { id: '', name: 'Ada' }, { issues: [{ message: 'Invalid id: Expected a non-empty string', path: ['id'] }] }],
		['no object', withId(strict<Rename>(['name'])), 'n1', { issues: [{ message: 'Invalid type: Expected an object with an id' }] }],
	]
	for (const [name, schema, value, expected] of cases) assert.deepEqual(await check(schema, value), expected, name)
})

test('withId types the entry as the id and the body, also through defineRpc', () => {
	const either = withId(renameOrMove)
	expectType<Equals<NonNullable<ReturnType<typeof withId<Schema<Rename>>>['~standard']['types']>['output'], { id: string } & Rename>>()
	expectType<Equals<NonNullable<(typeof either)['~standard']['types']>['input'], { id: string } & (Rename | Move)>>()
	assert.equal(frameworkWithId, withId, 'one helper for shared/ and server/')

	defineRpc({
		input: either,
		handler: ({ input }) => {
			expectType<Equals<typeof input.id, string>>()
			void ('name' in input ? input.name : input.folder)
		},
	})
})
