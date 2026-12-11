import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import test from 'node:test'
import { fileURLToPath } from 'node:url'

import { createRoot, signal } from '../../meeko/dist/index.js'
import { createDateField, dateFieldIssue, dateFieldLayout, dateFieldMessage, dateOfSegments, eraseDigit, parseDateText, segmentOrder, segmentRange, segmentsOf, stepSegment, typeDigit } from '../dist/app/utils/date-field.js'
import { builtinMessages, resolveUIMessages } from '../dist/app/utils/messages.js'
import { validateDefaults } from '../dist/defaults.js'
import { renderComponent } from './helpers/render-ssr.mjs'

const attribute = (markup, name) => new RegExp(`\\s${name}="([^"]*)"`).exec(markup)?.[1]
const tags = (html, pattern) => [...html.matchAll(/<[a-z][^>]*>/g)].map(([value]) => value).filter((value) => pattern.test(value))
const layoutText = (locale) => dateFieldLayout(locale).map((part) => (part.type === 'segment' ? part.kind : part.text))

test('the segments follow the order and the separators of the language, and ISO 8601 for an unknown one', () => {
	for (const [locale, expected] of [
		['es', ['day', '/', 'month', '/', 'year']],
		['en-US', ['month', '/', 'day', '/', 'year']],
		['de', ['day', '.', 'month', '.', 'year']],
		['ja', ['year', '/', 'month', '/', 'day']],
		['not a locale', ['year', '-', 'month', '-', 'day']],
	])
		assert.deepEqual(layoutText(locale), expected, locale)
})

test('typing digits: a segment takes its digits, starts again past its largest value and is full when no digit fits', () => {
	for (const [kind, typed, digit, segments, expected] of [
		['day', '', '2', {}, { typed: '2', value: 2, full: false }],
		['day', '2', '2', {}, { typed: '22', value: 22, full: true }],
		['day', '', '4', {}, { typed: '4', value: 4, full: true }],
		['day', '', '3', { month: 2 }, { typed: '3', value: 3, full: true }],
		['day', '', '0', {}, { typed: '0', value: undefined, full: false }],
		['month', '1', '3', {}, { typed: '3', value: 3, full: true }],
		['month', '', '1', {}, { typed: '1', value: 1, full: false }],
		['year', '202', '6', {}, { typed: '2026', value: 2026, full: true }],
		['year', '20', '2', {}, { typed: '202', value: 202, full: false }],
	])
		assert.deepEqual(typeDigit(kind, typed, digit, segments), expected, `${kind} «${typed}» + ${digit}`)
})

test('segments and dates: a day past its month is the last one, the arrows go round and erasing drops a digit', () => {
	assert.equal(dateOfSegments({ day: 31, month: 2, year: 2026 }), '2026-02-28')
	assert.equal(dateOfSegments({ day: 31, month: 2, year: 2028 }), '2028-02-29')
	assert.equal(dateOfSegments({ day: 5, month: 3 }), undefined)
	assert.deepEqual(segmentsOf('2026-11-22'), { year: 2026, month: 11, day: 22 })
	assert.deepEqual(segmentsOf('2026-02-30'), {})
	assert.equal(segmentRange('day', { month: 2 }).max, 29, 'February of an unknown year')
	for (const [kind, segments, delta, expected] of [
		['month', { month: 12 }, 1, 1],
		['month', { month: 1 }, -1, 12],
		['day', { day: 30, month: 4 }, 1, 1],
		['day', {}, -1, 31],
		['year', {}, 1, 2026],
		['year', { year: 9999 }, 1, 9999],
	])
		assert.equal(stepSegment(kind, segments, delta, 2026), expected, `${kind} ${JSON.stringify(segments)} ${delta}`)
	assert.equal(eraseDigit(22), 2)
	assert.equal(eraseDigit(2), undefined)
	assert.equal(eraseDigit(2026), 202)
})

