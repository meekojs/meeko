import { Window as HappyWindow } from 'happy-dom'
import assert from 'node:assert/strict'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import test from 'node:test'
import { pathToFileURL } from 'node:url'

import type { ClientComponent } from '../src/app/runtime/client.ts'
import type * as client_tsTypes from '../src/app/runtime/client.ts'
import type { RouteRecord } from '../src/app/runtime/router.ts'
import type { FieldArray, FieldRow, FormField } from '../src/framework.ts'
import type { ReadonlySignal, Signal } from '../src/index.ts'
import type * as framework_render_tsTypes from '../src/server/runtime/framework-render.ts'

import { provideBrowserWindow } from '../src/app/composables/useStorage.ts'
import { collectMounted, runMounted } from '../src/app/runtime/lifecycle.ts'
import { createRouteManifest } from '../src/app/runtime/router.ts'
import { compile } from '../src/compiler.ts'
import { ClientError, useField, useFieldArray, useForm } from '../src/framework.ts'
import { createRoot, effect } from '../src/index.ts'

type Issue = { readonly message: string; readonly path?: readonly (PropertyKey | { readonly key: PropertyKey })[] }
type Result<O> = { readonly value: O; readonly issues?: undefined } | { readonly issues: readonly Issue[] }

/** A Standard Schema v1 written by hand, with the same shape as a Valibot schema. */
function schema<I, O = I>(validate: (value: I) => Result<O> | Promise<Result<O>>) {
	return {
		'~standard': {
			version: 1 as const,
			vendor: 'test',
			validate: (value: unknown) => validate(value as I),
			types: undefined as { readonly input: I; readonly output: O } | undefined,
		},
	}
}

type Item = { id: number; name: string; meta: { code: string } }
type Cart = {
	title: string
	items: Item[]
	order: { lines: Item[] }
	tags: string[]
	// A name that looks like the ID of a row field.
	'items-r0-name': string
}

const item = (name: string, id = 0): Item => ({ id, name, meta: { code: `c-${name}` } })

const blank = (): Cart => ({
	title: 'Pedido',
	items: [item('a', 1), item('b', 2), item('c', 3)],
	order: { lines: [item('l0', 10), item('l1', 11)] },
	tags: ['x'],
	'items-r0-name': '',
})

const rules = (input: Cart): Issue[] => {
	const issues: Issue[] = []
	input.items.forEach((row, index) => {
		if (!row.name) issues.push({ message: 'Escribe un nombre.', path: [{ key: 'items' }, { key: index }, { key: 'name' }] })
	})
	input.order.lines.forEach((row, index) => {
		if (!row.name) issues.push({ message: 'Escribe una línea.', path: [{ key: 'order' }, { key: 'lines' }, { key: index }, { key: 'name' }] })
	})
	if (input.items.length === 0) issues.push({ message: 'Añade al menos un elemento.', path: [{ key: 'items' }] })
	// A rule about the order, to see the array revalidate after a move.
	if (input.items[0]?.name === 'z') issues.push({ message: 'El primero no puede ser z.', path: [{ key: 'items' }] })
	if (input.order.lines.length === 0) issues.push({ message: 'Añade una línea.', path: [{ key: 'order' }, { key: 'lines' }] })
	return issues
}

const cart = schema<Cart>((input) => {
	const issues = rules(input)
	return issues.length ? { issues } : { value: input }
})

const flush = async (): Promise<void> => {
	for (let index = 0; index < 10; index++) await new Promise((resolve) => setTimeout(resolve, 0))
}

/** Runs `work` with `NODE_ENV` set to `mode` (unset for `undefined`). */
function inMode<T>(mode: string | undefined, work: () => T): T {
	const previous = process.env.NODE_ENV
	if (mode === undefined) delete process.env.NODE_ENV
	else process.env.NODE_ENV = mode
	try {
		return work()
	} finally {
		if (previous === undefined) delete process.env.NODE_ENV
		else process.env.NODE_ENV = previous
	}
}

type Mode = 'submit' | 'blur' | 'change'
const makeForm = (options: { validateOn?: Mode; initial?: Partial<Cart> } = {}) => useForm({ schema: cart, initial: { ...blank(), ...options.initial }, submit: () => 'ok', ...(options.validateOn ? { validateOn: options.validateOn } : {}) })

const names = (form: ReturnType<typeof makeForm>): string[] => form.fields.items.value.map((row) => row.name)
const keysOf = (array: { readonly rows: ReadonlySignal<readonly { readonly key: string }[]> }): string[] => array.rows.value.map((row) => row.key)

test('every operation writes the array and keeps the keys, the rows and the index signals in step', () => {
	const form = makeForm()
	const items = useFieldArray(form, 'items')
	assert.equal(useFieldArray(form, 'items'), items, 'the same path gives the same object')
	assert.notEqual(useFieldArray(form, 'order.lines'), items)
	assert.deepEqual(keysOf(items), ['r0', 'r1', 'r2'])
	const rowObjects = new Map(items.rows.value.map((row) => [row.key, row]))
	const indexes = (): number[] => items.rows.value.map((row) => row.index.value)
	const check = (expectedNames: string[], expectedKeys: string[]): void => {
		assert.deepEqual(names(form), expectedNames)
		assert.deepEqual(keysOf(items), expectedKeys)
		assert.deepEqual(
			indexes(),
			expectedKeys.map((_, index) => index),
		)
		assert.equal(items.length.value, expectedKeys.length)
		for (const row of items.rows.value) assert.equal(row.value.value, form.fields.items.value[row.index.value], 'the lens of a row reads its item')
		for (const row of items.rows.value) if (rowObjects.has(row.key)) assert.equal(row, rowObjects.get(row.key), 'a row is the same object while its key lives')
	}
	check(['a', 'b', 'c'], ['r0', 'r1', 'r2'])

	items.push(item('d'))
	check(['a', 'b', 'c', 'd'], ['r0', 'r1', 'r2', 'r3'])
	items.prepend(item('z'))
	check(['z', 'a', 'b', 'c', 'd'], ['r4', 'r0', 'r1', 'r2', 'r3'])
	items.insert(2, item('m'))
	check(['z', 'a', 'm', 'b', 'c', 'd'], ['r4', 'r0', 'r5', 'r1', 'r2', 'r3'])
	items.insert(6, item('end'))
	check(['z', 'a', 'm', 'b', 'c', 'd', 'end'], ['r4', 'r0', 'r5', 'r1', 'r2', 'r3', 'r6'])
	items.remove(6)
	items.remove(0)
	check(['a', 'm', 'b', 'c', 'd'], ['r0', 'r5', 'r1', 'r2', 'r3'])
	items.remove([0, 2, 0])
	check(['m', 'c', 'd'], ['r5', 'r2', 'r3'])
	items.move(0, 2)
	check(['c', 'd', 'm'], ['r2', 'r3', 'r5'])
	items.move(2, 0)
	check(['m', 'c', 'd'], ['r5', 'r2', 'r3'])
	items.swap(0, 2)
	check(['d', 'c', 'm'], ['r3', 'r2', 'r5'])
	items.update(1, item('C'))
	check(['d', 'C', 'm'], ['r3', 'r2', 'r5'])
	items.replace([item('x'), item('y')])
	assert.deepEqual(names(form), ['x', 'y'])
	assert.deepEqual(keysOf(items), ['r7', 'r8'], 'replace without `key` makes new rows')
	assert.notEqual(items.rows.value[0], rowObjects.get('r3'))

	// A no-op leaves the array object alone.
	const before = form.fields.items.value
	items.move(1, 1)
	items.swap(0, 0)
	items.remove([])
	assert.equal(form.fields.items.value, before)
	// The row removes itself, wherever it is now.
	items.rows.value[0]!.remove()
	assert.deepEqual(names(form), ['y'])
	items.rows.value[0]!.remove()
	assert.deepEqual(keysOf(items), [])
	assert.equal(items.length.value, 0)
})

