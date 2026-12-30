import assert from 'node:assert/strict'
import test from 'node:test'

import { compile } from '../src/compiler.ts'

/** Los avisos MEEK160 de una plantilla. */
function hints(template: string): string[] {
	const source = `<script lang="ts">\nconst content = '<p>x</p>'\n</script>\n\n<template>\n${template}\n</template>\n`
	return (compile(source, 'Hint.meeko').warnings ?? []).filter((warning) => warning.code === 'MEEK160').map((warning) => warning.message)
}

test('MEEK160: bind:html en una etiqueta nativa propone html', () => {
	const found = hints(`<div bind:html="content" />`)
	assert.equal(found.length, 1)
	assert.match(found[0]!, /<div>/)
	assert.match(found[0]!, /html="content"/)
})

test('MEEK160: también dentro de otro elemento y de if', () => {
	assert.equal(hints(`<section><div if="true" bind:html="content" /></section>`).length, 1)
})

test('MEEK160: html en una etiqueta nativa no avisa', () => {
	assert.deepEqual(hints(`<div html="content" />`), [])
})

test('MEEK160: bind:html en un componente no avisa', () => {
	assert.deepEqual(hints(`<UIProse bind:html="content" />`), [])
})

test('MEEK160: bind:html en un elemento personalizado no avisa', () => {
	assert.deepEqual(hints(`<x-markdown bind:html="content"></x-markdown>`), [])
	assert.deepEqual(hints(`<div is="x-markdown" bind:html="content"></div>`), [])
})
