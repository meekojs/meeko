import { parseGeneric, sectionAttribute } from './generic'
import { parseSfc } from './parser/sfc'

/** The TypeScript diagnostics of `noUnusedLocals` and `noUnusedParameters`. */
const codes = new Set([6133, 6138, 6192, 6196, 6198, 6199, 6205])

/** Whether a TypeScript code, `6133` or `"TS6133"`, reports something declared and not used. */
export function isUnusedDiagnostic(code: number | string): boolean {
	return codes.has(Number(String(code).replace(/^TS/, '')))
}

/** Whether a file belongs to an installed package, whose unused code is not the application's to report. */
export function isInstalledFile(file: string): boolean {
	return file.split(/[\\/]/).includes('node_modules')
}

const identifier = (name: string): RegExp => new RegExp(`(?<![\\w$])${name.replaceAll('$', '\\$')}(?![\\w$])`)

/**
 * Whether `original`, the source that an unused diagnostic maps to, writes the name it reports. The
 * mark of a component tag also covers what is generated for its content (the callbacks of an
 * `each:` there), which the author did not write. A message without a name, as "All variables are
 * unused", counts as written.
 */
export function writesUnusedName(original: string, message: string): boolean {
	const name = /^'([^']+)'/.exec(message)?.[1]
	return name === undefined || identifier(name).test(original)
}

/**
 * Whether an unused diagnostic at `offset` of the component `source` is on a parameter of `generic`
 * that the component does use. Only the generated module declares parameters that it does not read:
 * each of its types and functions takes the whole list.
 */
export function isUsedGenericParameter(source: string, filename: string, offset: number, message: string): boolean {
	const attribute = sectionAttribute(source, parseSfc(source, filename).script, 'generic')
	if (!attribute) return false
	const end = attribute.offset + attribute.value.length
	if (offset < attribute.offset || offset >= end) return false
	const named = /^'([^']+)'/.exec(message)?.[1]
	// `TS6205`, "All type parameters are unused", names none.
	const names = named === undefined ? parseGeneric(attribute.value, attribute.offset).names : [named]
	const rest = source.slice(0, attribute.offset) + source.slice(end)
	return names.some((name) => identifier(name).test(rest))
}
