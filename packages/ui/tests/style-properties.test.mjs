import assert from 'node:assert/strict'
import test from 'node:test'

import { onStyleRewrite, writeStyleProperty } from '../dist/app/utils/style-properties.js'

/** An element with the part of CSSOM that the helpers use, and the count of its writes. */
function fakeElement() {
	const values = new Map()
	const element = {
		writes: 0,
		style: {
			getPropertyValue: (name) => values.get(name) ?? '',
			setProperty(name, value) {
				element.writes++
				values.set(name, value)
			},
			removeProperty(name) {
				element.writes++
				values.delete(name)
			},
		},
		/** What `setAttribute('style', …)` does to the properties that a script wrote. */
		rewrite: (css) => {
			values.clear()
			for (const declaration of css.split(';').filter(Boolean)) values.set(...declaration.split(':').map((part) => part.trim()))
		},
	}
	return element
}

test('writeStyleProperty writes, changes and removes a custom property, and leaves an equal one alone', () => {
	const element = fakeElement()
	writeStyleProperty(element, '--popover-offset', '8px')
	writeStyleProperty(element, '--popover-offset', '8px')
	assert.equal(element.writes, 1, 'the same value is not written again: its own write would call the observer for ever')
	writeStyleProperty(element, '--popover-offset', '12px')
	assert.equal(element.style.getPropertyValue('--popover-offset'), '12px')
	writeStyleProperty(element, '--popover-offset', null)
	writeStyleProperty(element, '--popover-offset', null)
	assert.equal(element.style.getPropertyValue('--popover-offset'), '')
	assert.equal(element.writes, 3)
})

test('the properties of a script survive a rewrite of the style attribute, as a change of `surface` does', () => {
	const observers = []
	globalThis.MutationObserver = class {
		constructor(callback) {
			this.callback = callback
			this.options = undefined
			this.connected = false
			observers.push(this)
		}
		observe(element, options) {
			this.connected = true
			this.options = options
		}
		disconnect() {
			this.connected = false
		}
	}
	try {
		const element = fakeElement()
		const place = () => writeStyleProperty(element, '--popover-offset', '8px')
		place()
		const release = onStyleRewrite(element, place)
		const [observer] = observers
		assert.deepEqual(observer.options, { attributes: true, attributeFilter: ['style'] }, 'only the style attribute')
		// <UIPopover surface="…"> binds the style: a new surface is a new attribute, without the offset.
		element.rewrite('--ui-surface-source: #7c3aed')
		assert.equal(element.style.getPropertyValue('--popover-offset'), '')
		observer.callback()
		assert.equal(element.style.getPropertyValue('--popover-offset'), '8px', 'put back')
		assert.equal(element.style.getPropertyValue('--ui-surface-source'), '#7c3aed', 'and the surface stays')
		const writes = element.writes
		observer.callback()
		assert.equal(element.writes, writes, 'a second call has nothing to put back')
		release()
		assert.equal(observer.connected, false)
	} finally {
		delete globalThis.MutationObserver
	}
})

test('without MutationObserver there is nothing to watch and nothing to release', () => {
	assert.equal(typeof MutationObserver, 'undefined')
	assert.doesNotThrow(() => onStyleRewrite(fakeElement(), () => {})())
})
