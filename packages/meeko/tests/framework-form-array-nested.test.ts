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
import type { ReadonlySignal } from '../src/index.ts'
import type * as framework_render_tsTypes from '../src/server/runtime/framework-render.ts'

import { provideBrowserWindow } from '../src/app/composables/useStorage.ts'
import { collectMounted, runMounted } from '../src/app/runtime/lifecycle.ts'
import { createRouteManifest } from '../src/app/runtime/router.ts'
import { compile } from '../src/compiler.ts'
import { ClientError, useField, useFieldArray, useForm } from '../src/framework.ts'
import { createRoot } from '../src/index.ts'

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

type Entry = { id: number; name: string }
type Section = { title: string; entries: Entry[]; extra: { notes: string[] } }
type Doc = { title: string; sections: Section[]; order: { sections: Section[] } }

const entry = (name: string, id = 0): Entry => ({ id, name })
const section = (title: string, entries: Entry[] = []): Section => ({ title, entries, extra: { notes: [`n-${title}`] } })

const blank = (): Doc => ({
	title: 'Documento',
	sections: [section('S0', [entry('a', 1), entry('b', 2)]), section('S1', [entry('c', 3)]), section('S2', [entry('d', 4), entry('e', 5), entry('f', 6)])],
	order: { sections: [section('O0', [entry('o', 7)])] },
})

const rules = (input: Doc): Issue[] => {
	const issues: Issue[] = []
	input.sections.forEach((each, index) => {
		for (const [at, row] of each.entries.entries()) if (!row.name) issues.push({ message: 'Escribe un nombre.', path: [{ key: 'sections' }, { key: index }, { key: 'entries' }, { key: at }, { key: 'name' }] })
		if (each.entries.length === 0) issues.push({ message: 'Añade una entrada.', path: [{ key: 'sections' }, { key: index }, { key: 'entries' }] })
		// A rule about the order of the entries, to see the child array revalidate after a move.
		if (each.entries[0]?.name === 'z') issues.push({ message: 'La primera no puede ser z.', path: [{ key: 'sections' }, { key: index }, { key: 'entries' }] })
	})
	return issues
}

const doc = schema<Doc>((input) => {
	const issues = rules(input)
	return issues.length ? { issues } : { value: input }
})

const flush = async (): Promise<void> => {
	for (let index = 0; index < 10; index++) await new Promise((resolve) => setTimeout(resolve, 0))
}

type Mode = 'submit' | 'blur' | 'change'
const makeForm = (options: { validateOn?: Mode; fieldValidateOn?: { [path: string]: Mode }; initial?: Partial<Doc> } = {}) => useForm({ schema: doc, initial: { ...blank(), ...options.initial }, submit: () => 'ok', ...(options.validateOn ? { validateOn: options.validateOn } : {}), ...(options.fieldValidateOn ? { fieldValidateOn: options.fieldValidateOn } : {}) })

type DocForm = ReturnType<typeof makeForm>
const entryNames = (form: DocForm, at: number): string[] => form.fields.sections.value[at]!.entries.map((row) => row.name)
const keysOf = (array: { readonly rows: ReadonlySignal<readonly { readonly key: string }[]> }): string[] => array.rows.value.map((row) => row.key)

/** The three section rows with their entry arrays, as a test reads them. */
function setup(options: Parameters<typeof makeForm>[0] = {}) {
	const form = makeForm(options)
	const sections = useFieldArray(form, 'sections')
	const [s0, s1, s2] = sections.rows.value as [FieldRow<Section>, FieldRow<Section>, FieldRow<Section>]
	return { form, sections, s0, s1, s2, e0: s0.array('entries'), e1: s1.array('entries'), e2: s2?.array('entries') as FieldArray<Entry, 1> }
}

test('every operation of an array inside a row writes that row, keeps its own keys and leaves the other arrays alone', () => {
	const { form, sections, s0, s1, e0, e1, e2 } = setup()
	assert.equal(s0.array('entries'), e0, 'the same row and subpath give the same object')
	assert.notEqual(e0, e1)
	assert.deepEqual([keysOf(e0), keysOf(e1), keysOf(e2)], [['r0', 'r1'], ['r0'], ['r0', 'r1', 'r2']], 'each child array counts from r0')
	assert.deepEqual([e0.length.value, e1.length.value, e2.length.value], [2, 1, 3])
	const rowObjects = new Map(e0.rows.value.map((row) => [row.key, row]))
	const others = [form.fields.sections.value[1], form.fields.sections.value[2]]
	const check = (expectedNames: string[], expectedKeys: string[]): void => {
		assert.deepEqual(entryNames(form, 0), expectedNames)
		assert.deepEqual(keysOf(e0), expectedKeys)
		assert.deepEqual(
			e0.rows.value.map((row) => row.index.value),
			expectedKeys.map((_, index) => index),
		)
		assert.equal(e0.length.value, expectedKeys.length)
		for (const row of e0.rows.value) {
			assert.equal(row.value.value, form.fields.sections.value[0]!.entries[row.index.value], 'the lens of a child row reads its item')
			if (rowObjects.has(row.key)) assert.equal(row, rowObjects.get(row.key), 'a child row is the same object while its key lives')
		}
		assert.deepEqual([form.fields.sections.value[1], form.fields.sections.value[2]], others, 'the other sections are shared, not rewritten')
		assert.deepEqual(keysOf(sections), ['r0', 'r1', 'r2'], 'the parent rows keep their keys')
		assert.deepEqual([keysOf(e1), keysOf(e2)], [['r0'], ['r0', 'r1', 'r2']])
	}
	check(['a', 'b'], ['r0', 'r1'])
	e0.push(entry('c'))
	check(['a', 'b', 'c'], ['r0', 'r1', 'r2'])
	e0.prepend(entry('z0'))
	check(['z0', 'a', 'b', 'c'], ['r3', 'r0', 'r1', 'r2'])
	e0.insert(2, entry('i'))
	check(['z0', 'a', 'i', 'b', 'c'], ['r3', 'r0', 'r4', 'r1', 'r2'])
	e0.move(0, 4)
	check(['a', 'i', 'b', 'c', 'z0'], ['r0', 'r4', 'r1', 'r2', 'r3'])
	e0.swap(0, 2)
	check(['b', 'i', 'a', 'c', 'z0'], ['r1', 'r4', 'r0', 'r2', 'r3'])
	e0.update(1, entry('upd'))
	check(['b', 'upd', 'a', 'c', 'z0'], ['r1', 'r4', 'r0', 'r2', 'r3'])
	e0.remove(0)
	check(['upd', 'a', 'c', 'z0'], ['r4', 'r0', 'r2', 'r3'])
	e0.remove([1, 3])
	check(['upd', 'c'], ['r4', 'r2'])
	e0.replace([entry('x'), entry('y'), entry('w')])
	check(['x', 'y', 'w'], ['r5', 'r6', 'r7'])
	e0.rows.value[1]!.remove()
	check(['x', 'w'], ['r5', 'r7'])
	// An item of a child row is the same lens as the form's field of its path.
	assert.equal(s1.array('entries'), e1)
	assert.equal(e1.rows.value[0]!.field('name').value.value, 'c')
	e1.rows.value[0]!.field('name').value.value = 'cc'
	assert.equal(form.fields.sections.value[1]!.entries[0]!.name, 'cc')
	assert.equal(useField(form, 'sections.1.entries.0.name').value.value, 'cc')
	// A path with two segments works as well, and its rows are of strings.
	const notes = s0.array('extra.notes')
	notes.push('segunda')
	assert.deepEqual(form.fields.sections.value[0]!.extra.notes, ['n-S0', 'segunda'])
	assert.deepEqual(keysOf(notes), ['r0', 'r1'])
	assert.deepEqual(keysOf(e0), ['r5', 'r7'], 'each array of a row has its own counter')
})

