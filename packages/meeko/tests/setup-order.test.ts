import assert from 'node:assert/strict'
import { mkdir, mkdtemp, writeFile } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import test from 'node:test'
import { pathToFileURL } from 'node:url'

import { compile } from '../src/compiler.ts'
import { removeDirectory } from './helpers/remove-directory.ts'

const source = (script: string): string => `<script lang="ts">\n${script}\n</script>\n<template><p ref:box>x</p></template>`

const warningsOf = (script: string) => (compile(source(script), '/project/app/components/Order.meeko').warnings ?? []).filter((warning) => warning.code === 'MEEK154')

/** Renders each script on the server and returns the error of its setup, if it has one. */
async function setupErrors(scripts: readonly string[], props: Record<string, unknown>): Promise<Array<string | undefined>> {
	const parent = resolve('.meeko')
	await mkdir(parent, { recursive: true })
	const directory = await mkdtemp(join(parent, 'setup-order-'))
	const runtime = (path: string): string => JSON.stringify(pathToFileURL(resolve(path)).href)
	const header = "import { batch, computed, createRoot, effect, onMounted, signal, untrack } from '@meekojs/meeko'\n"
	try {
		return await Promise.all(
			scripts.map(async (script, index) => {
				const file = join(directory, `Case${index}.ts`)
				const { code } = compile(source(header + script), file.replace('.ts', '.meeko'))
				await writeFile(file, code.replace(/from (["'])@meekojs\/meeko\/internal\1/g, `from ${runtime('src/internal.ts')}`).replace(/from (["'])@meekojs\/meeko\1/g, `from ${runtime('src/index.ts')}`))
				const component = (await import(pathToFileURL(file).href)) as { renderToString(props: Record<string, unknown>): string }
				try {
					component.renderToString(props)
					return undefined
				} catch (error) {
					return String(error)
				}
			}),
		)
	} finally {
		await removeDirectory(directory)
	}
}

const props = 'const props = defineProps<{ items: number[]; on: boolean }>()\n'
const later = '\nconst later = (value: number) => value > 10'
const laterObject = '\nconst later = { x: 1 }'

/** Scripts that read `later` before it exists, with the data of the test. */
const early: Record<string, string> = {
	'computed with a callback of the data': `${props}const labels = computed(() => props.items.map((item) => later(item)))${later}`,
	'computed through a function declaration': `${props}const labels = computed(() => props.items.map((item) => describe(item)))\nfunction describe(item: number) { return later(item) ? 'a' : 'b' }${later}`,
	'a function passed by name': `${props}const describe = (item: number) => later(item)\nconst labels = computed(() => props.items.filter(describe))${later}`,
	effect: `effect(() => { console.assert(later.x) })${laterObject}`,
	'a branch that depends on a prop': `${props}const value = computed(() => (props.on ? later.x : 0))${laterObject}`,
	'a call of the setup': `const value = start()\nfunction start() { return later.x }${laterObject}`,
	'nested untrack, batch and createRoot': `effect(() => batch(() => untrack(() => createRoot(() => { console.assert(later.x) }))))${laterObject}`,
	'a write': 'effect(() => { later = 2 })\nlet later = 1',
	'a destructured name': 'const value = computed(() => later)\nconst { later } = { later: 1 }',
	'a signal that the setup already filled': `const items = signal<number[]>([])\nitems.value = [1]\nconst labels = computed(() => items.value.map(later))${later}`,
}

test('MEEK154 warns about each read that runs during the setup before its declaration, and that read throws', async () => {
	for (const [name, script] of Object.entries(early)) assert.equal(warningsOf(script).length, 1, name)
	const errors = await setupErrors(Object.values(early), { items: [1], on: true })
	for (const [index, name] of Object.keys(early).entries()) assert.match(errors[index] ?? 'no error', /Cannot access 'later' before initialization/, name)
})

/** Scripts whose read of `later` runs once it exists, or never on the first run. */
const deferred: Record<string, string> = {
	'declared above': `const later = { x: 1 }\nconst value = computed(() => later.x)`,
	'handlers, onMounted and timers': `const click = () => later.x\nonMounted(() => { console.assert(later.x) })\nconst timer = effect(() => { const id = setTimeout(() => later.x, 0); return () => { clearTimeout(id); console.assert(later) } })${laterObject}`,
	'a function that the computed only returns or passes on': `const value = computed(() => ({ run: () => later.x, read }))\nfunction read() { return later.x }\neffect(() => { queueMicrotask(read) })${laterObject}`,
	'after an await': `effect(() => { void load() })\nasync function load() { await null; console.assert(later.x) }${laterObject}`,
	'an assignment after an await': 'effect(() => { void load() })\nasync function load() { await null; later = await Promise.resolve(2) }\nlet later = 1',
	'a generator that nobody consumes': `const value = computed(() => [list()])\nfunction* list() { yield later.x }${laterObject}`,
	'a lazy iterator': `const value = computed(() => [new Map([[1, 2]]).values().map(() => later.x)])${laterObject}`,
	'a name that a parameter or a local variable shadows': `const value = computed(() => [1].map((later) => later + 1))\nconst other = computed(() => { const later = 2; return later })${laterObject}`,
	'a property, a type and a key with that name': `const value = computed(() => { const box: { later: typeof later } | { later: number } = { later: 1 }; return box.later })${laterObject}`,
	'an element that is not mounted yet': `const box = useElementRef('box')\neffect(() => { const node = box.value; if (!node) return; console.assert(node, later.x) })\neffect(() => { box.value?.setAttribute('id', String(later.x)) })${laterObject}`,
	'a list that starts empty': `const items = signal<number[]>([])\nconst labels = computed(() => items.value.filter(Boolean).map(() => later.x))\nconst first = computed(() => (items.value.length > 0 ? later.x : 0))${laterObject}`,
	'a flag that starts off, also through a computed': `${props}const open = signal(false)\nconst visible = computed(() => open.value && props.on)\neffect(() => { if (visible.value) console.assert(later.x) })${laterObject}`,
	'the first run of an effect': `${props}let first = true\neffect(() => { const on = props.on; if (first) { first = false; return }; console.assert(on, later.x) })${laterObject}`,
	'a function that reads it only when it fails': `const value = computed(() => { try { return 1 } catch { return later.x } })${laterObject}`,
	'a function named computed that is not the one of Meeko': `const pick = { computed: (run: () => unknown) => [run] }\nconst value = pick.computed(() => later.x)${laterObject}`,
	'var and function, which are hoisted': `const value = computed(() => [later, read()])\nfunction read() { return 1 }\nvar later = 1`,
}

test('MEEK154 stays silent when the read runs later, and the setup does not fail', async () => {
	for (const [name, script] of Object.entries(deferred)) assert.deepEqual(warningsOf(script), [], name)
	const errors = await setupErrors(Object.values(deferred), { items: [1], on: true })
	for (const [index, name] of Object.keys(deferred).entries()) assert.equal(errors[index], undefined, name)
})

test('MEEK154 points to the read or to the call that leads to it, and says how to fix it', () => {
	const script = `const direct = computed(() => later(1))\nconst indirect = computed(() => outer())\nfunction outer() { return inner() }\nfunction inner() { return later(2) }${later}`
	const [direct, indirect, ...rest] = warningsOf(script)
	assert.equal(rest.length, 0)
	assert.equal(direct!.severity, 'warning')
	assert.equal(source(script).slice(direct!.location.offset).split('\n')[0], 'later(1))')
	assert.match(direct!.message, /^later se lee antes de declararse \(línea 6\).*Mueve la declaración de later más arriba o escríbela como function later\(…\)/)
	assert.equal(source(script).slice(indirect!.location.offset).split('\n')[0], 'outer())')
	assert.match(indirect!.message, /^later se lee a través de outer\(\) → inner\(\) antes de declararse/)
})

test('MEEK154 follows an async function until its first await', () => {
	// Its promise keeps the error, so the setup goes on and nothing but the console tells.
	assert.equal(warningsOf(`effect(() => { void load() })\nasync function load() { await Promise.resolve(later.x) }${laterObject}`).length, 1)
})

test('MEEK154 warns about `later = await …` before its declaration, which only Safari rejects', () => {
	const value = (expression: string): string => `effect(() => { void load() })\nasync function load() { later = ${expression} }\nlet later = 1`
	for (const expression of ['await Promise.resolve(2)', 'Math.max(await Promise.resolve(2), 1)']) {
		const [warning, ...rest] = warningsOf(value(expression))
		assert.equal(rest.length, 0, expression)
		assert.match(warning?.message ?? 'no warning', /^later recibe a través de load\(\) el resultado de un await antes de declararse \(línea 4\): Safari/, expression)
	}
})

test('MEEK154 follows the order of the browser continuation on its own', () => {
	const value = `const value = computed(() => later.x)`
	assert.equal(warningsOf(`const box = await useElementRef('box')\n${value}${laterObject}`).length, 1)
	assert.equal(warningsOf(`const other = { x: 1 }\nconst box = await useElementRef('box')\nconst value = computed(() => other.x)`).length, 0)
})
