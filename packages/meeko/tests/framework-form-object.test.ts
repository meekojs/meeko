import assert from 'node:assert/strict'
import test from 'node:test'

import { convertedPrefix, defaultMaxFormIndex, formObject, InvalidFormError, planFormConversion } from '../src/server/forms/index.ts'

type Entries = [string, FormDataEntryValue][]

/** A plain copy for deepEqual: null-prototype objects compare apart from `{}`. */
function plain(value: unknown): unknown {
	return JSON.parse(JSON.stringify(value))
}

function rejects(entries: Entries, maxIndex?: number): void {
	assert.throws(
		() => formObject(entries, false, maxIndex),
		(error: unknown) => error instanceof InvalidFormError && error.code === 'INVALID_FORM' && error.status === 400,
	)
}

test('plain names, lists and the reserved fields keep their meaning', () => {
	const form = formObject(
		[
			['name', 'Ada'],
			['tag', 'a'],
			['tag', 'b'],
			['tags[]', 'x'],
			['none[]', 'unused'],
			['_csrf', 'token'],
			['return', '/docs'],
			['return', '/other'],
			['', 'empty'],
			['[]', 'empty list'],
		],
		false,
	)
	assert.deepEqual(plain(form.fields), { name: 'Ada', tag: ['a', 'b'], tags: ['x'], none: ['unused'] })
	assert.equal(form.csrf, 'token')
	assert.equal(form.returnTo, '/docs')
	assert.equal(Object.getPrototypeOf(form.fields), null)
})

test('a list with [] stays a list with one value or none', () => {
	const form = formObject([['a.tags[]', 'x']], false)
	assert.deepEqual(plain(form.fields), { a: { tags: ['x'] } })
	const empty = formObject([['photos[]', new File([], '')]], true)
	assert.deepEqual(plain(empty.fields), { photos: [] })
})

test('dotted names build objects and arrays, all without a prototype', () => {
	const form = formObject(
		[
			['address.city', 'Lima'],
			['address.zip', '01234'],
			['items.1.name', 'Vino'],
			['items.0.name', 'Pan'],
			['items.0.tags[]', 'a'],
			['items.0.tags[]', 'b'],
			['items.1.tags[]', 'c'],
			['items.1.note', 'x'],
			['items.1.note', 'y'],
			['list.0', 'p'],
			['list.1', 'q'],
		],
		false,
	)
	assert.deepEqual(plain(form.fields), {
		address: { city: 'Lima', zip: '01234' },
		items: [
			{ name: 'Pan', tags: ['a', 'b'] },
			{ name: 'Vino', tags: ['c'], note: ['x', 'y'] },
		],
		list: ['p', 'q'],
	})
	assert.equal(Object.getPrototypeOf(form.fields.address), null)
	assert.equal(Object.getPrototypeOf((form.fields.items as object[])[0]), null)
	assert.ok(Array.isArray(form.fields.items))
	assert.ok(Array.isArray(form.fields.list))
})

test('a numeric segment is an index only without leading zeros, and the first segment is always a key', () => {
	const form = formObject(
		[
			['0.name', 'first'],
			['a.01', 'padded'],
			['b.0', 'zero'],
		],
		false,
	)
	assert.deepEqual(plain(form.fields), { 0: { name: 'first' }, a: { '01': 'padded' }, b: ['zero'] })
	assert.ok(Array.isArray(form.fields.b))
	assert.ok(!Array.isArray(form.fields.a))
})

test('seven segments are the most, the deepest name that a typed form gives a field', () => {
	assert.deepEqual(
		plain(
			formObject(
				[
					['sections.0.entries.1.name', 'x'],
					['sections.0.entries.0.name', 'y'],
					['a.b.c.d.e', 'z'],
					['org.site.building.floor.rooms.0.name', 'w'],
				],
				false,
			).fields,
		),
		{ sections: [{ entries: [{ name: 'y' }, { name: 'x' }] }], a: { b: { c: { d: { e: 'z' } } } }, org: { site: { building: { floor: { rooms: [{ name: 'w' }] } } } } },
	)
	rejects([['a.b.c.d.e.f.g.h', 'x']])
	rejects([['org.site.building.floor.rooms.0.tags.0', 'x']])
})

test('an index over maxIndex is rejected; the default is 1000 and a custom one is honored', () => {
	assert.equal(defaultMaxFormIndex, 1000)
	rejects([['a.1001', 'x']])
	rejects([['a.99999999999999999999999999999.b', 'x']])
	const full = Array.from({ length: 1001 }, (_, index): [string, string] => [`a.${index}`, 'x'])
	assert.equal((formObject(full, false).fields.a as unknown[]).length, 1001, 'index 1000 is the default highest')
	rejects([...full, ['a.1001', 'x']])
	assert.deepEqual(
		plain(
			formObject(
				[
					['a.0', 'x'],
					['a.1', 'y'],
				],
				false,
				1,
			).fields,
		),
		{ a: ['x', 'y'] },
	)
	rejects(
		[
			['a.0', 'x'],
			['a.1', 'y'],
			['a.2', 'z'],
		],
		1,
	)
	// A bound over the default lets a longer array through.
	assert.equal((formObject([...full, ['a.1001', 'x']], false, 2000).fields.a as unknown[]).length, 1002)
})