test('an index out of range throws a RangeError in development and is ignored otherwise, and a bad subpath is a TypeError', () => {
	const { form, s0, e0 } = setup()
	const previous = process.env.NODE_ENV
	try {
		process.env.NODE_ENV = 'development'
		assert.throws(() => e0.remove(5), RangeError)
		assert.throws(() => e0.move(0, 9), /row\.array\("entries"\)\.move\(\)/)
		process.env.NODE_ENV = 'production'
		e0.remove(5)
		e0.insert(9, entry('x'))
		assert.deepEqual(entryNames(form, 0), ['a', 'b'])
	} finally {
		if (previous === undefined) delete process.env.NODE_ENV
		else process.env.NODE_ENV = previous
	}
	const bad = (sub: string): unknown => (s0.array as unknown as (sub: string) => unknown)(sub)
	assert.throws(() => bad('title'), TypeError, 'a value that is not an array')
	assert.throws(() => bad(''), TypeError)
	assert.throws(() => bad('entries.0'), TypeError, 'an element of an array')
	assert.throws(() => bad('entries.0.name'), TypeError, 'a path that goes through an index')
	assert.throws(() => bad('a..b'), TypeError)
	assert.throws(() => bad('__proto__'), TypeError)
	assert.throws(() => useFieldArray(form, 'sections.0.entries' as never), TypeError, 'the index of a path would change with the row: it is `row.array`')
	// A missing array counts as an empty one, as at the top level.
	const optional = useForm({ initial: { list: [{ tags: undefined as string[] | undefined }] }, submit: () => 'ok' })
	const tags = useFieldArray(optional, 'list').rows.value[0]!.array('tags')
	assert.deepEqual(keysOf(tags), [])
	tags.push('a')
	assert.deepEqual(optional.fields.list.value, [{ tags: ['a'] }])
})

test('the messages, touched and dirty of the child rows follow them through the operations of the child array', async () => {
	const { form, s0, e0, e1 } = setup({ initial: { sections: [section('S0', [entry('a'), entry(''), entry('c')]), section('S1', [entry(''), entry('d')]), section('S2', [entry('e')])] } })
	const [a, b, c] = e0.rows.value as [FieldRow<Entry>, FieldRow<Entry>, FieldRow<Entry>]
	assert.equal(await form.validate(), false)
	assert.deepEqual(form.errors.value, { 'sections.0.entries.1.name': 'Escribe un nombre.', 'sections.1.entries.0.name': 'Escribe un nombre.' })
	assert.equal(b.field('name').error.value, 'Escribe un nombre.')
	assert.equal(b.error.value, 'Escribe un nombre.')
	e0.move(1, 0)
	assert.deepEqual(form.errors.value, { 'sections.0.entries.0.name': 'Escribe un nombre.', 'sections.1.entries.0.name': 'Escribe un nombre.' }, 'only the paths of the array that moved are remapped')
	assert.deepEqual([a.field('name').error.value, b.field('name').error.value, c.field('name').error.value], [undefined, 'Escribe un nombre.', undefined])
	e0.swap(0, 2)
	assert.equal(form.errors.value['sections.0.entries.2.name' as never], 'Escribe un nombre.')
	e0.prepend(entry('p'))
	assert.equal(form.errors.value['sections.0.entries.3.name' as never], 'Escribe un nombre.')
	e0.remove(0)
	assert.equal(b.index.value, 2)
	// A server message and a hand-made one follow the child row too.
	form.setErrors({ 'sections.0.entries.2.name': 'Ya existe.', 'sections.1.entries.1.name': 'Otro.', 'sections.0.title': 'Título.' })
	e0.move(2, 0)
	assert.deepEqual(form.errors.value, { 'sections.0.entries.0.name': 'Ya existe.', 'sections.1.entries.1.name': 'Otro.', 'sections.0.title': 'Título.' })
	assert.equal(b.field('name').error.value, 'Ya existe.')
	assert.deepEqual(
		e1.rows.value.map((row) => row.field('name').error.value),
		[undefined, 'Otro.'],
	)
	b.remove()
	assert.deepEqual(form.errors.value, { 'sections.1.entries.1.name': 'Otro.', 'sections.0.title': 'Título.' }, 'a removed child row takes its message with it')
	assert.equal(s0.error.value, 'Título.')
	// Editing the field of a row clears only its message.
	e1.rows.value[1]!.field('name').value.value = 'otro'
	assert.deepEqual(form.errors.value, { 'sections.0.title': 'Título.' })
})

