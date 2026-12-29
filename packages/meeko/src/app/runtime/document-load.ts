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

/**
 * Claims the only recovery load `url` may have in `RELOAD_WINDOW_MS`, which keeps a page whose value differs
 * in every response from reloading forever, also when the tab visits other URLs in between. A failed
 * attempt does not renew it. Without storage the reload cannot be counted, so it is refused; with
 * `RELOAD_LIMIT` URLs in the window too, since forgetting one would give it another reload.
 */
export function claimDocumentLoad(browser: Window, url: string): boolean {
	try {
		const now = Date.now()
		// A time ahead of the clock says nothing about this window: the clock went back.
		const recent = storedReloads(browser.sessionStorage.getItem(RELOAD_KEY)).filter(([, time]) => time <= now && now - time < RELOAD_WINDOW_MS)
		if (recent.length >= RELOAD_LIMIT || recent.some(([claimed]) => claimed === url)) return false
		browser.sessionStorage.setItem(RELOAD_KEY, JSON.stringify([...recent, [url, now]]))
		return true
	} catch {
		return false
	}
}

/**
 * How each browser, and Vite for the styles of a chunk, words a module that could not be downloaded.
 * There is no code or class to check: they are plain `TypeError` or `Error` objects.
 */
const MISSING_CHUNK = /^(?:Failed to fetch dynamically imported module|error loading dynamically imported module|Importing a module script failed|Unable to preload CSS for )/i

/**
 * Whether `error` is an `import()` whose file could not be downloaded, as happens to a tab opened
 * before a deployment that replaced the hashed files. A module that throws while it runs is not.
 */
export function isMissingChunk(error: unknown): boolean {
	return error instanceof Error && MISSING_CHUNK.test(error.message)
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

export function watchPageEdits(browser: Window): PageEdits {
	const edited = new Set<Node>()
	// Nothing recorded what was typed in the server's HTML before it hydrated: any interaction counts.
	let usedBefore = browser.navigator?.userActivation?.hasBeenActive === true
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
