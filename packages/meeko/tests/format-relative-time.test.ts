import assert from 'node:assert/strict'
import { describe, test } from 'node:test'

import { formatRelativeTime } from '../src/shared/relative-time.ts'

const now = new Date('2026-12-17T12:00:00Z')

describe('formatRelativeTime', () => {
	for (const [locale, value, expected] of [
		['es', '2026-12-17T11:55:00Z', 'hace 5 minutos'],
		['es', '2026-12-17T10:00:00Z', 'hace 2 horas'],
		['es', '2026-12-16T12:00:00Z', 'ayer'],
		['es', '2026-12-12T12:00:00Z', 'hace 5 días'],
		['es', '2026-11-01T12:00:00Z', '1 nov 2026'],
		['es', '2026-12-17T12:05:00Z', 'dentro de 5 minutos'],
		['es', '2026-12-18T12:00:00Z', 'mañana'],
		['es', '2026-12-17T12:00:30Z', 'ahora'],
		['en', '2026-12-17T11:55:00Z', '5 minutes ago'],
		['en', '2026-12-17T14:00:00Z', 'in 2 hours'],
		['en', '2026-12-16T12:00:00Z', 'yesterday'],
		['en', '2026-11-01T12:00:00Z', 'Nov 1, 2026'],
	] as const) {
		test(`writes ${expected} for ${value} in ${locale}`, () => {
			assert.equal(formatRelativeTime(value, { locale, now }), expected)
		})
	}

	// Boundaries between units: 59 s is still "now", 60 s is one minute, and so on.
	for (const [offset, expected] of [
		[-59_000, 'now'],
		[-60_000, '1 minute ago'],
		[-59 * 60_000, '59 minutes ago'],
		[-60 * 60_000, '1 hour ago'],
		[-23 * 3_600_000, '23 hours ago'],
		[-24 * 3_600_000, 'yesterday'],
		[-6 * 86_400_000, '6 days ago'],
		[-7 * 86_400_000, 'Dec 10, 2026'],
		[7 * 86_400_000, 'Dec 24, 2026'],
		[6 * 86_400_000, 'in 6 days'],
	] as const) {
		test(`switches unit at ${offset} ms`, () => {
			assert.equal(formatRelativeTime(now.getTime() + offset, { locale: 'en', now }), expected)
		})
	}

	test('accepts now as a timestamp and the value as a Date', () => {
		assert.equal(formatRelativeTime(new Date('2026-12-17T11:00:00Z'), { locale: 'en', now: now.getTime() }), '1 hour ago')
	})

	test('numeric always writes "1 day ago" instead of "yesterday"', () => {
		assert.equal(formatRelativeTime('2026-12-16T12:00:00Z', { locale: 'en', now, numeric: 'always' }), '1 day ago')
	})

	test('absoluteAfter moves the switch to the absolute date', () => {
		assert.equal(formatRelativeTime('2026-12-17T11:00:00Z', { locale: 'en', now, absoluteAfter: 30 * 60_000 }), 'Dec 17, 2026')
	})

	test('absoluteFormat and its timeZone shape the absolute date', () => {
		const text = formatRelativeTime('2026-11-01T02:00:00Z', { locale: 'en', now, absoluteFormat: { dateStyle: 'short', timeStyle: 'short', timeZone: 'America/La_Paz' } })
		assert.equal(text, '10/31/26, 10:00 PM')
	})

	test('writes the absolute date in UTC, not in the zone of the process', () => {
		const previous = process.env.TZ
		try {
			process.env.TZ = 'Pacific/Kiritimati'
			assert.equal(formatRelativeTime('2026-11-01T23:00:00Z', { locale: 'en', now }), 'Nov 1, 2026')
		} finally {
			if (previous === undefined) delete process.env.TZ
			else process.env.TZ = previous
		}
	})

	test('gives the same text for the same now, however many times it is called', () => {
		const options = { locale: 'es', now }
		assert.equal(formatRelativeTime('2026-12-17T11:55:00Z', options), formatRelativeTime('2026-12-17T11:55:00Z', options))
	})

	for (const value of ['not a date', Number.NaN, new Date(Number.NaN)]) {
		test(`returns an empty text for ${String(value)}`, () => {
			assert.equal(formatRelativeTime(value, { now }), '')
		})
	}
})
