import { signal } from '@meekojs/meeko'
import assert from 'node:assert/strict'
import test from 'node:test'

import { hydrateGroup } from './helpers/group-render.mjs'

const composable = JSON.stringify(new URL('../dist/app/composables/useScrolled.js', import.meta.url).href)

/** Hydrates a page that shows `useScrolled(...)` as `data-scrolled` of its <p>, with a sentinel <span> when `target` is given. */
function page(context, call, { sentinel = false } = {}) {
	return hydrateGroup(context, [], `<p bind:data-scrolled="String(scrolled.value)"></p>${sentinel ? '<span ref:top if:when="true"></span>' : ''}`, {
		script: `import { useScrolled } from ${composable}; ${sentinel ? 'const top = useElementRef("top");' : ''} const scrolled = ${call}`,
	})
}

/** A fake `IntersectionObserver` that records what it observes, and a fake `window` that records its scroll listener. */
function fakeBrowser(context) {
	const observers = []
	const listeners = new Set()
	const fakeWindow = { scrollY: 0, addEventListener: (_, fn) => listeners.add(fn), removeEventListener: (_, fn) => listeners.delete(fn) }
	const previous = { IntersectionObserver: globalThis.IntersectionObserver, window: globalThis.window }
	globalThis.IntersectionObserver = class {
		constructor(callback) {
			this.callback = callback
			this.observed = []
			this.disconnected = false
			observers.push(this)
		}
		observe(element) {
			this.observed.push(element)
		}
		disconnect() {
			this.disconnected = true
		}
	}
	globalThis.window = fakeWindow
	context.after(() => Object.assign(globalThis, previous))
	return { observers, listeners, fakeWindow }
}

test('useScrolled with a sentinel is true while the sentinel is out of view, and stops observing when released', async (context) => {
	const { observers } = fakeBrowser(context)
	const { root, release } = await page(context, 'useScrolled(() => top.value)', { sentinel: true })
	const paragraph = root.querySelector('p')
	assert.equal(paragraph.getAttribute('data-scrolled'), 'false')
	assert.equal(observers.length, 1)
	assert.equal(observers[0].observed[0].tagName, 'SPAN')
	observers[0].callback([{ isIntersecting: false }])
	assert.equal(paragraph.getAttribute('data-scrolled'), 'true')
	observers[0].callback([{ isIntersecting: true }])
	assert.equal(paragraph.getAttribute('data-scrolled'), 'false')
	release()
	assert.equal(observers[0].disconnected, true)
})

test('useScrolled without a target follows the window scroll past the threshold, and stops listening when released', async (context) => {
	const { listeners, fakeWindow } = fakeBrowser(context)
	const { root, release } = await page(context, 'useScrolled(undefined, { threshold: 10 })')
	const paragraph = root.querySelector('p')
	assert.equal(listeners.size, 1)
	fakeWindow.scrollY = 10
	for (const listener of listeners) listener()
	assert.equal(paragraph.getAttribute('data-scrolled'), 'false', 'the threshold itself is not scrolled yet')
	fakeWindow.scrollY = 11
	for (const listener of listeners) listener()
	assert.equal(paragraph.getAttribute('data-scrolled'), 'true')
	release()
	assert.equal(listeners.size, 0)
})

test('useScrolled observes nothing while `enabled` is false and starts when it turns true', async (context) => {
	const { observers } = fakeBrowser(context)
	const enabled = signal(false)
	globalThis.enabledForTest = enabled
	context.after(() => delete globalThis.enabledForTest)
	const { release } = await page(context, 'useScrolled(() => top.value, { enabled: () => globalThis.enabledForTest.value })', { sentinel: true })
	assert.equal(observers.length, 0)
	enabled.value = true
	assert.equal(observers.length, 1)
	enabled.value = false
	assert.equal(observers[0].disconnected, true)
	release()
})
