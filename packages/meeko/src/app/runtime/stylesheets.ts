/**
 * The stylesheets of the build in the current document, whoever linked them: the server, in the HTML,
 * or Vite's loader, next to the `import()` of a page. Each one is requested once per document, and the
 * loader takes for loaded any that is already linked, so one that failed is only noticed here.
 */
export interface PageStylesheets {
	/** Whether a stylesheet of the build did not load. */
	missing(): boolean
	/** Asks again for those that did not load; resolves with whether none is missing any more. */
	retry(): Promise<boolean>
	/** Reports those that did not load, each one once; not the ones that `onLinkedMissing` is dealing with. */
	tell(): void
	/**
	 * Calls `missed` for each stylesheet of the server's HTML that does not load on a second request
	 * either, and reports it once `missed` settles: no new document is coming to bring it.
	 */
	onLinkedMissing(missed: () => Promise<void> | void): void
	dispose(): void
}

type LinkState = 'loaded' | 'loading' | 'failed'

/** How a stylesheet that was linked before anyone listened to it ended. One without rules looks like one that failed: asking for it again settles it. */
function linkState(link: HTMLLinkElement): LinkState {
	const document = link.ownerDocument
	if (!link.sheet) return document.readyState === 'complete' ? 'failed' : 'loading'
	try {
		return link.sheet.cssRules.length > 0 ? 'loaded' : 'failed'
	} catch {
		// Another origin never lets its rules be read. In this one, the sheet has nothing to read.
		return new URL(link.href).origin === document.defaultView!.location.origin ? 'failed' : 'loaded'
	}
}

/** Requests the stylesheet of `link` again in its place, so the cascade does not change. */
function loadAgain(link: HTMLLinkElement): Promise<HTMLLinkElement | undefined> {
	return new Promise((resolve) => {
		const next = link.cloneNode() as HTMLLinkElement
		next.addEventListener('load', () => resolve(undefined), { once: true })
		next.addEventListener('error', () => resolve(next), { once: true })
		link.replaceWith(next)
	})
}

/** Watches the stylesheets of the build, which are in the directory of this module once it is bundled. */
export function watchStylesheets(browser: Window, report: (error: unknown) => void, directory = import.meta.url.replace(/[^/]*$/, '')): PageStylesheets {
	const document = browser.document
	const ofBuild = (target: unknown): target is HTMLLinkElement => {
		const link = target as Partial<HTMLLinkElement> | null
		return link?.localName === 'link' && link.rel === 'stylesheet' && !link.disabled && link.href!.startsWith(directory)
	}
	const linked = [...document.querySelectorAll('link')].filter(ofBuild)
	/** Those of the server's HTML whose outcome is not known yet. */
	const unsettled = new Set(linked.map((link) => link.href))
	/** By URL: the `<link>` that failed last. */
	const failed = new Map<string, HTMLLinkElement>()
	const reported = new Set<string>()
	const retrying = new Map<string, Promise<void>>()
	const onError = (event: Event): void => {
		if (ofBuild(event.target)) failed.set(event.target.href, event.target)
	}
	const watching = new AbortController()
	document.addEventListener('error', onError, { capture: true, signal: watching.signal })
	const retryOne = (href: string): Promise<void> => {
		let work = retrying.get(href)
		if (!work) {
			work = loadAgain(failed.get(href)!).then((still) => {
				retrying.delete(href)
				if (still) failed.set(href, still)
				else failed.delete(href)
			})
			retrying.set(href, work)
		}
		return work
	}
	const tell = (): void => {
		for (const href of failed.keys()) {
			if (reported.has(href) || unsettled.has(href)) continue
			reported.add(href)
			report(new Error(`Unable to load the stylesheet ${href}`))
		}
	}
	return {
		missing: () => failed.size > 0,
		async retry() {
			await Promise.all([...failed.keys()].map(retryOne))
			return failed.size === 0
		},
		tell,
		onLinkedMissing(missed) {
			for (const link of linked) {
				const settle = async (): Promise<void> => {
					const { href } = link
					// A page that loaded meanwhile may have asked for it again.
					if (failed.has(href) || link.isConnected) {
						if (!failed.has(href)) failed.set(href, link)
						await retryOne(href)
					}
					if (failed.has(href) && !watching.signal.aborted) await missed()
					unsettled.delete(href)
					if (!watching.signal.aborted) tell()
				}
				const state = failed.has(link.href) ? 'failed' : linkState(link)
				if (state === 'failed') void settle()
				if (state === 'loaded') unsettled.delete(link.href)
				if (state !== 'loading') continue
				const done = new AbortController()
				const signal = AbortSignal.any([done.signal, watching.signal])
				const check = (): void => {
					done.abort()
					if (failed.has(link.href) || linkState(link) === 'failed') void settle()
					else unsettled.delete(link.href)
				}
				link.addEventListener('error', check, { signal })
				link.addEventListener('load', check, { signal })
				// Its own event may have come before anyone listened.
				browser.addEventListener('load', () => browser.setTimeout(check, 0), { signal })
			}
		},
		dispose: () => watching.abort(),
	}
}
