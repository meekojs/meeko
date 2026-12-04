import assert from 'node:assert/strict'
import test from 'node:test'

import type { TotpAlgorithm } from '../src/auth.ts'

import { generateTotp, generateTotpSecret, totpUri, verifyTotp } from '../src/auth.ts'
import { decodeBase32, encodeBase32 } from '../src/auth/primitives/base32.ts'

const ascii = (text: string) => new TextEncoder().encode(text)

// RFC 6238 Appendix B: the seeds of each hash and the 8-digit codes at each time (seconds).
const seeds: Readonly<Record<TotpAlgorithm, Uint8Array>> = {
	SHA1: ascii('12345678901234567890'),
	SHA256: ascii('12345678901234567890123456789012'),
	SHA512: ascii('1234567890123456789012345678901234567890123456789012345678901234'),
}
const rfc6238: ReadonlyArray<readonly [number, Readonly<Record<TotpAlgorithm, string>>]> = [
	[59, { SHA1: '94287082', SHA256: '46119246', SHA512: '90693936' }],
	[1111111109, { SHA1: '07081804', SHA256: '68084774', SHA512: '25091201' }],
	[1111111111, { SHA1: '14050471', SHA256: '67062674', SHA512: '99943326' }],
	[1234567890, { SHA1: '89005924', SHA256: '91819424', SHA512: '93441116' }],
	[2000000000, { SHA1: '69279037', SHA256: '90698825', SHA512: '38618901' }],
	[20000000000, { SHA1: '65353130', SHA256: '77737706', SHA512: '47863826' }],
]

test('generateTotp and verifyTotp reproduce the RFC 6238 Appendix B vectors for SHA1, SHA256 and SHA512', async () => {
	for (const [seconds, codes] of rfc6238) {
		for (const algorithm of ['SHA1', 'SHA256', 'SHA512'] as const) {
			const options = { algorithm, digits: 8, now: seconds * 1000 } as const
			assert.equal(await generateTotp(seeds[algorithm], options), codes[algorithm], `${algorithm} at ${seconds}`)
			const match = await verifyTotp(codes[algorithm], seeds[algorithm], { ...options, window: 0 })
			assert.deepEqual(match, { step: Math.floor(seconds / 30), drift: 0 })
		}
	}
	// The same seed as base32 text gives the same codes.
	assert.equal(await generateTotp(encodeBase32(seeds.SHA1), { digits: 8, now: 59_000 }), '94287082')
})

test('the HOTP values of RFC 4226 Appendix D are the TOTP codes of steps 0 to 9', async () => {
	const expected = ['755224', '287082', '359152', '969429', '338314', '254676', '287922', '162583', '399871', '520489']
	for (const [counter, code] of expected.entries()) {
		assert.equal(await generateTotp(seeds.SHA1, { now: counter * 30_000 }), code, `count ${counter}`)
		assert.equal(await generateTotp(seeds.SHA1, { now: counter * 30_000 + 29_999 }), code)
	}
})

test('base32 follows the RFC 4648 test vectors and rejects what is not canonical', () => {
	const vectors: Array<[string, string]> = [
		['', ''],
		['f', 'MY'],
		['fo', 'MZXQ'],
		['foo', 'MZXW6'],
		['foob', 'MZXW6YQ'],
		['fooba', 'MZXW6YTB'],
		['foobar', 'MZXW6YTBOI'],
	]
	for (const [text, encoded] of vectors) {
		assert.equal(encodeBase32(ascii(text)), encoded)
		assert.deepEqual(decodeBase32(encoded), ascii(text))
		assert.deepEqual(decodeBase32(`${encoded.toLowerCase()}======`.slice(0, encoded.length + 6)), ascii(text))
	}
	assert.deepEqual(decodeBase32('mzxw 6ytb-oi'), ascii('foobar'))
	for (const invalid of ['MZXW6YTBO1', 'M', 'MZXW6YTBO', 'MZ', '0000', 'MZ=XQ']) assert.equal(decodeBase32(invalid), undefined, invalid)
	const random = crypto.getRandomValues(new Uint8Array(37))
	assert.deepEqual(decodeBase32(encodeBase32(random)), random)
})

