import assert from 'node:assert/strict'
import test from 'node:test'

import { decodeBase64Url } from '../src/auth/webauthn/bytes.ts'
import { CborError, decodeCbor, decodeCborPrefix } from '../src/auth/webauthn/cbor.ts'
import { derToRawEcdsa } from '../src/auth/webauthn/cose.ts'
import { encodeCbor } from './auth-webauthn-authenticator.ts'

const bytes = (...values: number[]) => Uint8Array.from(values)

test('the CBOR decoder reads the CTAP2 canonical subset', () => {
	assert.equal(decodeCbor(bytes(0x00)), 0)
	assert.equal(decodeCbor(bytes(0x17)), 23)
	assert.equal(decodeCbor(bytes(0x18, 0x18)), 24)
	assert.equal(decodeCbor(bytes(0x19, 0x01, 0x00)), 256)
	assert.equal(decodeCbor(bytes(0x1a, 0x00, 0x01, 0x00, 0x00)), 65536)
	assert.equal(decodeCbor(bytes(0x1b, 0x00, 0x1f, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff)), Number.MAX_SAFE_INTEGER)
	assert.equal(decodeCbor(bytes(0x20)), -1)
	assert.equal(decodeCbor(bytes(0x38, 0xff)), -256)
	assert.equal(decodeCbor(bytes(0x39, 0x01, 0x00)), -257)
	assert.deepEqual(decodeCbor(bytes(0x43, 1, 2, 3)), bytes(1, 2, 3))
	assert.equal(decodeCbor(encodeCbor('ñandú')), 'ñandú')
	assert.deepEqual(decodeCbor(bytes(0x83, 0x01, 0xf4, 0xf6)), [1, false, null])
	assert.equal(decodeCbor(bytes(0xf5)), true)
	assert.equal(decodeCbor(bytes(0xf7)), undefined)
	const entries: Array<[number | string, number]> = [
		[1, 2],
		[-1, 1],
		['fmt', 3],
	]
	assert.deepEqual(decodeCbor(encodeCbor(new Map(entries))), new Map(entries))
	assert.deepEqual(decodeCborPrefix(bytes(0x01, 0x02), 0), { value: 1, end: 1 })
})

test('the CBOR decoder refuses non-canonical, unsupported and unbounded input', () => {
	const refused: Array<[string, Uint8Array]> = [
		['empty', bytes()],
		['truncated head', bytes(0x19, 0x01)],
		['truncated bytes', bytes(0x43, 1, 2)],
		['non-shortest 8-bit', bytes(0x18, 0x17)],
		['non-shortest 16-bit', bytes(0x19, 0x00, 0xff)],
		['non-shortest 32-bit', bytes(0x1a, 0x00, 0x00, 0xff, 0xff)],
		['non-shortest 64-bit', bytes(0x1b, 0, 0, 0, 0, 0xff, 0xff, 0xff, 0xff)],
		['beyond 2^53', bytes(0x1b, 0x00, 0x20, 0, 0, 0, 0, 0, 0)],
		['reserved info', bytes(0x1c)],
		['indefinite bytes', bytes(0x5f, 0x41, 0x00, 0xff)],
		['indefinite array', bytes(0x9f, 0x01, 0xff)],
		['tag', bytes(0xc2, 0x41, 0x01)],
		['half float', bytes(0xf9, 0x3c, 0x00)],
		['double float', bytes(0xfb, 0, 0, 0, 0, 0, 0, 0, 0)],
		['simple value', bytes(0xf0)],
		['invalid UTF-8', bytes(0x62, 0xc3, 0x28)],
		['byte-string key', bytes(0xa1, 0x41, 0x00, 0x01)],
		['array key', bytes(0xa1, 0x80, 0x01)],
		['duplicate key', bytes(0xa2, 0x01, 0x01, 0x01, 0x02)],
		['trailing bytes', bytes(0x01, 0x00)],
		['length beyond the data', bytes(0x9a, 0x7f, 0xff, 0xff, 0xff)],
		['too many items', Uint8Array.from([0x99, 0x01, 0x01, ...new Array<number>(257).fill(0)])],
		['too deep', Uint8Array.from([...new Array<number>(9).fill(0x81), 0x00])],
	]
	for (const [label, input] of refused) assert.throws(() => decodeCbor(input), CborError, label)
	assert.deepEqual(decodeCbor(Uint8Array.from([...new Array<number>(8).fill(0x81), 0x00]), { maxDepth: 9, maxItems: 1 }), [[[[[[[[0]]]]]]]])
})

test('base64url decoding is strict and bounded', () => {
	assert.deepEqual(decodeBase64Url('AQID', 3), bytes(1, 2, 3))
	assert.deepEqual(decodeBase64Url('AQ', 3), bytes(1))
	assert.deepEqual(decodeBase64Url('', 3), bytes())
	for (const value of ['AQ==', 'AR', 'A', 'AQ+/', 'AQ I', 'AQ\n', 'ÀQID']) assert.equal(decodeBase64Url(value, 10), undefined, value)
	assert.equal(decodeBase64Url('AQIDBA', 3), undefined)
	assert.equal(decodeBase64Url(42, 3), undefined)
})

test('DER ECDSA signatures convert to raw r ‖ s only in their strict form', () => {
	const r = Array.from({ length: 32 }, (_, index) => index + 1)
	const high = [0x80, ...r.slice(1)]
	const der = (...integers: number[][]) => {
		const body = integers.flatMap((integer) => [0x02, integer.length, ...integer])
		return Uint8Array.from([0x30, body.length, ...body])
	}
	assert.deepEqual(derToRawEcdsa(der(r, r)), Uint8Array.from([...r, ...r]))
	assert.deepEqual(derToRawEcdsa(der([0, ...high], [5])), Uint8Array.from([...high, ...new Array<number>(31).fill(0), 5]))
	const invalid = [der(high, r), der([0, ...r], r), der([0], r), der([], r), der(r), der(r, r, r), Uint8Array.from([...der(r, r), 0]), Uint8Array.from([0x31, ...der(r, r).slice(1)])]
	for (const signature of invalid) assert.equal(derToRawEcdsa(signature), undefined)
})
