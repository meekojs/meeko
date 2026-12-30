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

/**
 * How each browser words a module that could not be downloaded, and Vite one whose styles could not.
 * There is no code or class to check: they are plain `TypeError` or `Error` objects.
 */
const MISSING_MODULE = /^(?:Failed to fetch dynamically imported module|error loading dynamically imported module|Importing a module script failed)/i
const MISSING_STYLES = /^Unable to preload CSS for /

/**
 * Whether `error` is an `import()` whose file could not be downloaded, as happens to a tab opened
 * before a deployment that replaced the hashed files. A module that throws while it runs is not.
 */
export function isMissingChunk(error: unknown): boolean {
	return isMissingStylesheet(error) || (error instanceof Error && MISSING_MODULE.test(error.message))
}

/** Whether `error` is an `import()` that Vite rejected because a stylesheet of the module did not load. */
export function isMissingStylesheet(error: unknown): boolean {
	return error instanceof Error && MISSING_STYLES.test(error.message)
}

/**
 * Loads the modules of the pages and layouts; `canReload` says whether a new document may bring what
 * is missing. A module whose stylesheet did not load is only worth failing for while a new document may bring it.
 * Otherwise the page goes on without that style, and `report` hears about it: Vite asks for each
 * stylesheet once per document, so importing the module again gives it without waiting for the style.
 * For the same reason the failure is remembered: a prefetch may have seen it before the navigation.
 */
export function createPageLoader<M>(load: (file: string) => Promise<M>, report: (error: unknown) => void): (file: string, canReload: () => boolean) => Promise<M> {
	const unstyled = new Map<string, unknown>()
	return async (file, canReload) => {
		if (!unstyled.has(file)) {
			try {
				return await load(file)
			} catch (error) {
				if (!isMissingStylesheet(error)) throw error
				unstyled.set(file, error)
			}
		}
		if (canReload()) throw unstyled.get(file)
		const module = await load(file)
		report(unstyled.get(file))
		return module
	}
}

/**
 * Handles the failed `import()` of a component that loads inside a mounted page: `true` when the
 * document loads again, `false` when the failure is still to be reported.
 */
export const chunkRecoveryKey = /*#__PURE__*/ createContext<(error: unknown) => boolean>('Meeko chunk recovery')

/** The recovery of each application mounted in this document, for a load that no component owns. */
const moduleRecoveries = new Set<(error: unknown) => boolean>()

/** Registers the recovery of a mounted application, and returns what removes it. */
export function onFailedModuleLoad(recover: (error: unknown) => boolean): () => void {
	moduleRecoveries.add(recover)
	return () => void moduleRecoveries.delete(recover)
}

/**
 * The `import()` of `resolveComponent`. When its file is gone and the document can load again without
 * losing anything, it never settles: the new document replaces this one, so there is no failure to show
 * or report. Otherwise it rejects with the error of the `import()`.
 */
export async function loadComponentModule<M>(load: () => Promise<M>): Promise<M> {
	try {
		return await load()
	} catch (error) {
		for (const recover of moduleRecoveries) if (recover(error)) return new Promise<never>(() => {})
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

/** Whether someone already used this document. Nothing recorded what was typed in the server's HTML before it hydrated: any interaction counts. */
export function documentUsed(browser: Window): boolean {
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
