// Links to the site itself: the JSDoc of the package names its guides by their public URL, and the
// render turns them into links inside the site.
import assert from 'node:assert/strict'
import { test } from 'node:test'

import { rewriteHref } from '../src/content/markdown'

const cases: ReadonlyArray<readonly [href: string, expected: string]> = [
	['https://meekojs.com/docs/framework#api-y-rpc', '/docs/framework#api-y-rpc'],
	['https://meekojs.com/docs/framework', '/docs/framework'],
	['https://meekojs.com/docs', '/docs'],
	['https://meekojs.com/docs/reference/usestate', '/docs/reference/usestate'],
	// Another site, or another part of this one, stays as written.
	['https://meekojs.com.evil.example/docs/framework', 'https://meekojs.com.evil.example/docs/framework'],
	['https://ui.meekojs.com/docs/button', 'https://ui.meekojs.com/docs/button'],
	['https://meekojs.com/llms.txt', 'https://meekojs.com/llms.txt'],
]

for (const [href, expected] of cases) {
	test(`a link to ${href} becomes ${expected}`, () => {
		assert.equal(rewriteHref(href, 'docs/api.md'), expected)
	})
}
