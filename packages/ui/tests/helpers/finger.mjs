/**
 * A finger on the page, through the protocol of Chromium (Playwright has no drag with a touch): touch events that the
 * browser turns into pointer events, scrolls and clicks as it does with a hand. Only in Chromium.
 *
 * The events carry their own time, from a clock that only this finger moves, so that the speed of a flick does not
 * depend on how long the protocol takes: `slide` advances it `frame` ms with every step, `hold` advances it without
 * moving, and `rest` also waits that long in the page, for what has a timer of its own.
 */
export async function finger(tab, frame = 16) {
	const session = await tab.context().newCDPSession(tab)
	let clock = Date.now() / 1000
	const send = (type, touchPoints, elapsed = 0) => {
		clock += elapsed / 1000
		return session.send('Input.dispatchTouchEvent', { type, touchPoints, timestamp: clock })
	}
	const point = (x, y, id = 0) => ({ x, y, id })
	const rest = async (ms) => {
		await tab.evaluate(
			(wait) =>
				new Promise((done) => {
					const start = globalThis.performance.now()
					const tick = () => (globalThis.performance.now() - start >= wait ? done() : globalThis.requestAnimationFrame(tick))
					tick()
				}),
			ms,
		)
		clock += ms / 1000
	}
	/** The browser delivers the moves a frame at a time: this waits for the last ones, without moving the finger's clock. */
	const delivered = () => tab.evaluate(() => new Promise((done) => globalThis.requestAnimationFrame(() => globalThis.requestAnimationFrame(() => done()))))
	const slide = async (from, to, steps = 6) => {
		for (let step = 1; step <= steps; step++) {
			await send('touchMove', [point(from.x + ((to.x - from.x) * step) / steps, from.y + ((to.y - from.y) * step) / steps)], frame)
		}
		await delivered()
	}
	const down = (x, y) => {
		// A gesture that starts in the past is not scrolled by the browser.
		clock = Math.max(clock, Date.now() / 1000)
		return send('touchStart', [point(x, y)])
	}
	/**
	 * Drags from `from` by `step` px a frame, vertically, until the page says it has scrolled (`scrolled` runs in it). A busy
	 * browser starts to scroll late and swallows the first moves, so a fixed number of them may not get anywhere. Before the
	 * finger would leave the screen it lifts and starts again from `from`, as a hand does: a move off the screen scrolls nothing.
	 */
	const scroll = async (from, step, scrolled, limit = 100) => {
		const height = tab.viewportSize()?.height ?? Number.POSITIVE_INFINITY
		for (let count = 1, offset = 1; count <= limit && !(await tab.evaluate(scrolled)); count++, offset++) {
			await rest(frame)
			const y = from.y + step * offset
			if (y < 1 || y > height - 1) {
				await send('touchEnd', [], frame)
				await down(from.x, from.y)
				offset = 0
				continue
			}
			await send('touchMove', [point(from.x + 4, y)])
		}
	}
	return {
		down,
		slide,
		scroll,
		/** Lets `ms` go by on the finger's clock without moving, or lifting it. */
		hold: (ms) => {
			clock += ms / 1000
		},
		up: () => send('touchEnd', [], frame),
		/** A second finger lands while the first is at `first`. */
		another: (first, x, y) => send('touchStart', [point(first.x, first.y), point(x, y, 1)], frame),
		rest,
	}
}
