import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'

import { builtinOutputs } from '../scripts/builtin-components.ts'
import { compile } from '../src/compiler.ts'
import { MeekoCompileError } from '../src/compiler/parser/sfc.ts'

test('the compiled components that the package ships are up to date with their .meeko sources', async () => {
	for (const [output, code] of await builtinOutputs()) assert.equal(await readFile(output, 'utf8'), code, `${output} is stale: run pnpm run builtins`)
})

const retired = [
	['MeekoPopover', 'UIPopover'],
	['MeekoSelect', 'UICombobox'],
	['MeekoThemeToggle', 'UIThemeToggle'],
] as const

for (const [tag, replacement] of retired) {
	test(`<${tag}> is MEEK121 and names <${replacement}>`, () => {
		assert.throws(
			() => compile(`<template><p>x</p><${tag} /></template>`, '/project/app/components/Nav.meeko'),
			(error: unknown) => error instanceof MeekoCompileError && error.diagnostic.code === 'MEEK121' && error.diagnostic.message.includes(`<${replacement}> de @meekojs/ui`),
		)
	})

	test(`a project component may be called ${tag}`, () => {
		const { code, warnings } = compile(`<template><${tag} /></template>`, '/project/app/components/Nav.meeko', { projectComponents: [tag] })
		assert.match(code, new RegExp(`renderComponent<any>\\(0, ${tag},`))
		assert.deepEqual(warnings ?? [], [])
	})
}