test('touched follows the child row: leaving a field marks that row, and moving it does not move the mark to the neighbour', () => {
	const { form, sections, s1, e0, e1 } = setup({ initial: { sections: [section('S0', [entry('a')]), section('S1', [entry('c'), entry('d')])] } })
	const [x, y] = e1.rows.value as [FieldRow<Entry>, FieldRow<Entry>]
	y.field('name').blur()
	assert.deepEqual([x.touched.value, y.touched.value, e1.touched.value, s1.touched.value, e0.touched.value, form.touched.value], [false, true, true, true, false, true])
	e1.swap(0, 1)
	assert.deepEqual([x.touched.value, y.touched.value], [false, true])
	assert.equal(useField(form, 'sections.1.entries.0.name').touched.value, true, 'by path, the mark is where the row is')
	e1.prepend(entry('n'))
	sections.prepend(section('P'))
	assert.equal(useField(form, 'sections.2.entries.1.name').touched.value, true, 'and it follows the parent that moved')
	assert.deepEqual([x.touched.value, y.touched.value], [false, true])
	e1.remove(y.index.value)
	assert.deepEqual([e1.touched.value, form.touched.value], [false, false], 'a removed row takes its mark with it')
})

test('dirty of a child row compares with the row of the same key, and the child array notices the order', () => {
	const { form, s0, e0 } = setup()
	const [a, b] = e0.rows.value as [FieldRow<Entry>, FieldRow<Entry>]
	assert.deepEqual([e0.dirty.value, s0.dirty.value, form.dirty.value, a.dirty.value, a.field('name').dirty.value], [false, false, false, false, false])
	e0.swap(0, 1)
	assert.deepEqual([a.dirty.value, b.dirty.value, a.field('name').dirty.value], [false, false, false], 'moving rows does not change them')
	assert.deepEqual([e0.dirty.value, s0.dirty.value, form.dirty.value], [true, true, true], 'the order is a change of the array')
	e0.swap(0, 1)
	assert.equal(e0.dirty.value, false)
	b.field('name').value.value = 'B'
	assert.deepEqual([a.field('name').dirty.value, b.field('name').dirty.value, b.dirty.value], [false, true, true])
	e0.move(1, 0)
	assert.equal(b.field('name').dirty.value, true, 'a dirty child row stays dirty and the neighbour stays clean')
	assert.equal(a.field('name').dirty.value, false)
	e0.push(entry('n'))
	assert.equal(e0.rows.value.at(-1)!.field('name').dirty.value, true, 'a new row has no counterpart in the reference')
	// commit makes the current rows the reference.
	form.commit()
	assert.deepEqual([e0.dirty.value, form.dirty.value, a.field('name').dirty.value, b.field('name').dirty.value], [false, false, false, false])
	e0.swap(0, 1)
	assert.equal(e0.dirty.value, true)
	assert.equal(b.field('name').dirty.value, false)
	// reset(): the rows go back to the reference and are new, clean, with child arrays of their own.
	form.reset()
	const sections = useFieldArray(form, 'sections')
	assert.deepEqual(entryNames(form, 0), ['a', 'b'])
	const renewed = sections.rows.value[0]!.array('entries')
	assert.notEqual(renewed, e0, 'the rows of a reset are new, and so are their arrays')
	assert.ok(renewed.rows.value.every((row) => !row.dirty.value && !row.field('name').dirty.value))
	assert.equal(renewed.dirty.value, false)
	renewed.rows.value[1]!.field('name').value.value = 'edit'
	renewed.rows.value[1]!.field('name').reset()
	assert.equal(entryNames(form, 0)[1], 'b', 'resetting a child field restores it from the row of its key')
	// A new parent row has no reference: its child rows are all dirty.
	sections.push(section('N', [entry('q')]))
	const created = sections.rows.value.at(-1)!
	const createdEntries = created.array('entries')
	assert.equal(createdEntries.rows.value[0]!.field('name').dirty.value, true)
	assert.equal(createdEntries.dirty.value, true)
})

test('the parent rows carry their child arrays, rows, keys and state when they move, swap, are inserted or removed', () => {
	const { form, sections, s0, s1, s2, e0, e1, e2 } = setup({ initial: { sections: [section('S0', [entry('a'), entry('')]), section('S1', [entry('')]), section('S2', [entry('d'), entry('e')])] } })
	const e0Rows = [...e0.rows.value]
	const e2Rows = [...e2.rows.value]
	form.setErrors({ 'sections.0.entries.1.name': 'Escribe un nombre.', 'sections.1.entries.0.name': 'Escribe un nombre.' })
	e2.rows.value[1]!.field('name').blur()
	e0.move(0, 1)
	assert.deepEqual(keysOf(e0), ['r1', 'r0'])
	const names = (): string[] => Object.keys(form.errors.value).sort()
	assert.deepEqual(names(), ['sections.0.entries.0.name', 'sections.1.entries.0.name'])

	// Moving the parent: every path under it follows, and its child array is the same object.
	sections.move(0, 2)
	assert.deepEqual(
		form.fields.sections.value.map((each) => each.title),
		['S1', 'S2', 'S0'],
	)
	assert.deepEqual(keysOf(sections), ['r1', 'r2', 'r0'])
	assert.deepEqual(names(), ['sections.0.entries.0.name', 'sections.2.entries.0.name'])
	assert.equal(s0.array('entries'), e0, 'the child array is the one of the row, wherever it is')
	assert.equal(s0.index.value, 2)
	assert.deepEqual(keysOf(e0), ['r1', 'r0'], 'the child keys are the ones the array had')
	assert.deepEqual(
		e0.rows.value.map((row) => row.field('name').name),
		['sections.2.entries.0.name', 'sections.2.entries.1.name'],
		'the names carry the new index of the parent',
	)
	assert.deepEqual(
		e0.rows.value.map((row) => row.index.value),
		[0, 1],
	)
	assert.equal(e0Rows[1], e0.rows.value[0], 'the child rows are the same objects')
	assert.equal(e0Rows[1]!.field('name').error.value, 'Escribe un nombre.')
	assert.equal(e0Rows[1]!.field('name').attrs.value.name, 'sections.2.entries.0.name')
	assert.equal(e2Rows[1]!.touched.value, true, 'touched went with its row')
	assert.equal(useField(form, 'sections.1.entries.1.name').touched.value, true)
	assert.equal(useField(form, 'sections.2.entries.1.name').touched.value, false)
	// A child operation after the parent moved remaps the child paths under the parent's new index.
	e0.swap(0, 1)
	assert.deepEqual(names(), ['sections.0.entries.0.name', 'sections.2.entries.1.name'])
	e0.swap(0, 1)
	assert.equal(e0Rows[1]!.field('name').error.value, 'Escribe un nombre.')
	// Writing through the child row reaches the parent's new index.
	e0Rows[0]!.field('name').value.value = 'A'
	assert.equal(form.fields.sections.value[2]!.entries[1]!.name, 'A')

	sections.swap(0, 2)
	assert.deepEqual(
		form.fields.sections.value.map((each) => each.title),
		['S0', 'S2', 'S1'],
	)
	assert.deepEqual(names(), ['sections.0.entries.0.name', 'sections.2.entries.0.name'])
	assert.deepEqual([s0.index.value, s1.index.value, s2.index.value], [0, 2, 1])
	assert.equal(e1.rows.value[0]!.field('name').name, 'sections.2.entries.0.name')

	sections.prepend(section('P', [entry('p')]))
	sections.insert(2, section('I', [entry('i')]))
	assert.deepEqual([s0.index.value, s1.index.value, s2.index.value], [1, 4, 3])
	assert.deepEqual(names(), ['sections.1.entries.0.name', 'sections.4.entries.0.name'])
	assert.equal(e2.rows.value[1]!.field('name').name, 'sections.3.entries.1.name')

	// A parent row that is removed takes its child array's state; the rest renumber.
	s1.remove()
	assert.deepEqual(names(), ['sections.1.entries.0.name'])
	assert.deepEqual(
		form.fields.sections.value.map((each) => each.title),
		['P', 'S0', 'I', 'S2'],
	)
	assert.equal(useField(form, 'sections.3.entries.1.name').touched.value, true)
	assert.equal(e2Rows[1]!.field('name').name, 'sections.3.entries.1.name')
	// The parent array's own dirty state and the child's agree with the references.
	assert.equal(e2.dirty.value, false, 'the child array did not change: only its parent moved')
	assert.equal(sections.dirty.value, true)
	assert.equal(e0Rows[0]!.field('name').dirty.value, true)
	assert.equal(e0Rows[1]!.field('name').dirty.value, false)
})

