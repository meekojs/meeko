import assert from 'node:assert/strict'
import { describe, test } from 'node:test'

import type { JsonSchemaSource } from '../src/json-schema.ts'

import { strictJsonSchema } from '../src/json-schema.ts'

const standard = { validate: (value: unknown) => ({ value }), vendor: 'test', version: 1 } as const

/** A Standard Schema whose JSON Schema is `json`, like the ones a library generates. */
function schemaOf(json: Record<string, unknown>): JsonSchemaSource {
	return { '~standard': { ...standard, jsonSchema: { input: () => json } } }
}

/** The strict version of a required property `value` with the given JSON Schema. */
function strictValue(value: unknown, definitions: Record<string, unknown> = {}) {
	const strict = strictJsonSchema(schemaOf({ properties: { value }, required: ['value'], type: 'object', ...definitions }))
	return (strict.properties as Record<string, unknown>).value
}

describe('strictJsonSchema', () => {
	test('closes every object and requires all its properties', () => {
		const line = { properties: { name: { type: 'string' } }, required: ['name'], type: 'object' }
		const strictLine = { additionalProperties: false, ...line }

		const strict = strictJsonSchema(schemaOf({ $schema: 'https://json-schema.org/draft/2020-12/schema', properties: { lines: { items: line, type: 'array' }, main: line }, required: ['lines', 'main'], type: 'object' }))

		assert.deepEqual(strict, { additionalProperties: false, properties: { lines: { items: strictLine, type: 'array' }, main: strictLine }, required: ['lines', 'main'], type: 'object' })
	})

	test('makes an optional property required and nullable, without repeating null or touching one with a default', () => {
		const nullable = { anyOf: [{ type: 'string' }, { type: 'null' }] }

		const strict = strictJsonSchema(schemaOf({ properties: { note: { type: 'string' }, page: { default: 1, type: 'integer' }, store: nullable }, type: 'object' }))

		assert.deepEqual(strict.properties, { note: nullable, page: { default: 1, type: 'integer' }, store: nullable })
		assert.deepEqual(strict.required, ['note', 'page', 'store'])
	})

	test('rejects an optional property with its path when optional is "error"', () => {
		const source = schemaOf({ properties: { items: { items: { properties: { note: { type: 'string' } }, type: 'object' }, type: 'array' } }, required: ['items'], type: 'object' })

		assert.throws(() => strictJsonSchema(source, { optional: 'error' }), /items\[\]\.note es opcional/)
	})

	for (const [name, source, expected] of [
		['numeric limits', { description: 'Precio', maximum: 5, minimum: 1, type: 'number' }, { description: 'Precio\n\n{maximum: 5, minimum: 1}', type: 'number' }],
		['an unsupported format', { format: 'cuid', type: 'string' }, { description: '{format: "cuid"}', type: 'string' }],
		['a pattern with a lookahead', { pattern: 'a(?=b)', type: 'string' }, { description: String.raw`{pattern: "a(?=b)"}`, type: 'string' }],
		['a pattern with a word boundary', { pattern: String.raw`\bid`, type: 'string' }, { description: String.raw`{pattern: "\\bid"}`, type: 'string' }],
		['a pattern with a large range', { pattern: 'a{1,5000}', type: 'string' }, { description: '{pattern: "a{1,5000}"}', type: 'string' }],
		['several patterns', { allOf: [{ pattern: 'a' }, { pattern: 'b' }], type: 'string' }, { description: '{pattern: "a", pattern: "b"}', type: 'string' }],
		['a minimum of several items', { items: { type: 'string' }, minItems: 3, type: 'array' }, { description: '{minItems: 3}', items: { type: 'string' }, minItems: 1, type: 'array' }],
	] as const) {
		test(`moves ${name} to the description`, () => {
			assert.deepEqual(strictValue(source), expected)
		})
	}

	for (const [name, source, expected] of [
		['a simple pattern', { pattern: String.raw`^\d{3}-[A-Z]+\\b$`, type: 'string' }, { pattern: String.raw`^\d{3}-[A-Z]+\\b$`, type: 'string' }],
		['a supported format, without its pattern', { format: 'email', pattern: '^(?:a)@b$', type: 'string' }, { format: 'email', type: 'string' }],
		['an integer, without the safe-integer bounds', { maximum: Number.MAX_SAFE_INTEGER, minimum: -Number.MAX_SAFE_INTEGER, type: 'integer' }, { type: 'integer' }],
		['an enum', { enum: ['a', 'b'], type: 'string' }, { enum: ['a', 'b'], type: 'string' }],
		['a oneOf, as anyOf', { oneOf: [{ const: 'a' }, { type: 'number' }] }, { anyOf: [{ const: 'a' }, { type: 'number' }] }],
		['a single allOf, merged', { allOf: [{ type: 'string' }], description: 'Nombre' }, { description: 'Nombre', type: 'string' }],
	] as const) {
		test(`keeps ${name}`, () => {
			assert.deepEqual(strictValue(source), expected)
		})
	}

	test('converts the definitions that the schema references', () => {
		const address = { properties: { street: { type: 'string' } }, type: 'object' }

		const strict = strictJsonSchema(schemaOf({ $defs: { Address: address, Unused: {} }, properties: { home: { $ref: '#/$defs/Address' }, work: { $ref: '#/$defs/Address' } }, required: ['home', 'work'], type: 'object' }))

		assert.deepEqual(strict.properties, { home: { $ref: '#/$defs/Address' }, work: { $ref: '#/$defs/Address' } })
		assert.deepEqual(strict.$defs, { Address: { additionalProperties: false, properties: { street: { anyOf: [{ type: 'string' }, { type: 'null' }] } }, required: ['street'], type: 'object' } })
	})

	for (const [name, source, reason] of [
		['an object with free keys', { additionalProperties: { type: 'number' }, type: 'object' }, /value es un objeto de claves libres/],
		['a tuple', { prefixItems: [{ type: 'string' }], type: 'array' }, /value usa prefixItems/],
		['a value without a type', {}, /value acepta cualquier valor/],
		['an array without an item type', { type: 'array' }, /value\[\] acepta cualquier valor/],
		['an enum with objects', { enum: [{ a: 1 }] }, /value tiene un enum/],
		['a union next to a type', { anyOf: [{ minimum: 1 }], type: 'number' }, /value mezcla una unión/],
		['several object schemas in allOf', { allOf: [{ properties: {} }, { properties: {} }] }, /value combina varios esquemas/],
		['a reference to the root', { $ref: '#' }, /value se contiene a sí mismo/],
		['a recursive definition', { $ref: '#/$defs/Node' }, /value\.next se contiene a sí mismo/],
		['an external reference', { $ref: 'https://example.com/schema.json' }, /value usa la referencia/],
	] as const) {
		test(`rejects ${name} with its path`, () => {
			const $defs = { Node: { properties: { next: { $ref: '#/$defs/Node' } }, type: 'object' } }
			assert.throws(() => strictValue(source, { $defs }), { message: reason, name: 'TypeError' })
		})
	}

	test('reads toJSONSchema() as input when the library has no Standard JSON Schema', () => {
		let received: unknown
		const source: JsonSchemaSource = {
			toJSONSchema(options) {
				received = options
				return { type: 'string' }
			},
			'~standard': standard,
		}

		assert.deepEqual(strictJsonSchema(source), { type: 'string' })
		assert.deepEqual(received, { io: 'input', target: 'draft-2020-12' })
	})

	test('rejects a schema that cannot describe itself', () => {
		assert.throws(() => strictJsonSchema({ '~standard': standard }), /no sabe describirse como JSON Schema/)
	})
})
