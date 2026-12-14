import { ClientError } from '@meekojs/meeko/framework'
import assert from 'node:assert/strict'
import test from 'node:test'

import { createLoadHistory } from '../dist/app/utils/load-history.js'
import { createNavigationProgress } from '../dist/app/utils/navigation-progress.js'

const FRAME_MS = 16
const DELAY_MS = 120

/** A `Storage` in memory. */
function memoryStorage() {
	const values = new Map()
	return { getItem: (key) => values.get(key) ?? null, setItem: (key, value) => void values.set(key, value) }
}

/** The bar with a clock moved by hand: `run(ms)` paints the frames of that time and returns their positions. */
function createBar({ storage = memoryStorage(), still = false } = {}) {
	let now = 0
	let next
	let shownAt
	const bar = { state: undefined, position: 0, states: [] }
	const observe = createNavigationProgress({
		history: createLoadHistory(storage),
		now: () => now,
		frame: (callback) => (next = callback),
		view: {
			state(state) {
				if (state && !bar.state) shownAt = now + DELAY_MS
				bar.state = state
				bar.states.push(state)
			},
			progress: (value) => (bar.position = value),
			visible: () => now >= shownAt,
			still: () => still,
		},
	})
	const run = (duration) => {
		const positions = []
		for (const end = now + duration; now < end;) {
			now += FRAME_MS
			const callback = next
			next = undefined
			callback?.()
			positions.push(bar.position)
		}
		return positions
	}
	const navigate = (key = '/orders') => observe({ kind: 'navigation', key, refreshing: false })
	const request = (key = 'GET /api/orders', refreshing = false) => observe({ kind: 'data', key, refreshing })
	return { bar, run, navigate, request, idle: () => next === undefined }
}

/** The largest step between two frames. */
const largestStep = (positions) => Math.max(...positions.slice(1).map((value, index) => value - positions[index]))
const neverGoesBack = (positions) => positions.every((value, index) => index === 0 || value >= positions[index - 1] - 1e-9)

test('a navigation that ends before the delay never fills the bar', () => {
	const { bar, run, navigate, idle } = createBar()
	const end = navigate()
	run(60)
	end('done')
	run(FRAME_MS)
	assert.equal(bar.state, undefined)
	assert.ok(bar.position < 0.2, `it did not rush to the end: ${bar.position}`)
	run(FRAME_MS)
	assert.ok(idle(), 'no frame is left running')
})

test('the bar waits near the end for a slow answer, and completes only with it', () => {
	const { bar, run, navigate, idle } = createBar()
	const end = navigate()
	const waiting = run(20_000)
	assert.ok(neverGoesBack(waiting))
	assert.ok(bar.position < 0.99, `still waiting: ${bar.position}`)
	end('done')
	const closing = run(600)
	assert.ok(closing.includes(1), 'it fills before it leaves')
	assert.equal(bar.state, undefined)
	assert.ok(idle())
})

test('it learns what a route takes, also after a reload', () => {
	const storage = memoryStorage()
	const first = createBar({ storage })
	const end = first.navigate()
	first.run(4000)
	end('done')
	first.run(600)
	const positionAfterOneSecond = (key) => {
		const { bar, run, navigate } = createBar({ storage })
		navigate(key)
		run(1000)
		return bar.position
	}
	assert.ok(positionAfterOneSecond('/orders') < 0.35, 'a quarter of the four seconds it took')
	assert.ok(createLoadHistory(storage).expect('navigation', '/other') > 3000, 'an unknown route expects the average')
})

test('the requests that the page starts continue the bar without jumps or steps back', () => {
	const { bar, run, navigate, request } = createBar()
	const endNavigation = navigate()
	const positions = run(400)
	const requests = [request('GET /api/a'), request('RPC b.list'), request('GET /api/c')]
	endNavigation('done')
	for (const end of requests) {
		positions.push(...run(150))
		assert.equal(bar.state, 'loading')
		end('done')
	}
	positions.push(...run(600).filter((value) => value > 0))
	assert.ok(neverGoesBack(positions.slice(0, positions.indexOf(1) + 1)))
	assert.ok(largestStep(positions) < 0.12, `no jump: ${largestStep(positions)}`)
	assert.equal(bar.state, undefined)
})

test('requests without a navigation, and those that only refresh, leave the bar alone', () => {
	const { bar, run, navigate, request } = createBar()
	assert.equal(request(), undefined)
	assert.equal(bar.state, undefined)
	const end = navigate()
	run(300)
	assert.equal(request('GET /api/orders', true), undefined)
	end('done')
	run(600)
	assert.equal(bar.state, undefined)
})

const offline = new TypeError('Failed to fetch')
for (const [name, error, fails] of [
	['the network fails', offline, true],
	['the server fails', new ClientError('BOOM', 503), true],
	['the server answers 422', new ClientError('INVALID_INPUT', 422), false],
]) {
	test(`${fails ? 'the bar turns red' : 'the bar keeps its color'} when ${name} in a request of the page`, () => {
		const { bar, run, navigate, request } = createBar()
		const endNavigation = navigate()
		run(300)
		const endRequest = request()
		endNavigation('done')
		run(100)
		endRequest('error', error)
		run(800)
		assert.equal(bar.states.includes('error'), fails)
		assert.equal(bar.state, fails ? 'error' : undefined, 'a failure stays in view for a while')
		run(1000)
		assert.equal(bar.state, undefined)
	})
}

test('a navigation that fails before the delay still shows it, and a new one starts again', () => {
	const { bar, run, navigate } = createBar()
	navigate()('error', offline)
	run(500)
	assert.equal(bar.state, 'error')
	assert.equal(bar.position, 1)
	navigate('/retry')
	assert.equal(bar.state, 'loading')
	assert.equal(bar.position, 0)
})

test('the end of a navigation that another one replaced does not touch the bar of the new one', () => {
	const { bar, run, navigate } = createBar()
	const endFirst = navigate('/first')
	run(300)
	navigate('/second')
	endFirst('cancel')
	run(100)
	assert.equal(bar.state, 'loading')
	assert.ok(bar.position < 0.2)
})

test('a redirect goes on from where the bar was', () => {
	const { bar, run, navigate } = createBar()
	const end = navigate('/old')
	run(500)
	const before = bar.position
	end('cancel')
	navigate('/new')
	assert.ok(neverGoesBack([before, ...run(300)]))
})

test('with reduced motion the bar is whole from the start', () => {
	const { run, navigate } = createBar({ still: true })
	navigate()
	assert.ok(run(300).every((value) => value === 1))
})

test('a blocked or corrupt storage starts an empty history', () => {
	const blocked = {
		getItem() {
			throw new Error('blocked')
		},
		setItem() {
			throw new Error('blocked')
		},
	}
	for (const storage of [undefined, blocked, { ...memoryStorage(), getItem: () => '{"a":1}' }, { ...memoryStorage(), getItem: () => '[["navigation:/a","x"],3]' }]) {
		const history = createLoadHistory(storage)
		assert.equal(history.expect('navigation', '/a'), undefined)
		history.record('navigation', '/a', 10)
		history.save()
		assert.equal(history.expect('navigation', '/a'), 10)
	}
})
