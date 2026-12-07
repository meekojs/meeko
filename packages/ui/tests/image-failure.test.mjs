import assert from 'node:assert/strict'
import test from 'node:test'

import { createRoot, signal } from '../../meeko/dist/index.js'
import { imageFailure } from '../dist/app/utils/image-failure.js'

test('an image that fails is hidden until its source changes', () => {
	createRoot(() => {
		const source = signal('/a.png')
		const image = imageFailure(() => source.value)
		assert.equal(image.shown.value, true)
		image.fail()
		assert.equal(image.shown.value, false)
		source.value = '/b.png'
		assert.equal(image.shown.value, true, 'another URL is tried again')
		source.value = undefined
		assert.equal(image.shown.value, false, 'no source, no image')
	})
})

for (const [name, element, expected] of [
	['a broken image that already finished (the error fired before hydration)', { complete: true, naturalWidth: 0 }, false],
	['an image that is still loading', { complete: false, naturalWidth: 0 }, true],
	['an image that loaded', { complete: true, naturalWidth: 40 }, true],
	['no element', undefined, true],
]) {
	test(`checking on mount: ${name} is ${expected ? 'kept' : 'hidden'}`, () => {
		createRoot(() => {
			const image = imageFailure(() => '/a.png')
			image.check(element)
			assert.equal(image.shown.value, expected)
		})
	})
}
