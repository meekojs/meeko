import assert from 'node:assert/strict'
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'

const app = fileURLToPath(new URL('../app/', import.meta.url))

// `@meekojs/ui` never shipped a 0.x.
test('the site does not name UI 0.2', () => {
	// The feedback guide became one page per component: every page, text and example of the site is read.
	const files = ['pages', 'locales', 'utils/examples'].flatMap((folder) => readdirSync(join(app, folder), { recursive: true }).map((file) => join(app, folder, String(file)))).filter((file) => /\.(?:meeko|json|ts)$/.test(file))
	assert.ok(files.length > 150, 'the pages and texts of the site are listed')
	for (const file of files) assert.doesNotMatch(readFileSync(file, 'utf8'), /\bUI 0\.2\b/, file)
})