test('an index out of range throws a RangeError in development and is ignored otherwise', () => {
	const form = makeForm()
	const items = useFieldArray(form, 'items')
	const before = form.fields.items.value
	const calls: Array<() => void> = [() => items.insert(4, item('x')), () => items.insert(-1, item('x')), () => items.remove(3), () => items.remove([0, 9]), () => items.move(0, 3), () => items.move(5, 0), () => items.swap(0, 3), () => items.update(3, item('x')), () => items.insert(1.5, item('x'))]
	for (const call of calls) inMode('development', () => assert.throws(call, RangeError))
	assert.equal(form.fields.items.value, before, 'a failed operation writes nothing')
	for (const call of calls.slice(0, 2).concat(calls.slice(4))) inMode('production', () => call())
	assert.equal(form.fields.items.value, before)
	// In production the valid indexes of a mixed list still apply.
	inMode('production', () => items.remove([0, 9]))
	assert.deepEqual(names(form), ['b', 'c'])
	assert.throws(() => items.replace('no' as never), TypeError)
})

test('the messages of the schema and of the server follow their row through every operation', async () => {
	const form = makeForm({ initial: { items: [item('a'), item(''), item('c')] } })
	const items = useFieldArray(form, 'items')
	const [first, second, third] = items.rows.value as [FieldRow<Item>, FieldRow<Item>, FieldRow<Item>]
	assert.equal(await form.validate(), false)
	assert.deepEqual(form.errors.value, { 'items.1.name': 'Escribe un nombre.' })
	assert.equal(second.field('name').error.value, 'Escribe un nombre.')

	items.move(1, 0)
	assert.deepEqual(form.errors.value, { 'items.0.name': 'Escribe un nombre.' }, 'the message went with its row')
	assert.deepEqual([first.field('name').error.value, second.field('name').error.value, third.field('name').error.value], [undefined, 'Escribe un nombre.', undefined])
	items.swap(0, 2)
	assert.deepEqual(form.errors.value, { 'items.2.name': 'Escribe un nombre.' })
	items.insert(0, item('n'))
	assert.deepEqual(form.errors.value, { 'items.3.name': 'Escribe un nombre.' })
	items.prepend(item('p'))
	assert.deepEqual(form.errors.value, { 'items.4.name': 'Escribe un nombre.' })
	items.remove(0)
	items.push(item('q'))
	assert.deepEqual(form.errors.value, { 'items.3.name': 'Escribe un nombre.' })
	assert.equal(second.field('name').error.value, 'Escribe un nombre.')
	assert.equal(second.index.value, 3)
	assert.deepEqual(second.errors.value, ['Escribe un nombre.'])
	assert.equal(second.error.value, 'Escribe un nombre.', 'the row shows the first message of its fields')

	// The row that has it is the only one removed: its message goes with it.
	second.remove()
	assert.deepEqual(form.errors.value, {})
	assert.equal(form.error.value, null)

	// Messages that the server sent (they survive the refreshes of the schema) move the same way.
	form.setErrors({ 'items.0.name': 'Ya existe.', 'items.2.meta.code': 'Código repetido.', title: 'Título.' })
	const rows = [...items.rows.value]
	items.move(0, 2)
	assert.deepEqual(form.errors.value, { title: 'Título.', 'items.2.name': 'Ya existe.', 'items.1.meta.code': 'Código repetido.' })
	assert.equal(rows[0]!.field('name').error.value, 'Ya existe.')
	assert.equal(rows[2]!.field('meta.code').error.value, 'Código repetido.')
	assert.deepEqual([rows[0]!.error.value, rows[0]!.errors.value], ['Ya existe.', ['Ya existe.']])
	items.remove(1)
	assert.deepEqual(form.errors.value, { title: 'Título.', 'items.1.name': 'Ya existe.' })
	items.prepend(item('w'))
	assert.deepEqual(form.errors.value, { title: 'Título.', 'items.2.name': 'Ya existe.' })
	// Editing the field of the row that has the message clears only that one.
	rows[0]!.field('name').value.value = 'otro'
	assert.deepEqual(form.errors.value, { title: 'Título.' })

	// A message set by hand on a row field follows too.
	rows[1]!.field('name').setError('A mano.')
	const at = rows[1]!.index.value
	items.move(at, 0)
	assert.deepEqual(form.errors.value, { title: 'Título.', 'items.0.name': 'A mano.' })
})

test('touched follows the row: leaving a field marks that row, and moving it does not move the mark to the neighbour', () => {
	const form = makeForm()
	const items = useFieldArray(form, 'items')
	const [first, second, third] = items.rows.value as [FieldRow<Item>, FieldRow<Item>, FieldRow<Item>]
	second.field('name').blur()
	assert.deepEqual([first.touched.value, second.touched.value, third.touched.value, items.touched.value, form.touched.value], [false, true, false, true, true])
	items.move(1, 2)
	assert.deepEqual([first.touched.value, second.touched.value, third.touched.value], [false, true, false])
	assert.deepEqual([useField(form, 'items.1.name').touched.value, useField(form, 'items.2.name').touched.value], [false, true], 'by index, the mark is where the row is')
	items.prepend(item('x'))
	items.insert(2, item('y'))
	assert.deepEqual([second.touched.value, second.field('name').touched.value, second.field('meta.code').touched.value], [true, true, false])
	assert.equal(useField(form, 'items.4.name').touched.value, true)
	items.remove(second.index.value)
	assert.equal(items.touched.value, false, 'a removed row takes its mark with it')
	assert.equal(form.touched.value, false)
	// A submission touches every row, including the ones added later.
	return form.validate().then(() => {
		assert.ok(items.rows.value.every((row) => row.touched.value))
		items.push(item('late'))
		assert.equal(items.rows.value.at(-1)!.touched.value, false)
	})
})

