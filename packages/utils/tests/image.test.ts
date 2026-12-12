import assert from 'node:assert/strict'
import { afterEach, beforeEach, describe, mock, test } from 'node:test'

import { imageShrinkToJpeg } from '../src/helpers/image'

const photo = new File(['pixels'], 'photo.png', { type: 'image/png' })

/** A fake browser: opens `photo` with the given size and encodes as many characters as `encodedLength` says. */
function fakeBrowser(size: { height: number; width: number }, encodedLength: (width: number, height: number, quality: number) => number) {
	const close = mock.fn()
	const encoded: { height: number; quality: number; width: number }[] = []
	const canvas = {
		getContext: () => ({ drawImage() {}, fillRect() {} }),
		height: 0,
		toDataURL(type: string, quality: number) {
			encoded.push({ height: canvas.height, quality, width: canvas.width })
			return `data:${type};base64,${'A'.repeat(encodedLength(canvas.width, canvas.height, quality))}`
		},
		width: 0,
	}
	Object.assign(globalThis, { createImageBitmap: async () => ({ ...size, close }), document: { createElement: () => canvas } })
	return { close, encoded }
}

describe('imageShrinkToJpeg', () => {
	let original: PropertyDescriptorMap
	beforeEach(() => {
		original = Object.getOwnPropertyDescriptors(globalThis)
	})
	afterEach(() => {
		for (const name of ['createImageBitmap', 'document']) {
			if (original[name]) Object.defineProperty(globalThis, name, original[name])
			else Reflect.deleteProperty(globalThis, name)
		}
	})

	for (const [name, size, expected] of [
		['a landscape photo', { height: 3000, width: 4000 }, { height: 1200, width: 1600 }],
		['a portrait photo', { height: 4000, width: 3000 }, { height: 1600, width: 1200 }],
		['a photo that is already small', { height: 300, width: 400 }, { height: 300, width: 400 }],
	] as const) {
		test(`limits the longest side of ${name} without enlarging it`, async () => {
			const { close, encoded } = fakeBrowser(size, () => 10)

			assert.deepEqual(await imageShrinkToJpeg(photo, 1600, 10), { data: 'AAAAAAAAAA', mediaType: 'image/jpeg' })
			assert.deepEqual(encoded, [{ ...expected, quality: 0.85 }])
			assert.equal(close.mock.callCount(), 1)
		})
	}

	test('lowers the quality until the base64 fits', async () => {
		const { encoded } = fakeBrowser({ height: 100, width: 100 }, (_width, _height, quality) => Math.round(quality * 100))

		const image = await imageShrinkToJpeg(photo, 100, 65)

		assert.equal(image.data.length, 65)
		assert.deepEqual(
			encoded.map(({ quality }) => quality),
			[0.85, 0.75, 0.65],
		)
	})

	test('reduces the size when the lowest quality does not fit', async () => {
		const { encoded } = fakeBrowser({ height: 100, width: 200 }, (width) => width)

		const image = await imageShrinkToJpeg(photo, 200, 150)

		assert.equal(image.data.length, 150)
		assert.deepEqual(encoded.at(-1), { height: 75, quality: 0.85, width: 150 })
	})

	test('rejects an image that cannot fit and releases it', async () => {
		const { close } = fakeBrowser({ height: 8, width: 8 }, () => 500)

		await assert.rejects(imageShrinkToJpeg(photo, 8, 100), RangeError)
		assert.equal(close.mock.callCount(), 1)
	})

	test('explains that the browser cannot open the file', async () => {
		const cause = new Error('decode failed')
		Object.assign(globalThis, { createImageBitmap: async () => Promise.reject(cause) })

		await assert.rejects(imageShrinkToJpeg(photo, 1600, 1000), { cause, message: 'The browser cannot open this image.' })
	})

	for (const [maxSide, maxChars] of [
		[0, 1000],
		[1600, Number.NaN],
	] as const) {
		test(`rejects maxSide ${maxSide} with maxChars ${maxChars}`, async () => {
			await assert.rejects(imageShrinkToJpeg(photo, maxSide, maxChars), RangeError)
		})
	}
})
