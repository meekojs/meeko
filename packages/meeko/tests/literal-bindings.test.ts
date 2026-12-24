import assert from 'node:assert/strict'
import { mkdir, mkdtemp, writeFile } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { after, before, describe, test } from 'node:test'

import { checkSource } from '../src/check.ts'
import { removeDirectory } from './helpers/remove-directory.ts'

const files: Record<string, string> = {
	'Box.meeko': `<script lang="ts">
const { size } = defineProps<{ size: "sm" | "md"; level?: 1 | 2; open?: true; sides?: readonly ("top" | "left")[]; range?: readonly [1, 2]; options?: { size: "sm" | "md" } }>()
const snippets = defineSnippets<{ default?: [size: "sm" | "md"] }>()
</script>
<template><p>{size}</p><render snippet="snippets.default" args="size" /></template>`,
	'Choice.meeko': `<script lang="ts" generic="T">
const props = defineProps<{ value: T; options?: readonly T[] }>()
const emit = defineEmits<{ change: [value: T] }>()
</script>
<template><button on:click="() => emit('change', props.value)">x</button></template>`,
	// A component of a package: its declarations, without its source.
	'packaged.d.ts': `import type { Component } from "@meekojs/meeko"
export declare const Packaged: Component<{ size: "sm" | "md" }>
`,
}

