import type { TestContext } from 'node:test'
import type { Browser } from 'playwright-core'

import { execFile } from 'node:child_process'
import { mkdir } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { promisify } from 'node:util'

import { startDevServer } from '../../../../scripts/test-support/dev-server.ts'
import { launchBrowser } from './browser.ts'

const run = promisify(execFile)
let prepared: Promise<unknown> | undefined

/**
 * What the `dev` script of apps/ui does before `meeko dev`, for the tests that start it by themselves: the props
 * tables that its pages import (app/utils/ui-props.generated.ts, ignored by git) and the shared logo in public/.
 * Without them a clean checkout answers 500 on every component page and logs a 404 for the logo. Once per process.
 */
export function prepareDemo() {
	const options = { timeout: 120_000, windowsHide: true }
	prepared ??= Promise.all([
		run('bun', ['scripts/ui-props.ts'], { ...options, cwd: fileURLToPath(new URL('../../../../packages/docs-content/', import.meta.url)) }),
		run('bun', [fileURLToPath(new URL('../../../../packages/docs/scripts/assets.ts', import.meta.url))], { ...options, cwd: fileURLToPath(new URL('../../', import.meta.url)) }),
	])
	return prepared
}

/** Starts `meeko dev` of apps/ui and the browser; both stop with the test. `output` is where a test leaves its screenshots. */
export async function startDemo(context: TestContext, { launch = launchBrowser }: { launch?: () => Promise<Browser> } = {}) {
	const demo = fileURLToPath(new URL('../../', import.meta.url))
	const output = fileURLToPath(new URL('../../.meeko/screenshots/', import.meta.url))
	const cli = fileURLToPath(new URL('../../../../packages/meeko/dist/cli.js', import.meta.url))
	await prepareDemo()
	const { origin, stop } = await startDevServer({ root: demo, cli, startupTimeout: 75_000 })
	context.after(stop)
	const browser = await launch()
	context.after(() => browser.close())
	await mkdir(output, { recursive: true })
	return { browser, origin, output }
}
