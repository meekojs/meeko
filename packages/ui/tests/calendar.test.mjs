import assert from 'node:assert/strict'
import test from 'node:test'

import { addMonths, addMonthsToDate, calendarFormats, calendarKeyTarget, chooseDate, clampDate, endOfWeek, firstWeekdayOf, isDateDisabled, isMonth, modelDates, monthWeeks, startOfWeek, weekdayOf } from '../dist/app/utils/calendar.js'
import { resolveUIMessages } from '../dist/app/utils/messages.js'
import { validateDefaults } from '../dist/defaults.js'
import { renderComponent } from './helpers/render-ssr.mjs'

const attribute = (markup, name) => new RegExp(`\\s${name}="([^"]*)"`).exec(markup)?.[1]
const tags = (html, pattern) => [...html.matchAll(/<[a-z][^>]*>/g)].map(([value]) => value).filter((value) => pattern.test(value))

test('calendar arithmetic: months, weeks and the first day of the week', () => {
	assert.equal(isMonth('2026-12'), true)
	assert.equal(isMonth('2026-13'), false)
	assert.equal(addMonths('2026-12', 1), '2027-01')
	assert.equal(addMonths('2026-01', -1), '2025-12')
	assert.equal(addMonthsToDate('2026-01-31', 1), '2026-02-28', 'the day is clamped to the month')
	assert.equal(addMonthsToDate('2028-01-31', 1), '2028-02-29')
	assert.equal(addMonthsToDate('2026-12-15', 12), '2027-12-15')
	assert.equal(weekdayOf('2026-12-04'), 5, 'a Friday')
	assert.equal(weekdayOf('2026-12-06'), 7, 'a Sunday')
	assert.equal(startOfWeek('2026-12-04', 1), '2026-11-30')
	assert.equal(startOfWeek('2026-12-04', 7), '2026-11-29')
	assert.equal(endOfWeek('2026-12-04', 1), '2026-12-06')
	assert.equal(firstWeekdayOf('es'), 1)
	assert.equal(firstWeekdayOf('en'), 7)
	assert.equal(firstWeekdayOf('en-GB'), 1)
	assert.equal(firstWeekdayOf('not a locale'), 1, 'Monday if Intl does not know it')
	const weeks = monthWeeks('2026-12', 1, true)
	assert.equal(weeks.length, 6)
	assert.equal(weeks[0][0], '2026-11-30')
	assert.equal(weeks[5][6], '2027-01-10')
	assert.equal(monthWeeks('2027-02', 1, false).length, 4, 'February 2027 fits four weeks')
})

test('calendar keys follow the date picker grid of the APG', () => {
	const key = (name, shift = false, rtl = false) => calendarKeyTarget(name, shift, '2026-12-04', 1, rtl)
	assert.equal(key('ArrowRight'), '2026-12-05')
	assert.equal(key('ArrowLeft'), '2026-12-03')
	assert.equal(key('ArrowRight', false, true), '2026-12-03', 'mirrored in a right-to-left document')
	assert.equal(key('ArrowDown'), '2026-12-11')
	assert.equal(key('ArrowUp'), '2026-11-27')
	assert.equal(key('PageDown'), '2027-01-04')
	assert.equal(key('PageUp', true), '2025-12-04')
	assert.equal(key('Home'), '2026-11-30')
	assert.equal(key('End'), '2026-12-06')
	assert.equal(key('a'), undefined)
	assert.equal(clampDate('2026-11-01', { min: '2026-11-15', max: '2026-12-31' }), '2026-11-15')
	assert.equal(clampDate('2027-01-01', { min: '2026-11-15', max: '2026-12-31' }), '2026-12-31')
})