test('a child array that was removed with its parent does nothing, and its rows stop following the form', () => {
	const { form, sections, s1, e1 } = setup()
	const [row] = e1.rows.value as [FieldRow<Entry>]
	const name = row.field('name')
	const id = name.id
	assert.equal(name.value.value, 'c')
	s1.remove()
	assert.deepEqual(
		form.fields.sections.value.map((each) => each.title),
		['S0', 'S2'],
	)
	assert.equal(name.value.value, 'c', 'a removed row answers from what it last held')
	name.value.value = 'nuevo'
	assert.deepEqual(
		form.fields.sections.value.flatMap((each) => each.entries.map((entry) => entry.name)),
		['a', 'b', 'd', 'e', 'f'],
		'and writes nothing',
	)
	const before = form.fields.sections.value
	e1.push(entry('late'))
	e1.remove(0)
	e1.replace([])
	row.remove()
	assert.equal(form.fields.sections.value, before, 'the operations of a removed array do nothing')
	assert.equal(s1.array('entries'), e1, 'the row keeps answering with the array it had')
	assert.notEqual(id, '')
	// A row that never asked for an array gets an empty one that does nothing.
	const lone = useFieldArray(makeForm(), 'sections')
	const fresh = lone.rows.value[0]!
	lone.remove(0)
	const dead = fresh.array('entries')
	dead.push(entry('x'))
	assert.deepEqual([dead.length.value, dead.rows.value.length, dead.error.value, dead.dirty.value], [0, 0, undefined, false])
	assert.equal(sections.length.value, 2)
	// reset() and load() keep working with the arrays that are gone.
	form.reset()
	form.load({ sections: [section('Z', [entry('z')])] })
	assert.equal(sections.length.value, 1)
})

test('the ID of a nested row field follows both keys, never repeats another field and is found by a real focusout', async () => {
	const browser = new HappyWindow({ url: 'https://example.test/' })
	try {
		const { value, unmount } = mount(browser, () => {
			const form = makeForm({ validateOn: 'blur' })
			const sections = useFieldArray(form, 'sections')
			return { form, sections, entries: sections.rows.value.map((row) => row.array('entries')) }
		})
		const { form, sections, entries } = value
		const [s0, s1, s2] = sections.rows.value as [FieldRow<Section>, FieldRow<Section>, FieldRow<Section>]
		const [e0, e1, e2] = entries as [FieldArray<Entry, 1>, FieldArray<Entry, 1>, FieldArray<Entry, 1>]
		const second = e0.rows.value[1]!
		const name = second.field('name')
		const id = name.id
		assert.match(id, /^.+-sections-_Rr0-entries-_Rr1-name$/)
		assert.ok(!id.includes('__'), 'a double underscore is reserved for the options of a radio group')
		const whole = (row: { readonly field: unknown }): FormField<unknown> => (row.field as (sub: string) => FormField<unknown>)('')
		const plain = [form.field('sections.0.entries.1.name').id, useField(form, 'sections.0.entries').id, useField(form, 'sections').id]
		const everyRow = [s0, s1, s2].flatMap((row) => [row.field('title').id, whole(row).id, row.field('entries').id])
		const nested = [e0, e1, e2].flatMap((array) => array.rows.value.flatMap((row) => [row.field('name').id, whole(row).id]))
		const every = [...plain, ...everyRow, ...nested]
		assert.equal(new Set(every).size, every.length, `no two fields share an ID: ${every.join(' ')}`)
		assert.equal(s0.field('entries').id, `${id.replace(/-_Rr1-name$/, '')}`, 'the array of a row is its own field, and its rows start from its ID')

		browser.document.body.innerHTML = [id, `${id}x`, e2.rows.value[2]!.field('name').id].map((each) => `<input id="${each}">`).join('')
		sections.move(0, 2)
		assert.equal(name.id, id, 'the ID does not change when the parent moves')
		assert.equal(name.name, 'sections.2.entries.1.name')
		assert.equal(name.attrs.value.name, 'sections.2.entries.1.name')
		leave(browser, id)
		assert.deepEqual([second.touched.value, e0.rows.value[0]!.touched.value, useField(form, 'sections.2.entries.1.name').touched.value], [true, false, true], 'the focusout reaches the row where it is now')
		assert.equal(useField(form, 'sections.0.entries.1.name').touched.value, false)
		e0.move(1, 0)
		assert.equal(name.name, 'sections.2.entries.0.name', 'and the child move changes only the child index')
		form.setErrors({})
		name.value.value = ''
		sections.swap(2, 0)
		e0.swap(0, 1)
		assert.equal(name.name, 'sections.0.entries.1.name')
		leave(browser, id)
		assert.equal((form.errors.value as Record<string, string>)['sections.0.entries.1.name'], 'Escribe un nombre.', 'with validateOn blur, leaving the moved row validates its path')
		assert.equal(name.error.value, 'Escribe un nombre.')
		// An ID that merely starts like one of a row is no field.
		const touchedBefore = form.touched.value
		leave(browser, `${id}x`)
		assert.equal(form.touched.value, touchedBefore)
		leave(browser, e2.rows.value[2]!.field('name').id)
		assert.equal(useField(form, 'sections.1.entries.2.name').touched.value, true)
		// A removed child row's ID, and the one of a removed parent's child row, are no longer resolved.
		e0.remove(second.index.value)
		sections.remove(0)
		form.reset()
		assert.equal(form.touched.value, false)
		leave(browser, id)
		assert.equal(form.touched.value, false)
		unmount()
	} finally {
		await browser.happyDOM.close()
	}
})

