// Links to the site itself: the JSDoc of the package names its guides by their public URL, a guide
// names a page of the reference by its file, and the render turns both into links inside the site.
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
	// A page of the reference has no file in the repository: its link is its page of the site.
	['reference/syntax/bind.md', '/docs/reference/bind'],
	['reference/macros/definemodel.md#por-prop-y-evento', '/docs/reference/definemodel#por-prop-y-evento'],
	['reference/README.md', '/docs/reference'],
	// The documents and the published changelogs still name the packages by the folder they had here.
	['../packages/ui/DESIGN.md#escala-fluida', 'https://github.com/meekojs/ui/blob/main/DESIGN.md#escala-fluida'],
	['https://github.com/meekojs/meeko/blob/main/packages/i18n/README.md', 'https://github.com/meekojs/i18n/blob/main/README.md'],
	['https://github.com/meekojs/meeko/tree/main/packages/icon', 'https://github.com/meekojs/icon'],
	['../packages/meeko/README.md', 'https://github.com/meekojs/meeko/blob/main/packages/meeko/README.md'],
	['https://github.com/meekojs/meeko/blob/main/docs/reference/utils/create-id.md', '/docs/reference/create-id'],
	['en/reference/utils/navigate.md', '/docs/reference/navigate'],
]

for (const [href, expected] of cases) {
	test(`a link to ${href} becomes ${expected}`, () => {
		assert.equal(rewriteHref(href, 'docs/api.md'), expected)
	})
}
