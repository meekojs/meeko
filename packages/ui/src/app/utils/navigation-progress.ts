// The bar of a navigation (navigation.css) as it really goes: it moves with what each route and each request of
// the page took before, ends only with the real answer and turns red if something fails. The bar that is drawn
// follows the real progress as a spring, so an answer that arrives early speeds it up instead of making it jump.
import type { AppLoad, LoadResult } from '@meekojs/meeko/framework'

import { isClientError } from '@meekojs/meeko/framework'

import type { LoadHistory } from './load-history'

import { createLoadHistory } from './load-history'

/** On `<html>` while the bar is in use: `loading`, or `error` while it shows a failure. */
export const navigationProgressAttribute = 'data-meeko-ui-navigation-progress'

/** What an unknown load is expected to take, and the part of the bar of a navigation before its requests. */
const defaultDuration = 800
const defaultShare = 0.7
/** Where the estimate arrives on time, and how much further it creeps after it without ever reaching the end. */
const onTime = 0.85
const overtime = 0.12
/** The stiffness of the spring, in 1/s, while it loads and once everything arrived. */
const loadingSpeed = 12
const closingSpeed = 24
/** Closer to the end than this, the bar is complete. */
const closeEnough = 0.004
/** The length of the animation that holds the scale, in ms; nobody plays it. */
const scaleSteps = 1000
/** How long a failure stays in view, in ms. */
const errorDuration = 1500

/** What paints the bar. */
export interface NavigationProgressView {
	state(state: 'loading' | 'error' | undefined): void
	/** From 0 to 1. */
	progress(value: number): void
	/** Whether the delay of the bar passed: a navigation that ends before it never shows it. */
	visible(): boolean
	/** Whether the reader asked for less motion: the bar appears whole. */
	still(): boolean
}

export interface NavigationProgressOptions {
	readonly view: NavigationProgressView
	readonly history: LoadHistory
	readonly now: () => number
	readonly frame: (callback: () => void) => void
}

interface TrackedLoad {
	readonly start: number
	readonly expected: number
	ended: boolean
}

interface Run {
	readonly key: string
	readonly navigation: TrackedLoad
	/** The part of the bar that the navigation fills; its requests fill the rest. */
	readonly share: number
	requests: TrackedLoad[]
	/** How long the navigation took, once it commits. */
	committedAfter?: number
	result?: 'done' | 'cancel' | 'error'
	failedAt?: number
	/** The furthest real progress: a request that starts late never takes the bar back. */
	furthest: number
}

function estimate(load: TrackedLoad, now: number): number {
	if (load.ended) return 1
	const ratio = (now - load.start) / load.expected
	return ratio < 1 ? onTime * ratio : onTime + overtime * (1 - Math.exp(1 - ratio))
}

/** An answer such as a 404 or a validation is the page's to explain: it is not a failure of the load. */
function isExpectedAnswer(error: unknown): boolean {
	return isClientError(error) && error.status < 500
}

