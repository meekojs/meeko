import { Window as HappyWindow } from 'happy-dom'
import assert from 'node:assert/strict'
import test from 'node:test'

import type { Paths } from '../src/app/composables/useForm.ts'
import type { FieldRow } from '../src/framework.ts'

import { provideBrowserWindow } from '../src/app/composables/useStorage.ts'
import { collectMounted, runMounted } from '../src/app/runtime/lifecycle.ts'
import { useField, useFieldArray, useForm } from '../src/framework.ts'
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

type Row = { name: string }
type Values = {
	email: string
	name: string
	address: { city: string; zip: string }
	// A name that starts like the path `address`, which a configured `address` must not reach.
	'address-note': string
	items: Row[]
}

const rules = (input: Values): Issue[] => {
	const issues: Issue[] = []
	if (!input.email.includes('@')) issues.push({ message: 'Falta la arroba.', path: [{ key: 'email' }] })
	if (!input.name) issues.push({ message: 'Escribe un nombre.', path: [{ key: 'name' }] })
	if (!input.address.city) issues.push({ message: 'Escribe una ciudad.', path: [{ key: 'address' }, { key: 'city' }] })
	if (!/^\d{5}$/.test(input.address.zip)) issues.push({ message: 'Código postal inválido.', path: [{ key: 'address' }, { key: 'zip' }] })
	if (!input['address-note']) issues.push({ message: 'Escribe una nota.', path: [{ key: 'address-note' }] })
	input.items.forEach((row, index) => {
		if (!row.name) issues.push({ message: 'Escribe un nombre de fila.', path: [{ key: 'items' }, { key: index }, { key: 'name' }] })
	})
	return issues
}

const values = schema<Values>((input) => {
	const issues = rules(input)
	return issues.length ? { issues } : { value: input }
})

const blank = (): Values => ({
	email: 'a@b.c',
	name: 'Ada',
	address: { city: 'Lima', zip: '15001' },
	'address-note': 'ok',
	items: [{ name: 'a' }, { name: 'b' }],
})

type Mode = 'submit' | 'blur' | 'change'
const makeForm = (options: { validateOn?: Mode; fieldValidateOn?: { readonly [P in Paths<Values>]?: Mode } } = {}) => useForm({ schema: values, initial: blank(), submit: () => 'ok', ...options })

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

test("a 'change' field in a 'submit' form validates a touched field on every change; the others keep waiting for the submission", () => {
	const form = makeForm({ fieldValidateOn: { email: 'change' } })
	const email = useField(form, 'email')
	const name = useField(form, 'name')
	form.fields.email.value = 'sin-arroba'
	assert.deepEqual(form.errors.value, {}, 'untouched, it shows nothing yet')
	email.blur()
	assert.deepEqual(email.errors.value, ['Falta la arroba.'], 'leaving it validates it, as in a form that validates on change')
	form.fields.email.value = 'a@b.c'
	assert.deepEqual(email.errors.value, [])
	form.fields.email.value = 'otra'
	assert.deepEqual(email.errors.value, ['Falta la arroba.'], 'a touched field gains messages as it changes')
	name.blur()
	form.fields.name.value = ''
	assert.deepEqual(name.errors.value, [], "the 'submit' fields get nothing, touched or not")
	assert.equal(name.touched.value, true)
})

test("a 'submit' field in a 'change' form shows nothing until the submission, and the rest of the form keeps its mode", async () => {
	const form = makeForm({ validateOn: 'change', fieldValidateOn: { name: 'submit' } })
	const email = useField(form, 'email')
	const name = useField(form, 'name')
	name.blur()
	form.fields.name.value = ''
	assert.deepEqual(name.errors.value, [], 'blur and change do not validate it')
	email.blur()
	form.fields.email.value = 'sin-arroba'
	assert.deepEqual(email.errors.value, ['Falta la arroba.'], 'the others validate on change')
	assert.deepEqual(form.errors.value, { email: 'Falta la arroba.' })
	await form.submit()
	assert.deepEqual(name.errors.value, ['Escribe un nombre.'], 'the submission shows it')
})