test('the `key` option of a child array gives its rows their identity, and the parent can have its own', () => {
	const form = makeForm()
	const sections = useFieldArray(form, 'sections', { key: (each) => each.title })
	const [s0, s1] = sections.rows.value as [FieldRow<Section>, FieldRow<Section>, FieldRow<Section>]
	const entries = s0.array('entries', { key: (each) => each.id })
	assert.deepEqual(keysOf(sections), ['S0', 'S1', 'S2'])
	assert.deepEqual(keysOf(entries), ['1', '2'])
	assert.match(entries.rows.value[0]!.field('name').id, /-sections-_RS0-entries-_R1-name$/)
	assert.equal(s0.array('entries', { key: (each) => each.name }), entries, 'the options of the first call are the ones that stay')
	entries.push(entry('n', 9))
	assert.deepEqual(keysOf(entries), ['1', '2', '9'])
	const before = [...entries.rows.value]
	entries.replace([entry('b2', 2), entry('a2', 1)])
	assert.deepEqual(keysOf(entries), ['2', '1'])
	assert.equal(entries.rows.value[0], before[1], 'replace keeps the rows of the same key')
	form.setErrors({ 'sections.0.entries.0.name': 'Mal.' })
	// load and reset keep the identity of both levels.
	form.load({ sections: [section('S1', [entry('c', 3)]), section('S0', [entry('b3', 2), entry('a3', 1)])] })
	assert.deepEqual(keysOf(sections), ['S1', 'S0'])
	assert.equal(sections.rows.value[1], s0)
	assert.deepEqual(keysOf(entries), ['2', '1'], 'the child rows are the ones of their key')
	assert.equal(entries.rows.value[0], before[1])
	assert.equal(entries.rows.value[0]!.field('name').value.value, 'b3')
	assert.equal(entries.rows.value[0]!.field('name').error.value, undefined, 'the message was cleared by the load')
	assert.equal(s1.index.value, 0)
	form.reset()
	assert.deepEqual(keysOf(sections), ['S0', 'S1', 'S2'])
	assert.deepEqual(keysOf(entries), ['1', '2'])
	// A repeated key of a child array is a mistake in development.
	const previous = process.env.NODE_ENV
	try {
		process.env.NODE_ENV = 'development'
		assert.throws(() => sections.rows.value[2]!.array('entries', { key: () => 'same' }), /row\.array\("entries"\): the key "same" is repeated/)
	} finally {
		if (previous === undefined) delete process.env.NODE_ENV
		else process.env.NODE_ENV = previous
	}
})

test('without `key`, replace, load and reset of the parent make new child keys, and a parent that keeps its key renews the child keys', () => {
	const { form, sections, s0, e0 } = setup()
	e0.push(entry('x'))
	assert.deepEqual(keysOf(e0), ['r0', 'r1', 'r2'])
	// An outside write keeps the keys by position, at both levels.
	form.fields.sections.value = [form.fields.sections.value[0]!, form.fields.sections.value[1]!]
	assert.deepEqual(keysOf(sections), ['r0', 'r1'])
	assert.deepEqual(keysOf(e0), ['r0', 'r1', 'r2'])
	form.fields.sections.value = [{ ...form.fields.sections.value[0]!, entries: [entry('only')] }, form.fields.sections.value[1]!]
	assert.deepEqual(keysOf(e0), ['r0'], 'the child follows its items by position')
	sections.push(section('N', [entry('n')]))
	// reset(): rows are new, so are their child arrays (a new row has its own counter again).
	form.reset()
	assert.deepEqual(keysOf(sections), ['r4', 'r5', 'r6'])
	assert.notEqual(sections.rows.value[0], s0)
	const fresh = sections.rows.value[0]!.array('entries')
	assert.deepEqual(keysOf(fresh), ['r0', 'r1'], 'a child array that a new row makes starts from r0')
	assert.deepEqual(keysOf(s0.array('entries')), ['r0'], 'the row that was replaced keeps its array, which is gone')
	// replace() of the parent and load() do the same.
	const afterReset = sections.rows.value[1]!.array('entries')
	sections.replace(blank().sections)
	assert.deepEqual(keysOf(sections), ['r7', 'r8', 'r9'])
	assert.deepEqual(keysOf(sections.rows.value[2]!.array('entries')), ['r0', 'r1', 'r2'])
	assert.equal(afterReset.length.value, 1, 'the array of a row that is gone is untouched')
	form.load({ sections: [section('L', [entry('l1'), entry('l2')])] })
	assert.deepEqual(keysOf(sections), ['r10'])
	assert.deepEqual(keysOf(sections.rows.value[0]!.array('entries')), ['r0', 'r1'])

	// A parent with `key` keeps its rows through reset and load: its child arrays renew their keys.
	const keyed = makeForm()
	const parents = useFieldArray(keyed, 'sections', { key: (each) => each.title })
	const children = parents.rows.value[0]!.array('entries')
	children.push(entry('x'))
	assert.deepEqual(keysOf(children), ['r0', 'r1', 'r2'])
	const oldRows = [...children.rows.value]
	keyed.reset()
	assert.equal(parents.rows.value[0]!.array('entries'), children, 'the parent row and its array are the same')
	assert.deepEqual(keysOf(children), ['r3', 'r4'], 'and its rows are new, with the next keys')
	assert.ok(children.rows.value.every((row) => !oldRows.includes(row)))
	keyed.load({ sections: [section('S0', [entry('p'), entry('q'), entry('r')])] })
	assert.deepEqual(keysOf(children), ['r5', 'r6', 'r7'])
	assert.deepEqual(keysOf(parents), ['S0'])
	// commit() with the child array makes its rows the reference.
	children.swap(0, 1)
	assert.equal(children.dirty.value, true)
	keyed.commit()
	assert.equal(children.dirty.value, false)
	assert.ok(children.rows.value.every((row) => !row.field('name').dirty.value))
})

