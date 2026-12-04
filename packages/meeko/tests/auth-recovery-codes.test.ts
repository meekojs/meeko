import assert from 'node:assert/strict'
import test from 'node:test'

import { generateRecoveryCodes, verifyRecoveryCode } from '../src/auth.ts'
import { encodeBase64Url } from '../src/server/runtime/base64url.ts'

const crockford = /^[0-9a-hjkmnp-tv-z]+$/

test('generateRecoveryCodes gives 10 distinct grouped codes of 80 bits and their SHA-256 digests', async () => {
	const { codes, digests } = await generateRecoveryCodes()
	assert.equal(codes.length, 10)
	assert.equal(digests.length, 10)
	assert.equal(new Set(codes).size, 10)
	for (const [index, code] of codes.entries()) {
		assert.match(code, /^[0-9a-hjkmnp-tv-z]{4}(?:-[0-9a-hjkmnp-tv-z]{4}){3}$/)
		const expected = encodeBase64Url(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`meeko:recovery-code:v1:${code.replaceAll('-', '')}`))))
		assert.equal(digests[index], expected)
		assert.ok(!digests[index]!.includes(code.replaceAll('-', '')))
	}
})

test('the options choose how many codes and how many groups, within bounds', async () => {
	const short = await generateRecoveryCodes({ count: 1, groups: 3 })
	assert.match(short.codes[0]!, /^[^-]{4}-[^-]{4}-[^-]{4}$/)
	const long = await generateRecoveryCodes({ count: 50, groups: 8 })
	assert.equal(long.codes.length, 50)
	assert.equal(long.codes[0]!.replaceAll('-', '').length, 32)
	for (const options of [{ count: 0 }, { count: 51 }, { count: 2.5 }, { groups: 2 }, { groups: 9 }]) await assert.rejects(generateRecoveryCodes(options), RangeError, JSON.stringify(options))
})

test('the symbols are uniform over the 32 of Crockford base32', async () => {
	const counts = new Map<string, number>()
	for (let round = 0; round < 40; round++) {
		const { codes } = await generateRecoveryCodes({ count: 50, groups: 8 })
		for (const code of codes) for (const symbol of code.replaceAll('-', '')) counts.set(symbol, (counts.get(symbol) ?? 0) + 1)
	}
	assert.equal(counts.size, 32)
	assert.ok([...counts.keys()].every((symbol) => crockford.test(symbol)))
	// 64 000 symbols, 2000 expected each: a broken generator (bias, a stuck bit) lands far outside.
	for (const [symbol, count] of counts) assert.ok(count > 1700 && count < 2300, `${symbol}: ${count}`)
})

test('verifyRecoveryCode normalizes what the user typed and returns the index to delete', async () => {
	const { codes, digests } = await generateRecoveryCodes()
	for (const [index, code] of codes.entries()) assert.equal(await verifyRecoveryCode(code, digests), index)
	const code = codes[3]!
	const typed = [code.toUpperCase(), code.replaceAll('-', ''), code.replaceAll('-', ' '), ` ${code.toUpperCase().replaceAll('-', '  ')} `, code.replaceAll('0', 'O').replaceAll('1', 'l'), code.replaceAll('1', 'I').replaceAll('0', 'o')]
	for (const variant of typed) assert.equal(await verifyRecoveryCode(variant, digests), 3, variant)
})

test('verifyRecoveryCode returns undefined for a wrong, malformed or used code', async () => {
	const { codes, digests } = await generateRecoveryCodes()
	const other = await generateRecoveryCodes()
	assert.equal(await verifyRecoveryCode(other.codes[0]!, digests), undefined)
	for (const bad of ['', 'abcd', 'u'.repeat(16), `${codes[0]!}x`.repeat(5), codes[0]!.slice(0, -1), `${codes[0]!}!`, 42 as unknown as string]) assert.equal(await verifyRecoveryCode(bad, digests), undefined, String(bad))
	const remaining = digests.filter((_, index) => index !== 0)
	assert.equal(await verifyRecoveryCode(codes[0]!, remaining), undefined)
	assert.equal(await verifyRecoveryCode(codes[1]!, remaining), 0)
	assert.equal(await verifyRecoveryCode(codes[1]!, []), undefined)
	// A malformed stored digest never matches and does not stop the search.
	assert.equal(await verifyRecoveryCode(codes[2]!, ['short', 7 as unknown as string, ...digests]), 4)
})

test('verifyRecoveryCode compares against every digest and refuses unbounded lists', async () => {
	const { codes, digests } = await generateRecoveryCodes({ count: 3 })
	let reads = 0
	const watched = new Proxy([...digests], {
		get(target, key, receiver) {
			if (typeof key === 'string' && /^\d+$/.test(key)) reads++
			return Reflect.get(target, key, receiver) as unknown
		},
	})
	assert.equal(await verifyRecoveryCode(codes[0]!, watched), 0)
	assert.equal(reads, 3)
	await assert.rejects(
		verifyRecoveryCode(
			codes[0]!,
			Array.from({ length: 101 }, () => digests[0]!),
		),
		RangeError,
	)
	await assert.rejects(verifyRecoveryCode(codes[0]!, 'nope' as unknown as string[]), RangeError)
})
