import assert from 'node:assert/strict'
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('../../../', import.meta.url))
const source = join(root, 'packages/ui/src')

// `@meekojs/ui` never shipped a 0.x.
test('no public declaration of UI says it arrived in a 0.x version that never shipped', () => {
	const stale = readdirSync(source, { recursive: true })
		.map((file) => join(source, String(file)))
		.filter((file) => /\.(?:ts|meeko)$/.test(file))
		.filter((file) => /@since 0\./.test(readFileSync(file, 'utf8')))
	assert.deepEqual(stale, [])
})

test('the documentation and the changelog do not name UI 0.2', () => {
	// The feedback guide became one page per component: every page, text and example of the site is read.
	const site = ['apps/ui/app/pages', 'apps/ui/app/locales', 'apps/ui/app/utils/examples'].flatMap((folder) => readdirSync(join(root, folder), { recursive: true }).map((file) => join(folder, String(file))))
	const files = site.filter((file) => /\.(?:meeko|json|ts)$/.test(file))
	assert.ok(files.length > 150, 'the pages and texts of the site are listed')
	for (const file of ['docs/packages.md', 'docs/en/packages.md', ...files, 'packages/ui/CHANGELOG.md']) {
		assert.doesNotMatch(readFileSync(join(root, file), 'utf8'), /\bUI 0\.2\b/, file)
	}
})