test('load and reset read the new items of an array under a nested path, and of a child array, inside their batch', () => {
	const form = makeForm()
	const orders = useFieldArray(form, 'order.sections')
	assert.deepEqual(keysOf(orders), ['r0'])
	form.load({ order: { sections: [section('X'), section('Y'), section('Z')] } })
	assert.deepEqual(keysOf(orders), ['r1', 'r2', 'r3'], 'the rows follow the loaded array, not the one the lens held before the batch')
	const sections = useFieldArray(form, 'sections')
	const [first] = sections.rows.value as [FieldRow<Section>, FieldRow<Section>, FieldRow<Section>]
	const entries = first.array('entries')
	form.load({ title: 'Otro' })
	assert.deepEqual(keysOf(entries), ['r0', 'r1'], 'a load that leaves the array out keeps its rows')
	form.reset()
	assert.deepEqual(keysOf(orders), ['r4'])
	assert.equal(form.fields.order.value.sections.length, 1)
})

test('a child array that shows an error revalidates it after every operation', async () => {
	const { form, e0, e2 } = setup({ initial: { sections: [section('S0'), section('S1', [entry('z'), entry('a')]), section('S2', [entry('a')])] } })
	assert.equal(await form.validate(), false)
	assert.deepEqual([e0.error.value, e0.errors.value, form.errors.value['sections.0.entries' as never]], ['Añade una entrada.', ['Añade una entrada.'], 'Añade una entrada.'])
	assert.equal(e2.error.value, undefined)
	e0.push(entry(''))
	assert.equal(e0.error.value, undefined, 'a push gives it what it asked for')
	assert.deepEqual(form.errors.value, { 'sections.1.entries': 'La primera no puede ser z.' })
	e0.remove(0)
	assert.equal(e0.error.value, undefined, 'it does not show again until something validates')
	assert.equal(await form.validate(), false)
	assert.equal(e0.error.value, 'Añade una entrada.')
	// A rule about the order: moving the entries revalidates the message about it.
	const second = useFieldArray(form, 'sections').rows.value[1]!.array('entries')
	assert.equal(second.error.value, 'La primera no puede ser z.')
	second.move(0, 1)
	assert.equal(second.error.value, undefined, 'the move cleared a message about the order')
	// The array of a parent that moved revalidates its message at the new path.
	const sections = useFieldArray(form, 'sections')
	form.setErrors({ 'sections.1.entries': 'Del servidor.' })
	assert.equal(second.error.value, 'Del servidor.')
	sections.move(1, 0)
	assert.equal(second.error.value, 'Del servidor.', 'the message went with the array')
	assert.deepEqual(form.errors.value, { 'sections.0.entries': 'Del servidor.' })
	second.swap(0, 1)
	assert.equal(second.error.value, 'La primera no puede ser z.', 'a message of the server gives way to what the schema finds when the array changes')
	// An error of the array path and a parent that is validated again.
	assert.equal(await form.validate(), false)
	assert.equal(e0.error.value, 'Añade una entrada.')
	assert.equal(sections.rows.value[1]!.array('entries'), e0)
	e2.push(entry('k'))
	assert.equal(e0.error.value, 'Añade una entrada.', 'other arrays do not clear it')
})

test("validateOn 'change' and 'blur', and fieldValidateOn, inherit through both levels", async () => {
	const form = makeForm({ validateOn: 'submit', fieldValidateOn: { sections: 'change' }, initial: { sections: [section('S0', [entry('a'), entry('b'), entry('c')]), section('S1', [entry('d')])] } })
	const sections = useFieldArray(form, 'sections')
	const [s0, s1] = sections.rows.value as [FieldRow<Section>, FieldRow<Section>]
	const e0 = s0.array('entries')
	const e1 = s1.array('entries')
	const [first, second] = e0.rows.value as [FieldRow<Entry>, FieldRow<Entry>, FieldRow<Entry>]
	second.field('name').blur()
	second.field('name').value.value = ''
	assert.equal(second.field('name').error.value, 'Escribe un nombre.', "'change' of `sections` reaches `sections.0.entries.1.name`")
	sections.move(0, 1)
	assert.equal(second.field('name').error.value, 'Escribe un nombre.', 'the message of a touched row survives the move of its parent')
	assert.equal(first.field('name').error.value, undefined)
	e0.move(1, 0)
	assert.equal(second.field('name').error.value, 'Escribe un nombre.', 'and the move of the child')
	assert.equal(first.field('name').error.value, undefined)
	e0.update(0, entry('ya'))
	assert.equal(second.field('name').error.value, undefined)
	e0.push(entry(''))
	assert.equal(e0.rows.value.at(-1)!.field('name').error.value, undefined, 'a new row shows nothing before it is touched')
	assert.deepEqual(form.errors.value, {})
	// The other section is under the same mode; an untouched field does not validate by changing a sibling.
	e1.rows.value[0]!.field('name').value.value = ''
	assert.equal(form.errors.value['sections.0.entries.0.name' as never], undefined, 'it was not touched')

	// A mode on the child array's own path, and the default 'submit' elsewhere.
	const other = makeForm({ fieldValidateOn: { 'sections.0.entries': 'blur' } })
	const parents = useFieldArray(other, 'sections')
	const [p0, p1] = parents.rows.value as [FieldRow<Section>, FieldRow<Section>, FieldRow<Section>]
	const c0 = p0.array('entries').rows.value[0]!
	const c1 = p1.array('entries').rows.value[0]!
	c0.field('name').value.value = ''
	c1.field('name').value.value = ''
	assert.deepEqual(other.errors.value, {})
	c0.field('name').blur()
	c1.field('name').blur()
	assert.deepEqual(other.errors.value, { 'sections.0.entries.0.name': 'Escribe un nombre.' }, "`blur` applies to the paths under the configured one, and 'submit' to the others")
	parents.move(0, 1)
	assert.equal(c0.field('name').error.value, 'Escribe un nombre.')
})

