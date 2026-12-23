import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import { join, resolve } from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'

const root = resolve(fileURLToPath(new URL('..', import.meta.url)))

/** Los únicos archivos de JavaScript del repositorio, con su motivo. */
const allowed: Readonly<Record<string, string>> = {
	'apps/meeko/scripts/agent-docs.mjs': 'lo llama por su ruta el script de entrega del servidor',
	'apps/meeko/scripts/snapshots.mjs': 'lo llama por su ruta el script de entrega del servidor',
	'packages/meeko/bin/meeko-language-server.js': 'se publica: Node no quita los tipos dentro de node_modules',
	'packages/meeko/bin/meeko.js': 'se publica: Node no quita los tipos dentro de node_modules',
}

test('the repository is written in TypeScript, except the listed files', () => {
	const files = execFileSync('git', ['--no-optional-locks', 'ls-files', '--cached', '--others', '--exclude-standard', '*.js', '*.cjs', '*.mjs', '*.jsx'], { cwd: root, encoding: 'utf8' })
		.split('\n')
		.filter((file) => file !== '' && existsSync(join(root, file)))

	assert.deepEqual([...new Set(files)].sort(), Object.keys(allowed).sort())
})
