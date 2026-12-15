import assert from 'node:assert/strict'
import test from 'node:test'

import { compile } from '../src/compiler.ts'

/** Los avisos MEEK155 de un componente, como `código línea:columna`. */
function hints(script: string, template: string): string[] {
	const source = `<script lang="ts">\n${script}\n</script>\n\n<template>\n${template}\n</template>\n`
	return (compile(source, 'Hint.meeko').warnings ?? []).filter((warning) => warning.code === 'MEEK155').map((warning) => warning.message)
}

test('MEEK155: bind:value con una señal sin .value', () => {
	const found = hints(`const name = signal('a')`, `<input type="hidden" bind:value="name" />`)
	assert.equal(found.length, 1)
	assert.match(found[0]!, /name es una señal/)
	assert.match(found[0]!, /bind:value="name\.value"/)
})

test('MEEK155: bind: de cualquier atributo de un elemento, con una señal calculada', () => {
	const found = hints(`const count = signal(0)\nconst label = computed(() => String(count.value))`, `<p bind:title="label" bind:class="label">x</p>`)
	assert.equal(found.length, 2)
})

test('MEEK155: if:when con una señal o una calculada es siempre verdadero', () => {
	const found = hints(`const flag = signal(false)\nconst open = computed(() => flag.value)`, `<p if:when="flag">a</p>\n<p if:when="open">b</p>`)
	assert.equal(found.length, 2)
	assert.match(found[0]!, /siempre verdadero/)
	assert.match(found[0]!, /if:when="flag\.value"/)
})

test('MEEK155: if y else-if con una señal, con el nombre que se escribió', () => {
	const found = hints(`const flag = signal(false)\nconst other = signal(false)`, `<p if="flag">a</p>\n<p else-if="other">b</p>\n<p else>c</p>`)
	assert.equal(found.length, 2)
	assert.match(found[0]!, /^if="flag": /)
	assert.match(found[0]!, /Escribe if="flag\.value"/)
	assert.match(found[1]!, /^else-if="other": /)
	assert.deepEqual(hints(`const flag = signal(false)`, `<p if="flag.value">a</p>\n<p else>b</p>`), [])
})

test('MEEK155: if:when en un componente', () => {
	const found = hints(`const flag = signal(false)`, `<Other if:when="flag" />`)
	assert.equal(found.length, 1)
})

test('MEEK155: bind:value con un campo de useForm sin .value', () => {
	const found = hints(`const form = useForm({ initial: { next: '' } })`, `<input type="hidden" name="next" bind:value="form.fields.next" />`)
	assert.equal(found.length, 1)
	assert.match(found[0]!, /form\.fields\.next es una señal/)
	assert.match(found[0]!, /bind:value="form\.fields\.next\.value"/)
})

test('MEEK155: sin aviso con .value, con otra lectura o con una variable que no es señal', () => {
	assert.deepEqual(hints(`const name = signal('a')`, `<input bind:value="name.value" />\n<p if:when="name.value">x</p>\n<p bind:title="name.value + '!'">x</p>`), [])
	assert.deepEqual(hints(`const name = 'a'\nconst items = [1]\nfunction run() {}`, `<input bind:value="name" />\n<p if:when="items">x</p>\n<p bind:title="run">x</p>`), [])
	assert.deepEqual(hints(`const form = useForm({ initial: { next: '' } })`, `<input bind:value="form.fields.next.value" />\n<input bind:value="form.errors" />`), [])
})

test('MEEK155: sin aviso si el nombre no se declara con const en el script', () => {
	assert.deepEqual(hints(`let name = signal('a')`, `<input bind:value="name" />`), [])
	assert.deepEqual(hints(`const { name } = defineProps<{ name: string }>()`, `<input bind:value="name" />`), [])
	assert.deepEqual(hints(`const signal = (value: string) => value\nconst name = signal('a')`, `<input bind:value="name" />`), [])
	assert.deepEqual(hints(`import { signal } from 'otro-modulo'\nconst name = signal('a')`, `<input bind:value="name" />`), [])
	assert.deepEqual(hints(``, `<input bind:value="name" />`), [])
})

test('MEEK155: un parámetro de each o de un snippet que oculta el nombre no avisa', () => {
	const script = `const name = signal('a')\nconst rows = ['x']`
	assert.deepEqual(hints(script, `<input each:of="rows" each:as="name" bind:value="name" />`), [])
	assert.deepEqual(hints(script, `<ul><li each:of="rows" each:as="row" each:index="name"><b bind:title="name"></b></li></ul>`), [])
	assert.deepEqual(hints(script, `<Card><snippet name="body" params="name"><p bind:title="name">x</p></snippet></Card>`), [])
	// Fuera de la fila, el nombre vuelve a ser la señal.
	assert.equal(hints(script, `<input each:of="rows" each:as="name" bind:value="name" />\n<input bind:value="name" />`).length, 1)
})

test('MEEK155: las props y los modelos de un componente reciben la señal tal cual', () => {
	const script = `const name = signal('a')\nconst form = useForm({ initial: { next: '' } })`
	assert.deepEqual(hints(script, `<Field bind:model="name" bind:field="form.fields.next" model="name" />`), [])
	assert.deepEqual(hints(script, `<x-editor bind:value="name"></x-editor>`), [])
})
