import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import test from 'node:test'

import { compile } from '../src/compiler'

const cases = [
	['examples/counter/Counter.meeko', './fixtures/codegen/Counter.meeko', '889776723c8125410e8d17225cb5aa0de7735f3a7408a603140a2b381d053b0c', 'f8e378ec33f8bd3f6be035e26114af181c50c13f0bf19539ba51545c5d509830', '3d737ef1f9c8bf036412db37f138c2d1c6ad72e5fea5bee9ba94f23986ef9b94', '3c237580967015fbecc97208c204bf7907d6db1e0ea139f983162cb72b04ea10'],
	['examples/nested/Parent.meeko', './fixtures/codegen/Parent.meeko', 'ce057bde216807297e59fc1910adcdb0245b58f624334445c91e7dd9d48b57de', '4c485905e40c7093a8116298a6b83b1fecfdf30602c17b3103505f67348e3d86', 'b614b2d5ed5b9bb590898c6cd1bb13c427a2a74719dbe9f2f42218ebf4d88f15', '0a22ece50b7f68c263024633e4be8be448ce7824275134100006808c1c512733'],
	['tests/fixtures/CleanupErrors.meeko', './fixtures/codegen/CleanupErrors.meeko', '731dae864926985db8599061604b1c21c42160d4f6558c08268e6c31e5e368ad', '613cd4362c2446c26ff9c94d8f7cfbeea490ad7df85f605e949406cdeaa541dd', '21bbc3a8a14a18ca41ec1663bce230c629c90d04a8055e5e350f22ad90ca593b', '7ed7269861862823ee4839c10030e46bc676ffcd7a9df66b7abbc10fb4d69901'],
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