test('an asynchronous validation that was running when a child array moved is not applied by the old indexes', async () => {
	const pending: Array<() => void> = []
	const slow = schema<Doc>(
		(input) =>
			new Promise((done) => {
				pending.push(() => done(rules(input).length ? { issues: rules(input) } : { value: input }))
			}),
	)
	const form = useForm({ schema: slow, initial: { ...blank(), sections: [section('S0', [entry(''), entry('b')])] }, submit: () => 'ok' })
	const sections = useFieldArray(form, 'sections')
	const e0 = sections.rows.value[0]!.array('entries')
	const [first] = e0.rows.value as [FieldRow<Entry>, FieldRow<Entry>]
	const done = form.validate()
	e0.swap(0, 1)
	sections.push(section('Q', [entry('q')]))
	pending.shift()!()
	await done
	await flush()
	// The result was computed on the old order, so none of it was applied by the old indexes.
	assert.deepEqual(
		Object.keys(form.errors.value).filter((path) => path !== 'sections.0.entries.0.name' && path !== 'sections.0.entries.1.name'),
		[],
	)
	e0.rows.value[0]!.field('name').blur()
	const again = form.validate()
	pending.shift()!()
	await again
	await flush()
	assert.deepEqual(form.errors.value, { 'sections.0.entries.1.name': 'Escribe un nombre.' })
	assert.equal(first.field('name').error.value, 'Escribe un nombre.')
})

test('the issues that a server sends by index reach the rows of both levels', async () => {
	const { form, s1, e2 } = setup({ initial: blank() })
	form.setErrors([
		{ path: 'sections.2.entries.1.name', message: 'Duplicado.' },
		{ path: 'sections.1.entries', message: 'Pocas.' },
		{ path: 'sections.9.entries.0.name', message: 'No existe.' },
	])
	assert.equal(e2.rows.value[1]!.field('name').error.value, 'Duplicado.')
	assert.equal(s1.array('entries').error.value, 'Pocas.')
	assert.equal(form.error.value, null)
	const sections = useFieldArray(form, 'sections')
	sections.move(2, 0)
	assert.equal(e2.rows.value[1]!.field('name').error.value, 'Duplicado.')
	assert.equal(form.errors.value['sections.0.entries.1.name' as never], 'Duplicado.')
	// A real 400 reaches the right rows too.
	const failing = useForm({
		initial: blank(),
		submit: () => {
			throw new ClientError('INVALID_BODY', 400, 'r', [{ path: 'sections.0.entries.1.name', message: 'Ya existe.' }])
		},
	})
	const parent = useFieldArray(failing, 'sections')
	const child = parent.rows.value[0]!.array('entries')
	await failing.trySubmit()
	assert.equal(child.rows.value[1]!.field('name').error.value, 'Ya existe.')
	assert.equal(child.rows.value[1]!.field('name').touched.value, true)
})

test('the types: a row gives the arrays inside its item, with the item and the depth that Paths allows', () => {
	void (() => {
		const form = makeForm()
		const sections = useFieldArray(form, 'sections')
		const orderSections = useFieldArray(form, 'order.sections')
		const row: FieldRow<Section> = sections.rows.value[0]!
		const entries: FieldArray<Entry, 1> = row.array('entries')
		const notes: FieldArray<string, 1> = row.array('extra.notes')
		const child: FieldRow<Entry, 1> = entries.rows.value[0]!
		const name: FormField<string> = child.field('name')
		const item: Entry = child.value.value
		const key: string = child.key
		entries.push({ id: 1, name: 'x' })
		entries.insert(0, entry('x'))
		entries.update(0, entry('y'))
		entries.replace([entry('a')])
		entries.remove([0, 1])
		row.array('entries', { key: (each) => each.id })
		row.array('entries', { key: (each) => each.name })
		const nested: FieldRow<Section, 2> = orderSections.rows.value[0]!
		const nestedEntries: FieldArray<Entry, 0> = nested.array('entries')
		// @ts-expect-error a string is not an array
		row.array('title')
		// @ts-expect-error nor a path that does not exist
		row.array('nope')
		// @ts-expect-error an element of an array is not an array path
		row.array('entries.0')
		// @ts-expect-error a path through an index is not one either
		row.array('entries.0.name')
		// @ts-expect-error a property of a primitive
		row.array('title.length')
		// @ts-expect-error the item is typed: no extra properties
		entries.push({ id: 1 })
		// @ts-expect-error a name is a string
		entries.update(0, { id: 1, name: 3 })
		// @ts-expect-error the key function sees the item of the child array
		row.array('entries', { key: (each) => each.nope })
		// @ts-expect-error the child rows have no array: a third level leaves Paths
		child.array('name')
		// @ts-expect-error the fields of a child row are the short ones
		child.field('nope')
		// @ts-expect-error the value type follows the subpath
		const wrong: FormField<number> = child.field('name')
		// @ts-expect-error a row of strings has no subpaths
		notes.rows.value[0]!.field('x')
		// @ts-expect-error the rows of an array under `order` have no room for a leaf below a child array
		nestedEntries.rows.value[0]!.field('name')
		// @ts-expect-error nor for an array path of two segments
		nested.array('extra.notes')
		// @ts-expect-error an array at the top level of `Paths` is still `useFieldArray`'s: the index is the child's
		useFieldArray(form, 'sections.0.entries')
		void [name, item, key, wrong]
	})
})