test('issues that arrive later by index belong to the row that is at that index then', async () => {
	let fail: readonly { path: string; message: string }[] = []
	const form = useForm({
		initial: blank(),
		submit: () => {
			throw new ClientError('INVALID_BODY', 400, 'r', fail)
		},
	})
	const items = useFieldArray(form, 'items')
	const [first, second, third] = items.rows.value as [FieldRow<Item>, FieldRow<Item>, FieldRow<Item>]
	items.move(0, 2)
	fail = [{ path: 'items.0.name', message: 'Del servidor.' }]
	assert.equal((await form.trySubmit()).ok, false)
	assert.equal(second.field('name').error.value, 'Del servidor.', 'the row at index 0 now')
	assert.equal(first.field('name').error.value, undefined)
	items.swap(0, 1)
	assert.equal(third.field('name').error.value, undefined)
	assert.equal(second.field('name').error.value, 'Del servidor.')
	form.setErrors([{ path: 'items.0.meta.code', message: 'Código.' }])
	assert.equal(third.field('meta.code').error.value, 'Código.')
	items.remove(0)
	assert.deepEqual(form.errors.value, {})
	// And with a schema, whatever it finds at an index is attributed to the row there.
	const checked = makeForm({ initial: { items: [item('a'), item('b')] } })
	const checkedItems = useFieldArray(checked, 'items')
	const [a, b] = checkedItems.rows.value as [FieldRow<Item>, FieldRow<Item>]
	checkedItems.move(0, 1)
	b.field('name').value.value = ''
	a.field('name').value.value = ''
	assert.equal(await checked.validate(), false)
	assert.deepEqual(Object.keys(checked.errors.value).sort(), ['items.0.name', 'items.1.name'])
	assert.equal(b.field('name').error.value, 'Escribe un nombre.')
	assert.equal(b.index.value, 0)
})

test('a removed row loses its state and its fields stop following the form', () => {
	const form = makeForm()
	const items = useFieldArray(form, 'items')
	const [, second] = items.rows.value as [FieldRow<Item>, FieldRow<Item>]
	const name = second.field('name')
	const code = second.field('meta.code')
	form.setErrors({ 'items.1.name': 'Mal.', 'items.1.meta.code': 'Peor.', 'items.2.name': 'Otra.' })
	name.blur()
	assert.deepEqual([name.error.value, code.error.value, name.touched.value], ['Mal.', 'Peor.', true])
	const reads: Array<string | undefined> = []
	const stop = createRoot((release) => {
		effect(() => {
			reads.push(name.error.value)
		})
		return release
	})
	reads.length = 0
	items.remove(1)
	assert.deepEqual(form.errors.value, { 'items.1.name': 'Otra.' }, 'the state of the row is gone, the next row keeps its own')
	assert.equal(form.touched.value, false)
	assert.deepEqual(reads, [], 'a disposed field no longer reacts to the form')
	// It stays at what it had and does not write, answer or take a new place.
	form.setErrors({ 'items.1.name': 'Nueva.' })
	assert.equal(name.error.value, 'Mal.', 'its computeds are released')
	const next = form.fields.items.value
	name.value.value = 'fantasma'
	name.blur()
	name.setError('nada')
	name.reset()
	assert.equal(form.fields.items.value, next, 'a removed row writes nothing')
	assert.equal(form.touched.value, false)
	assert.deepEqual(form.errors.value, { 'items.1.name': 'Nueva.' })
	assert.equal(second.field('name'), name, 'the field of a removed row is still the cached one')
	// A field asked for after the removal is a snapshot that owns nothing.
	assert.equal(typeof second.field('id').value.value, 'number')
	assert.notEqual(second.field('id'), second.field('id'), 'and it is not cached')
	stop()

	// Fields of the rows that stay survive the removal of another one.
	const [kept] = items.rows.value as [FieldRow<Item>]
	const keptName = kept.field('name')
	items.remove(1)
	keptName.value.value = 'sigue'
	assert.equal(form.fields.items.value[0]!.name, 'sigue')
})

test('the ID of a row field follows its key, never repeats another field and is found by a real focusout', async () => {
	const browser = new HappyWindow({ url: 'https://example.test/' })
	try {
		const { value, unmount } = mount(browser, () => {
			const form = makeForm({ validateOn: 'blur' })
			return { form, items: useFieldArray(form, 'items'), lines: useFieldArray(form, 'order.lines') }
		})
		const { form, items, lines } = value
		const [first, second, third] = items.rows.value as [FieldRow<Item>, FieldRow<Item>, FieldRow<Item>]
		const name = second.field('name')
		const id = name.id
		assert.match(id, /^.+-items-_Rr1-name$/)
		assert.ok(!id.includes('__'), 'a double underscore is reserved for the options of a radio group')
		assert.ok(!second.field('meta.code').id.includes('__'))
		assert.equal(second.field('meta.code').id, id.replace(/name$/, 'meta_1acode'))
		const plain = [form.field('items.1.name').id, form.field('items-r0-name').id, useField(form, 'items').id]
		const rowIds = [first, second, third].flatMap((row) => [row.field('name').id, row.field('meta.code').id, (row.field as (sub: string) => { readonly id: string })('').id])
		const every = [...plain, ...rowIds]
		assert.equal(new Set(every).size, every.length, `no two fields share an ID: ${every.join(' ')}`)
		assert.ok(!rowIds.includes(form.field('items-r0-name').id), 'a top-level key that spells a row ID does not collide with it')
		assert.match(first.field('name').attrs.value.id, /-items-_Rr0-name$/)
		assert.equal(lines.rows.value[0]!.field('name').id.includes('order_1alines'), true)

		browser.document.body.innerHTML = [id, `${third.field('meta.code').id}x`, third.field('meta.code').id].map((each) => `<input id="${each}">`).join('')
		items.move(1, 0)
		assert.equal(name.id, id, 'the ID does not change when the row moves')
		assert.equal(name.name, 'items.0.name')
		assert.equal(name.attrs.value.name, 'items.0.name', 'the name carries the new index')
		assert.equal(first.field('name').attrs.value.name, 'items.1.name')
		assert.equal(second.index.value, 0)

		leave(browser, id)
		assert.deepEqual([second.touched.value, first.touched.value, useField(form, 'items.0.name').touched.value], [true, false, true], 'the focusout reaches the row where it is now')
		assert.equal(form.field('items.1.name').touched.value, false)
		form.setErrors({})
		name.value.value = ''
		items.swap(0, 2)
		leave(browser, id)
		assert.equal((form.errors.value as Record<string, string>)['items.2.name'], 'Escribe un nombre.', 'with validateOn blur, leaving the moved row validates its path')
		assert.equal(name.error.value, 'Escribe un nombre.')
		// An ID that merely starts like one of a row is no field, and an option of a row is.
		leave(browser, `${third.field('meta.code').id}x`)
		assert.equal(third.touched.value, false)
		leave(browser, third.field('meta.code').id)
		assert.equal(third.touched.value, true)
		// A removed row's ID is no longer resolved.
		items.remove(third.index.value)
		items.remove(second.index.value)
		assert.equal(form.touched.value, false)
		leave(browser, id)
		assert.equal(form.touched.value, false)
		unmount()
	} finally {
		await browser.happyDOM.close()
	}
})

