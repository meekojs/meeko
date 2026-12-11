import assert from 'node:assert/strict'
import { describe, test } from 'node:test'

import { formatDay, todayIn } from '../src/helpers/date'

describe('formatDay', () => {
	test('ignores a timeZone passed in the options', () => {
		assert.equal(formatDay('2026-12-08', 'en', { day: 'numeric', month: 'short', timeZone: 'Pacific/Auckland' }), 'Dec 8')
	})

	test('formats a day in the requested locale', () => {
		assert.equal(formatDay('2026-12-08', 'es', { day: 'numeric', month: 'short' }), '8 dic')
	})

	for (const day of ['2026-02-30', '2026-13-01', '2026-1-1', '2026-12-08T00:00:00Z', '', 'hoy']) {
		test(`rejects "${day}"`, () => {
			assert.throws(() => formatDay(day, 'es'), RangeError)
		})
	}
})

describe('todayIn', () => {
	const instant = new Date('2026-12-08T02:00:00Z')

	for (const [timeZone, expected] of [
		['UTC', '2026-12-08'],
		['America/La_Paz', '2026-12-07'],
		['Pacific/Kiritimati', '2026-12-08'],
	] as const) {
		test(`returns ${expected} in ${timeZone}`, () => {
			assert.equal(todayIn(timeZone, instant), expected)
		})
	}
})
