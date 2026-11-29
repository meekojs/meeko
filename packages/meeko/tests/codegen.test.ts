import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import test from 'node:test'

import { compile } from '../src/compiler'

const cases = [
	['examples/counter/Counter.meeko', './fixtures/codegen/Counter.meeko', '06b460f74516b2401b4d86ee2771f870af7c5473cb7049b1b9dd36aa8ce06871', '2531b5ce94258934ebc3a534e081986a2f50f8f419ed4ceb14c7bf224ea6d131', 'be1fed77d6189d6d5b4aefe5c49a7ba8da89e3650bd2deb0632b9eae3971b462', '52111fa2e37e0ce6e9b40ae11e94cba0767e80b786599156ae702740adb116fd'],
	['examples/nested/Parent.meeko', './fixtures/codegen/Parent.meeko', '90c0cf9cb4f52100c9044d983c53e7465be17818e430704eaffd4e21e2e815ce', '6469ced686579804ad4c5fd67007b06180d2ee378288e0f8e517bfe305a5999f', '6716e5e4581b6c9f7d16e009e5831d5d80b5d21b4e7fc05a09bed470dae54023', 'ea91a99edeba2335bfe87b2699f66cf23a21e3c77e37ae69308a4b132c66e132'],
	['tests/fixtures/CleanupErrors.meeko', './fixtures/codegen/CleanupErrors.meeko', 'bc87d8ca028f14187f6dd1b0b25b227962290935bbf0125e7407b9b4b2e8f180', '61e94726afc49b4a03b92e12c32244f2b15930ea1ad28d57bb03ea67c542cdb3', '8b34eb93c163e7988d872b77701b24dd2e1baa44e2115c69b0f127a8eee29bc2', '336ed65071c2687fbbb64fe4c6c30840897a3743fef9f2e6225fa440580de0f8'],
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
