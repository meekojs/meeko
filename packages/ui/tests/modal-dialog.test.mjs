import { createRoot, signal } from '@meekojs/meeko'
import assert from 'node:assert/strict'
import test from 'node:test'

import { mountModalDialog } from '../dist/app/utils/modal-dialog.js'

/** The part of a `<dialog>` that `mountModalDialog` touches: events, attributes, `open` and the modal methods. */
function fakeDialog() {
	const events = new EventTarget()
	const attributes = new Map()
	const dialog = {
		open: false,
		style: { setProperty() {}, removeProperty() {} },
		ownerDocument: { querySelectorAll: () => [dialog].filter((element) => element.hasAttribute('data-meeko-ui-modal-order')) },
		addEventListener: (...args) => events.addEventListener(...args),
		removeEventListener: (...args) => events.removeEventListener(...args),
		dispatchEvent: (event) => events.dispatchEvent(event),
		getAttribute: (name) => attributes.get(name) ?? null,
		hasAttribute: (name) => attributes.has(name),
		setAttribute: (name, value) => attributes.set(name, String(value)),
		removeAttribute: (name) => attributes.delete(name),
		toggleAttribute: (name, force) => (force ? attributes.set(name, '') : attributes.delete(name)),
		getBoundingClientRect: () => ({ left: 0, right: 100, top: 0, bottom: 100 }),
		showModal() {
			dialog.open = true
		},
		close() {
			dialog.open = false
			events.dispatchEvent(new Event('close'))
		},
	}
	return dialog
}

/** A mounted dialog that the model keeps open; `dismissed` collects what `dismiss` receives. */
function mount(options) {
	const dialog = fakeDialog()
	const dismissed = []
	let controller
	let open
	createRoot(() => {
		open = signal(true)
		controller = mountModalDialog(dialog, open, options, (reason) => {
			dismissed.push(reason)
			open.value = false
		})
	})
	return { dialog, controller, dismissed, open }
}

const tick = () => new Promise((done) => setImmediate(done))
const escape = (dialog) => dialog.dispatchEvent(new Event('cancel', { cancelable: true }))

test('Escape and an explicit request dismiss as before when there is no beforeDismiss', () => {
	const { dialog, dismissed } = mount({})
	escape(dialog)
	assert.deepEqual(dismissed, ['escape'])
	const second = mount({})
	second.controller.request('button')
	assert.deepEqual(second.dismissed, ['button'])
})

test('beforeDismiss returning false keeps the dialog open for Escape and the button, with the reason it is asked', () => {
	const asked = []
	const { dialog, controller, dismissed, open } = mount({ beforeDismiss: (reason) => (asked.push(reason), false) })
	escape(dialog)
	controller.request('button')
	assert.deepEqual(asked, ['escape', 'button'])
	assert.deepEqual(dismissed, [])
	assert.equal(open.value, true)
	assert.equal(dialog.open, true)
})

test('beforeDismiss answering true or nothing lets the dismissal through', () => {
	const allowed = mount({ beforeDismiss: () => true })
	escape(allowed.dialog)
	assert.deepEqual(allowed.dismissed, ['escape'])
	const silent = mount({ beforeDismiss: () => undefined })
	silent.controller.request('button')
	assert.deepEqual(silent.dismissed, ['button'])
})

test('an asynchronous beforeDismiss waits for its answer and ignores requests meanwhile', async () => {
	let answer
	let asked = 0
	const { dialog, controller, dismissed, open } = mount({
		beforeDismiss: () => {
			asked++
			return new Promise((done) => (answer = done))
		},
	})
	escape(dialog)
	controller.request('button')
	assert.equal(asked, 1, 'a second request does not ask again')
	assert.deepEqual(dismissed, [])
	answer(true)
	await tick()
	assert.deepEqual(dismissed, ['escape'])
	assert.equal(open.value, false)
	// The question is free again after the answer.
	const next = mount({ beforeDismiss: () => Promise.resolve(false) })
	escape(next.dialog)
	await tick()
	next.controller.request('button')
	await tick()
	assert.deepEqual(next.dismissed, [])
})

test('a close that the browser does not let Escape prevent is asked after it and undone on a veto', async () => {
	const forced = (dialog) => {
		dialog.dispatchEvent(new Event('cancel', { cancelable: false }))
		dialog.close()
	}
	const vetoed = mount({ beforeDismiss: () => false })
	forced(vetoed.dialog)
	assert.equal(vetoed.dialog.open, true, 'opened again')
	assert.equal(vetoed.open.value, true)
	assert.deepEqual(vetoed.dismissed, [])
	const allowed = mount({ beforeDismiss: () => true })
	forced(allowed.dialog)
	assert.equal(allowed.dialog.open, false)
	assert.deepEqual(allowed.dismissed, ['escape'], 'dismissed by Escape, not as a native close')
	const later = mount({ beforeDismiss: () => Promise.resolve(false) })
	forced(later.dialog)
	await tick()
	assert.equal(later.dialog.open, true, 'an asynchronous veto opens it again too')
})

test('the model closes the dialog without asking, and the native close is not asked', () => {
	let asked = 0
	const { dialog, dismissed, open } = mount({ beforeDismiss: () => (asked++, false) })
	open.value = false
	assert.equal(asked, 0)
	assert.deepEqual(dismissed, [])
	const native = mount({ beforeDismiss: () => (asked++, false) })
	native.dialog.close()
	assert.equal(asked, 0)
	assert.deepEqual(native.dismissed, ['native'])
	assert.equal(dialog.open, false)
})
