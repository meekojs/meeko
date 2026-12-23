// What the E2E tests share to read a page.
import type { Locator } from 'playwright-core'

import assert from 'node:assert/strict'

/** The text of the element of `locator`, which must have one. */
export async function textOf(locator: Locator): Promise<string> {
	const text = await locator.textContent()
	assert.ok(text !== null, 'the element has no text')
	return text
}