test('choosing dates: single, multiple and range with the validation of UIDateRange', () => {
	const limits = { min: '2026-12-01', max: '2026-12-31', maxDays: 5, isDisabled: (date) => date === '2026-12-25' }
	const selection = (mode, required = false) => ({ mode, required, limits })
	assert.equal(isDateDisabled('2026-11-30', limits), true)
	assert.equal(isDateDisabled('2026-12-25', limits), true)
	assert.equal(isDateDisabled('2026-12-24', limits), false)
	assert.equal(chooseDate('', '2026-12-25', selection('single')), undefined, 'a disabled date changes nothing')
	assert.equal(chooseDate('', '2026-12-10', selection('single')), '2026-12-10')
	assert.equal(chooseDate('2026-12-10', '2026-12-10', selection('single')), '', 'chosen again, it is released')
	assert.equal(chooseDate('2026-12-10', '2026-12-10', selection('single', true)), '2026-12-10', 'unless required')
	assert.deepEqual(chooseDate(['2026-12-12'], '2026-12-10', selection('multiple')), ['2026-12-10', '2026-12-12'])
	assert.deepEqual(chooseDate(['2026-12-10', '2026-12-12'], '2026-12-10', selection('multiple')), ['2026-12-12'])
	assert.deepEqual(chooseDate({ from: '', to: '' }, '2026-12-10', selection('range')), { from: '2026-12-10', to: '' })
	assert.deepEqual(chooseDate({ from: '2026-12-10', to: '' }, '2026-12-12', selection('range')), { from: '2026-12-10', to: '2026-12-12' })
	assert.deepEqual(chooseDate({ from: '2026-12-10', to: '' }, '2026-12-10', selection('range')), { from: '2026-12-10', to: '2026-12-10' }, 'a single-day range')
	assert.deepEqual(chooseDate({ from: '2026-12-10', to: '' }, '2026-12-08', selection('range')), { from: '2026-12-08', to: '' }, 'before the start: a new start')
	assert.deepEqual(chooseDate({ from: '2026-12-10', to: '' }, '2026-12-20', selection('range')), { from: '2026-12-20', to: '' }, 'more than maxDays: a new start')
	assert.deepEqual(chooseDate({ from: '2026-12-10', to: '2026-12-12' }, '2026-12-14', selection('range')), { from: '2026-12-14', to: '' }, 'a complete range starts over')
	assert.deepEqual(modelDates('range', { from: '2026-12-10', to: 'x' }), ['2026-12-10'])
	assert.deepEqual(modelDates('multiple', undefined), [])
})

test('calendar formats come from Intl in the language of the document', () => {
	const es = calendarFormats('es')
	assert.equal(es.title('2026-12'), 'diciembre de 2026')
	assert.equal(es.weekday(1, 0, 'short'), 'lun')
	assert.equal(es.weekday(7, 0, 'long'), 'domingo')
	assert.equal(es.full('2026-12-04'), 'viernes, 4 de diciembre de 2026')
	assert.equal(es.day('2026-12-04'), '4')
	assert.equal(calendarFormats('en').title('2026-12'), 'December 2026')
	assert.equal(calendarFormats('zz-invalid-locale-tag-x').day('2026-12-04') !== '', true, 'a locale Intl rejects falls back')
	for (const locale of ['es', 'en']) {
		const messages = resolveUIMessages(locale)
		assert.ok(messages.calendar.previousMonth && messages.calendar.nextMonth && messages.calendar.label)
		assert.ok(messages.datePicker.open && messages.datePicker.calendar)
	}
})