test('generateTotpSecret gives 20 random bytes as 32 base32 characters', () => {
	const secrets = new Set(Array.from({ length: 50 }, () => generateTotpSecret()))
	assert.equal(secrets.size, 50)
	for (const secret of secrets) {
		assert.match(secret, /^[A-Z2-7]{32}$/)
		assert.equal(decodeBase32(secret)?.length, 20)
	}
})

test('totpUri encodes issuer and account and writes only the parameters that are not the defaults', () => {
	const secret = 'GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ'
	assert.equal(totpUri({ secret, issuer: 'Example', account: 'ada@example.com' }), `otpauth://totp/Example:ada%40example.com?secret=${secret}&issuer=Example`)
	assert.equal(totpUri({ secret: secret.toLowerCase().match(/.{4}/g)!.join(' '), issuer: 'Acme Co & Sons', account: 'Ada Lovelace' }), `otpauth://totp/Acme%20Co%20%26%20Sons:Ada%20Lovelace?secret=${secret}&issuer=Acme%20Co%20%26%20Sons`)
	assert.equal(totpUri({ secret, issuer: 'Ñandú', account: 'josé', algorithm: 'SHA256', digits: 8, period: 60 }), `otpauth://totp/%C3%91and%C3%BA:jos%C3%A9?secret=${secret}&issuer=%C3%91and%C3%BA&algorithm=SHA256&digits=8&period=60`)
	const uri = new URL(totpUri({ secret, issuer: 'A/B?C#D', account: 'x+y@example.com' }))
	assert.equal(uri.protocol, 'otpauth:')
	assert.equal(uri.searchParams.get('issuer'), 'A/B?C#D')
	assert.equal(uri.searchParams.get('secret'), secret)
	for (const bad of [
		{ issuer: 'Bad:Issuer', account: 'a' },
		{ issuer: 'Ok', account: 'a:b' },
		{ issuer: '', account: 'a' },
		{ issuer: '  ', account: 'a' },
		{ issuer: 'Ok', account: 'line\nbreak' },
		{ issuer: 'x'.repeat(101), account: 'a' },
		{ issuer: 'Ok', account: 'x'.repeat(201) },
	]) {
		assert.throws(() => totpUri({ secret, ...bad }), TypeError, JSON.stringify(bad))
	}
	assert.throws(() => totpUri({ secret: 'not base32!', issuer: 'Ok', account: 'a' }), TypeError)
	assert.throws(() => totpUri({ secret: 'GEZDGNBV', issuer: 'Ok', account: 'a' }), RangeError)
})

test('verifyTotp accepts the window around now and reports the drift', async () => {
	const secret = generateTotpSecret()
	const now = Date.UTC(2026, 11, 1, 12, 0, 15)
	const step = Math.floor(now / 30_000)
	for (const drift of [-1, 0, 1]) {
		const code = await generateTotp(secret, { now: now + drift * 30_000 })
		assert.deepEqual(await verifyTotp(code, secret, { now }), { step: step + drift, drift })
	}
	for (const drift of [-2, 2]) {
		const code = await generateTotp(secret, { now: now + drift * 30_000 })
		assert.equal(await verifyTotp(code, secret, { now }), undefined)
		assert.deepEqual(await verifyTotp(code, secret, { now, window: 2 }), { step: step + drift, drift })
	}
	const previous = await generateTotp(secret, { now: now - 30_000 })
	assert.equal(await verifyTotp(previous, secret, { now, window: 0 }), undefined)
	// Near the epoch, negative steps are skipped instead of wrapping around.
	assert.ok(await verifyTotp(await generateTotp(secret, { now: 0 }), secret, { now: 0, window: 3 }))
})