test('maxFields counts every entry but _csrf and return; without it there is no maximum', () => {
	const many = Array.from({ length: 5000 }, (): [string, string] => ['tag', 'x'])
	assert.equal((formObject(many, false).fields.tag as string[]).length, 5000)
	assert.equal(
		formObject(
			[
				['_csrf', 't'],
				['a', '1'],
				['b', '2'],
				['return', '/docs'],
			],
			false,
			undefined,
			2,
		).fields.b as string,
		'2',
	)
	for (const [label, entries] of [
		[
			'different names',
			[
				['a', '1'],
				['b', '2'],
				['c', '3'],
			],
		],
		[
			'a repeated name',
			[
				['a', '1'],
				['a', '2'],
				['a', '3'],
			],
		],
		[
			'names that are left out',
			[
				['', '1'],
				['__proto__', '2'],
				['a..b', '3'],
			],
		],
		[
			'empty file inputs',
			[
				['a', new File([], '')],
				['b', new File([], '')],
				['c', new File([], '')],
			],
		],
	] as [string, Entries][]) {
		assert.throws(
			() => formObject([...entries, ['return', '/docs']], true, undefined, 2),
			(error: unknown) => error instanceof InvalidFormError && error.returnTo === '/docs',
			label,
		)
	}
})

test('a gap in an array is rejected, however the indexes arrive', () => {
	rejects([['a.1', 'x']])
	rejects([
		['a.0', 'x'],
		['a.2', 'y'],
	])
	rejects([
		['a.0.b.1', 'x'],
		['a.0.b.2', 'y'],
	])
	assert.doesNotThrow(() =>
		formObject(
			[
				['a.2', 'z'],
				['a.0', 'x'],
				['a.1', 'y'],
			],
			false,
		),
	)
})

test('a node used as object and as array, or as field and as container, is rejected', () => {
	rejects([
		['a.0', 'x'],
		['a.b', 'y'],
	])
	rejects([
		['a.b', 'y'],
		['a.0', 'x'],
	])
	rejects([
		['a', 'x'],
		['a.b', 'y'],
	])
	rejects([
		['a.b', 'y'],
		['a', 'x'],
	])
	rejects([
		['a[]', 'x'],
		['a.b', 'y'],
	])
	rejects([
		['a.b', 'y'],
		['a[]', 'x'],
	])
	rejects([
		['a.0.b', 'x'],
		['a.0', 'y'],
	])
	rejects([
		['a.0', 'x'],
		['a.0.b', 'y'],
	])
})

test('a rejected form still reads return and csrf, wherever they come', () => {
	let error: unknown
	try {
		formObject(
			[
				['a.1', 'x'],
				['return', '/docs'],
			],
			false,
		)
	} catch (caught) {
		error = caught
	}
	assert.ok(error instanceof InvalidFormError)
	assert.equal(error.returnTo, '/docs')
})

test('a reserved or empty segment at any depth leaves the entry out and pollutes nothing', () => {
	const names = ['__proto__.x', 'constructor.x', 'prototype.x', 'a.__proto__.x', 'a.constructor.prototype.x', 'a.0.__proto__.polluted', 'a.b.c.prototype', '__proto__', 'a..b', '.a', 'a.', 'a.b.c.d.__proto__']
	const form = formObject([...names.map((name): [string, string] => [name, 'polluted']), ['a.b', 'kept']], false)
	assert.deepEqual(plain(form.fields), { a: { b: 'kept' } })
	assert.equal(({} as Record<string, unknown>).x, undefined)
	assert.equal(({} as Record<string, unknown>).polluted, undefined)
	assert.equal(Object.hasOwn(Object.prototype, 'polluted'), false)
	assert.equal(Object.hasOwn(Object.prototype, 'x'), false)
})

test('a repeated full name is a list, and a skipped empty file leaves no key', () => {
	const form = formObject(
		[
			['a.b', 'x'],
			['a.b', 'y'],
			['a.b', 'z'],
			['a.file', new File([], '')],
			['top', new File([], '')],
		],
		true,
	)
	assert.deepEqual(plain(form.fields), { a: { b: ['x', 'y', 'z'] } })
	const real = new File(['hi'], 'hi.txt')
	const withFile = formObject([['docs.0.file', real]], true)
	assert.equal((withFile.fields.docs as { file: File }[])[0]!.file, real)
	assert.equal(formObject([['docs.0.file', real]], false).rejectedFile, true)
})

test('the second pass converts the leaves at the paths of the issues and copies only their parents', () => {
	const form = formObject(
		[
			['customer', 'Ada'],
			['address.zip', '01234'],
			['items.0.qty', '2'],
			['items.0.name', 'Pan'],
			['items.1.qty', '1.5'],
			['flags[]', 'on'],
			['flags[]', ''],
			['n', '7'],
		],
		false,
	)
	const plan = planFormConversion(form.fields, ['items.0.qty', 'items.1.qty', 'flags.1', 'items.1', 'items', 'missing.deep', 'customer', ''])
	assert.ok(plan)
	assert.deepEqual([...plan.converted].sort(), ['flags', 'items.0.qty', 'items.1.qty'])
	assert.deepEqual(plain(plan.value), { customer: 'Ada', address: { zip: '01234' }, items: [{ qty: 2, name: 'Pan' }, { qty: 1.5 }], flags: [true], n: '7' })
	// The form of the first attempt is untouched.
	assert.deepEqual(plain(form.fields.items), [{ qty: '2', name: 'Pan' }, { qty: '1.5' }])
	assert.equal(plan.value.address, form.fields.address, 'a branch without conversions is shared')
	assert.equal(planFormConversion(form.fields, ['customer', 'address', 'items.0.name']), undefined)
})

test('the converted field that holds an issue path is its own path or its list', () => {
	const converted = new Set(['flags', 'items.0.qty'])
	assert.equal(convertedPrefix('flags.1', converted), 'flags')
	assert.equal(convertedPrefix('flags', converted), 'flags')
	assert.equal(convertedPrefix('items.0.qty', converted), 'items.0.qty')
	assert.equal(convertedPrefix('items.0', converted), undefined)
	assert.equal(convertedPrefix('items.0.name', converted), undefined)
	assert.equal(convertedPrefix('', converted), undefined)
})
