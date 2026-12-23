import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { test } from 'node:test'
import sharp from 'sharp'

import { pngAssets, readLogo, renderPng, textAssets } from './brand-assets.ts'

const committed = (file: string) => readFile(new URL(`../${file}`, import.meta.url))
const pixels = (image: Buffer) => sharp(image).ensureAlpha().raw().toBuffer()
/** The rasterizer may round an edge differently on another platform. */
const tolerance = 8

for (const { file, render } of textAssets) {
	test(`${file} matches the logo`, async () => {
		assert.equal(String(await committed(file)), render(await readLogo()), 'run bun run brand:assets')
	})
}

for (const { file, size } of pngAssets) {
	test(`${file} matches the logo`, async () => {
		const [actual, expected] = await Promise.all([committed(file).then(pixels), renderPng(await readLogo(), size).then(pixels)])
		assert.equal(actual.length, expected.length)
		assert.ok(
			actual.every((value, index) => Math.abs(value - expected[index]!) <= tolerance),
			'run bun run brand:assets',
		)
	})
}