/** The observer of `app.observeLoads` that moves the bar. */
export function createNavigationProgress({ view, history, now, frame }: NavigationProgressOptions): (load: AppLoad) => ((result: LoadResult, error?: unknown) => void) | undefined {
	let run: Run | undefined
	let position = 0
	let velocity = 0
	let lastFrame = 0
	let scheduled = false

	const track = (load: AppLoad): TrackedLoad => ({ start: now(), expected: Math.max(1, history.expect(load.kind, load.key) ?? defaultDuration), ended: false })

	const schedule = (): void => {
		if (scheduled) return
		scheduled = true
		lastFrame = now()
		frame(step)
	}

	const progressOf = (current: Run, time: number): number => {
		if (current.result) return 1
		if (!current.navigation.ended) return current.share * estimate(current.navigation, time)
		return current.share + ((1 - current.share) * current.requests.reduce((sum, request) => sum + estimate(request, time), 0)) / current.requests.length
	}

	/** A critically damped spring, solved exactly: the same movement at any frame rate. It never goes back. */
	const follow = (target: number, speed: number, seconds: number): void => {
		const previous = position
		const distance = position - target
		const change = (velocity + speed * distance) * seconds
		const decay = Math.exp(-speed * seconds)
		position = Math.min(1, Math.max(previous, target + (distance + change) * decay))
		velocity = Math.max(0, (velocity - speed * change) * decay)
	}

	const finish = (): void => {
		run = undefined
		position = velocity = 0
		view.state(undefined)
	}

	function step(): void {
		scheduled = false
		if (!run) return
		const time = now()
		const seconds = (time - lastFrame) / 1000
		const { result } = run
		if (result && result !== 'error' && !view.visible()) return finish()
		run.furthest = Math.max(run.furthest, progressOf(run, time))
		if (view.still()) position = 1
		else follow(run.furthest, result ? closingSpeed : loadingSpeed, seconds)
		const complete = result !== undefined && 1 - position < closeEnough
		if (complete) position = 1
		view.progress(position)
		if (complete && (run.failedAt === undefined || time - run.failedAt >= errorDuration)) return finish()
		schedule()
	}

	const close = (current: Run, result: NonNullable<Run['result']>): void => {
		current.result = result
		if (result === 'done' && current.failedAt === undefined && current.committedAfter !== undefined) {
			history.record('share', current.key, current.committedAfter / Math.max(1, now() - current.navigation.start))
			history.save()
		}
	}

	const fail = (current: Run): void => {
		current.failedAt ??= now()
		view.state('error')
	}

	/** Closes the bar once the navigation and the requests it started have ended. */
	const settle = (current: Run): void => {
		if (!current.result && current.navigation.ended && current.requests.every((request) => request.ended)) close(current, current.failedAt === undefined ? 'done' : 'error')
	}

	const startNavigation = (load: AppLoad): ((result: LoadResult) => void) => {
		// A redirect goes on from where its navigation left the bar; another navigation starts again.
		if (run?.result !== 'cancel') position = velocity = 0
		const current: Run = { key: load.key, navigation: track(load), share: history.expect('share', load.key) ?? defaultShare, requests: [], furthest: position }
		run = current
		view.state('loading')
		view.progress(position)
		schedule()
		return (result) => {
			if (run !== current) return
			current.navigation.ended = true
			if (result === 'cancel') return close(current, 'cancel')
			if (result === 'error') {
				fail(current)
				return close(current, 'error')
			}
			current.committedAfter = now() - current.navigation.start
			history.record('navigation', load.key, current.committedAfter)
			// What the page awaited is part of the navigation: only what is still loading fills the rest.
			current.requests = current.requests.filter((request) => !request.ended)
			settle(current)
		}
	}

	const startRequest = (load: AppLoad): ((result: LoadResult, error?: unknown) => void) | undefined => {
		const current = run
		// Outside a navigation, a search or a poll shows its own state: the bar is for the page.
		if (!current || current.result || load.refreshing) return undefined
		const request = track(load)
		current.requests.push(request)
		return (result, error) => {
			request.ended = true
			if (result === 'done') history.record('data', load.key, now() - request.start)
			if (run !== current || current.result) return
			if (result === 'error' && current.navigation.ended && !isExpectedAnswer(error)) fail(current)
			settle(current)
		}
	}

	return (load) => (load.kind === 'navigation' ? startNavigation(load) : startRequest(load))
}

/** The bar of `navigation.css`, the `::before` of `<html>`. Its scale is an animation moved by hand: it restyles only that box. */
function documentView(root: HTMLElement): NavigationProgressView {
	let scale: Animation | undefined
	return {
		state(state) {
			if (state) return root.setAttribute(navigationProgressAttribute, state)
			root.removeAttribute(navigationProgressAttribute)
			scale?.cancel()
			scale = undefined
		},
		progress(value) {
			if (!scale) {
				scale = root.animate({ scale: ['0 1', '1 1'] }, { pseudoElement: '::before', duration: scaleSteps, fill: 'both' })
				scale.pause()
			}
			scale.currentTime = value * scaleSteps
		},
		visible: () => globalThis.getComputedStyle(root, '::before').opacity !== '0',
		still: () => globalThis.matchMedia('(prefers-reduced-motion: reduce)').matches,
	}
}

/** The storage of the tab, or `undefined` where the browser blocks it. */
function tabStorage(): Storage | undefined {
	try {
		return globalThis.sessionStorage
	} catch {
		return undefined
	}
}

/** The observer for the document of the page; `undefined` if it cannot animate it, and then the bar of the sheet stays. */
export function documentNavigationProgress(): ReturnType<typeof createNavigationProgress> | undefined {
	const root = typeof document === 'undefined' ? undefined : document.documentElement
	if (typeof root?.animate !== 'function') return undefined
	return createNavigationProgress({
		view: documentView(root),
		history: createLoadHistory(tabStorage()),
		now: () => performance.now(),
		frame: (callback) => void requestAnimationFrame(callback),
	})
}
