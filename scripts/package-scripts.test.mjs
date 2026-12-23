import assert from 'node:assert/strict'
import { globSync, readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('../', import.meta.url))

/** Cada script de los `package.json` del monorepo, con la carpeta desde la que se ejecuta. */
const scripts = globSync(['package.json', 'packages/*/package.json', 'apps/*/package.json'], { cwd: root }).flatMap((manifest) => {
	const { scripts = {} } = JSON.parse(readFileSync(join(root, manifest), 'utf8'))
	return Object.entries(scripts).map(([name, command]) => ({ command, cwd: join(root, dirname(manifest)), label: `${manifest} ${name}` }))
})

/** En Windows, Bun ejecuta los scripts con su propio shell, que falla si un patrón sin comillas no encuentra ningún archivo. */
test('every unquoted glob of a package script matches a file', () => {
	const unmatched = scripts.flatMap(({ command, cwd, label }) =>
		command
			.replace(/"[^"]*"/g, '')
			.split(/\s+/)
			.filter((word) => word.includes('*') && globSync(word, { cwd }).length === 0)
			.map((word) => `${label}: ${word}`),
	)
	assert.deepEqual(unmatched, [])
})

/** Sin `--bun`, una orden con `#!/usr/bin/env node` arranca Node aunque la lance `bun run`. Las webs se sirven aún en Node. */
test('the tools of a package script run on Bun', () => {
	const onNode = scripts.filter(({ command, label }) => !/ (?:start|preview)$/.test(label) && command.split(' && ').some((step) => /^(?:meeko|eslint|prettier|vite|esbuild) /.test(step)))
	assert.deepEqual(
		onNode.map(({ label }) => label),
		[],
	)
})
