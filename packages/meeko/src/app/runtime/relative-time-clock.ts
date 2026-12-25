import { createContext, provide, signal } from '../../core/reactivity'

const SECOND = 1_000
const MINUTE = 60 * SECOND

/** `lang` of `<html>` that the server is writing, so SSR and browser format in the same language. */
export const documentLangKey = /*#__PURE__*/ createContext<string>('Meeko document lang')

export function provideDocumentLang(lang: string | undefined): void {
	if (lang) provide(documentLangKey, lang)
}

/** «Now» of the mounted relative times; it only moves while one of them exists. */
export const now = /*#__PURE__*/ signal(0)

/** One mounted relative time: the date it shows, in milliseconds. */
export interface Watched {
	time: number
}

const watched = new Set<Watched>()
let timer: ReturnType<typeof setTimeout> | undefined
let period = 0
let page: Document | undefined

/** Every second while a date is less than a minute away, every minute otherwise (also an invalid date). */
const periodFor = (time: number): number => (Math.abs(Date.now() - time) < MINUTE ? SECOND : MINUTE)

function stop(): void {
	clearTimeout(timer)
	timer = undefined
}

/** Keeps the single shared timer at least as frequent as `wanted`; a hidden page has none. */
function schedule(wanted: number): void {
	if (page?.hidden || (timer !== undefined && period <= wanted)) return
	stop()
	period = wanted
	timer = setTimeout(tick, wanted)
}

function tick(): void {
	stop()
	now.value = Date.now()
	let wanted = MINUTE
	for (const entry of watched) wanted = Math.min(wanted, periodFor(entry.time))
	if (watched.size) schedule(wanted)
}

function visibilityChanged(): void {
	if (page?.hidden) stop()
	else tick()
}

/** Refreshes a clock that was left behind; recent enough is kept, so mounting a list updates once. */
export function syncClock(): void {
	if (Date.now() - now.value >= SECOND) now.value = Date.now()
}

/** Starts, or speeds up, the timer for `entry`, again whenever its date changes. */
export function watchTime(entry: Watched, document: Document | undefined): void {
	if (!watched.size && document) {
		page = document
		page.addEventListener('visibilitychange', visibilityChanged)
	}
	watched.add(entry)
	schedule(periodFor(entry.time))
}

export function unwatchTime(entry: Watched): void {
	if (!watched.delete(entry) || watched.size) return
	stop()
	page?.removeEventListener('visibilitychange', visibilityChanged)
	page = undefined
}
