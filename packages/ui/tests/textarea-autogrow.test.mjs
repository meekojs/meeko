import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import test from 'node:test'
import { fileURLToPath } from 'node:url'

import { classes, hydrateGroup, renderGroup, tag } from './helpers/group-render.mjs'

test('UITextarea autoGrow sizes the area to its text and stops it from being resized by hand; without it, nothing changes', async (context) => {
	const grows = classes(tag(await renderGroup(context, ['Textarea'], '<UITextarea autoGrow />'), /^<textarea\b/))
	const plain = classes(tag(await renderGroup(context, ['Textarea'], '<UITextarea />'), /^<textarea\b/))
	assert.ok(grows.includes('field-sizing-content') && grows.includes('resize-none'))
	assert.ok(!plain.includes('field-sizing-content'))
})

test('UITextarea maxRows stops the growth at that many lines, only with autoGrow', async (context) => {
	const style = async (template) => /\sstyle="([^"]*)"/.exec(tag(await renderGroup(context, ['Textarea'], template), /^<textarea\b/))?.[1]
	const limited = tag(await renderGroup(context, ['Textarea'], '<UITextarea autoGrow bind:maxRows="6.9" />'), /^<textarea\b/)
	assert.ok(
		classes(limited).some((name) => name.startsWith('max-h-(--ui-textarea-max)')),
		'a maximum height in lines',
	)
	assert.equal(await style('<UITextarea autoGrow bind:maxRows="6.9" />'), '--ui-textarea-max-rows: 6', 'whole lines')
	assert.equal(await style('<UITextarea bind:maxRows="6" />'), undefined, 'without autoGrow it does nothing')
	assert.equal(await style('<UITextarea autoGrow />'), undefined, 'without maxRows the height is free')
})

test('UITextarea autoGrow measures the text where the browser has no field-sizing, and follows the model', async (context) => {
	const previous = globalThis.CSS
	globalThis.CSS = { supports: () => false }
	context.after(() => {
		globalThis.CSS = previous
	})
	const { root, release } = await hydrateGroup(context, ['Textarea'], '<UITextarea autoGrow model="text" />', { script: 'const text = signal(""); globalThis.textareaText = text' })
	const area = root.querySelector('textarea')
	assert.equal(area.style.height, '', 'an area without a laid-out box has no height to fit')
	// The area now has a box of 120px of text and 2px of border.
	for (const [name, value] of Object.entries({ scrollHeight: 120, offsetHeight: 122, clientHeight: 120 })) Object.defineProperty(area, name, { configurable: true, get: () => value })
	globalThis.textareaText.value = 'a\nb\nc'
	await new Promise((resolve) => setTimeout(resolve))
	assert.equal(area.style.height, '122px')
	release()
})

test('UITextarea without autoGrow never writes a height', async (context) => {
	const previous = globalThis.CSS
	globalThis.CSS = { supports: () => false }
	context.after(() => {
		globalThis.CSS = previous
	})
	const { root, release } = await hydrateGroup(context, ['Textarea'], '<UITextarea model="text" />', { script: 'const text = signal(""); globalThis.textareaText = text' })
	const area = root.querySelector('textarea')
	Object.defineProperty(area, 'scrollHeight', { configurable: true, get: () => 120 })
	globalThis.textareaText.value = 'text'
	await new Promise((resolve) => setTimeout(resolve))
	assert.equal(area.style.height, '')
	release()
})

test('the public types of UITextarea accept maxRows as a number of lines', () => {
	const tsc = fileURLToPath(new URL('../node_modules/typescript/bin/tsc', import.meta.url))
	execFileSync(process.execPath, [tsc, '--ignoreConfig', '--noEmit', '--strict', '--skipLibCheck', '--allowImportingTsExtensions', '--allowArbitraryExtensions', '--module', 'nodenext', '--target', 'es2022', fileURLToPath(new URL('./types/textarea.ts', import.meta.url))], { stdio: 'pipe' })
})