test('meeko check types a child array and its fields in a template, and refuses a third level', { timeout: 120_000 }, async () => {
	const { checkSource } = await import('../src/check.ts')
	await mkdir(resolve('.meeko'), { recursive: true })
	const root = await mkdtemp(resolve('.meeko', 'form-array-nested-check-'))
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
	const head = `<script lang="ts">\nimport { useFieldArray, useForm } from "@meekojs/meeko/framework";\nconst form = useForm({ initial: { sections: [{ title: "", entries: [{ name: "", qty: 0 }] }] }, submit: () => "ok" });\nconst sections = useFieldArray(form, "sections");\n</script>\n`
	const cases = [
		{ name: 'Rows', template: `<template><fieldset each:of="sections.rows.value" each:as="row" each:key="row.key"><input model="row.field('title').value"><p each:of="row.array('entries').rows.value" each:as="child" each:key="child.key"><input model="child.field('name').value" bind="child.field('name').attrs.value">{child.field('name').error.value ?? ""}{child.index.value}<button on:click="child.remove">x</button></p><button on:click="() => row.array('entries').push({ name: '', qty: 0 })">+</button></fieldset></template>`, codes: [] as string[] },
		{ name: 'NotAnArray', template: `<template><fieldset each:of="sections.rows.value" each:as="row" each:key="row.key"><p>{row.array('title').length.value}</p></fieldset></template>`, codes: ['TS2345'] },
		{ name: 'UnknownField', template: `<template><fieldset each:of="sections.rows.value" each:as="row" each:key="row.key"><p each:of="row.array('entries').rows.value" each:as="child" each:key="child.key"><input model="child.field('nope').value"></p></fieldset></template>`, codes: ['TS2345'] },
		{ name: 'NumberModel', template: `<template><fieldset each:of="sections.rows.value" each:as="row" each:key="row.key"><p each:of="row.array('entries').rows.value" each:as="child" each:key="child.key"><input model="child.field('qty').value"></p></fieldset></template>`, codes: ['TS2322'] },
		{ name: 'ThirdLevel', template: `<template><fieldset each:of="sections.rows.value" each:as="row" each:key="row.key"><p each:of="row.array('entries').rows.value" each:as="child" each:key="child.key">{child.array('name').length.value}</p></fieldset></template>`, codes: ['TS2345'] },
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

const fileUrl = (path: string): string => pathToFileURL(resolve(path)).href

const runtime = async () => ({
	...((await import(fileUrl('src/server/runtime/framework-render.ts'))) as typeof framework_render_tsTypes),
	...((await import(fileUrl('src/app/runtime/client.ts'))) as typeof client_tsTypes),
})

const listPage = `<script lang="ts">
import { useFieldArray, useForm } from "@meekojs/meeko/framework";
const form = useForm({
  initial: { sections: [{ title: "A", entries: [{ name: "a1" }, { name: "a2" }] }, { title: "B", entries: [{ name: "b1" }] }] },
  submit: () => "ok",
});
const sections = useFieldArray(form, "sections");
</script>
<template><form><fieldset each:of="sections.rows.value" each:as="row" each:key="row.key" class="section"><span class="sid">{row.key}|{row.index.value}</span><ul><li each:of="row.array('entries').rows.value" each:as="child" each:key="child.key" class="entry"><input class="name" model="child.field('name').value" bind="child.field('name').attrs.value"><span class="meta">{child.key}|{child.index.value}|{child.field('name').id}|{child.field('name').attrs.value.name}</span><button type="button" class="remove-entry" on:click="child.remove">Quitar</button></li></ul><button type="button" class="add-entry" on:click="() => row.array('entries').push({ name: 'nuevo' })">Añadir</button><button type="button" class="remove-section" on:click="row.remove">Quitar sección</button></fieldset><p class="values">{form.fields.sections.value.map((each) => each.entries.map((entry) => entry.name).join('+')).join(',')}</p><button type="button" class="swap" on:click="() => sections.move(1, 0)">Subir</button></form></template>`

async function loadPage(): Promise<{ page: ClientComponent; cleanup: () => Promise<void> }> {
	await mkdir(resolve('.meeko'), { recursive: true })
	const directory = await mkdtemp(resolve('.meeko', 'form-array-nested-test-'))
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

test('each inside each renders the child rows in SSR, hydrates with the same keys and IDs, and keeps the elements that move at either level', { timeout: 60_000 }, async () => {
	const { page, cleanup } = await loadPage()
	try {
		const { createFrameworkHandler, mountClientApp } = await runtime()
		const server = createFrameworkHandler({ routes, loadPage: async () => page })
		const response = await server(new Request('https://example.test/', { headers: { accept: 'text/html' } }))
		const html = await response.text()
		const visible = html.replace(/<!--[\s\S]*?-->/g, '')
		assert.match(visible, /<input[^>]* value="a1"[^>]* name="sections\.0\.entries\.0\.name"/)
		assert.match(visible, /<input[^>]* value="b1"[^>]* name="sections\.1\.entries\.0\.name"/)
		const serverMeta = [...visible.matchAll(/<span class="meta">([^<]*)<\/span>/g)].map((match) => match[1]!)
		assert.equal(serverMeta.length, 3)
		assert.match(serverMeta[0]!, /^r0\|0\|.+-sections-_Rr0-entries-_Rr0-name\|sections\.0\.entries\.0\.name$/)
		assert.match(serverMeta[1]!, /^r1\|1\|.+-sections-_Rr0-entries-_Rr1-name\|sections\.0\.entries\.1\.name$/)
		assert.match(serverMeta[2]!, /^r0\|0\|.+-sections-_Rr1-entries-_Rr0-name\|sections\.1\.entries\.0\.name$/)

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

		const [a1, a2, b1] = all('.name')
		type(a2!, 'A2')
		assert.equal(query('.values').textContent, 'a1+A2,b1', 'typing writes the item of that child row')
		click(all('.add-entry')[0]!)
		await flush()
		assert.equal(query('.values').textContent, 'a1+A2+nuevo,b1')
		assert.match(metas()[2]!, /^r2\|2\|.+-sections-_Rr0-entries-_Rr2-name\|sections\.0\.entries\.2\.name$/)
		click(query('.swap'))
		await flush()
		assert.equal(query('.values').textContent, 'b1,a1+A2+nuevo')
		assert.deepEqual(
			metas().map((meta) => meta.split('|')[3]),
			['sections.0.entries.0.name', 'sections.1.entries.0.name', 'sections.1.entries.1.name', 'sections.1.entries.2.name'],
			'the names of the child rows carry the new index of their section',
		)
		assert.deepEqual(
			metas().map((meta) => meta.split('|')[0]),
			['r0', 'r0', 'r1', 'r2'],
		)
		assert.equal(all('.name')[0], b1, 'the elements of the section that moved go with it')
		assert.equal(all('.name')[1], a1)
		assert.equal(all('.name')[2], a2)
		assert.equal((all('.name')[2] as unknown as HTMLInputElement).value, 'A2')
		assert.equal(all('.name')[1]!.id, serverMeta[0]!.split('|')[2], 'and keep their ID')
		click(all('.remove-entry')[2]!)
		await flush()
		assert.equal(query('.values').textContent, 'b1,a1+nuevo')
		assert.deepEqual(
			metas().map((meta) => meta.split('|').slice(0, 2).join('|')),
			['r0|0', 'r0|0', 'r2|1'],
		)
		click(all('.remove-section')[0]!)
		await flush()
		assert.equal(query('.values').textContent, 'a1+nuevo')
		assert.equal(all('.name').length, 2)
		assert.equal(all('.name')[0], a1)
		assert.deepEqual(
			metas().map((meta) => meta.split('|')[3]),
			['sections.0.entries.0.name', 'sections.0.entries.1.name'],
		)
		assert.deepEqual(reported, [])
		app.dispose()
		browser.happyDOM.abort()
	} finally {
		await cleanup()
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