test('lastUsedStep stops a replay of the same code, or of an older one', async () => {
	const secret = generateTotpSecret()
	const now = Date.UTC(2026, 11, 1, 12, 0, 0)
	const code = await generateTotp(secret, { now })
	const first = await verifyTotp(code, secret, { now })
	assert.ok(first)
	assert.equal(await verifyTotp(code, secret, { now, lastUsedStep: first.step }), undefined)
	assert.equal(await verifyTotp(code, secret, { now: now + 30_000, lastUsedStep: first.step }), undefined)
	const older = await generateTotp(secret, { now: now - 30_000 })
	assert.equal(await verifyTotp(older, secret, { now, lastUsedStep: first.step }), undefined)
	const next = await generateTotp(secret, { now: now + 30_000 })
	assert.deepEqual(await verifyTotp(next, secret, { now, lastUsedStep: first.step }), { step: first.step + 1, drift: 1 })
	await assert.rejects(verifyTotp(code, secret, { lastUsedStep: -1 }), RangeError)
	await assert.rejects(verifyTotp(code, secret, { lastUsedStep: 1.5 }), RangeError)
})

test('verifyTotp normalizes spaces and refuses codes of another shape', async () => {
	const secret = generateTotpSecret()
	const now = Date.UTC(2026, 11, 1)
	const code = await generateTotp(secret, { now })
	assert.ok(await verifyTotp(`${code.slice(0, 3)} ${code.slice(3)}`, secret, { now }))
	assert.ok(await verifyTotp(` ${code}\n`, secret, { now }))
	for (const bad of ['', code.slice(1), `${code}0`, `${code.slice(0, 5)}a`, '１２３４５６', `${code.slice(0, 5)}-`, ' '.repeat(40) + code, 123456 as unknown as string]) {
		assert.equal(await verifyTotp(bad, secret, { now }), undefined, String(bad))
	}
	const eight = await generateTotp(secret, { now, digits: 8 })
	assert.equal(eight.length, 8)
	assert.ok(await verifyTotp(eight, secret, { now, digits: 8 }))
	assert.equal(await verifyTotp(eight.slice(2), secret, { now, digits: 8 }), undefined)
	const seven = await generateTotp(secret, { now, digits: 7, period: 60, algorithm: 'SHA512' })
	assert.ok(await verifyTotp(seven, secret, { now: now + 59_000, digits: 7, period: 60, algorithm: 'SHA512', window: 0 }))
})

test('a bad secret or bad options throw: a configuration fault, never a wrong code', async () => {
	await assert.rejects(verifyTotp('123456', 'not base32!'), TypeError)
	await assert.rejects(verifyTotp('123456', 'GEZDGNBVGY3TQOJQ'), RangeError)
	await assert.rejects(verifyTotp('123456', new Uint8Array(129)), RangeError)
	await assert.rejects(verifyTotp('123456', 42 as unknown as string), TypeError)
	await assert.rejects(verifyTotp('x', 'not base32!'), (error: Error) => !error.message.includes('not base32'))
	const secret = generateTotpSecret()
	await assert.rejects(verifyTotp('123456', secret, { window: 11 }), RangeError)
	await assert.rejects(verifyTotp('123456', secret, { window: -1 }), RangeError)
	await assert.rejects(verifyTotp('123456', secret, { digits: 5 as 6 }), RangeError)
	await assert.rejects(verifyTotp('123456', secret, { period: 10 }), RangeError)
	await assert.rejects(verifyTotp('123456', secret, { algorithm: 'MD5' as TotpAlgorithm }), TypeError)
	await assert.rejects(generateTotp(secret, { now: -1 }), RangeError)
	await assert.rejects(generateTotp(secret, { now: Number.NaN }), RangeError)
})

test('verifyTotp computes every step of the window even after a match', async () => {
	const secret = generateTotpSecret()
	const now = Date.UTC(2026, 11, 1)
	const code = await generateTotp(secret, { now: now - 30_000 })
	const original = crypto.subtle.sign.bind(crypto.subtle)
	let signs = 0
	crypto.subtle.sign = ((...args: Parameters<SubtleCrypto['sign']>) => {
		signs++
		return original(...args)
	}) as SubtleCrypto['sign']
	try {
		assert.ok(await verifyTotp(code, secret, { now, window: 2 }))
		assert.equal(signs, 5)
	} finally {
		crypto.subtle.sign = original
	}
})
