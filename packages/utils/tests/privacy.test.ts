import assert from 'node:assert/strict'
import { describe, test } from 'node:test'

import { magnitudeBucket, redactPersonalData } from '../src/helpers/privacy'

describe('redactPersonalData', () => {
	for (const [name, input, expected] of [
		['an email', 'Escríbeme a ana@example.com', 'Escríbeme a [removed]'],
		['an obfuscated email', 'mi correo: ana [at] example [dot] com gracias', 'mi correo: [removed] gracias'],
		['a URL with credentials', 'ver https://user:pass@host.dev/x ya', 'ver [removed] ya'],
		['a URL with a query', 'ver https://host.dev/p?id=7&x=1 ya', 'ver [removed] ya'],
		['a long digit sequence', 'DNI 123456789 listo', 'DNI [removed] listo'],
		['a phone number with separators', 'Llama al +591 7123 4567 hoy', 'Llama al [removed] hoy'],
		['a Bearer token', 'header Bearer abc123def456ghi789 fin', 'header [removed] fin'],
		['a JWT', 'jwt eyJhbGciOiJI.eyJzdWIiOiIx.abc_def-1 fin', 'jwt [removed] fin'],
		['a provider key', 'clave sk-live-AbCdEf123456789012 fin', 'clave [removed] fin'],
		['a random-looking word', 'valor x9Kd82LmQp3Zr7TvB4nWa1 fin', 'valor [removed] fin'],
	] as const) {
		test(`redacts ${name}`, () => {
			assert.equal(redactPersonalData(input), expected)
		})
	}

	for (const text of [
		'Define a model',
		'versión 1.8.0 del 2026-10-31',
		'meeko@1.8.0',
		'createMetricsWriterForEveryRoute',
		'llamé 3 veces en 12345 ms',
	]) {
		test(`keeps "${text}"`, () => {
			assert.equal(redactPersonalData(text), text)
		})
	}
})

describe('magnitudeBucket', () => {
	for (const [value, expected] of [
		[0, '0'],
		[0.5, '<1'],
		[1, '1-10'],
		[7, '1-10'],
		[10, '10-100'],
		[999, '100-1k'],
		[1000, '1k-10k'],
		[25_000, '10k-100k'],
		[1_500_000, '1M-10M'],
		[3e9, '1B-10B'],
		[2e12, '1T-10T'],
		[5e14, '100T-1000T'],
		[1e15, '1000T+'],
		[-250, '-100-1k'],
	] as const) {
		test(`${value} -> ${expected}`, () => {
			assert.equal(magnitudeBucket(value), expected)
		})
	}

	test('rejects a non-finite value', () => {
		assert.throws(() => magnitudeBucket(Number.POSITIVE_INFINITY), RangeError)
	})
})