test('dirty of a row compares with the row of the same key, and the array also notices the order', () => {
	const form = makeForm()
	const items = useFieldArray(form, 'items')
	const [first, second, third] = items.rows.value as [FieldRow<Item>, FieldRow<Item>, FieldRow<Item>]
	const dirty = (): boolean[] => [first, second, third].map((row) => row.field('name').dirty.value)
	assert.deepEqual([items.dirty.value, form.dirty.value, ...dirty()], [false, false, false, false, false])
	items.move(0, 2)
	assert.deepEqual(dirty(), [false, false, false], 'moving rows does not change them')
	assert.deepEqual([first.dirty.value, second.dirty.value, third.dirty.value], [false, false, false])
	assert.deepEqual([items.dirty.value, form.dirty.value], [true, true], 'the order is a change of the array')
	items.move(2, 0)
	assert.equal(items.dirty.value, false, 'back to the reference order')
	second.field('name').value.value = 'B'
	assert.deepEqual(dirty(), [false, true, false])
	assert.equal(second.dirty.value, true)
	assert.equal(second.field('meta.code').dirty.value, false)
	items.swap(0, 1)
	assert.deepEqual(dirty(), [false, true, false], 'a dirty row stays dirty and the neighbours stay clean')
	const added = (items.push(item('n')), items.rows.value.at(-1)!)
	assert.equal(added.field('name').dirty.value, true, 'a new row has no counterpart in the reference')
	assert.equal(added.dirty.value, true)
	added.remove()
	// commit makes the current rows the reference.
	form.commit()
	assert.deepEqual([items.dirty.value, form.dirty.value, ...dirty()], [false, false, false, false, false])
	items.swap(0, 2)
	assert.deepEqual(dirty(), [false, false, false])
	assert.equal(items.dirty.value, true)
	// reset(): the rows go back to the reference and are new rows, clean.
	form.reset()
	assert.deepEqual(names(form), ['a', 'b', 'c'])
	assert.equal(items.dirty.value, false)
	assert.ok(items.rows.value.every((row) => !row.dirty.value && !row.field('name').dirty.value))
	items.rows.value[1]!.field('name').value.value = 'edit'
	assert.equal(items.rows.value[1]!.field('name').dirty.value, true)
	items.rows.value[1]!.field('name').reset()
	assert.equal(names(form)[1], 'b', 'resetting the field of a row restores it from the row of its key')
	// Resetting a field of a row that is not in the reference only clears its state.
	items.push(item('new'))
	const extra = items.rows.value.at(-1)!
	extra.field('name').setError('Mal.')
	extra.field('name').reset()
	assert.equal(extra.field('name').error.value, undefined)
	assert.equal(extra.field('name').value.value, 'new')
	// revert() takes the rows back to the reference, not to `initial`.
	form.commit({ items: [item('x'), item('y')] })
	items.remove(0)
	items.push(item('z'))
	form.revert()
	assert.deepEqual(names(form), ['x', 'y'])
	assert.deepEqual(
		items.rows.value.map((row) => [row.field('name').value.value, row.dirty.value]),
		[
			['x', false],
			['y', false],
		],
	)
	assert.equal(form.dirty.value, false)
	// load makes the loaded array the reference.
	form.load({ items: [item('p'), item('q')] })
	assert.equal(items.dirty.value, false)
	assert.ok(items.rows.value.every((row) => !row.field('name').dirty.value))
	items.swap(0, 1)
	assert.ok(items.rows.value.every((row) => !row.field('name').dirty.value))
	assert.equal(items.dirty.value, true)
})

test('the `key` option gives rows their own identity, which load, reset and replace respect', () => {
	const form = makeForm()
	const items = useFieldArray(form, 'items', { key: (each) => each.id })
	assert.deepEqual(keysOf(items), ['1', '2', '3'])
	const [one, two, three] = items.rows.value as [FieldRow<Item>, FieldRow<Item>, FieldRow<Item>]
	items.move(0, 2)
	assert.deepEqual(keysOf(items), ['2', '3', '1'])
	items.push(item('d', 4))
	items.prepend(item('z', 9))
	assert.deepEqual(keysOf(items), ['9', '2', '3', '1', '4'])
	assert.equal(items.rows.value[1], two, 'identity by key')
	form.setErrors({ 'items.1.name': 'Del dos.' })
	items.swap(1, 4)
	assert.equal(two.field('name').error.value, 'Del dos.')
	assert.equal(two.field('name').id.endsWith('-items-_R2-name'), true)

	// replace keeps the rows whose key is still there, with their state.
	items.replace([item('uno', 1), item('dos', 2), item('seis', 6)])
	assert.deepEqual(keysOf(items), ['1', '2', '6'])
	assert.equal(items.rows.value[0], one)
	assert.equal(items.rows.value[1], two)
	assert.equal(two.index.value, 1)
	assert.equal(two.field('name').error.value, undefined, 'its value changed, so its server message is gone')
	assert.notEqual(items.rows.value[2], three)

	// load and reset: the rows of the same key stay the same objects.
	form.load({ items: [item('tres', 3), item('uno', 1)] })
	assert.deepEqual(keysOf(items), ['3', '1'])
	assert.equal(items.rows.value[1], one)
	assert.equal(items.dirty.value, false)
	one.field('name').value.value = 'cambiado'
	assert.equal(one.field('name').dirty.value, true)
	form.reset()
	assert.deepEqual(keysOf(items), ['1', '2', '3'])
	assert.equal(items.rows.value[0], one)
	assert.equal(one.field('name').value.value, 'a')
	assert.equal(one.field('name').dirty.value, false)

	// A repeated key is a mistake in development, and the array stays as it was.
	const before = form.fields.items.value
	inMode('development', () => assert.throws(() => items.push(item('otra', 2)), /key "2" is repeated/))
	assert.equal(form.fields.items.value, before)
	assert.deepEqual(keysOf(items), ['1', '2', '3'])
	inMode('production', () => items.push(item('otra', 2)))
	assert.equal(items.length.value, 4)
	assert.equal(new Set(keysOf(items)).size, 4, 'in production a repeated key still gets a key of its own')
	assert.equal(keysOf(items)[1], '2')
})

