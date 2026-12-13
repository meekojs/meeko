import assert from 'node:assert/strict'
import test from 'node:test'

import { createDeprecationWarner } from '../dist/app/utils/deprecated.js'

/** A warner that writes to a list and whose "development mode" the test flips. */
function warner(enabled = true) {
	const messages = []
	const mode = { enabled }
	const warn = createDeprecationWarner({ enabled: () => mode.enabled, warn: (message) => messages.push(message) })
	return { warn, messages, mode }
}

test('a deprecated prop warns with the component, the old name and the replacement', () => {
	const { warn, messages } = warner()
	warn('UIButton', 'ariaLabel', 'label', 'Cerrar')
	assert.equal(messages.length, 1)
	assert.match(messages[0], /`ariaLabel` prop of <UIButton> is deprecated: use `label`.*3\.0/)
})

test('a deprecated prop warns once per component and prop, not once per instance', () => {
	const { warn, messages } = warner()
	warn('UIButton', 'ariaLabel', 'label', 'a')
	warn('UIButton', 'ariaLabel', 'label', 'b')
	warn('UIToggle', 'ariaLabel', 'label', 'c')
	assert.equal(messages.length, 2)
})

test('it does not warn when the prop was not passed or outside development', () => {
	const { warn, messages, mode } = warner()
	warn('UIButton', 'ariaLabel', 'label', undefined)
	mode.enabled = false
	warn('UIButton', 'ariaLabel', 'label', 'Cerrar')
	assert.deepEqual(messages, [])
})
