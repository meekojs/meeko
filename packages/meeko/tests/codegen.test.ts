import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import test from 'node:test'

import { compile } from '../src/compiler'

const cases = [
	['examples/counter/Counter.meeko', './fixtures/codegen/Counter.meeko', '06b460f74516b2401b4d86ee2771f870af7c5473cb7049b1b9dd36aa8ce06871', '2531b5ce94258934ebc3a534e081986a2f50f8f419ed4ceb14c7bf224ea6d131', 'be1fed77d6189d6d5b4aefe5c49a7ba8da89e3650bd2deb0632b9eae3971b462', '52111fa2e37e0ce6e9b40ae11e94cba0767e80b786599156ae702740adb116fd'],
	['examples/nested/Parent.meeko', './fixtures/codegen/Parent.meeko', '2ad761a1988cf6552416206682858664f3806e8f1db2aeb3d3e498b57e054325', '88112b77ff8d54f48a670df270e6c77b9f381ecad0813797e32b457b8416361f', 'a07e5b8cbd28820b8e0bb2084815867bd67a066ca11229ed28b31b820631e741', 'ee98a8f49ff23913b436acbb759ff497c5eb2b8a27a9e54a8df8e0839038a20f'],
	['tests/fixtures/CleanupErrors.meeko', './fixtures/codegen/CleanupErrors.meeko', '731dae864926985db8599061604b1c21c42160d4f6558c08268e6c31e5e368ad', '6a11e6e702d9536971e981f0570310331a34c4ce1f53a7980d05c2fa9ba60412', '21bbc3a8a14a18ca41ec1663bce230c629c90d04a8055e5e350f22ad90ca593b', '93766b301edb038b68290f1897f7ad0aab713cad23f88c50432cb7d795f390e4'],
] as const

const hash = (value: string): string => createHash('sha256').update(value).digest('hex')

test('codegen preserves generated code and source mappings across the extraction', () => {
	for (const [filename, fixture, coldCode, hotCode, coldMappings, hotMappings] of cases) {
		// Frozen inputs keep this extraction golden independent of style changes to public examples.
		// The original filename remains part of generated diagnostics; canonical LF makes checkout EOL irrelevant.
		const source = readFileSync(new URL(fixture, import.meta.url), 'utf8').replaceAll('\r\n', '\n')
		for (const [hot, expectedCode, expectedMappings] of [
			[false, coldCode, coldMappings],
			[true, hotCode, hotMappings],
		] as const) {
			const result = compile(source, filename, { hot })
			assert.equal(hash(result.code), expectedCode, `${filename} hot=${hot} code`)
			assert.equal(hash(JSON.stringify(result.mappings)), expectedMappings, `${filename} hot=${hot} mappings`)
		}
	}
})