test("a 'blur' field validates when it is left, and only it", () => {
	const form = makeForm({ fieldValidateOn: { email: 'blur' } })
	const email = useField(form, 'email')
	const name = useField(form, 'name')
	form.fields.email.value = 'sin-arroba'
	form.fields.name.value = ''
	assert.deepEqual(form.errors.value, {}, 'typing shows nothing')
	name.blur()
	assert.deepEqual(form.errors.value, {}, "a 'submit' field is not validated by leaving it")
	email.blur()
	assert.deepEqual(form.errors.value, { email: 'Falta la arroba.' }, 'only the field that was left')
	form.fields.email.value = 'a@b.c'
	assert.deepEqual(form.errors.value, {}, 'a field that shows a message revalidates as it changes')
})

test('the automatic focusout calls the blur of the mode of the field that lost the focus', () => {
	const browser = new HappyWindow({ url: 'https://example.test/' })
	try {
		const { value, unmount } = mount(browser, () => {
			const form = makeForm({ fieldValidateOn: { email: 'blur' } })
			return { form, email: useField(form, 'email'), name: useField(form, 'name') }
		})
		const { form, email, name } = value
		browser.document.body.innerHTML = [email.id, name.id].map((id) => `<input id="${id}">`).join('')
		form.fields.email.value = 'sin-arroba'
		form.fields.name.value = ''
		leave(browser, name.id)
		assert.deepEqual(form.errors.value, {}, "the 'submit' field only becomes touched")
		assert.equal(name.touched.value, true)
		leave(browser, email.id)
		assert.deepEqual(form.errors.value, { email: 'Falta la arroba.' }, "the 'blur' field validates")
		unmount()
	} finally {
		browser.close()
	}
})

test('a nested object inherits the mode of its configured ancestor, and a key that only starts like it does not', () => {
	const form = makeForm({ fieldValidateOn: { address: 'change' } })
	const city = useField(form, 'address.city')
	const zip = useField(form, 'address.zip')
	const note = useField(form, 'address-note')
	city.blur()
	note.blur()
	form.fields.address.value = { city: '', zip: 'x' }
	assert.deepEqual(city.errors.value, ['Escribe una ciudad.'], 'a touched path under `address` validates on change')
	assert.deepEqual(zip.errors.value, [], 'an untouched sibling shows nothing')
	form.fields['address-note'].value = ''
	assert.deepEqual(note.errors.value, [], "`address-note` is not under `address`: it keeps the form's 'submit' mode")
	zip.blur()
	assert.deepEqual(zip.errors.value, ['Código postal inválido.'], 'leaving a nested path validates it')
	form.fields.address.value = { city: 'Lima', zip: '15001' }
	assert.deepEqual(city.errors.value, [])
	assert.deepEqual(zip.errors.value, [])
})

test('the most specific path wins over an ancestor, which wins over validateOn', () => {
	const form = makeForm({ validateOn: 'blur', fieldValidateOn: { address: 'change', 'address.zip': 'submit' } })
	const city = useField(form, 'address.city')
	const zip = useField(form, 'address.zip')
	const email = useField(form, 'email')
	city.blur()
	zip.blur()
	email.blur()
	form.fields.address.value = { city: '', zip: 'x' }
	form.fields.email.value = 'sin-arroba'
	assert.deepEqual(city.errors.value, ['Escribe una ciudad.'], "`address` gives the 'change' mode to `address.city`")
	assert.deepEqual(zip.errors.value, [], "`address.zip` is 'submit', whatever `address` says")
	assert.deepEqual(email.errors.value, [], "`email` follows validateOn 'blur': a touched field is not validated by changing it")
	email.blur()
	assert.deepEqual(email.errors.value, ['Falta la arroba.'])
	zip.blur()
	assert.deepEqual(zip.errors.value, [], 'and leaving `address.zip` does not validate it')
})

