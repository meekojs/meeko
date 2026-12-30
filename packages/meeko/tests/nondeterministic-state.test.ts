import assert from 'node:assert/strict'
import test from 'node:test'

import { compile } from '../src/compiler.ts'

/** Los avisos MEEK161 de un script. */
function hints(script: string): string[] {
	const source = `<script lang="ts">\n${script}\n</script>\n\n<template><button>Abrir</button></template>\n`
	return (compile(source, 'Hint.meeko').warnings ?? []).filter((warning) => warning.code === 'MEEK161').map((warning) => warning.message)
}

test('MEEK161: copiar en el setup una señal que empieza con Date.now() avisa', () => {
	const found = hints(`const openedAt = signal(Date.now())\nconst copy = signal(openedAt.value)`)
	assert.equal(found.length, 1)
	assert.match(found[0]!, /openedAt\.value/)
	assert.match(found[0]!, /Date\.now\(\)/)
})

test('MEEK161: pasarla a un composable, Math.random y new Date() también avisan', () => {
	assert.equal(hints(`const seed = signal(Math.random())\nuseThing(seed.value)`).length, 1)
	assert.equal(hints(`const at = signal(new Date())\nconst label = String(at.value)`).length, 1)
	assert.equal(hints(`const at = signal(Date.now() + 1000)\nconst copy = at.value`).length, 1)
})

test('MEEK161: avisa una sola vez por señal', () => {
	assert.equal(hints(`const at = signal(Date.now())\nconst a = at.value\nconst b = at.value`).length, 1)
})

test('MEEK161: leer dentro de una función o un computed no avisa', () => {
	assert.deepEqual(hints(`const at = signal(Date.now())\nconst minute = computed(() => Math.floor(at.value / 60_000))\nfunction read() { return at.value }\nonMounted(() => { console.log(at.value) })`), [])
})

test('MEEK161: escribir la señal en el setup no avisa', () => {
	assert.deepEqual(hints(`const at = signal(Date.now())\nat.value = 1`), [])
})

test('MEEK161: un valor inicial determinista, un valor de servidor o new Date(x) no avisan', () => {
	assert.deepEqual(hints(`const count = signal(0)\nconst copy = signal(count.value)`), [])
	assert.deepEqual(hints(`const at = signal(new Date(0))\nconst copy = at.value`), [])
	assert.deepEqual(hints(`const at = signal(() => Date.now())\nconst copy = at.value`), [])
})

test('MEEK161: un signal propio del script no es el de Meeko', () => {
	assert.deepEqual(hints(`function signal(value: number) { return { value } }\nconst at = signal(Date.now())\nconst copy = at.value`), [])
})
