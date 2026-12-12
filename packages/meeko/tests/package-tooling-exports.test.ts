import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import test from 'node:test'

import { builtinComponentModules } from '../src/compiler.ts'
import { builtinComponents, compilerMacros } from '../src/eslint.ts'
import { builtinTags } from '../src/language-server/builtin-tags.ts'

const retired = ['MeekoPopover', 'MeekoSelect', 'MeekoThemeToggle']

test('the eslint entry names the macros and the built-in components that the rest of the core uses', () => {
	assert.deepEqual([...compilerMacros].sort(), ['defineEmits', 'defineExpose', 'defineLayout', 'defineModel', 'defineProps', 'defineSnippets', 'useElementRef'])
	assert.deepEqual([...builtinComponents].sort(), builtinTags.map(({ name }) => name).sort(), 'the editor table and the public list agree')
	assert.ok(Object.keys(builtinComponentModules).every((name) => (builtinComponents as readonly string[]).includes(name)))
	assert.ok(retired.every((name) => !(builtinComponents as readonly string[]).includes(name)))
})

test('the TextMate grammar is published by the core and highlights exactly its built-in tags', async () => {
	const manifest = JSON.parse(await readFile(resolve('package.json'), 'utf8')) as { exports: Record<string, unknown>; files: string[] }
	assert.equal(manifest.exports['./grammar'], './syntaxes/meeko.tmLanguage.json')
	assert.ok(manifest.files.includes('syntaxes/'), 'the package ships the grammar')
	const grammar = JSON.parse(await readFile(resolve('syntaxes/meeko.tmLanguage.json'), 'utf8')) as { scopeName: string }
	assert.equal(grammar.scopeName, 'source.meeko')
	const tags = /\(\?:component\|snippet\|render\|([\w|]+)\)/.exec(await readFile(resolve('syntaxes/meeko.tmLanguage.json'), 'utf8'))?.[1]?.split('|')
	assert.deepEqual([...(tags ?? [])].sort(), [...builtinComponents].sort())
})
