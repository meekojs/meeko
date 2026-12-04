import { execFile } from 'node:child_process'
import { mkdir } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { promisify } from 'node:util'
import { chromium } from 'playwright-core'

import { startDevServer } from '../../../../scripts/test-support/dev-server.ts'

const run = promisify(execFile)
let prepared

/**
 * What the `dev` script of apps/ui does before `meeko dev`, for the tests that start it by themselves: the props
 * tables that its pages import (app/utils/ui-props.generated.ts, ignored by git) and the shared logo in public/.
 * Without them a clean checkout answers 500 on every component page and logs a 404 for the logo. Once per process.
 */
export function prepareDemo() {
	const options = { timeout: 120_000, windowsHide: true }
	prepared ??= Promise.all([
		run(process.execPath, ['--import', 'tsx', 'scripts/ui-props.ts'], { ...options, cwd: fileURLToPath(new URL('../../../docs-content/', import.meta.url)) }),
		run(process.execPath, [fileURLToPath(new URL('../../../docs/scripts/assets.mjs', import.meta.url))], { ...options, cwd: fileURLToPath(new URL('../../../../apps/ui/', import.meta.url)) }),
	])
	return prepared
}

/** Chooses an option of a <UISelect> by its text: its list opens with a click and the option is an element of the page. */
export async function chooseOption(page, select, name) {
	await select.click()
	await page.getByRole('option', { name, exact: true }).click()
}

export async function startDemo(context) {
	const demo = fileURLToPath(new URL('../../../../apps/ui/', import.meta.url))
	const output = fileURLToPath(new URL('../../.meeko/', import.meta.url))
	const cli = fileURLToPath(new URL('../../../meeko/dist/cli.js', import.meta.url))
	await prepareDemo()
	const { origin, stop } = await startDevServer({ root: demo, cli, startupTimeout: 30_000 })
	context.after(stop)
	const browser = await chromium.launch({ ...(process.env.MEEKO_CHROME_PATH ? { executablePath: process.env.MEEKO_CHROME_PATH } : { channel: 'chrome' }), headless: true })
	context.after(() => browser.close())
	await mkdir(output, { recursive: true })
	return { browser, origin, output }
}
