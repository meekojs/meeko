import { readdir, stat } from 'node:fs/promises'
import { join } from 'node:path'

import { assetKey } from './asset-key'

/** Cache policies of `server.publicCache`: URL path pattern to a `Cache-Control` value or `false`. */
export type PublicCacheRules = Readonly<Record<string, string | false>>

/** Checks `server.publicCache`, naming the offending key in the message. */
export function validatePublicCache(server: Record<string, unknown>, file: string): void {
	const rules = server.publicCache
	if (rules === undefined) return
	if (!rules || typeof rules !== 'object' || Array.isArray(rules)) throw new TypeError(`${file}: server.publicCache debe ser un objeto de patrones de ruta y valores de Cache-Control`)
	for (const [pattern, value] of Object.entries(rules)) {
		const label = `server.publicCache ${JSON.stringify(pattern)}`
		if (!pattern.startsWith('/')) throw new TypeError(`${file}: ${label} debe ser un patrón de ruta pública que empiece por /`)
		if (/[?#\\]|[\u0000-\u001f\u007f]/.test(pattern)) throw new TypeError(`${file}: ${label} debe ser un patrón de ruta sin ?, # ni \\`)
		if (value === false) continue
		if (typeof value !== 'string' || !value.trim()) throw new TypeError(`${file}: ${label} debe ser un valor de Cache-Control no vacío o false`)
		if (/[\u0000-\u001f\u007f]/.test(value)) throw new TypeError(`${file}: ${label} no puede contener saltos de línea ni caracteres de control`)
	}
}

/** Turns a pattern with `*` (within a segment) and `**` (across segments) into an anchored expression. */
function patternExpression(pattern: string): RegExp {
	// Three or more `*` mean `**`, and a repeated `**/` means one: the expression never backtracks over them.
	const normal = pattern.replace(/\*{3,}/g, '**').replace(/(?:\*\*\/){2,}/g, '**/')
	let source = ''
	for (let index = 0; index < normal.length; index++) {
		const character = normal[index]!
		if (character !== '*') {
			source += character.replace(/[.+?^${}()|[\]\\]/g, '\\$&')
			continue
		}
		if (normal[index + 1] === '*') {
			index++
			// `**/` also matches no folder at all: `/**/*.png` includes `/a.png`.
			if (normal[index + 1] === '/') {
				index++
				source += '(?:.*/)?'
			} else source += '.*'
		} else source += '[^/]*'
	}
	return new RegExp(`^${source}$`, 's')
}

/** The rules of `server.publicCache` compiled once, in the order written. */
function compileRules(rules: PublicCacheRules): readonly (readonly [RegExp, string | false])[] {
	return Object.entries(rules).map(([pattern, value]) => [patternExpression(pattern), value] as const)
}

function matchRules(compiled: readonly (readonly [RegExp, string | false])[], path: string): string | undefined {
	for (const [expression, value] of compiled) {
		if (expression.test(path)) return value === false ? undefined : value.trim()
	}
	return undefined
}

/** The `Cache-Control` of the first pattern of `rules` that matches `path` (decoded, with `/`), or `undefined`. */
export function publicCacheFor(rules: PublicCacheRules, path: string): string | undefined {
	return matchRules(compileRules(rules), path)
}

async function listPublic(directory: string, prefix: readonly string[]): Promise<string[][]> {
	const found: string[][] = []
	for (const entry of await readdir(directory, { withFileTypes: true }).catch(() => [])) {
		// A link counts as what it points to, as in the copy of `public/` that the build serves.
		const kind = entry.isSymbolicLink() ? await stat(join(directory, entry.name)).catch(() => undefined) : entry
		if (kind?.isDirectory()) found.push(...(await listPublic(join(directory, entry.name), [...prefix, entry.name])))
		else if (kind?.isFile()) found.push([...prefix, entry.name])
	}
	return found
}

/**
 * Resolves `Cache-Control` for each file of the application's `public/` that a rule matches, keyed
 * like the asset manifest (the URL pathname). Files of modules and Vite's hashed output are not in
 * `public/`, so they are never listed.
 */
export async function publicCacheControl(publicDirectory: string, rules: PublicCacheRules | undefined): Promise<Map<string, string>> {
	const resolved = new Map<string, string>()
	if (!rules || !Object.keys(rules).length) return resolved
	const compiled = compileRules(rules)
	for (const segments of await listPublic(publicDirectory, [])) {
		const value = matchRules(compiled, `/${segments.join('/')}`)
		if (value !== undefined) resolved.set(assetKey(segments), value)
	}
	return resolved
}
