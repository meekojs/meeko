import type { Browser, BrowserContext, BrowserContextOptions, Page } from 'playwright-core'

import { mkdir, mkdtemp } from 'node:fs/promises'
import { join } from 'node:path'

/** Playwright's own default for an action: a call without a timeout of its own is held to the same bound. */
const BROWSER_CALL_TIMEOUT_MS = 30_000
/** Longest teardown of one context: a context that does not close is reported, not waited for. */
const CONTEXT_CLOSE_TIMEOUT_MS = 15_000
/** Longest save of the diagnostics of a failed test: a wedged browser must not hold the failure either. */
const DIAGNOSTICS_TIMEOUT_MS = 5_000
/** How long before the timeout of the test the watchdog speaks, at most. */
const WATCHDOG_MARGIN_MS = 10_000
/** Events of the pages (console errors, page errors, failed requests) kept for the report of a hang. */
const EVENT_LOG_LIMIT = 30
/** Longest wait for the title of a page while describing it: a hung page does not answer. */
const PAGE_PROBE_TIMEOUT_MS = 1_000
/**
 * Longest wait for a new page to paint its first frames. A healthy one takes a few dozen milliseconds even on a busy
 * runner; a Chrome tab whose renderer never presents a frame held every click for 30 s (#676).
 */
const PAINT_TIMEOUT_MS = 5_000

export interface BrowserSessionOptions {
	/**
	 * Timeout in milliseconds of the test that owns the session. The watchdog fails the test shortly before it with
	 * what was still pending, because the timeout of `node:test` only says that the test never ended.
	 */
	timeout?: number
	/** Longest wait for each context to close at the end, in milliseconds. */
	closeTimeout?: number
	/** Longest wait for a page created with `newPage` to paint, in milliseconds. */
	paintTimeout?: number
}

/** Settles with `promise`, or rejects naming `label` after `ms`: a call that waits forever becomes a failure that says where. */
async function bounded<T>(label: string, ms: number, promise: Promise<T>): Promise<T> {
	let timer: NodeJS.Timeout | undefined
	const expired = new Promise<never>((_, reject) => {
		timer = setTimeout(() => reject(new Error(`${label} did not answer in ${ms} ms`)), ms)
	})
	try {
		return await Promise.race([promise, expired])
	} finally {
		clearTimeout(timer)
	}
}

/**
 * Whether `page` presents frames: two animation frames in a row within `ms`. Playwright waits for them before every
 * click ("stable"), so a page that does not paint fails its first click after 30 s, with nothing that says why.
 */
async function paints(page: Page, ms: number): Promise<boolean> {
	const frames = page.evaluate(() => new Promise<void>((done) => requestAnimationFrame(() => requestAnimationFrame(() => done()))))
	return bounded('requestAnimationFrame', ms, frames).then(
		() => true,
		() => false,
	)
}

