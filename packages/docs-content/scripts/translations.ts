// The translation of the reference taxonomy, which is code and lives next to it in the package: its
// status and the `source-hash` that a translator writes. The translations of the documents live in
// the database and are managed from the dashboard and the agent.
//
//   bun run --filter meeko-docs-content translations          status of the translation of the taxonomy
//   bun run --filter meeko-docs-content translations stamp    writes the hash of the taxonomy now
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

import { translationFile } from '../src/content/i18n'
import { taxonomyPath } from '../src/content/reference-taxonomy'
import { readGitFile, repositoryRoot } from '../src/content/repository'
import { translationStatus } from '../src/locale'
import { contentHash } from '../src/sources/overlay'

const file = translationFile(taxonomyPath, 'en')!

/** The `source-hash` property of a JSON translation, or `null` when it has none or it is not a SHA-256. */
function jsonSourceHash(text: string): string | null {
	const value = (JSON.parse(text) as Record<string, unknown>)['source-hash']
	return typeof value === 'string' && /^[0-9a-f]{64}$/.test(value) ? value : null
}

function status(): void {
	const state = translationStatus({ sourceHash: jsonSourceHash(readGitFile(file)) }, contentHash(readGitFile(taxonomyPath)))
	console.log(`${state.padEnd(10)} ${file}  ←  ${taxonomyPath}`)
}

function stamp(): void {
	const hash = contentHash(readGitFile(taxonomyPath))
	const path = join(repositoryRoot(), ...file.split('/'))
	const text = readFileSync(path, 'utf8').replace(/\r\n?/g, '\n')
	writeFileSync(path, `${JSON.stringify({ ...(JSON.parse(text) as Record<string, unknown>), 'source-hash': hash }, null, '\t')}\n`)
	console.log(`${file}: source-hash ${hash} (${taxonomyPath})`)
}

try {
	const args = process.argv.slice(2).filter((arg) => arg !== '--')
	if (args[0] === 'stamp') stamp()
	else status()
} catch (error) {
	console.error(error instanceof Error ? error.message : String(error))
	process.exitCode = 1
}
