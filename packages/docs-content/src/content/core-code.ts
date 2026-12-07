// What the documentation reads from the source of the core package (`packages/meeko`) without
// compiling it: its version and its diagnostic codes, which the agent skill must keep up with.
import { readdirSync, readFileSync } from 'node:fs'
import { join, relative } from 'node:path'

import { diagnosticCodesIn } from '../agent/skill-check'
import { repositoryRoot } from './repository'

/** Source folder of the core package, from the repository root. */
export const coreSourceFolder = 'packages/meeko/src'

/** Lines before a diagnostic that its fact keeps: the message is often built just above the call. */
const contextLines = 4

/** Lines after the first one that a call may span before it is cut. */
const maxStatementLines = 8

/** The full version of `@meekojs/meeko` (`1.15.0`) from its `package.json`. */
export function readCoreVersion(root: string = repositoryRoot()): string {
	const { version } = JSON.parse(readFileSync(join(root, 'packages', 'meeko', 'package.json'), 'utf8')) as { version?: unknown }
	if (typeof version !== 'string' || !version) throw new Error('packages/meeko/package.json has no version')
	return version
}

/** The TypeScript and JavaScript files of the core package's source, by path from `root`, sorted. */
export function readCoreSources(root: string = repositoryRoot()): Array<{ readonly file: string; readonly text: string }> {
	const folder = join(root, ...coreSourceFolder.split('/'))
	return readdirSync(folder, { recursive: true, withFileTypes: true })
		.filter((entry) => entry.isFile() && /\.(?:ts|mjs|js)$/.test(entry.name))
		.map((entry) => `${coreSourceFolder}/${relative(folder, join(entry.parentPath, entry.name)).replaceAll('\\', '/')}`)
		.sort()
		.map((file) => ({ file, text: readFileSync(join(root, ...file.split('/')), 'utf8') }))
}

/** The diagnostic codes that the core package's source defines. */
export function readDefinedDiagnosticCodes(root: string = repositoryRoot()): Set<string> {
	const codes = new Set<string>()
	for (const { text } of readCoreSources(root)) for (const code of diagnosticCodesIn(text)) codes.add(code)
	return codes
}

/** The lines of the statement that starts at `lines[start]`: until its parentheses close, at most {@link maxStatementLines} more. */
function statement(lines: readonly string[], start: number): string[] {
	const taken: string[] = []
	let depth = 0
	for (let index = start; index < lines.length && index <= start + maxStatementLines; index++) {
		const line = lines[index]!
		taken.push(line.trim())
		depth += (line.match(/\(/g)?.length ?? 0) - (line.match(/\)/g)?.length ?? 0)
		if (depth <= 0) break
	}
	return taken
}

/**
 * Where each diagnostic code is raised, as text that changes when the call or the message built
 * around it does: for every place a code is written as a string, the file, the few lines above and
 * the statement. By code, sorted; a code raised in several places lists them all.
 */
export function diagnosticTexts(root: string = repositoryRoot()): Map<string, string> {
	const places = new Map<string, string[]>()
	for (const { file, text } of readCoreSources(root)) {
		const lines = text.split('\n')
		for (const [index, line] of lines.entries()) {
			for (const code of new Set(diagnosticCodesIn(line))) {
				const above = lines.slice(Math.max(0, index - contextLines), index).map((previous) => previous.trim())
				const place = [`${file}:`, ...above.filter(Boolean), ...statement(lines, index)].join('\n')
				;(places.get(code) ?? places.set(code, []).get(code)!).push(place)
			}
		}
	}
	return new Map([...places].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)).map(([code, found]) => [code, `${code}\n\n${found.join('\n\n')}`]))
}
