import assert from 'node:assert/strict'
import test from 'node:test'

import { compile } from '../src/compiler.ts'

/** Los avisos MEEK162 de un componente con la plantilla y el estilo dados. */
function hints(template: string, style: string): string[] {
	const source = `<script lang="ts">\nconst x = 1\n</script>\n\n<template>\n${template}\n</template>\n\n${style}\n`
	return (compile(source, 'Hint.meeko').warnings ?? []).filter((warning) => warning.code === 'MEEK162').map((warning) => warning.message)
}

test('MEEK162: una clase con ámbito puesta en un componente avisa', () => {
	const found = hints(`<UISurface class="preview">x</UISurface>`, `<style scoped>\n.preview { padding: 1rem; }\n</style>`)
	assert.equal(found.length, 1)
	assert.match(found[0]!, /<UISurface>/)
	assert.match(found[0]!, /:global\(\.preview\)/)
})

test('MEEK162: también dentro de otro elemento y con varias clases', () => {
	const found = hints(`<section><UISurface if="true" class="a preview">x</UISurface></section>`, `<style scoped>\nsection .preview:hover { color: red; }\n</style>`)
	assert.equal(found.length, 1)
	assert.match(found[0]!, /class="preview"/)
})

test('MEEK162: la misma clase en un elemento nativo no avisa', () => {
	assert.deepEqual(hints(`<div class="preview">x</div>`, `<style scoped>\n.preview { padding: 1rem; }\n</style>`), [])
})

test('MEEK162: :global, una clase ajena y un estilo sin scoped no avisan', () => {
	assert.deepEqual(hints(`<UISurface class="preview">x</UISurface>`, `<style scoped>\n:global(.preview) { padding: 1rem; }\n</style>`), [])
	assert.deepEqual(hints(`<UISurface class="other">x</UISurface>`, `<style scoped>\n.preview { padding: 1rem; }\n</style>`), [])
	assert.deepEqual(hints(`<UISurface class="preview">x</UISurface>`, `<style>\n.preview { padding: 1rem; }\n</style>`), [])
})

test('MEEK162: una clase que sólo es ancestro del compuesto con ámbito no avisa', () => {
	assert.deepEqual(hints(`<UISurface class="preview"><p>x</p></UISurface>`, `<style scoped>\n.preview p { margin: 0; }\n</style>`), [])
})
