import assert from 'node:assert/strict'
import { globSync, readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('../', import.meta.url))

/** En Windows, Bun ejecuta los scripts con su propio shell, que falla si un patrón sin comillas no encuentra ningún archivo. */
test('every unquoted glob of a package script matches a file', () => {
	const unmatched = globSync(['package.json', 'packages/*/package.json', 'apps/*/package.json'], { cwd: root }).flatMap((manifest) => {
		const { scripts = {} } = JSON.parse(readFileSync(join(root, manifest), 'utf8'))
		const cwd = join(root, dirname(manifest))
		return Object.entries(scripts).flatMap(([name, command]) =>
			command
				.replace(/"[^"]*"/g, '')
				.split(/\s+/)
				.filter((word) => word.includes('*') && globSync(word, { cwd }).length === 0)
				.map((word) => `${manifest} ${name}: ${word}`),
		)
	})
	assert.deepEqual(unmatched, [])
})
