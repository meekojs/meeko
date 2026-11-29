import assert from 'node:assert/strict'
import test from 'node:test'
import { TextDocument } from 'vscode-languageserver-textdocument'

import { directiveNameCompletion } from '../src/language-server/features.ts'

/** Directive labels offered where `|` marks the cursor, or `undefined`. */
function labels(template: string): string[] | undefined {
	const text = `<script lang="ts">\nconst variants = signal(["a", "b"]);\n</script>\n<template>\n${template}\n</template>\n`
	const offset = text.indexOf('|')
	const document = TextDocument.create('file:///Probe.meeko', 'meeko', 1, text.replace('|', ''))
	return directiveNameCompletion(document, document.positionAt(offset))?.map((item) => item.label)
}

test('component tags offer the list and condition directives, without the ones already there', () => {
	const offered = labels(`<AppCard\n  each:of="variants.value"\n  each:as="variant"\n  e|\n  bind:variant="variant"\n>`)
	assert.deepEqual(offered, ['if', 'else-if', 'else', 'if:when', 'each:key', 'each:index', 'bind:', 'on:', 'ref:', 'bind', 'model:', 'load:lazy'])
	// Since 1.14 load:lazy, only on a component of the project, and once.
	assert.ok(!labels(`<AppCard load:lazy |>`)!.includes('load:lazy'))
	assert.ok(!labels(`<p |>`)!.includes('load:lazy'))
	assert.ok(!labels(`<component is="x" |>`)?.includes('load:lazy'))
	assert.ok(!labels(`<MeekoAwait for="x" |>`)?.includes('load:lazy'))
})

test('<snippet> offers name, params, if and if:when, without the ones already there', () => {
	assert.deepEqual(labels(`<AppCard><snippet |>x</snippet></AppCard>`), ['name', 'params', 'if', 'if:when'])
	assert.deepEqual(labels(`<AppCard><snippet name="footer" i|>x</snippet></AppCard>`), ['params', 'if', 'if:when'])
	assert.deepEqual(labels(`<AppCard><snippet name="footer" params="a" if:when="a" |>x</snippet></AppCard>`), [])
	assert.deepEqual(labels(`<AppCard><snippet on:|>x</snippet></AppCard>`), ['name', 'params', 'if', 'if:when'])
	// if and if:when are alternatives: with one written, the other is not offered.
	assert.deepEqual(labels(`<AppCard><snippet name="footer" params="a" if="a" |>x</snippet></AppCard>`), [])
})

test('a tag with a conditional directive is offered no other one: the compiler takes one per tag', () => {
	for (const written of ['if="a"', 'if:when="a"', 'else-if="a"', 'else']) {
		const offered = labels(`<p ${written} |>`)!
		assert.ok(!offered.some((label) => ['if', 'if:when', 'else-if', 'else'].includes(label)), `${written}: ${JSON.stringify(offered.slice(0, 6))}`)
		assert.ok(offered.includes('each:of') && offered.includes('bind:'), written)
	}
	assert.ok(!labels(`<render snippet="a" if="b" |/>`)!.includes('else'))
})

test('each: completes in a component tag and replaces what was typed', () => {
	const text = `<script lang="ts"></script>\n<template><AppCard each:</template>`
	const document = TextDocument.create('file:///Probe.meeko', 'meeko', 1, text)
	const items = directiveNameCompletion(document, document.positionAt(text.indexOf('each:') + 5))!
	const each = items.find((item) => item.label === 'each:of')!
	assert.ok(each.textEdit && 'range' in each.textEdit)
	assert.equal(document.getText(each.textEdit.range), 'each:')
	assert.equal(each.textEdit.newText, 'each:of="$1"')
})

test('elements offer the directives first, then their HTML attributes without event handlers', () => {
	const offered = labels(`<p class="x" |>`)!
	assert.deepEqual(offered.slice(0, 12), ['if', 'else-if', 'else', 'if:when', 'each:of', 'each:as', 'each:key', 'each:index', 'bind:', 'on:', 'ref:', 'html'])
	assert.ok(offered.includes('id') && offered.includes('hidden'), JSON.stringify(offered))
	assert.ok(!offered.includes('class'), 'an attribute already written is not offered again')
	assert.ok(!offered.some((label) => /^on[a-z]/.test(label)), 'events are written as on:event')
	assert.ok(labels(`<input |>`)!.includes('model'))
	assert.ok(labels(`<input |>`)!.includes('type'))
	assert.ok(!labels(`<input |>`)!.includes('model:'))
})

test('on: on an element offers its DOM events with their description', () => {
	const text = `<script lang="ts"></script>
<template><button on:cl></button></template>`
	const document = TextDocument.create('file:///Probe.meeko', 'meeko', 1, text)
	const items = directiveNameCompletion(document, document.positionAt(text.indexOf('on:cl') + 5))!
	const click = items.find((item) => item.label === 'on:click')!
	assert.ok(click, JSON.stringify(items.map((item) => item.label)))
	assert.ok(click.textEdit && 'range' in click.textEdit)
	assert.equal(document.getText(click.textEdit.range), 'on:cl')
	assert.equal(click.textEdit.newText, 'on:click="$1"')
	assert.match(JSON.stringify(click.documentation), /pointing device/)
})

test('bind: completes HTML attributes after the prefix and skips attributes already bound', () => {
	const text = `<script lang="ts"></script>\n<template><input bind:id="id" bind:aria-h></template>`
	const document = TextDocument.create('file:///Probe.meeko', 'meeko', 1, text)
	const items = directiveNameCompletion(document, document.positionAt(text.indexOf('bind:aria-h') + 'bind:aria-h'.length))!
	const hidden = items.find((item) => item.label === 'bind:aria-hidden')!
	assert.ok(hidden, JSON.stringify(items.map((item) => item.label)))
	assert.ok(hidden.textEdit && 'range' in hidden.textEdit)
	assert.equal(document.getText(hidden.textEdit.range), 'bind:aria-h')
	assert.equal(hidden.textEdit.newText, 'bind:aria-hidden="$1"')
	assert.ok(hidden.documentation)
	assert.ok(!items.some((item) => item.label === 'bind:id'))
	const initial = labels(`<input bind:|>`)!
	assert.ok(initial.includes('bind:checked') && initial.includes('bind:aria-hidden'))
	assert.ok(!initial.includes('bind:'))
	assert.ok(labels(`<MeekoLink bind:|>`)!.includes('bind:to'))
	assert.ok(labels(`<component is="'input'" bind:|>`)!.includes('bind:checked'))
})

test('values, text, closing tags and names after a prefix are left to the other completions', () => {
	assert.equal(labels(`<p bind:title="va|">`), undefined)
	assert.equal(labels(`<p>texto |</p>`), undefined)
	assert.equal(labels(`<p></p|>`), undefined)
	assert.equal(labels(`<AppCard on:cl|>`), undefined, "a component's events come from its props")
	assert.equal(labels(`<p|>`), undefined)
})