/** Owns the isolated contexts of one test and saves diagnostics before closing them. */
export async function withBrowserSession<T>(label: string, getBrowser: () => Promise<Browser>, run: (browser: BrowserSession) => Promise<T>, options: BrowserSessionOptions = {}): Promise<T> {
	const contexts = new Set<BrowserContext>()
	const events: string[] = []
	let browser: Browser | undefined
	const record = (event: string): void => {
		events.push(event)
		if (events.length > EVENT_LOG_LIMIT) events.shift()
	}
	const watch = (page: Page): void => {
		page.on('console', (message) => message.type() === 'error' && record(`console.error: ${message.text()} @ ${message.location().url}`))
		page.on('pageerror', (error) => record(`pageerror: ${error.message}`))
		page.on('requestfailed', (request) => record(`requestfailed: ${request.method()} ${request.url()} (${request.failure()?.errorText ?? 'unknown'})`))
	}
	const artifactRoot = process.env.MEEKO_E2E_ARTIFACTS
	const newContext = async (contextOptions?: BrowserContextOptions): Promise<BrowserContext> => {
		browser = await bounded('browser launch', BROWSER_CALL_TIMEOUT_MS * 2, getBrowser())
		const context = await bounded('browser.newContext()', BROWSER_CALL_TIMEOUT_MS, browser.newContext(contextOptions))
		contexts.add(context)
		context.once('close', () => contexts.delete(context))
		context.on('page', watch)
		if (artifactRoot) await bounded('context.tracing.start()', BROWSER_CALL_TIMEOUT_MS, context.tracing.start({ screenshots: true, snapshots: true }))
		return context
	}
	const closeContext = (context: BrowserContext): Promise<void> => bounded('context.close()', options.closeTimeout ?? CONTEXT_CLOSE_TIMEOUT_MS, context.close()).catch((error: unknown) => console.warn(`${label}: ${error instanceof Error ? error.message : String(error)}`))
	/**
	 * A page in a context of its own that paints. A page that does not (#676) is closed with its context and replaced
	 * once, before the test loads anything: the test still runs whole, on a page that can be clicked.
	 */
	const newPage = async (pageOptions?: BrowserContextOptions): Promise<Page> => {
		const paintTimeout = options.paintTimeout ?? PAINT_TIMEOUT_MS
		for (let attempt = 0; attempt < 2; attempt++) {
			const context = await newContext(pageOptions)
			const page = await bounded('context.newPage()', BROWSER_CALL_TIMEOUT_MS, context.newPage())
			// With JavaScript disabled no animation frame ever fires, so there is nothing to probe.
			if (pageOptions?.javaScriptEnabled === false || (await paints(page, paintTimeout))) return page
			if (attempt === 0) console.warn(`${label}: a new page painted no frame in ${paintTimeout} ms; trying another context`)
			await closeContext(context)
		}
		throw new Error(`${label}: two new pages painted no frame in ${paintTimeout} ms: the browser does not render`)
	}

	/** What the test was waiting for: the pages and their URLs, the last events and what keeps the Node process busy. */
	const describePending = async (): Promise<string> => {
		const lines = [`browser connected: ${browser ? browser.isConnected() : 'never launched'}`, `contexts open: ${contexts.size}`]
		for (const context of contexts) {
			for (const page of context.pages()) {
				const title = await bounded('page.title()', PAGE_PROBE_TIMEOUT_MS, page.title()).catch((error: unknown) => `(${error instanceof Error ? error.message : String(error)})`)
				const painting = page.isClosed() || (await paints(page, PAGE_PROBE_TIMEOUT_MS)) ? '' : ` (painted no frame in ${PAGE_PROBE_TIMEOUT_MS} ms)`
				lines.push(`page ${page.isClosed() ? '(closed) ' : ''}${page.url()} "${title}"${painting}`)
			}
		}
		lines.push(`Node resources: ${process.getActiveResourcesInfo().join(', ') || 'none'}`)
		lines.push(events.length > 0 ? `last events:\n  ${events.join('\n  ')}` : 'no console errors, page errors or failed requests')
		return lines.join('\n')
	}

	let watchdog: NodeJS.Timeout | undefined
	const watchdogMs = options.timeout === undefined ? undefined : Math.max(options.timeout - WATCHDOG_MARGIN_MS, Math.floor(options.timeout * 0.9))
	const hang =
		watchdogMs === undefined
			? undefined
			: new Promise<never>((_, reject) => {
					watchdog = setTimeout(() => {
						describePending().then(
							(pending) => reject(new Error(`${label} did not end in ${watchdogMs} ms and was still waiting.\n${pending}`)),
							(error: unknown) => reject(new Error(`${label} did not end in ${watchdogMs} ms (${error instanceof Error ? error.message : String(error)})`)),
						)
					}, watchdogMs)
				})

	try {
		const running = run({ newContext, newPage })
		return await (hang ? Promise.race([running, hang]) : running)
	} catch (error) {
		if (artifactRoot && contexts.size > 0) await saveDiagnostics(artifactRoot, label, contexts, await describePending())
		throw error
	} finally {
		clearTimeout(watchdog)
		await Promise.all([...contexts].map(closeContext))
	}
}

async function saveDiagnostics(artifactRoot: string, label: string, contexts: Set<BrowserContext>, pending: string): Promise<void> {
	try {
		await mkdir(artifactRoot, { recursive: true })
		const prefix = label.replace(/[^a-zA-Z0-9-]+/g, '-').slice(0, 70)
		const output = await mkdtemp(join(artifactRoot, `${prefix}-`))
		for (const [index, context] of [...contexts].entries()) {
			const captures = context.pages().map((page, pageIndex) => page.screenshot({ path: join(output, `context-${index}-page-${pageIndex}.png`), timeout: 2_000 }))
			await Promise.allSettled(captures)
			await bounded('context.tracing.stop()', DIAGNOSTICS_TIMEOUT_MS, context.tracing.stop({ path: join(output, `context-${index}.zip`) })).catch((failure: unknown) => console.warn('Could not save browser trace:', failure))
		}
		console.error(`Browser diagnostics: ${output}\n${pending}`)
	} catch (failure) {
		console.warn('Could not save browser diagnostics:', failure)
	}
}

export type BrowserSession = Pick<Browser, 'newContext' | 'newPage'>
