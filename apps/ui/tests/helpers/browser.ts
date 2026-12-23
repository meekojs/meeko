import type { LaunchOptions } from 'playwright-core'

import { chromium, firefox, webkit } from 'playwright-core'

const engines = { chromium, firefox, webkit }
const isBrowserName = (name: string): name is keyof typeof engines => name in engines

/**
 * The engine that the e2e tests launch: `MEEKO_BROWSER=chromium|firefox|webkit`, chromium by default. The only place
 * that chooses it, so that a suite runs on any engine without touching the test.
 */
const requested = (process.env.MEEKO_BROWSER ?? 'chromium').trim().toLowerCase() || 'chromium'
if (!isBrowserName(requested)) throw new Error(`MEEKO_BROWSER must be chromium, firefox or webkit, not "${requested}"`)
export const browserName = requested

export const isChromium = browserName === 'chromium'

/**
 * Launches Chromium: the executable of `MEEKO_CHROME_PATH` when defined, the installed Chrome otherwise. For the
 * tests that compare engines and always need it, whatever `MEEKO_BROWSER` says.
 */
export function launchChromium(options: LaunchOptions = {}) {
	return chromium.launch({ ...(process.env.MEEKO_CHROME_PATH ? { executablePath: process.env.MEEKO_CHROME_PATH } : { channel: 'chrome' }), headless: true, ...options })
}

/**
 * Launches the engine of `MEEKO_BROWSER`. `args` and `ignoreDefaultArgs` are flags of Chromium: the other engines
 * do not receive them.
 */
export function launchBrowser({ args, ignoreDefaultArgs, ...options }: LaunchOptions = {}) {
	if (isChromium) return launchChromium({ ...options, ...(args ? { args } : {}), ...(ignoreDefaultArgs ? { ignoreDefaultArgs } : {}) })
	return engines[browserName].launch({ headless: true, ...options })
}