/** The tags call a component as TypeScript calls a function, so each case is what `Box({ size })` accepts. */
describe('meeko check: literal constants of the script in the template', () => {
	let root: string

	before(async () => {
		await mkdir(resolve('.meeko'), { recursive: true })
		root = await mkdtemp(resolve('.meeko', 'literal-bindings-'))
		await writeFile(join(root, 'package.json'), '{"private":true,"type":"module"}\n')
		await writeFile(join(root, 'tsconfig.json'), `${JSON.stringify({ compilerOptions: { types: ['node'], paths: { '@meekojs/meeko/internal': ['../../src/internal.ts'], '@meekojs/meeko': ['../../src/index.ts'] } } })}\n`)
		for (const [name, content] of Object.entries(files)) await writeFile(join(root, name), content)
	})

	after(async () => {
		if (root) await removeDirectory(root)
	})

	const component = (script: string, template: string): string => `<script lang="ts">
import { signal } from "@meekojs/meeko"
import * as Box from "./Box.meeko"
import * as Choice from "./Choice.meeko"
import { Packaged } from "./packaged"
${script}
</script>
<template>${template}</template>`

	/** The codes of the check with the source text where each one starts. */
	async function check(script: string, template: string): Promise<string[]> {
		const source = component(script, template)
		const diagnostics = await checkSource(source, join(root, 'Page.meeko'))
		return diagnostics.map(({ code, location }) => `${code} ${source.slice(location.offset).split(/[="\s/>]/, 1)[0]}`)
	}

	const accepted: ReadonlyArray<{ name: string; script: string; template: string }> = [
		{ name: 'a string', script: 'const size = "sm"', template: '<Box bind:size="size" />' },
		{ name: 'a number and a boolean in optional props', script: 'const level = 1\nconst open = true', template: '<Box size="sm" bind:level="level" bind:open="open" />' },
		{ name: 'a union from a condition', script: 'const size = Math.random() > 0.5 ? "sm" : "md"', template: '<Box bind:size="size" />' },
		{ name: 'a constant that copies another', script: 'const base = "sm"\nconst size = base', template: '<Box bind:size="size" />' },
		{ name: 'a constant destructured with a default', script: 'const input: { size?: "md" } = {}\nconst { size = "sm" } = input', template: '<Box bind:size="size" />' },
		{ name: 'conditions, arrays, tuples and objects written in the tag', script: 'const small = "sm"\nconst large = "md"\nconst top = "top"\nconst one = 1\nconst two = 2', template: `<Box bind:size="Math.random() > 0.5 ? small : large" bind:sides="[top, 'left']" bind:range="[one, two]" bind:options="{ size: small }" />` },
		{ name: 'an array and an object with `as const`', script: 'const sides = ["top"] as const\nconst options = { size: "sm" } as const', template: '<Box size="sm" bind:sides="sides" bind:options="options" />' },
		{ name: 'the component of a package and `<component is>`', script: 'const size = "sm"', template: '<Packaged bind:size="size" /><component is="Box" bind:size="size" />' },
		{ name: 'the arguments of `<render>`', script: 'const snippets = defineSnippets<{ row: [size: "sm" | "md"] }>()\nconst size = "sm"', template: '<render snippet="snippets.row" args="size" />' },
		{ name: 'a `ref:`, a row, a snippet and a condition around the tag', script: 'const box = useElementRef("box")\nvoid box\nconst size = "sm"', template: '<Box ref:box bind:size="size"><ul if="size"><li each:of="[1]" each:as="row" each:key="row"><Box bind:size="size" /></li></ul></Box>' },
		// `T` is `string`, as in a call: a literal `const` still widens where TypeScript widens it.
		{ name: 'a type parameter inferred from a constant, which widens', script: 'const size = "sm"', template: `<Choice bind:value="size" on:change="(value) => { const wide: (text: string) => void = (text: typeof value) => { void text }; void wide }" />` },
		{ name: 'a type parameter inferred from `as const`, which does not', script: 'const size = "sm" as const', template: `<Choice bind:value="size" on:change="(value) => { const exact: 'sm' = value; void exact }" />` },
		{ name: 'a `let` of a handler that starts with a constant', script: 'const size = "sm"', template: `<button on:click="() => { let next = size; next = 'other'; void next }">x</button>` },
		{ name: 'a constant annotated with the union of the prop', script: 'const size: "sm" | "md" = "sm"', template: '<Box bind:size="size" />' },
		// The annotation asks for the wide type: a flag that changes by hand compares with both values.
		{ name: 'a constant annotated as `boolean` compared with `true`', script: 'const beta: boolean = false', template: '<p if="beta === true">x</p>' },
		{ name: 'an annotated union compared with each value', script: 'const mode: "a" | "b" | "c" = "a"', template: `<p if="mode === 'a'">a</p><p else-if="mode === 'b'">b</p><p else-if="mode === 'c'">c</p>` },
		{ name: 'values of any other type', script: 'const nothing = null\nconst missing = undefined\nconst value: unknown = 1\nconst loose: any = 1\nconst list = signal([1])\nconst greet = (name: string) => name', template: `<Choice bind:value="nothing" /><Choice bind:value="missing" /><Choice bind:value="value" /><Choice bind:value="loose.a" /><p>{greet(String(list.value[0]))}</p>` },
	]

	for (const { name, script, template } of accepted) {
		test(`accepts ${name}`, { timeout: 120_000 }, async () => {
			assert.deepEqual(await check(script, template), [])
		})
	}

	const rejected: ReadonlyArray<{ name: string; script: string; template: string; errors: readonly string[] }> = [
		{ name: 'a `let`', script: 'let size = "sm"', template: '<Box bind:size="size" />', errors: ['TS2322 size'] },
		{ name: 'a constant declared as `string`', script: 'const size: string = "sm"', template: '<Box bind:size="size" />', errors: ['TS2322 size'] },
		{ name: 'a signal', script: 'const size = signal("sm")', template: '<Box bind:size="size.value" />', errors: ['TS2322 size'] },
		{ name: 'the property of an object and the item of an array', script: 'const options = { size: "sm" }\nconst sides = ["top"]', template: '<Box size="sm" bind:options="options" bind:sides="sides" />', errors: ['TS2322 options', 'TS2322 sides'] },
		{ name: 'a literal outside the union', script: 'const size = "lg"', template: '<Box bind:size="size" />', errors: ['TS2322 size'] },
		{ name: 'a missing prop', script: 'const level = 1', template: '<Box bind:level="level" />', errors: ['TS2345 <Box'] },
		{ name: 'an unknown prop', script: 'const size = "sm"', template: '<Box bind:size="size" bind:color="size" />', errors: ['TS2353 color'] },
		{ name: 'an argument of `<render>` outside the union', script: 'const snippets = defineSnippets<{ row: [size: "sm" | "md"] }>()\nconst size = "lg"', template: '<render snippet="snippets.row" args="size" />', errors: ['TS2322 size'] },
	]

	for (const { name, script, template, errors } of rejected) {
		test(`rejects ${name}`, { timeout: 120_000 }, async () => {
			assert.deepEqual(await check(script, template), errors)
		})
	}
})
