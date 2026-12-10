import assert from 'node:assert/strict'
import test from 'node:test'

import { StateStore } from '../src/app/runtime/state.ts'
import { escapeHtml, jsonCopy, serializeJson } from '../src/core/server.ts'

const separators = '  '

test('serializeJson writes the exact JSON text, escaped for an inline <script>', () => {
	const hidden = Object.defineProperty({ shown: 1 }, 'hidden', { value: 2, enumerable: false })
	const bare: Record<string, unknown> = Object.create(null)
	bare.key = 'value'
	const cases: readonly (readonly [unknown, string])[] = [
		[{ html: '<a href="x">&amp;</a>', separators }, '{"html":"\\u003ca href=\\"x\\"\\u003e\\u0026amp;\\u003c/a\\u003e","separators":"\\u2028\\u2029"}'],
		[{ nested: [{ a: null, b: true }, 'é 😀', -0, 1.5e300] }, '{"nested":[{"a":null,"b":true},"é 😀",0,1.5e+300]}'],
		[hidden, '{"shown":1}'],
		[bare, '{"key":"value"}'],
		['plain', '"plain"'],
		[{}, '{}'],
	]
	for (const [value, json] of cases) assert.equal(serializeJson(value), json)
})

/** Each value JSON would change silently, with the exact message that names its path. */
function rejectedValues(): (readonly [string, unknown, string])[] {
	const circular: { inner: { back?: unknown } } = { inner: {} }
	circular.inner.back = circular
	const accessor = Object.defineProperty({}, 'x', { get: () => 1, enumerable: true })
	const symbolKey = { nested: { [Symbol('key')]: 1 } }
	const hiddenSymbol = { nested: Object.defineProperty({}, Symbol('key'), { value: 1, enumerable: false }) }
	const accessorBeforeSymbol = {
		[Symbol('key')]: 1,
		get a() {
			return 1
		},
	}
	class Point {
		x = 1
	}
	return [
		['non-finite number', { list: [1, Number.POSITIVE_INFINITY] }, 'Non-finite number at $.list.1'],
		['undefined', { a: { b: undefined } }, 'Non-serializable value at $.a.b'],
		['function', { fn: () => 1 }, 'Non-serializable value at $.fn'],
		['bigint at the root', 1n, 'Non-serializable value at $'],
		['date', { when: new Date(0) }, 'Non-plain object at $.when'],
		['map', { map: new Map() }, 'Non-plain object at $.map'],
		['class instance', [new Point()], 'Non-plain object at $.0'],
		['own toJSON', { x: { toJSON: () => 1 } }, 'Custom toJSON at $.x'],
		// eslint-disable-next-line no-sparse-arrays -- the hole is the input under test.
		['sparse array', { list: [1, , 3] }, 'Sparse array at $.list[1]'],
		['circular reference', circular, 'Circular reference at $.inner.back'],
		['accessor', { obj: accessor }, 'Accessor property at $.obj.x'],
		['symbol key', symbolKey, 'Symbol key at $.nested'],
		['non-enumerable symbol key', hiddenSymbol, 'Symbol key at $.nested'],
		['accessor before a symbol key', accessorBeforeSymbol, 'Accessor property at $.a'],
	]
}

test('serializeJson and jsonCopy reject what JSON would change, naming its path', () => {
	for (const [name, value, message] of rejectedValues()) {
		for (const convert of [serializeJson, jsonCopy]) {
			assert.throws(() => convert(value), { name: 'TypeError', message }, `${convert.name}: ${name}`)
		}
	}
})

test('an object repeated outside its own ancestors is not circular', () => {
	const shared = { id: 1 }
	assert.equal(serializeJson({ a: shared, b: [shared] }), '{"a":{"id":1},"b":[{"id":1}]}')
})

test('jsonCopy returns a fresh copy equal to what a JSON client reads', () => {
	const value = { list: [{ id: 1 }], text: '<b>', zero: -0 }
	const copy = jsonCopy(value) as typeof value
	assert.deepEqual(copy, { list: [{ id: 1 }], text: '<b>', zero: 0 })
	assert.notEqual(copy.list, value.list)
})

test('escapeHtml writes the text of any value with the five HTML characters escaped', () => {
	const cases: readonly (readonly [unknown, string])[] = [
		['', ''],
		['plain text, é 😀', 'plain text, é 😀'],
		[`<a href="x" title='y'>&amp;</a>`, '&lt;a href=&quot;x&quot; title=&#39;y&#39;&gt;&amp;amp;&lt;/a&gt;'],
		['tail &', 'tail &amp;'],
		[42, '42'],
		[null, 'null'],
		[undefined, 'undefined'],
		[{ toString: () => '<b>' }, '&lt;b&gt;'],
	]
	for (const [value, html] of cases) assert.equal(escapeHtml(value), html)
})

test('the state store rejects values that cannot travel, naming the key', () => {
	assert.throws(() => new StateStore({ when: new Date(0) }), { name: 'TypeError', message: 'Non-plain object at $.when' })
	const store = new StateStore()
	assert.throws(() => store.seed({ list: [Number.NaN] }), { name: 'TypeError', message: 'Non-finite number at $.list.0' })
	store.get<{ ok: unknown }>('later', () => ({ ok: true })).value = { ok: new Map() }
	assert.throws(() => store.snapshot(), { name: 'TypeError', message: 'Non-plain object at $.later.ok' })
})
