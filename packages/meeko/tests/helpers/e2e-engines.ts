import type { Browser } from 'playwright-core'

import { chromium, firefox, webkit } from 'playwright-core'

const browsers = { chromium, firefox, webkit } as const

/** A browser engine that an e2e suite can run against. */
export type E2eEngine = keyof typeof browsers

/**
 * The engines of a suite: the three of Playwright, or the ones `MEEKO_E2E_ENGINES` lists
 * (comma-separated, such as `chromium,webkit`).
 */
export const e2eEngines: readonly E2eEngine[] = (process.env.MEEKO_E2E_ENGINES?.split(',').map((name) => name.trim()) ?? Object.keys(browsers)).filter((name): name is E2eEngine => name in browsers)

/** Launches `engine` headless; Chromium uses `MEEKO_CHROME_PATH` or the installed Chrome. */
export function launchEngine(engine: E2eEngine): Promise<Browser> {
	return browsers[engine].launch({
		headless: true,
		...(engine === 'chromium' ? (process.env.MEEKO_CHROME_PATH ? { executablePath: process.env.MEEKO_CHROME_PATH } : { channel: 'chrome' as const }) : {}),
	})
}