test('SSR: <UICalendar> paints the month of `today`, the roles of the grid and the state of each date', async (context) => {
	const html = await renderComponent(context, 'Calendar', '<Component label="Entrega" today="2026-12-04" min="2026-12-02" model:value="date" />', { script: 'const date = signal("2026-12-10")' })
	assert.match(html, /role="group" aria-label="Entrega"/)
	assert.doesNotMatch(html, /aria-busy="/)
	assert.match(html, /aria-live="polite"[^>]*>diciembre de 2026</)
	const grid = tags(html, /<table/)[0]
	assert.equal(attribute(grid, 'role'), 'grid')
	assert.match(attribute(grid, 'aria-labelledby'), /-title-0$/)
	assert.equal(tags(html, /<th\s/).length, 7)
	assert.equal(attribute(tags(html, /<th\s/)[0], 'abbr'), 'lunes')
	const buttons = tags(html, /<button[^>]*data-date/)
	assert.equal(buttons.length, 42, 'six weeks')
	const by = (date) => buttons.find((button) => attribute(button, 'data-date') === date)
	assert.equal(attribute(by('2026-12-04'), 'aria-current'), 'date')
	assert.equal(attribute(by('2026-12-05'), 'aria-current'), undefined)
	assert.equal(attribute(by('2026-12-01'), 'aria-disabled'), 'true', 'before min')
	assert.equal(attribute(by('2026-12-02'), 'aria-disabled'), undefined)
	assert.equal(attribute(by('2026-11-30'), 'data-outside'), 'true')
	assert.equal(attribute(by('2026-12-10'), 'data-selected'), 'true')
	assert.equal(attribute(by('2026-12-10'), 'aria-label'), 'jueves, 10 de diciembre de 2026')
	assert.equal(tags(html, /<td[^>]*aria-selected="true"/).length, 1)
	assert.equal(tags(html, /<td[^>]*role="gridcell"/).length, 42)
	// Before hydration nothing is a stop of Tab: the buttons could do nothing.
	assert.equal(buttons.filter((button) => attribute(button, 'tabindex') === '0').length, 0)
	assert.equal(tags(html, /aria-label="Mes (anterior|siguiente)"/).length, 2)
})

test('SSR: <UICalendar> without `today`, month or date paints an empty busy grid, and never reads the clock', async (context) => {
	const RealDate = globalThis.Date
	globalThis.Date = class NoClock extends RealDate {
		constructor(...args) {
			if (args.length === 0) throw new Error('the render read the clock')
			super(...args)
		}
		static now() {
			throw new Error('the render read the clock')
		}
	}
	let html
	try {
		html = await renderComponent(context, 'Calendar', '<Component />')
	} finally {
		globalThis.Date = RealDate
	}
	assert.match(html, /role="group" aria-label="Calendario" aria-busy="true"/)
	assert.equal(tags(html, /<button[^>]*data-date/).length, 0)
	assert.equal(tags(html, /<td/).length, 42)
	assert.equal(tags(html, /<td[^>]*role="presentation"/).length, 42)
	assert.equal(tags(html, /<button[^>]*disabled/).length, 2, 'the month buttons wait')
})

test('SSR: <UICalendar> with `month`, two months, `firstDay`, range and multiple modes', async (context) => {
	const two = await renderComponent(context, 'Calendar', '<Component model:month="month" bind:numberOfMonths="2" bind:firstDay="7" />', { script: 'const month = signal("2026-02")' })
	assert.equal(tags(two, /<table/).length, 2)
	assert.match(two, />febrero de 2026</)
	assert.match(two, />marzo de 2026</)
	assert.equal(attribute(tags(two, /<th\s/)[0], 'abbr'), 'domingo')
	assert.equal(tags(two, /<button[^>]*data-outside="true"/).length, 0, 'no neighbors with two months')
	assert.equal(attribute(tags(two, /<table/)[0], 'aria-multiselectable'), undefined)

	const range = await renderComponent(context, 'Calendar', '<Component mode="range" today="2026-12-04" model:value="range" />', { script: 'const range = signal({ from: "2026-12-10", to: "2026-12-13" })' })
	assert.equal(attribute(tags(range, /<table/)[0], 'aria-multiselectable'), 'true')
	assert.deepEqual(
		tags(range, /<td[^>]*\sdata-range="/).map((cell) => attribute(cell, 'data-range')),
		['start', 'middle', 'middle', 'end'],
	)
	assert.equal(tags(range, /<td[^>]*aria-selected="true"/).length, 2)

	const multiple = await renderComponent(context, 'Calendar', '<Component mode="multiple" today="2026-12-04" model:value="days" />', { script: 'const days = signal(["2026-12-10", "2026-12-12"])' })
	assert.equal(tags(multiple, /<td[^>]*aria-selected="true"/).length, 2)
})

test('SSR: <UICalendar> takes the language of the document, and `ui.defaults.calendar` its classes', async (context) => {
	const html = await renderComponent(context, 'Calendar', '<Component today="2026-12-04" class="mine" bind:ui="{ day: \'my-day\' }" />')
	assert.match(html, /class="[^"]*\bmine\b/)
	assert.match(html, /class="[^"]*\bmy-day\b/)
	assert.doesNotThrow(() => validateDefaults({ calendar: { class: 'a', ui: { day: 'b', grid: 'c' } }, datePicker: { size: 'lg', ui: { popover: 'x' } } }))
	assert.throws(() => validateDefaults({ calendar: { ui: { nope: 'x' } } }), /unknown slot nope/)
	assert.throws(() => validateDefaults({ datePicker: { size: 'huge' } }), /invalid defaults.datePicker.size/)
})