test('without `key`, reset, load and replace make new rows with new keys, and an outside write keeps the keys by position', () => {
	const form = makeForm()
	const items = useFieldArray(form, 'items')
	const original = [...items.rows.value]
	form.reset()
	assert.deepEqual(keysOf(items), ['r3', 'r4', 'r5'])
	assert.ok(items.rows.value.every((row, index) => row !== original[index]))
	form.load({ items: [item('x')] })
	assert.deepEqual(keysOf(items), ['r6'])
	form.load({ title: 'solo el título' })
	assert.deepEqual(keysOf(items), ['r6'], 'a load that leaves the array alone keeps its rows')
	// An outside write: a longer array adds rows, a shorter one drops the last ones.
	form.fields.items.value = [item('a'), item('b'), item('c')]
	assert.deepEqual(keysOf(items), ['r6', 'r7', 'r8'])
	useField(form, 'items').value.value = [item('a')]
	assert.deepEqual(keysOf(items), ['r6'])
	// Writing a row through its lens does not change any key.
	items.rows.value[0]!.value.value = item('uno')
	assert.deepEqual(keysOf(items), ['r6'])
	assert.equal(form.fields.items.value[0]!.name, 'uno')
	// A value that is not an array is no array of rows, and a missing one is empty.
	const optional = useForm({ initial: { list: undefined as { name: string }[] | undefined }, submit: () => 'ok' })
	const list = useFieldArray(optional, 'list')
	assert.equal(list.length.value, 0)
	list.push({ name: 'one' })
	assert.deepEqual(optional.fields.list.value, [{ name: 'one' }])
	assert.deepEqual(keysOf(list), ['r0'])
})

test('an array that shows an error revalidates it after every operation', async () => {
	const form = makeForm({ initial: { items: [] } })
	const items = useFieldArray(form, 'items')
	assert.equal(await form.validate(), false)
	assert.deepEqual([items.error.value, items.errors.value, form.errors.value.items], ['Añade al menos un elemento.', ['Añade al menos un elemento.'], 'Añade al menos un elemento.'])
	// Its row messages are the rows', not the array's.
	items.push(item(''))
	assert.deepEqual([items.error.value, items.errors.value], [undefined, []], 'a push gives it what it asked for')
	assert.equal(form.errors.value['items' as never], undefined)
	items.remove(0)
	assert.equal(items.error.value, undefined, 'it does not show again until something validates')
	assert.equal(await form.validate(), false)
	assert.equal(items.error.value, 'Añade al menos un elemento.')
	items.insert(0, item('q'))
	assert.equal(items.error.value, undefined)

	// An operation that leaves the same items in another order revalidates too.
	const ordered = makeForm({ initial: { items: [item('z'), item('a')] } })
	const orderedItems = useFieldArray(ordered, 'items')
	assert.equal(await ordered.validate(), false)
	assert.equal(orderedItems.error.value, 'El primero no puede ser z.')
	orderedItems.move(0, 1)
	assert.equal(orderedItems.error.value, undefined, 'the move cleared a message about the order')
	orderedItems.move(0, 1)
	assert.equal(orderedItems.error.value, undefined, 'and putting z first again does not show it before the next validation')
	await ordered.validate()
	assert.equal(orderedItems.error.value, 'El primero no puede ser z.')
	orderedItems.swap(0, 1)
	assert.equal(orderedItems.error.value, undefined)

	// A message of the array that the server sent goes when the array changes.
	const server = makeForm()
	const serverItems = useFieldArray(server, 'items')
	server.setErrors({ items: 'Demasiados.' })
	assert.equal(serverItems.error.value, 'Demasiados.')
	serverItems.swap(0, 1)
	assert.equal(serverItems.error.value, undefined)
})

test("validateOn 'change' and 'blur': an operation counts as a change only for the rows whose value changed", async () => {
	const form = makeForm({ validateOn: 'change', initial: { items: [item('a'), item('b'), item('c')] } })
	const items = useFieldArray(form, 'items')
	const [first, second] = items.rows.value as [FieldRow<Item>, FieldRow<Item>]
	second.field('name').blur()
	second.field('name').value.value = ''
	assert.equal(second.field('name').error.value, 'Escribe un nombre.')
	items.move(1, 0)
	assert.equal(second.field('name').error.value, 'Escribe un nombre.', 'the message of a touched row survives its move')
	assert.equal(first.field('name').error.value, undefined, 'and the neighbour that was not touched shows nothing')
	items.update(0, item('ya'))
	assert.equal(second.field('name').error.value, undefined, 'updating the row with a valid value clears it')
	// Rows are untouched by a push even though the array changed.
	items.push(item(''))
	assert.equal(items.rows.value.at(-1)!.field('name').error.value, undefined)
	assert.deepEqual(form.errors.value, {})
})

test('an asynchronous validation that was running when the rows moved is not applied by the old indexes', async () => {
	const pending: Array<() => void> = []
	const slow = schema<Cart>(
		(input) =>
			new Promise((resolve) => {
				pending.push(() => resolve(cart['~standard'].validate(input) as Result<Cart>))
			}),
	)
	const form = useForm({ schema: slow, initial: { ...blank(), items: [item(''), item('b'), item('c')] }, submit: () => 'ok', validateOn: 'blur' })
	const items = useFieldArray(form, 'items')
	const [first, second] = items.rows.value as [FieldRow<Item>, FieldRow<Item>]
	first.field('name').blur()
	assert.equal(pending.length, 1)
	items.move(0, 2)
	// What the schema saw has its issue at index 0, where `b` is now.
	pending.shift()!()
	await flush()
	assert.equal(second.field('name').error.value, undefined)
	assert.equal(form.errors.value['items.0.name' as never], undefined)
	// The row that was left is validated again where it is, and shows its own message.
	assert.equal(pending.length, 1)
	pending.shift()!()
	await flush()
	assert.deepEqual(form.errors.value, { 'items.2.name': 'Escribe un nombre.' })
	assert.equal(first.field('name').error.value, 'Escribe un nombre.')
})

