// The Web Vitals of a page load with the browser's own PerformanceObserver, by the rules of the
// metrics: LCP is the last candidate, CLS the worst burst of shifts and INP the slowest interaction,
// leaving one out for every fifty. Only a page whose load is measured downloads this module.
import type { ClientVitals } from '../../shared/monitoring'

/** A burst of layout shifts ends after a second without any, or after five. */
const SHIFT_GAP_MS = 1000
const SHIFT_WINDOW_MS = 5000
/** Interactions the observer reports, in milliseconds: the browser's own minimum for INP. */
const INTERACTION_THRESHOLD_MS = 40
const INTERACTIONS_PER_OUTLIER = 50
/** The slowest interactions kept, enough to leave out one for every fifty up to 500. */
const MAX_INTERACTIONS = 10

interface LayoutShiftEntry extends PerformanceEntry {
	readonly value: number
	readonly hadRecentInput: boolean
}

interface InteractionEntry extends PerformanceEntry {
	readonly interactionId?: number
}

/**
 * Measures until the page is hidden for the first time and then calls `report` once with what it
 * measured, or never when the browser measures none of them. A page that loads in a hidden tab is
 * left out: its LCP would be the moment the user opened the tab.
 */
export function measureVitals(browser: Window, report: (vitals: Omit<ClientVitals, 'route'>) => void): void {
	const { document } = browser
	const { performance, PerformanceObserver: Observer } = browser as Window & typeof globalThis
	if (document.visibilityState === 'hidden' || typeof Observer !== 'function') return
	const supported = new Set(Observer.supportedEntryTypes ?? [])
	const observers: { readonly observer: PerformanceObserver; readonly read: (entries: PerformanceEntryList) => void }[] = []
	const observe = (type: string, read: (entries: PerformanceEntryList) => void, options: { readonly durationThreshold?: number } = {}): boolean => {
		if (!supported.has(type)) return false
		const observer = new Observer((list) => read(list.getEntries()))
		// `buffered`: what happened before this module loaded counts too.
		observer.observe({ type, buffered: true, ...options } as PerformanceObserverInit)
		observers.push({ observer, read })
		return true
	}

	let lcp: number | undefined
	observe('largest-contentful-paint', (entries) => (lcp = entries.at(-1)?.startTime ?? lcp))

	let cls = 0
	let burst = { start: 0, last: Number.NEGATIVE_INFINITY, value: 0 }
	const measuresShifts = observe('layout-shift', (entries) => {
		for (const { startTime, value, hadRecentInput } of entries as LayoutShiftEntry[]) {
			if (hadRecentInput) continue
			const continues = startTime - burst.last < SHIFT_GAP_MS && startTime - burst.start < SHIFT_WINDOW_MS
			burst = continues ? { start: burst.start, last: startTime, value: burst.value + value } : { start: startTime, last: startTime, value }
			cls = Math.max(cls, burst.value)
		}
	})

	/** The longest event of each interaction, the slowest first. */
	let interactions: { readonly id: number; readonly duration: number }[] = []
	const seen = new Set<number>()
	const readInteractions = (entries: PerformanceEntryList): void => {
		for (const { interactionId: id, duration } of entries as InteractionEntry[]) {
			if (!id) continue
			seen.add(id)
			const longest = Math.max(duration, interactions.find((known) => known.id === id)?.duration ?? 0)
			interactions = [...interactions.filter((known) => known.id !== id), { id, duration: longest }].sort((a, b) => b.duration - a.duration).slice(0, MAX_INTERACTIONS)
		}
	}
	observe('event', readInteractions, { durationThreshold: INTERACTION_THRESHOLD_MS })
	observe('first-input', readInteractions)

	const finish = (): void => {
		document.removeEventListener('visibilitychange', whenHidden)
		browser.removeEventListener('pagehide', finish)
		for (const { observer, read } of observers) {
			read(observer.takeRecords())
			observer.disconnect()
		}
		const count = (performance as Performance & { readonly interactionCount?: number }).interactionCount ?? seen.size
		const inp = interactions[Math.min(Math.floor(count / INTERACTIONS_PER_OUTLIER), interactions.length - 1)]?.duration
		if (lcp === undefined && inp === undefined && !measuresShifts) return
		report({ ...(lcp === undefined ? {} : { lcp }), ...(inp === undefined ? {} : { inp }), ...(measuresShifts ? { cls } : {}) })
	}
	const whenHidden = (): void => {
		if (document.visibilityState === 'hidden') finish()
	}
	document.addEventListener('visibilitychange', whenHidden)
	browser.addEventListener('pagehide', finish)
}
