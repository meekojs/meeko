import assert from 'node:assert/strict'
import { describe, test } from 'node:test'

import { fromCents, monthRange, shiftMonth, splitAmount, toCents } from '../src/helpers/money'

describe('toCents', () => {
	for (const [value, expected] of [
		[0.1 + 0.2, 30],
		[19.99, 1999],
		[1.005, 101],
		[0, 0],
		[-0.1 - 0.2, -30],
		[-2.5, -250],
	] as const) {
		test(`${value} -> ${expected}`, () => {
			assert.equal(toCents(value), expected)
		})
	}

	test('rejects a non-finite amount', () => {
		assert.throws(() => toCents(Number.NaN), RangeError)
	})
})

describe('fromCents', () => {
	test('converts cents to a decimal amount', () => {
		assert.equal(fromCents(1999), 19.99)
	})

	test('rejects fractional cents', () => {
		assert.throws(() => fromCents(1.5), RangeError)
	})
})

describe('splitAmount', () => {
	for (const [total, weights, expected] of [
		[1000, [1, 1, 1], [334, 333, 333]],
		[100, [0, 1], [0, 100]],
		[100, [1, 2, 3], [17, 33, 50]],
		[1, [1, 1], [1, 0]],
		[0, [1, 2], [0, 0]],
		[-1000, [1, 1, 1], [-334, -333, -333]],
		[10, [0.5], [10]],
	] as const) {
		test(`${total} by [${weights}] -> [${expected}]`, () => {
			assert.deepEqual(splitAmount(total, weights), expected)
		})
	}

	test('always adds up to the total', () => {
		for (let total = 0; total <= 200; total++) {
			const parts = splitAmount(total, [3, 7, 11, 1, 5])
			assert.equal(
				parts.reduce((a, b) => a + b, 0),
				total,
			)
		}
	})

	for (const [name, total, weights] of [
		['a negative weight', 100, [1, -1]],
		['all-zero weights', 100, [0, 0]],
		['no weights', 100, []],
		['a non-integer total', 10.5, [1]],
	] as const) {
		test(`rejects ${name}`, () => {
			assert.throws(() => splitAmount(total, weights), RangeError)
		})
	}
})

describe('shiftMonth', () => {
	for (const [month, delta, expected] of [
		['2026-12', 1, '2027-01'],
		['2026-01', -1, '2025-12'],
		['2026-06', 0, '2026-06'],
		['2026-03', 24, '2028-03'],
		['2026-03', -15, '2024-12'],
	] as const) {
		test(`${month} ${delta >= 0 ? '+' : ''}${delta} -> ${expected}`, () => {
			assert.equal(shiftMonth(month, delta), expected)
		})
	}

	for (const month of ['2026-13', '2026-00', '2026-1', 'abril']) {
		test(`rejects "${month}"`, () => {
			assert.throws(() => shiftMonth(month, 1), RangeError)
		})
	}
})

describe('monthRange', () => {
	for (const [month, to] of [
		['2026-12', '2026-12-31'],
		['2026-02', '2026-02-28'],
		['2028-02', '2028-02-29'],
		['2026-04', '2026-04-30'],
	] as const) {
		test(`${month} ends on ${to}`, () => {
			assert.deepEqual(monthRange(month), { from: `${month}-01`, to })
		})
	}

	test('rejects an invalid month', () => {
		assert.throws(() => monthRange('2026-13'), RangeError)
	})
})
