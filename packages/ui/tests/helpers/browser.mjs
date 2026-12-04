import { chromium, firefox, webkit } from 'playwright-core'

const engines = { chromium, firefox, webkit }

/**
 * The engine that the e2e tests launch: `MEEKO_BROWSER=chromium|firefox|webkit`, chromium by default. The only place
 * that chooses it, so that a suite runs on any engine without touching the test.
 */
export const browserName = (process.env.MEEKO_BROWSER ?? 'chromium').trim().toLowerCase() || 'chromium'
if (!(browserName in engines)) throw new Error(`MEEKO_BROWSER must be chromium, firefox or webkit, not "${browserName}"`)

export const isChromium = browserName === 'chromium'

/** The `skip` option of a test that needs Chromium: a reason when the engine is another one, `false` otherwise. */
export const skipUnlessChromium = (reason) => (isChromium ? false : `${reason} (only in Chromium; engine: ${browserName})`)

/**
 * What `locator.evaluateAll(elements => elements.map(...))` returns, with one `evaluate` for each element: on a locator
 * made with `getByRole`, `evaluateAll` crashes the Firefox of Playwright ("Page crashed"), and this does not.
 */
export async function evaluateEach(locator, callback) {
	return Promise.all((await locator.all()).map((element) => element.evaluate(callback)))
}

/**
 * Launches Chromium: the executable of `MEEKO_CHROME_PATH` when defined, the installed Chrome otherwise. For the
 * tests that compare engines and always need it, whatever `MEEKO_BROWSER` says.
 */
export function launchChromium(options = {}) {
	return chromium.launch({ ...(process.env.MEEKO_CHROME_PATH ? { executablePath: process.env.MEEKO_CHROME_PATH } : { channel: 'chrome' }), headless: true, ...options })
}

/**
 * Launches the engine of `MEEKO_BROWSER`. `args` and `ignoreDefaultArgs` are flags of Chromium: the other engines
 * do not receive them.
 */
export function launchBrowser({ args, ignoreDefaultArgs, ...options } = {}) {
	if (isChromium) return launchChromium({ ...options, ...(args ? { args } : {}), ...(ignoreDefaultArgs ? { ignoreDefaultArgs } : {}) })
	return engines[browserName].launch({ headless: true, ...options })
}
