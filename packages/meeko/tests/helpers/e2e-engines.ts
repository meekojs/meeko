import type { Browser } from 'playwright-core'

import { launchBrowser } from '../../src/testing/launch-browser.ts'

const engines = ['chromium', 'firefox', 'webkit'] as const

/** A browser engine that an e2e suite can run against. */
export type E2eEngine = (typeof engines)[number]

/**
 * The engines of a suite: the three of Playwright, or the ones `MEEKO_E2E_ENGINES` lists
 * (comma-separated, such as `chromium,webkit`).
 */
export const e2eEngines: readonly E2eEngine[] = (process.env.MEEKO_E2E_ENGINES?.split(',').map((name) => name.trim()) ?? engines).filter((name): name is E2eEngine => (engines as readonly string[]).includes(name))

/** Launches `engine` headless; Chromium uses `MEEKO_CHROME_PATH` or the installed Chrome. */
export function launchEngine(engine: E2eEngine): Promise<Browser> {
	return launchBrowser({ engine })
}
