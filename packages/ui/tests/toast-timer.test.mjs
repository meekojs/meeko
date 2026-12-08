import assert from 'node:assert/strict'
import test from 'node:test'

import { createToastTimer, toastDefaultDuration, toastDuration, toastLongDuration } from '../dist/app/utils/toast-timer.js'

/** A page whose visibility the test changes, as the browser does with its tab. */
function page() {
	const events = new EventTarget()
	return {
		hidden: false,
		addEventListener: (...args) => events.addEventListener(...args),
		removeEventListener: (...args) => events.removeEventListener(...args),
		show(hidden) {
			this.hidden = hidden
			events.dispatchEvent(new Event('visibilitychange'))
		},
	}
}

/** A timer on a clock that the test moves, and how many times it expired. */
function timer(t, duration, source = page()) {
	t.mock.timers.enable({ apis: ['setTimeout', 'Date'] })
	let expired = 0
	return { source, expired: () => expired, timer: createToastTimer(duration, () => expired++, source) }
}

test('a toast expires after its duration', (t) => {
	const { expired } = timer(t, 5000)
	t.mock.timers.tick(4999)
	assert.equal(expired(), 0)
	t.mock.timers.tick(1)
	assert.equal(expired(), 1)
})

test('while the page is hidden the timer waits, and it resumes with what was left', (t) => {
	const { source, expired } = timer(t, 5000)
	t.mock.timers.tick(3000)
	source.show(true)
	t.mock.timers.tick(60_000)
	assert.equal(expired(), 0, 'a hidden tab does not spend the time')
	source.show(false)
	t.mock.timers.tick(1999)
	assert.equal(expired(), 0)
	t.mock.timers.tick(1)
	assert.equal(expired(), 1, 'the 2000 ms left')
})

test('a toast mounted in a hidden page starts its time when the page is shown', (t) => {
	const hidden = page()
	hidden.hidden = true
	const { expired } = timer(t, 1000, hidden)
	t.mock.timers.tick(5000)
	assert.equal(expired(), 0)
	hidden.show(false)
	t.mock.timers.tick(1000)
	assert.equal(expired(), 1)
})

test('the pointer and the focus hold it together with the page: it runs only when nothing holds it', (t) => {
	const { source, timer: toast, expired } = timer(t, 1000)
	toast.hold('pointer', true)
	toast.hold('focus', true)
	source.show(true)
	source.show(false)
	t.mock.timers.tick(5000)
	assert.equal(expired(), 0)
	toast.hold('pointer', false)
	t.mock.timers.tick(5000)
	assert.equal(expired(), 0, 'the focus still holds it')
	toast.hold('focus', false)
	t.mock.timers.tick(1000)
	assert.equal(expired(), 1)
})

test('a duration of zero never expires', (t) => {
	const { timer: toast, expired } = timer(t, 0)
	toast.hold('pointer', true)
	toast.hold('pointer', false)
	t.mock.timers.tick(60_000)
	assert.equal(expired(), 0)
})

test('dispose cancels a pending expiry and releases the page', (t) => {
	const { source, timer: toast, expired } = timer(t, 1000)
	toast.dispose()
	source.show(true)
	source.show(false)
	t.mock.timers.tick(5000)
	assert.equal(expired(), 0)
})

test('the default duration is longer with actions or a danger color, and an explicit duration always wins', () => {
	const cases = [
		[{}, toastDefaultDuration],
		[{ color: 'success' }, toastDefaultDuration],
		[{ color: 'danger' }, toastLongDuration],
		[{ actions: {} }, toastLongDuration],
		[{ color: 'danger', actions: {}, duration: 2000 }, 2000],
		[{ actions: {}, duration: 0 }, 0],
		[{ duration: -5 }, 0],
	]
	for (const [source, expected] of cases) assert.equal(toastDuration(source), expected, JSON.stringify(source))
	assert.equal(toastDefaultDuration, 5000)
	assert.equal(toastLongDuration, 10_000)
})