test('a pasted date is ISO 8601 or three numbers in the order of the language', () => {
	const spanish = dateFieldLayout('es')
	assert.equal(parseDateText(' 2026-11-22 ', spanish), '2026-11-22')
	assert.equal(parseDateText('22/11/2026', spanish), '2026-11-22')
	assert.equal(parseDateText('11/22/2026', dateFieldLayout('en-US')), '2026-11-22')
	assert.equal(parseDateText('31/02/2026', spanish), undefined, 'not a real date')
	assert.equal(parseDateText('mañana', spanish), undefined)
	assert.deepEqual(segmentOrder(spanish), ['day', 'month', 'year'])
})

test('the validity: required, a half date, min and max, with the limit written in the language', () => {
	const limits = { required: true, min: '2026-01-01', max: '2026-12-31' }
	assert.equal(dateFieldIssue({}, limits), 'required')
	assert.equal(dateFieldIssue({}, {}), undefined)
	assert.equal(dateFieldIssue({ day: 5 }, {}), 'incomplete')
	assert.equal(dateFieldIssue(segmentsOf('2025-12-31'), limits), 'min')
	assert.equal(dateFieldIssue(segmentsOf('2027-01-01'), limits), 'max')
	assert.equal(dateFieldIssue(segmentsOf('2026-06-01'), limits), undefined)
	assert.equal(dateFieldMessage('min', builtinMessages.es.dateField, 'es', limits), 'Escribe una fecha a partir del 1 de enero de 2026.')
	assert.equal(dateFieldMessage('incomplete', builtinMessages.en.dateField, 'en', limits), 'Complete the date.')
})

/** A field of `createDateField` mounted on a stand-in of the DOM, and the keys the user presses on its segments. */
function mountedField(initial, settings = {}) {
	return createRoot(() => {
		const model = signal(initial)
		const changes = []
		const field = createDateField(
			() => settings,
			signal(model),
			resolveUIMessages('es'),
			(value) => changes.push(value),
		)
		const element = { id: '', ownerDocument: { querySelector: () => null, defaultView: undefined }, closest: () => null, querySelector: () => null }
		field.mount(element, null)
		const key = (kind, name) => {
			const target = { closest: () => ({ dataset: { segment: kind } }) }
			field.keydown({ key: name, target, preventDefault() {}, isComposing: false, keyCode: 0 })
		}
		const text = () => field.parts.value.map((part) => part.text).join('')
		return { model, changes, key, text, field }
	})
}

test('the keyboard writes the segments, and the value once the date is complete', () => {
	const { model, changes, key, text } = mountedField('')
	assert.equal(text(), 'dd/mm/aaaa')
	for (const digit of '22') key('day', digit)
	for (const digit of '11') key('month', digit)
	assert.equal(text(), '22/11/aaaa')
	assert.equal(model.value, '', 'a half date is no value')
	for (const digit of '2026') key('year', digit)
	assert.equal(model.value, '2026-11-22')
	key('month', 'ArrowUp')
	assert.equal(model.value, '2026-12-22')
	key('day', 'Backspace')
	assert.equal(text(), '02/12/2026', 'Backspace drops the last digit')
	key('year', 'Delete')
	assert.equal(text(), '02/12/aaaa', 'Delete empties the segment')
	assert.equal(model.value, '', 'and the value is gone with the date')
	assert.deepEqual(changes, ['2026-11-22', '2026-12-22', ''], 'change waits for the segment being typed: the day left half typed is not announced')
})

test('a value written from outside replaces the segments; a read-only field does not change with the keys', () => {
	const { model, key, text } = mountedField('2026-03-02', { readonly: true })
	assert.equal(text(), '02/03/2026')
	key('day', '9')
	key('day', 'ArrowUp')
	assert.equal(model.value, '2026-03-02')
	model.value = '2027-01-15'
	assert.equal(text(), '15/01/2027')
	model.value = ''
	assert.equal(text(), 'dd/mm/aaaa')
})

