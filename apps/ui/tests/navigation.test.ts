import assert from 'node:assert/strict'
import { readdirSync, readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import test from 'node:test'
import { fileURLToPath } from 'node:url'

import { navigationRoutes } from './helpers/routes.ts'

const pages = fileURLToPath(new URL('../app/pages', import.meta.url))
const files = readdirSync(pages, { recursive: true })
	.map((file) => String(file).replaceAll('\\', '/'))
	.filter((file) => file.endsWith('.meeko'))

test('each page of the site is in the navigation once', () => {
	// The sample project is the other half of the example of the transitions, and a whole screen to copy is shown by its page of Screens.
	const expected = files.map((file) => `/${file.replace(/\.meeko$/, '').replace(/(^|\/)index$/, '')}`).filter((route) => route !== '/transitions/project' && !route.startsWith('/demo/'))
	assert.deepEqual([...navigationRoutes].sort(), expected.sort())
})

test('each component of the packages has its API on a page', () => {
	const require = createRequire(import.meta.url)
	const published = ['@meekojs/ui', '@meekojs/editor'].flatMap((name) => Object.keys((JSON.parse(readFileSync(require.resolve(`${name}/api.json`), 'utf8')) as { components: object }).components))
	assert.ok(published.length > 60, 'the packages list their components')
	const documented = new Set(files.flatMap((file) => [...(/bind:components="\[([^\]]*)\]"/.exec(readFileSync(`${pages}/${file}`, 'utf8'))?.[1] ?? '').matchAll(/'(\w+)'/g)].map((match) => match[1])))
	assert.deepEqual(
		published.filter((name) => !documented.has(name)),
		[],
	)
})
