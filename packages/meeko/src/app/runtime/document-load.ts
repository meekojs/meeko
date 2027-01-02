import type { PageStylesheets } from './stylesheets'

import { createContext } from '../../core/reactivity'

/** Where, in `sessionStorage`, a tab remembers its recovery loads: a JSON list of `[url, time]`. */
const RELOAD_KEY = 'meeko:document-html-reload'

/** A reload this recent for the same URL did not help: another one would only repeat it. */
const RELOAD_WINDOW_MS = 60_000

/** How many URLs a tab may have reloaded within `RELOAD_WINDOW_MS`, which bounds what it stores. */
const RELOAD_LIMIT = 32

/** The reloads stored by this tab. Anything else in that key, damaged or not, counts as none. */
function storedReloads(stored: string | null): ReadonlyArray<readonly [string, number]> {
	try {
		const reloads: unknown = JSON.parse(stored ?? '[]')
		const valid = Array.isArray(reloads) && reloads.every((reload: unknown) => Array.isArray(reload) && typeof reload[0] === 'string' && Number.isFinite(reload[1]))
		return valid ? (reloads as Array<[string, number]>) : []
	} catch {
		return []
	}
}

/** The recovery loads of this tab within the window, or `undefined` when `url` may not have another one. */
function loadsBefore(browser: Window, url: string, now: number): ReadonlyArray<readonly [string, number]> | undefined {
	// A time ahead of the clock says nothing about this window: the clock went back.
	const recent = storedReloads(browser.sessionStorage.getItem(RELOAD_KEY)).filter(([, time]) => time <= now && now - time < RELOAD_WINDOW_MS)
	return recent.length >= RELOAD_LIMIT || recent.some(([claimed]) => claimed === url) ? undefined : recent
}

/** Whether {@link claimDocumentLoad} would give `url` its recovery load now. */
export function canClaimDocumentLoad(browser: Window, url: string): boolean {
	try {
		return loadsBefore(browser, url, Date.now()) !== undefined
	} catch {
		return false
	}
}

/**
 * Claims the only recovery load `url` may have in `RELOAD_WINDOW_MS`, which keeps a page whose value differs
 * in every response from reloading forever, also when the tab visits other URLs in between. A failed
 * attempt does not renew it. Without storage the reload cannot be counted, so it is refused; with
 * `RELOAD_LIMIT` URLs in the window too, since forgetting one would give it another reload.
 */
export function claimDocumentLoad(browser: Window, url: string): boolean {
	try {
		const now = Date.now()
		const recent = loadsBefore(browser, url, now)
		if (!recent) return false
		browser.sessionStorage.setItem(RELOAD_KEY, JSON.stringify([...recent, [url, now]]))
		return true
	} catch {
		return false
	}
}

/** How long a document load may take to replace the page before it is given up. */
export const LOAD_GRACE_MS = 10_000

/** What shows that someone uses the page while the document that would replace it is on its way. */
const USES = ['pointerdown', 'keydown', 'input'] as const

/** A load of the current URL as a new document, which nobody asked for: the page stays usable until it comes. */
export interface DocumentLoad {
	/** Resolves if the new document is not coming, and this one stays. */
	readonly settled: Promise<void>
	/** Keeps this document. */
	cancel(): void
}

/**
 * Loads the current URL as a new document. It gives up, and this document stays as it was, when someone
 * uses the page or leaves it meanwhile, since the new one would take away what they are doing; when
 * `mayLeave` says no; and when the server has no better page or takes more than `LOAD_GRACE_MS`.
 *
 * The document is requested first with `fetch`: a copy in the HTTP cache, which names the files that are
 * gone, would come back otherwise. `reload()` skips that copy too, but it would repeat the POST that this
 * document may answer, and no browser tells whether it does.
 */
export function loadDocumentAgain(browser: Window & Pick<typeof globalThis, 'fetch'>, mayLeave: () => boolean): DocumentLoad {
	const { location, history } = browser
	const { href, pathname, search, hash } = location
	const control = new AbortController()
	const { signal } = control
	let settle!: () => void
	const settled = new Promise<void>((resolve) => (settle = resolve))
	/** The browser is already loading the document. */
	let leaving = false
	/** The URL that this entry has while the document loads, when it is not its own. */
	let provisional: string | undefined
	const cancel = (): void => {
		if (signal.aborted) return
		control.abort()
		browser.clearTimeout(timer)
		if (leaving) browser.stop()
		if (provisional !== undefined && location.href === provisional) history.replaceState(history.state, '', href)
		settle()
	}
	const timer = browser.setTimeout(cancel, LOAD_GRACE_MS)
	for (const use of USES) browser.addEventListener(use, cancel, { capture: true, passive: true, signal })
	// Another load that the page starts goes first.
	browser.addEventListener('beforeunload', () => void (leaving || cancel()), { signal })
	browser.addEventListener(
		'pagehide',
		() => {
			control.abort()
			browser.clearTimeout(timer)
			// Only the back/forward cache brings this document back.
			browser.addEventListener('pageshow', settle, { once: true })
		},
		{ signal },
	)
	const request = async (): Promise<void> => {
		const response = await browser.fetch(href, { cache: 'reload', credentials: 'same-origin', redirect: 'manual', headers: { accept: 'text/html' }, signal })
		const useful = response.status < 500 && response.status !== 204 && response.status !== 205
		// The browser keeps a copy only of a complete answer. One that it may not keep is requested again.
		if (useful && !/\bno-store\b/.test(response.headers.get('cache-control') ?? '')) await response.arrayBuffer()
		else void response.body?.cancel()
		if (signal.aborted) return
		if (!useful || !mayLeave()) return cancel()
		leaving = true
		// Loading the same URL with a fragment would only scroll to it.
		if (hash) {
			history.replaceState(history.state, '', `${pathname}${search ? `${search}&` : '?'}`)
			provisional = location.href
		}
		location.replace(href)
	}
	request().catch(cancel)
	return { settled, cancel }
}

