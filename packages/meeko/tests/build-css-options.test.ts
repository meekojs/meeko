import assert from 'node:assert/strict'
import test from 'node:test'

import { clientCssOptions } from '../src/framework/build-project.ts'

test('the client build keeps light-dark() native so a color-scheme set on an element still applies, with or without a theme', () => {
	const { lightningcss } = clientCssOptions()
	// Bit 20 of `lightningcss.Features` is `LightDark`: excluding it stops the lowering to prefers-color-scheme variables.
	assert.equal(lightningcss.exclude & (1 << 20), 1 << 20)
})