test('an array under another path works as the one of the top level', async () => {
	const form = makeForm()
	const lines = useFieldArray(form, 'order.lines')
	assert.deepEqual(keysOf(lines), ['r0', 'r1'])
	const [l0, l1] = lines.rows.value as [FieldRow<Item>, FieldRow<Item>]
	assert.equal(l1.field('name').name, 'order.lines.1.name')
	assert.match(l1.field('name').id, /-order_1alines-_Rr1-name$/)
	lines.push(item('l2'))
	lines.move(2, 0)
	assert.deepEqual(
		form.fields.order.value.lines.map((line) => line.name),
		['l2', 'l0', 'l1'],
	)
	assert.equal(l1.field('name').name, 'order.lines.2.name')
	assert.equal(l1.index.value, 2)
	form.setErrors({ 'order.lines.2.name': 'Mal.' })
	lines.swap(2, 0)
	assert.deepEqual(form.errors.value, { 'order.lines.0.name': 'Mal.' })
	assert.equal(l1.field('name').error.value, 'Mal.')
	// The same item moved: nothing else of the order changed.
	assert.equal(form.fields.order.value.lines[0], l1.value.value)
	l0.field('name').value.value = ''
	assert.equal(await form.validate(), false)
	assert.deepEqual(form.errors.value, { 'order.lines.0.name': 'Mal.', 'order.lines.1.name': 'Escribe una línea.' }, 'the message of the server stays with its row, and the schema finds the new one where the row is')
	// An array that is empty shows its message at its own path, nested.
	form.setErrors({})
	lines.remove([0, 1, 2])
	assert.equal(await form.validate(), false)
	assert.equal(lines.error.value, 'Añade una línea.')
	lines.push(item('x'))
	assert.equal(lines.error.value, undefined)
	assert.equal(form.dirty.value, true)
	assert.equal(lines.dirty.value, true)
	// The other arrays of the form are not touched.
	assert.deepEqual(keysOf(useFieldArray(form, 'items')), ['r0', 'r1', 'r2'])
	// Not an array: a type error, and a TypeError when the types are bypassed.
	assert.throws(() => useFieldArray(form, 'title' as never), TypeError)
	assert.throws(() => useFieldArray(form, 'nope' as never), TypeError)
	assert.throws(() => useFieldArray(form, 'items.0.tags' as never), TypeError)
	assert.throws(() => useFieldArray({} as never, 'items' as never), TypeError)
	assert.throws(() => useFieldArray(form, 'items.0' as never), TypeError)
})

test('whatever reads the rows never sees one without its item, also when it runs before them', () => {
	const form = useForm({
		initial: {
			groups: [
				{ name: 'a', tags: [{ text: '1' }, { text: '2' }] },
				{ name: 'b', tags: [] as { text: string }[] },
			],
		},
		submit: () => 'ok',
	})
	const groups = useFieldArray(form, 'groups')
	const seen: string[] = []
	// It is older than the rows added later and than the arrays inside the rows, which it creates.
	const stop = effect(() => {
		seen.push(
			groups.rows.value
				.map((group) => {
					const tags = group.array('tags').rows.value.map((tag) => tag.value.value.text)
					return `${group.value.value.name}:${tags.join('+')}`
				})
				.join(' '),
		)
	})
	const operations: readonly (readonly [operate: () => void, rows: string])[] = [
		[() => groups.push({ name: 'c', tags: [{ text: '3' }] }), 'a:1+2 b: c:3'],
		[() => groups.prepend({ name: 'z', tags: [] }), 'z: a:1+2 b: c:3'],
		[() => groups.rows.value[2]!.array('tags').push({ text: '4' }), 'z: a:1+2 b:4 c:3'],
		[() => groups.rows.value[0]!.remove(), 'a:1+2 b:4 c:3'],
		// Writes from outside: rows leave, and the ones that stay hold items with fewer tags.
		[() => (form.fields.groups.value = form.fields.groups.value.slice(1)), 'b:4 c:3'],
		[() => form.commit({ groups: [{ name: 'd', tags: [] }] }), 'd:'],
		[() => groups.replace([{ name: 'e', tags: [{ text: '5' }] }]), 'e:5'],
	]
	for (const [operate, rows] of operations) {
		operate()
		assert.equal(seen.at(-1), rows)
	}
	stop()
})

test('a row field is the same object for the same row and subpath, and its value is writable through model', () => {
	const form = makeForm()
	const items = useFieldArray(form, 'items')
	const row = items.rows.value[1]!
	assert.equal(row.field('name'), row.field('name'))
	assert.notEqual(row.field('name'), items.rows.value[0]!.field('name'))
	assert.notEqual(row.field('name'), row.field('meta.code'))
	assert.equal(row.field('name').value.value, 'b')
	row.field('name').value.value = 'bb'
	assert.equal(form.fields.items.value[1]!.name, 'bb')
	assert.equal(form.fields.items.value[0], items.rows.value[0]!.value.value, 'the other rows are shared')
	row.field('meta.code').value.value = 'k'
	assert.deepEqual(form.fields.items.value[1]!.meta, { code: 'k' })
	row.value.value = item('whole', 2)
	assert.equal(form.fields.items.value[1]!.name, 'whole')
	assert.throws(() => (row.field as (sub: string) => unknown)('a..b'), TypeError)
	assert.throws(() => (row.field as (sub: string) => unknown)('__proto__'), TypeError)
	// The fields of a row are made once the row asks for them: no work for the ones nobody uses.
	assert.equal((row.field as (sub: string) => { readonly value: unknown })('').value, row.value)
})

const fileUrl = (path: string): string => pathToFileURL(resolve(path)).href

const runtime = async () => ({
	...((await import(fileUrl('src/server/runtime/framework-render.ts'))) as typeof framework_render_tsTypes),
	...((await import(fileUrl('src/app/runtime/client.ts'))) as typeof client_tsTypes),
})

const listPage = `<script lang="ts">
import { useFieldArray, useForm } from "@meekojs/meeko/framework";
const form = useForm({
  initial: { items: [{ name: "uno" }, { name: "dos" }] },
  submit: () => "ok",
});
const items = useFieldArray(form, "items");
</script>
<template><form><fieldset each:of="items.rows.value" each:as="row" each:key="row.key" class="row"><input class="name" model="row.field('name').value" bind="row.field('name').attrs.value"><span class="meta">{row.key}|{row.index.value}|{row.field('name').id}|{row.field('name').attrs.value.name}</span><button type="button" class="remove" bind:aria-label="'Quitar ' + row.value.value.name" on:click="row.remove">Quitar</button></fieldset><p class="values">{form.fields.items.value.map((each) => each.name).join(",")}</p><p class="count">{items.length.value}</p><button type="button" class="add" on:click="() => items.push({ name: 'tres' })">Añadir</button><button type="button" class="swap" on:click="() => items.move(1, 0)">Subir</button></form></template>`