test('a configured array gives its mode to every row field, and a row resolves it by its current index', () => {
	const form = makeForm({ fieldValidateOn: { items: 'change' } })
	const items = useFieldArray(form, 'items')
	const [first, second] = items.rows.value as [FieldRow<Row>, FieldRow<Row>]
	first.field('name').blur()
	second.field('name').blur()
	first.field('name').value.value = ''
	assert.equal(first.field('name').error.value, 'Escribe un nombre de fila.', '`items` applies to `items.0.name`')
	first.field('name').value.value = 'a'
	assert.equal(first.field('name').error.value, undefined)
	items.move(0, 1)
	assert.deepEqual([first.index.value, second.index.value], [1, 0])
	second.field('name').value.value = ''
	assert.equal(second.field('name').error.value, 'Escribe un nombre de fila.', 'the moved row keeps validating on change')
	assert.deepEqual(Object.keys(form.errors.value), ['items.0.name'])
	items.push({ name: '' })
	const pushed = items.rows.value.at(-1)!
	pushed.field('name').value.value = ''
	assert.equal(pushed.field('name').error.value, undefined, 'a new row, untouched, shows nothing')
	pushed.field('name').blur()
	assert.equal(pushed.field('name').error.value, 'Escribe un nombre de fila.', 'and shows its message when it is left')
})

test('a path under an array row overrides the array, and follows the index after move', () => {
	const form = makeForm({ fieldValidateOn: { items: 'change', 'items.0.name': 'submit' } })
	const items = useFieldArray(form, 'items')
	const [first, second] = items.rows.value as [FieldRow<Row>, FieldRow<Row>]
	first.field('name').blur()
	second.field('name').blur()
	first.field('name').value.value = ''
	second.field('name').value.value = ''
	assert.equal(first.field('name').error.value, undefined, "index 0 is configured as 'submit'")
	assert.equal(second.field('name').error.value, 'Escribe un nombre de fila.', "index 1 inherits the 'change' of `items`")
	// Each row now sits at the other index, so the other mode applies to it.
	items.swap(0, 1)
	first.field('name').value.value = 'a'
	second.field('name').value.value = 'b'
	assert.deepEqual(form.errors.value, {}, 'a message that was shown clears when the value is valid again')
	first.field('name').value.value = ''
	second.field('name').value.value = ''
	assert.equal(first.field('name').error.value, 'Escribe un nombre de fila.', 'the row that moved to index 1 validates on change')
	assert.equal(second.field('name').error.value, undefined, "and the one that moved to index 0 does not: 'items.0.name' is 'submit'")
})

test('fieldValidateOn that is empty or only repeats validateOn keeps the form behavior', () => {
	for (const options of [{ validateOn: 'blur' as const }, { validateOn: 'blur' as const, fieldValidateOn: {} }, { validateOn: 'blur' as const, fieldValidateOn: { email: 'blur' as const } }]) {
		const form = makeForm(options)
		const email = useField(form, 'email')
		form.fields.email.value = 'sin-arroba'
		assert.deepEqual(form.errors.value, {})
		email.blur()
		assert.deepEqual(form.errors.value, { email: 'Falta la arroba.' })
	}
})

test('fieldValidateOn types its keys against the paths of the form', () => {
	void (() => {
		useForm({ schema: values, initial: blank(), submit: () => 'ok', fieldValidateOn: { email: 'blur', address: 'change', 'address.city': 'submit', items: 'change', 'items.0.name': 'blur' } })
		useForm({ initial: { a: '', b: { c: '' } }, submit: () => {}, fieldValidateOn: { a: 'blur', 'b.c': 'change' } })
		useForm({ initial: { a: '' }, action: '/api/x', fieldValidateOn: { a: 'blur' } })
		// @ts-expect-error only the paths of the form
		useForm({ schema: values, initial: blank(), submit: () => 'ok', fieldValidateOn: { nope: 'blur' } })
		// @ts-expect-error only the paths of the form, below a key too
		useForm({ initial: { a: '', b: { c: '' } }, submit: () => {}, fieldValidateOn: { 'b.d': 'blur' } })
		// @ts-expect-error validateOn takes three modes
		useForm({ initial: { a: '' }, submit: () => {}, fieldValidateOn: { a: 'always' } })
	})
})
