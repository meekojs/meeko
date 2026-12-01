import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import test from 'node:test'

import { compile } from '../src/compiler'

const cases = [
	['examples/counter/Counter.meeko', './fixtures/codegen/Counter.meeko', '889776723c8125410e8d17225cb5aa0de7735f3a7408a603140a2b381d053b0c', 'db82a60c707e4c8328e3f19a4e672d10228725359f853faf770a4d9686adb9bb', '3d737ef1f9c8bf036412db37f138c2d1c6ad72e5fea5bee9ba94f23986ef9b94', '4ab6a53fed2a87364f24be7fb502628b54af8fc6f06c0c1bb486a724c8942b42'],
	['examples/nested/Parent.meeko', './fixtures/codegen/Parent.meeko', '5952e5dc45c4ce78356e00962a2f582d5ccc5d3086dce7c34913e77e423b0548', '1bf99feadae1fade163ac8dc82d212daf1699697a0702c04747616e49fea3c70', '0a1e0b56f15d4c6a8882129eb4c53f0be7d12e3be13f3d9d135ea92c591306e2', 'd2a272f60e091a572f84f60798b55d2622a06faea812797bd8891e36049ababf'],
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