async function loadPage(): Promise<{ page: ClientComponent; cleanup: () => Promise<void> }> {
	await mkdir(resolve('.meeko'), { recursive: true })
	const directory = await mkdtemp(resolve('.meeko', 'form-array-test-'))
	const runtimeUrl = (path: string): string => JSON.stringify(fileUrl(path))
	const code = compile(listPage, join(directory, 'list.meeko'))
		.code.replace(`from "@meekojs/meeko/internal"`, `from ${runtimeUrl('src/internal.ts')}`)
		.replace(`from "@meekojs/meeko/framework"`, `from ${runtimeUrl('src/framework.ts')}`)
		.replaceAll(`from "@meekojs/meeko"`, `from ${runtimeUrl('src/index.ts')}`)
	await writeFile(join(directory, 'list.ts'), code)
	const page = (await import(pathToFileURL(join(directory, 'list.ts')).href)) as ClientComponent
	return { page, cleanup: () => rm(directory, { recursive: true, force: true }) }
}

const routes: readonly RouteRecord[] = createRouteManifest([{ id: '/', file: 'list.meeko', layouts: [] }])

test('each:key="row.key" renders the rows in SSR, hydrates with the same keys and IDs, and keeps the elements of the rows that move', { timeout: 60_000 }, async () => {
	const { page, cleanup } = await loadPage()
	try {
		const { createFrameworkHandler, mountClientApp } = await runtime()
		const server = createFrameworkHandler({ routes, loadPage: async () => page })
		const response = await server(new Request('https://example.test/', { headers: { accept: 'text/html' } }))
		const html = await response.text()
		const visible = html.replace(/<!--[\s\S]*?-->/g, '')
		assert.match(visible, /<input[^>]* value="uno"[^>]* name="items\.0\.name"/)
		assert.match(visible, /<input[^>]* value="dos"[^>]* name="items\.1\.name"/)
		const serverMeta = [...visible.matchAll(/<span class="meta">([^<]*)<\/span>/g)].map((match) => match[1]!)
		assert.equal(serverMeta.length, 2)
		assert.match(serverMeta[0]!, /^r0\|0\|.+-items-_Rr0-name\|items\.0\.name$/)
		assert.match(serverMeta[1]!, /^r1\|1\|.+-items-_Rr1-name\|items\.1\.name$/)

		const browser = new HappyWindow({ url: 'https://example.test/' })
		browser.document.write(html)
		const root = browser.document.getElementById('app')! as unknown as Element
		const reported: unknown[] = []
		const app = await mountClientApp({
			routes,
			root,
			payload: browser.document.getElementById('meeko-payload')!.textContent!,
			loadPage: async () => page,
			browser: browser as unknown as Window,
			onError: (error) => {
				reported.push(error)
			},
		})
		const all = (selector: string) => [...root.querySelectorAll(selector)]
		const query = (selector: string) => root.querySelector(selector)!
		const metas = (): string[] => all('.meta').map((element) => element.textContent!)
		const click = (element: Element): void => {
			element.dispatchEvent(new browser.Event('click', { bubbles: true }) as unknown as Event)
		}
		const type = (element: Element, value: string): void => {
			;(element as unknown as HTMLInputElement).value = value
			element.dispatchEvent(new browser.Event('input', { bubbles: true }) as unknown as Event)
		}
		assert.deepEqual(metas(), serverMeta, 'hydration keeps the keys, the indexes and the IDs of SSR')
		assert.deepEqual(
			all('.name').map((element) => element.id),
			serverMeta.map((meta) => meta.split('|')[2]),
		)

		const [firstInput, secondInput] = all('.name')
		type(secondInput!, 'DOS')
		assert.equal(query('.values').textContent, 'uno,DOS', 'typing writes the item of that row')
		click(query('.add'))
		await flush()
		assert.equal(query('.count').textContent, '3')
		assert.equal(all('.remove')[2]!.getAttribute('aria-label'), 'Quitar tres')
		assert.match(metas()[2]!, /^r2\|2\|.+-items-_Rr2-name\|items\.2\.name$/)
		click(query('.swap'))
		await flush()
		assert.equal(query('.values').textContent, 'DOS,uno,tres')
		assert.deepEqual(
			metas().map((meta) => meta.split('|')[0]),
			['r1', 'r0', 'r2'],
		)
		assert.deepEqual(
			metas().map((meta) => meta.split('|')[3]),
			['items.0.name', 'items.1.name', 'items.2.name'],
		)
		assert.equal(all('.name')[0], secondInput, 'the element of a row moves with it')
		assert.equal(all('.name')[1], firstInput)
		assert.equal((all('.name')[0] as unknown as HTMLInputElement).value, 'DOS')
		assert.equal(all('.name')[0]!.id, serverMeta[1]!.split('|')[2], 'the ID of the row is the one it had')
		click(all('.remove')[0]!)
		await flush()
		assert.equal(query('.values').textContent, 'uno,tres')
		assert.deepEqual(
			metas().map((meta) => meta.split('|').slice(0, 2).join('|')),
			['r0|0', 'r2|1'],
		)
		assert.deepEqual(reported, [])
		app.dispose()
		browser.happyDOM.abort()
	} finally {
		await cleanup()
	}
})

