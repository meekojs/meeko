import assert from 'node:assert/strict'
import test from 'node:test'

import { createRoot, signal } from '../../meeko/dist/index.js'
import { numberAsText, useFormControl } from '../dist/app/utils/form-control.js'

/** A `useForm` field, as much of it as a control reads. */
const makeField = (overrides = {}) => ({ id: 'f-id', name: 'f-name', value: signal('from field'), error: signal(undefined), invalid: signal(false), describedBy: signal(undefined), ...overrides })

/** The control for some props: `own` are the declared props of a component and `rest` the attributes left over. */
const control = ({ own = {}, rest = {}, model = signal('from model') } = {}) => createRoot(() => useFormControl(model, () => own, rest))

test('the value is the signal of the field, or the model without one', () => {
	const model = signal('from model')
	const field = makeField()
	assert.equal(control({ model }).value.value, model)
	assert.equal(control({ model, own: { field } }).value.value, field.value)
})

for (const [name, own, rest, expected] of [
	['the attribute wins over the field', { field: makeField() }, { id: 'own-id', name: 'own-name' }, ['own-id', 'own-name']],
	['the field fills in what the attributes do not give', { field: makeField() }, {}, ['f-id', 'f-name']],
	['a number is the text of its attribute', {}, { id: 7 }, ['7', undefined]],
	['no field and no attribute is no id and no name', {}, {}, [undefined, undefined]],
])
	test(`id and name: ${name}`, () => {
		const { id, name: controlName } = control({ own, rest })
		assert.deepEqual([id.value, controlName.value], expected)
	})

for (const [name, own, rest, expected] of [
	['describedBy wins over the attribute and the field', { describedBy: 'mine', field: makeField({ describedBy: signal('f-err') }) }, { 'aria-describedby': 'attr' }, 'mine'],
	['the attribute wins over the field', { field: makeField({ describedBy: signal('f-err') }) }, { 'aria-describedby': 'attr' }, 'attr'],
	['the field is the last resort', { field: makeField({ describedBy: signal('f-err') }) }, {}, 'f-err'],
	['alsoDescribedBy goes after whichever applies', { describedBy: 'mine', alsoDescribedBy: 'x-description' }, {}, 'mine x-description'],
	['alsoDescribedBy alone is all there is', { alsoDescribedBy: 'x-description' }, {}, 'x-description'],
	['nothing to describe is no attribute', {}, {}, undefined],
])
	test(`aria-describedby: ${name}`, () => {
		assert.equal(control({ own, rest }).describedBy.value, expected)
	})

for (const [name, own, expected] of [
	['the prop marks it', { invalid: true }, 'true'],
	['an invalid field marks it', { field: makeField({ invalid: signal(true) }) }, 'true'],
	['a valid field does not', { field: makeField() }, undefined],
	['no prop and no field does not', {}, undefined],
])
	test(`aria-invalid: ${name}`, () => {
		const { ariaInvalid, invalid } = control({ own })
		assert.equal(ariaInvalid.value, expected)
		assert.equal(invalid.value, expected === 'true')
	})

test('what a control reads follows its field', () => {
	const field = makeField()
	const { ariaInvalid, describedBy } = control({ own: { field } })
	assert.equal(ariaInvalid.value, undefined)
	field.invalid.value = true
	field.describedBy.value = 'f-err'
	assert.deepEqual([ariaInvalid.value, describedBy.value], ['true', 'f-err'])
})

/** The number view of a text signal, as <UINumberInput modelAs="string"> reads and writes it. */
const textView = (initial) => {
	const text = signal(initial)
	return {
		text,
		view: createRoot(() =>
			numberAsText(
				() => text,
				() => true,
			),
		),
	}
}

for (const [text, number] of [
	['', null],
	['  ', null],
	['5', 5],
	['-2.5', -2.5],
	['1e', null],
	['abc', null],
])
	test(`number as text: ${JSON.stringify(text)} reads as ${number}`, () => {
		assert.equal(textView(text).view.value, number)
	})

for (const [number, text] of [
	[null, ''],
	[0, '0'],
	[12.5, '12.5'],
])
	test(`number as text: writing ${number} leaves ${JSON.stringify(text)} in the text`, () => {
		const { text: signalOfText, view } = textView('9')
		view.value = number
		assert.equal(signalOfText.value, text)
	})

test('number as text: it follows the signal it is given, and without the text mode it passes the numbers through', () => {
	const first = signal('1')
	const second = signal('2')
	const current = signal(first)
	const view = createRoot(() =>
		numberAsText(
			() => current.value,
			() => true,
		),
	)
	assert.equal(view.value, 1)
	current.value = second
	assert.equal(view.value, 2)
	const plain = signal(3)
	const through = createRoot(() =>
		numberAsText(
			() => plain,
			() => false,
		),
	)
	assert.equal(through.value, 3)
	through.value = null
	assert.equal(plain.value, null)
})
