import assert from 'node:assert/strict'
import test from 'node:test'

import { swipeAxis, swipeDismisses, swipeOffset, swipeSign, swipeSpeed } from '../dist/app/utils/swipe.js'

test('the edge an element leaves through is a side of the screen that depends on the direction of the text', () => {
	for (const [edge, rtl, sign] of [
		['end', false, 1],
		['end', true, -1],
		['start', false, -1],
		['start', true, 1],
	])
		assert.equal(swipeSign(edge, rtl), sign, `${edge} ${rtl ? 'rtl' : 'ltr'}`)
})

test('a drag waits for a small margin and then belongs to the dominant axis, a tie going to the browser', () => {
	for (const [dx, dy, axis] of [
		[0, 0, 'pending'],
		[5, 5, 'pending'],
		[-7, 3, 'pending'],
		[12, 3, 'horizontal'],
		[-12, 3, 'horizontal'],
		[3, -12, 'vertical'],
		[10, 10, 'vertical'],
	])
		assert.equal(swipeAxis(dx, dy), axis, `${dx},${dy}`)
})

test('only the movement toward the edge counts: the way back is no movement', () => {
	for (const [dx, sign, offset] of [
		[40, 1, 40],
		[-40, 1, 0],
		[-40, -1, 40],
		[40, -1, 0],
		[0, -1, 0],
	])
		assert.equal(swipeOffset(dx, sign), offset, `${dx} toward ${sign}`)
})

test('the speed is the one of the last moments, toward the edge', () => {
	const flick = [
		{ x: 0, t: 0 },
		{ x: 5, t: 80 },
		{ x: 25, t: 130 },
		{ x: 60, t: 160 },
	]
	for (const [points, sign, speed] of [
		[flick, 1, 55 / 80],
		[flick, -1, -55 / 80],
		// It stopped before it was let go: nothing is left of the speed.
		[[...flick, { x: 60, t: 400 }], 1, 0],
		[[{ x: 10, t: 5 }], 1, 0],
		[[], 1, 0],
	])
		assert.equal(swipeSpeed(points, sign), speed)
})

test('letting go dismisses past 40% of the width, or after a fast flick of a minimum length', () => {
	for (const [distance, speed, dismissed, why] of [
		[160, 0, true, 'past the threshold'],
		[159, 0, false, 'short and slow'],
		[60, 0.8, true, 'a flick'],
		[60, 0.3, false, 'too slow'],
		[10, 2, false, 'a tremor is not a flick'],
		[0, 3, false, 'no distance, however fast'],
		[300, -1, true, 'far enough, even if it turns back at the end'],
	])
		assert.equal(swipeDismisses(distance, 400, speed), dismissed, why)
})