test('SSR: <UIDateField> paints the date in segments, a hidden value for the form, and nothing editable before hydration', async (context) => {
	const html = await renderComponent(context, 'DateField', '<Component id="birthday" name="birthday" model="date" min="2026-01-01" required />', { script: 'const date = signal("2026-11-22")' })
	const group = tags(html, /role="group"/)[0]
	assert.equal(attribute(group, 'id'), 'birthday')
	assert.equal(attribute(group, 'aria-labelledby'), 'birthday-label', 'named by the label of <UIField>')
	assert.match(attribute(group, 'class'), /bg-ui-control/, 'painted as <UIInput>')
	const segments = tags(html, /role="spinbutton"/)
	assert.deepEqual(
		segments.map((segment) => [attribute(segment, 'data-segment'), attribute(segment, 'aria-label'), attribute(segment, 'aria-valuenow'), attribute(segment, 'aria-valuetext')]),
		[
			['day', 'Día', '22', '22'],
			['month', 'Mes', '11', 'noviembre'],
			['year', 'Año', '2026', '2026'],
		],
	)
	assert.ok(
		segments.every((segment) => attribute(segment, 'contenteditable') === undefined && attribute(segment, 'tabindex') === undefined),
		'editable once hydrated',
	)
	assert.match(html, />22<\/span><span[^>]*>\/<\/span><span[^>]*>11</)
	const value = tags(html, /data-meeko-date-field-value/)[0]
	assert.deepEqual([attribute(value, 'name'), attribute(value, 'value'), /\srequired/.test(value), /\shidden/.test(value)], ['birthday', '2026-11-22', true, true])
	assert.doesNotMatch(html, /role="alert"|aria-invalid|undefined/)
})

test('SSR: <UIDateField> empty shows the placeholders, takes the field of useForm and ui.defaults.dateField', async (context) => {
	const html = await renderComponent(context, 'DateField', '<Component bind:field="field" size="lg" class="mine" />', {
		script: 'const field = { id: "f-date", name: "when", value: signal(""), error: signal("Mal"), invalid: signal(true), describedBy: signal("f-date-error") }',
	})
	const group = tags(html, /role="group"/)[0]
	assert.equal(attribute(group, 'id'), 'f-date')
	assert.equal(attribute(group, 'aria-invalid'), 'true')
	assert.match(attribute(group, 'class'), /min-h-\(--ui-control-height-lg\).*mine|mine.*min-h-\(--ui-control-height-lg\)/)
	const segments = tags(html, /role="spinbutton"/)
	assert.ok(segments.every((segment) => attribute(segment, 'aria-describedby') === 'f-date-error' && attribute(segment, 'aria-valuetext') === 'Vacío' && /\sdata-placeholder/.test(segment)))
	assert.match(html, />dd<\/span>.*>mm<\/span>.*>aaaa<\/span>/)
	assert.equal(attribute(tags(html, /data-meeko-date-field-value/)[0], 'name'), 'when')
	validateDefaults({ dateField: { class: 'a', ui: { base: 'b', field: 'c', segment: 'd', literal: 'e', error: 'f' } } })
	assert.throws(() => validateDefaults({ dateField: { ui: { input: 'x' } } }), /its slots are base, field, segment, literal, error/)
	assert.deepEqual(Object.keys(builtinMessages.en.dateField), Object.keys(builtinMessages.es.dateField))
})

test('the public types of UIDateField compile', () => {
	const tsc = fileURLToPath(new URL('../node_modules/typescript/bin/tsc', import.meta.url))
	execFileSync(process.execPath, [tsc, '--ignoreConfig', '--noEmit', '--strict', '--skipLibCheck', '--allowImportingTsExtensions', '--allowArbitraryExtensions', '--module', 'nodenext', '--target', 'es2022', fileURLToPath(new URL('./types/date-field.ts', import.meta.url))], { stdio: 'pipe' })
})