/**
 * How each browser words a module that could not be downloaded, and Vite one whose styles could not.
 * There is no code or class to check: they are plain `TypeError` or `Error` objects.
 */
const MISSING_MODULE = /^(?:Failed to fetch dynamically imported module|error loading dynamically imported module|Importing a module script failed)/i
const MISSING_STYLES = /^Unable to (?:preload CSS for|load the stylesheet) /

/**
 * Whether `error` is an `import()` whose file could not be downloaded, as happens to a tab opened
 * before a deployment that replaced the hashed files. A module that throws while it runs is not.
 */
export function isMissingChunk(error: unknown): boolean {
	return isMissingStylesheet(error) || (error instanceof Error && MISSING_MODULE.test(error.message))
}

/** Whether `error` is of a stylesheet that did not load: an `import()` that Vite rejected, or one of the document. */
export function isMissingStylesheet(error: unknown): boolean {
	return error instanceof Error && MISSING_STYLES.test(error.message)
}

/**
 * Loads the modules of the pages and layouts; `canReload` says whether a new document may bring what is
 * missing. A stylesheet that did not load is asked for again. If it does not come either, the module is
 * only worth failing for while a new document may bring it; otherwise the page goes on without that
 * style, and `report` hears about it. Vite asks for each stylesheet once per document, so a second
 * import gives the module without waiting for its styles. For the same reason, any page may need a
 * stylesheet that failed for another one, such as a page that was only prefetched.
 */
export function createPageLoader<M>(load: (file: string) => Promise<M>, stylesheets: PageStylesheets, report: (error: unknown) => void): (file: string, canReload: () => boolean) => Promise<M> {
	/** The modules known to need a stylesheet that is missing. */
	const unstyled = new Map<string, unknown>()
	return async (file, canReload) => {
		let module: M | undefined
		if (!unstyled.has(file)) {
			try {
				module = await load(file)
			} catch (error) {
				if (!isMissingStylesheet(error)) throw error
				unstyled.set(file, error)
			}
		}
		if (stylesheets.missing() && (await stylesheets.retry())) unstyled.clear()
		const error = unstyled.get(file)
		if (error !== undefined && canReload()) throw error
		module ??= await load(file)
		if (stylesheets.missing()) stylesheets.tell()
		else if (error !== undefined) report(error)
		return module
	}
}

/**
 * Handles the failed `import()` of a component that loads inside a mounted page: `true` when the
 * document loads again, `false` when the failure is still to be reported.
 */
export const chunkRecoveryKey = /*#__PURE__*/ createContext<(error: unknown) => boolean>('Meeko chunk recovery')

/**
 * Handles the failed `import()` of a component that no region owns: when the document loads again,
 * what settles if the new one does not come and this one stays; `undefined` when it does not load.
 */
type ModuleRecovery = (error: unknown) => Promise<void> | undefined

/** The recovery of each application mounted in this document. */
const moduleRecoveries = new Set<ModuleRecovery>()

/** Registers the recovery of a mounted application, and returns what removes it. */
export function onFailedModuleLoad(recover: ModuleRecovery): () => void {
	moduleRecoveries.add(recover)
	return () => void moduleRecoveries.delete(recover)
}

/**
 * The `import()` of `resolveComponent` and `defineLazyComponents`. When its file is gone and the document
 * can load again without losing anything, it waits: the new document replaces this one, so there is no
 * failure to show or report. If that document does not come, and when it cannot load, it rejects with the
 * error of the `import()`.
 */
export async function loadComponentModule<M>(load: () => Promise<M>): Promise<M> {
	try {
		return await load()
	} catch (error) {
		for (const recover of moduleRecoveries) {
			const kept = recover(error)
			if (!kept) continue
			await kept
			break
		}
		throw error
	}
}

/** Whether the person wrote something in the page, which a document load they did not ask for would lose. */
export interface PageEdits {
	any(): boolean
	/** Another page is shown: only the fields that are still in the document count, such as those of a kept layout. */
	commit(): void
	dispose(): void
}

/**
 * Whether someone already used this document. Nothing recorded what was typed in the server's HTML
 * before it hydrated: any interaction counts. The first input tells it where the browser measures it:
 * in Chromium, a document that a link of the same site opened inherits its activation.
 */
export function documentUsed(browser: Window & { PerformanceObserver?: { readonly supportedEntryTypes?: readonly string[] } }): boolean {
	if (browser.PerformanceObserver?.supportedEntryTypes?.includes('first-input')) return browser.performance.getEntriesByType('first-input').length > 0
	return browser.navigator?.userActivation?.hasBeenActive === true
}

export function watchPageEdits(browser: Window): PageEdits {
	const edited = new Set<Node>()
	let usedBefore = documentUsed(browser)
	const onInput = (event: Event): void => void edited.add(event.target as Node)
	browser.document.addEventListener('input', onInput, { capture: true, passive: true })
	return {
		any: () => usedBefore || edited.size > 0,
		commit() {
			usedBefore = false
			for (const node of edited) if (!node.isConnected) edited.delete(node)
		},
		dispose() {
			browser.document.removeEventListener('input', onInput, { capture: true })
			edited.clear()
		},
	}
}
