import assert from 'node:assert/strict'
import test from 'node:test'

import { classes, hydrateGroup, renderGroup, tag } from './helpers/group-render.mjs'

test('UITextarea autoGrow sizes the area to its text and stops it from being resized by hand; without it, nothing changes', async (context) => {
	const grows = classes(tag(await renderGroup(context, ['Textarea'], '<UITextarea autoGrow />'), /^<textarea\b/))
	const plain = classes(tag(await renderGroup(context, ['Textarea'], '<UITextarea />'), /^<textarea\b/))
	assert.ok(grows.includes('field-sizing-content') && grows.includes('resize-none'))
	assert.ok(!plain.includes('field-sizing-content'))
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