test('the types: the array paths, the item, the rows, and what is rejected', () => {
	void (() => {
		const form = makeForm()
		const items = useFieldArray(form, 'items')
		const lines = useFieldArray(form, 'order.lines')
		const tags = useFieldArray(form, 'tags')
		const typed: FieldArray<Item> = items
		const sameItem: FieldArray<Item> = lines
		const strings: FieldArray<string> = tags
		const row: FieldRow<Item> = items.rows.value[0]!
		const name: FormField<string> = row.field('name')
		const code: FormField<string> = row.field('meta.code')
		const meta: FormField<{ code: string }> = row.field('meta')
		const whole: Signal<Item> = row.value
		const index: ReadonlySignal<number> = row.index
		const key: string = row.key
		items.push({ id: 1, name: 'x', meta: { code: 'x' } })
		items.insert(0, item('x'))
		items.update(0, item('y'))
		items.replace([item('a')])
		items.remove([0, 1])
		useFieldArray(form, 'items', { key: (each) => each.id })
		useFieldArray(form, 'items', { key: (each) => each.name })
		const optional = useForm({ initial: { list: undefined as { name: string }[] | undefined }, submit: () => 'ok' })
		const listItem: FieldArray<{ name: string }> = useFieldArray(optional, 'list')
		// @ts-expect-error a string is not an array
		useFieldArray(form, 'title')
		// @ts-expect-error nor a path that does not exist
		useFieldArray(form, 'nope')
		// @ts-expect-error an array inside a row is out of scope
		useFieldArray(form, 'items.0.tags')
		// @ts-expect-error an array element is not an array path either
		useFieldArray(form, 'items.0')
		// @ts-expect-error a subpath that the item does not have
		row.field('nope')
		// @ts-expect-error nor one below a primitive
		row.field('name.length')
		// @ts-expect-error the item is typed: no extra properties
		items.push({ id: 1, name: 'x' })
		// @ts-expect-error a name is a string
		items.update(0, { id: 1, name: 3, meta: { code: '' } })
		// @ts-expect-error the key function sees the item
		useFieldArray(form, 'items', { key: (each) => each.nope })
		// @ts-expect-error the value type follows the subpath
		const wrong: FormField<number> = row.field('name')
		// @ts-expect-error a row of strings has no subpaths
		useFieldArray(form, 'tags').rows.value[0]!.field('x')
		// @ts-expect-error the lens is typed
		row.field('name').value.value = 1
		void [typed, sameItem, strings, name, code, meta, whole, index, key, listItem, wrong]
	})
})

test('meeko check types a row field in a template against the path of the item', { timeout: 120_000 }, async () => {
	const { checkSource } = await import('../src/check.ts')
	await mkdir(resolve('.meeko'), { recursive: true })
	const root = await mkdtemp(resolve('.meeko', 'form-array-check-'))
	await writeFile(join(root, 'package.json'), '{"private":true,"type":"module"}\n')
	await writeFile(
		join(root, 'tsconfig.json'),
		`${JSON.stringify({
			compilerOptions: {
				types: ['node'],
				paths: { '@meekojs/meeko/internal': ['../../src/internal.ts'], '@meekojs/meeko/framework': ['../../src/framework.ts'], '@meekojs/meeko': ['../../src/index.ts'] },
			},
		})}\n`,
	)
	const head = `<script lang="ts">\nimport { useFieldArray, useForm } from "@meekojs/meeko/framework";\nconst form = useForm({ initial: { items: [{ name: "", qty: 0 }] }, submit: () => "ok" });\nconst items = useFieldArray(form, "items");\n</script>\n`
	const cases = [
		{ name: 'Rows', template: `<template><li each:of="items.rows.value" each:as="row" each:key="row.key"><input model="row.field('name').value" bind="row.field('name').attrs.value"><p>{row.field('name').error.value ?? ""}{row.index.value}</p><button on:click="row.remove">x</button></li></template>`, codes: [] as string[] },
		{ name: 'UnknownSub', template: `<template><li each:of="items.rows.value" each:as="row" each:key="row.key"><input model="row.field('nope').value"></li></template>`, codes: ['TS2345'] },
		{ name: 'NumberModel', template: `<template><li each:of="items.rows.value" each:as="row" each:key="row.key"><input model="row.field('qty').value"></li></template>`, codes: ['TS2322'] },
	]
	try {
		for (const item of cases) {
			const diagnostics = await checkSource(head + item.template, join(root, `${item.name}.meeko`))
			const messages = JSON.stringify(diagnostics)
			const codes = new Set(diagnostics.map((diagnostic) => diagnostic.code))
			if (item.codes.length === 0) assert.deepEqual([...codes], [], `${item.name}: ${messages}`)
			for (const code of item.codes) assert.ok(codes.has(code), `${item.name}: ${messages}`)
		}
	} finally {
		await rm(root, { recursive: true, force: true })
	}
})

type Mounted = Parameters<typeof runMounted>[0]

/** Runs `setup` as the script of a component that hydrates in `browser`, and mounts it. */
function mount<T>(browser: HappyWindow, setup: () => T): { value: T; unmount: () => void } {
	let unmount!: () => void
	const value = createRoot((release) => {
		unmount = release
		provideBrowserWindow(browser as unknown as Window)
		const queue: Mounted = []
		const result = collectMounted(queue, setup)
		runMounted(queue)
		return result
	})
	return { value, unmount }
}

function leave(browser: HappyWindow, id: string): void {
	const element = browser.document.getElementById(id)
	assert.ok(element, `the page has #${id}`)
	element.dispatchEvent(new browser.Event('focusout', { bubbles: true }))
}

test('the deepest names that the rows of useFieldArray give have seven segments, and the types refuse an eighth', () => {
	type Desk = { name: string }
	type Line = { sku: string; maker: { address: { geo: { city: string; point: { lat: string } } } } }
	const form = useForm({
		initial: {
			a: { b: { c: { list: [{ name: 'six' }] as Desk[], d: { list: [{ name: 'seven' }] as Desk[] } } } },
			order: { items: [{ sku: 's', maker: { address: { geo: { city: 'Lima', point: { lat: '0' } } } } }] as Line[] },
			items: [{ sku: 's', maker: { address: { geo: { city: 'Lima', point: { lat: '0' } } } } }] as Line[],
		},
		submit: () => 'ok',
	})
	const nameOf = (field: { readonly attrs: { readonly value: { readonly name: string } } }): string => field.attrs.value.name
	const deep = useFieldArray(form, 'a.b.c.list').rows.value[0]!
	const deepest = useFieldArray(form, 'a.b.c.d.list').rows.value[0]!
	const ordered = useFieldArray(form, 'order.items').rows.value[0]!
	const top = useFieldArray(form, 'items').rows.value[0]!
	assert.deepEqual([deep.field('name'), deepest.field('name'), ordered.field('maker.address.geo.city'), top.field('maker.address.geo.city')].map(nameOf), ['a.b.c.list.0.name', 'a.b.c.d.list.0.name', 'order.items.0.maker.address.geo.city', 'items.0.maker.address.geo.city'])
	assert.equal(deepest.field('name').value.value, 'seven')
	assert.equal(ordered.field('maker.address.geo.city').value.value, 'Lima')
	void (() => {
		// @ts-expect-error a fifth segment below the row of `order.items` would be the eighth
		ordered.field('maker.address.geo.point.lat')
		// @ts-expect-error nor below the row of a top-level array, although it would be the seventh
		top.field('maker.address.geo.point.lat')
	})
})
