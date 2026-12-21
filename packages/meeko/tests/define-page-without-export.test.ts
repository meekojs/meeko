import assert from 'node:assert/strict'
import test from 'node:test'

import { compile } from '../src/compiler.ts'

const file = '/project/app/pages/probe.meeko'

const pageSource = (server: string): string => `<template><p>probe</p></template>\n<script server lang="ts">\n${server}\n</script>\n`

/** Compiles a page with the given `<script server>` and returns its MEEK158 warnings. */
function strayWarnings(server: string) {
	return (compile(pageSource(server), file).warnings ?? []).filter((warning) => warning.code === 'MEEK158')
}

test('MEEK158: a bare definePage call warns that it must be exported as route', () => {
	const cases: Array<[name: string, server: string, call: string, written: string]> = [
		['beside a data export', "definePage({ layout: 'products' })\nexport const x = 1", "definePage({ layout: 'products' })", 'definePage'],
		['alone', "definePage({ layout: 'products' })", "definePage({ layout: 'products' })", 'definePage'],
		['awaited and parenthesized', "await (definePage({ layout: 'products' }))\nexport const x = 1", "await (definePage({ layout: 'products' }))", 'definePage'],
		['imported under another name', "import { definePage as define } from '@meekojs/meeko/framework'\ndefine({ layout: 'products' })\nexport const x = 1", "define({ layout: 'products' })", 'define'],
		['beside route options that load data', "definePage({ layout: 'products' })\nexport const route = definePage({ load: () => ({ ok: true }) })", "definePage({ layout: 'products' })", 'definePage'],
	]
	for (const [name, server, call, written] of cases) {
		const found = strayWarnings(server)
		assert.equal(found.length, 1, name)
		const [warning] = found
		assert.equal(warning!.severity, 'warning', name)
		assert.ok(pageSource(server).slice(warning!.location.offset).startsWith(call), `${name}: points at the call`)
		assert.ok(warning!.message.endsWith(`Escribe export const route = ${written}(...)`), name)
	}
})

test('MEEK158: a definePage that takes effect or is not the one of Meeko does not warn', () => {
	for (const server of [
		"export const route = definePage({ layout: 'products' })",
		"export const route = definePage({ layout: 'products' })\nexport const x = 1",
		"const choose = () => definePage({ layout: 'products' })\nexport const x = 1",
		"function definePage(options: object) { return options }\ndefinePage({ layout: 'products' })\nexport const x = 1",
		"import { definePage } from './mine'\ndefinePage({ layout: 'products' })\nexport const x = 1",
	]) {
		assert.deepEqual(strayWarnings(server), [], server)
	}
})
