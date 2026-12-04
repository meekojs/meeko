import ts from '@typescript/typescript6'
import { readdir, readFile } from 'node:fs/promises'
import { join, relative, sep } from 'node:path'

import type { CompileDiagnostic } from '../compiler/parser/sfc'

import { analyzeLayoutMacro, LayoutMacroError } from '../app/definitions/define-layout'
import { locate, MeekoCompileError, parseSfc } from '../compiler/parser/sfc'

/** A pattern of `pages` in `defineLayout`, with its offset in the `.meeko` file. */
export interface LayoutPagePattern {
	readonly text: string
	readonly offset: number
}

/** The pages that a named layout claims with `defineLayout({ pages })`. */
export interface LayoutClaim {
	readonly name: string
	readonly file: string
	readonly pages: readonly LayoutPagePattern[]
}

/** Like `unwrap` of the route options, without entering calls: a literal value is never a call. */
function unwrapValue(expression: ts.Expression): ts.Expression {
	let current = expression
	while (ts.isParenthesizedExpression(current) || ts.isAsExpression(current) || ts.isSatisfiesExpression(current) || ts.isNonNullExpression(current) || ts.isTypeAssertionExpression(current)) current = current.expression
	return current
}

/** Why a pattern of `pages` is not valid, or `undefined` when it is. */
function invalidPattern(pattern: string): string | undefined {
	const body = pattern.startsWith('!') ? pattern.slice(1) : pattern
	if (!body) return 'está vacío'
	if (body.startsWith('!')) return 'sólo admite un ! al principio'
	if (body.includes('\\')) return 'separa las carpetas con /'
	if (body.startsWith('/') || body.endsWith('/')) return 'es una ruta relativa a app/pages, sin / al principio ni al final'
	if (body.endsWith('.meeko')) return 'se escribe sin la extensión .meeko'
	const segments = body.split('/')
	if (segments.some((segment) => segment === '' || segment === '.' || segment === '..')) return 'no admite segmentos vacíos, . ni ..'
	return undefined
}

/**
 * Reads `defineLayout({ pages: [...] })` from a named layout without running it: a literal array of
 * string literals. `undefined` without `defineLayout`, or when the component does not parse (its
 * own compilation reports that).
 *
 * @throws {Error} If `defineLayout` appears twice, is not a top-level statement or its options are
 * not literal, with the file in the message.
 */
export function extractLayoutPages(file: string, source: string): readonly LayoutPagePattern[] | undefined {
	if (!source.includes('defineLayout')) return undefined
	let script
	try {
		script = parseSfc(source, file).script
	} catch (error) {
		if (error instanceof MeekoCompileError) return undefined
		throw error
	}
	const scriptFile = ts.createSourceFile(file, script.content, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS)
	let statements
	try {
		statements = analyzeLayoutMacro(scriptFile)
	} catch (error) {
		if (error instanceof LayoutMacroError) throw new Error(`${file}: ${error.message}`, { cause: error })
		throw error
	}
	if (statements.length === 0) return undefined
	if (statements.length > 1) throw new Error(`${file}: defineLayout aparece ${statements.length} veces; declara todas las páginas del layout en una sola llamada`)
	const call = statements[0]!.expression
	const literal = `${file}: pages de defineLayout debe ser un array literal de textos (patrones de páginas de app/pages, como "(dashboard)/**") para que Meeko pueda leerlo durante el build`
	const argument = call.arguments.length === 1 ? unwrapValue(call.arguments[0]!) : undefined
	if (!argument || !ts.isObjectLiteralExpression(argument)) throw new Error(`${file}: defineLayout necesita un objeto literal, como defineLayout({ pages: ["(dashboard)/**"] }), para que Meeko pueda leerlo durante el build`)
	let pages: LayoutPagePattern[] | undefined
	for (const property of argument.properties) {
		const name = property.name && (ts.isIdentifier(property.name) || ts.isStringLiteral(property.name) || ts.isNoSubstitutionTemplateLiteral(property.name)) ? property.name.text : undefined
		if (!ts.isPropertyAssignment(property) || name === undefined) {
			throw new Error(`${file}: las opciones de defineLayout deben ser propiedades normales (sin spread, métodos ni claves calculadas) para que Meeko pueda leerlas durante el build`)
		}
		if (name !== 'pages') throw new Error(`${file}: opción de defineLayout desconocida "${name}"; defineLayout admite pages`)
		const value = unwrapValue(property.initializer)
		if (!ts.isArrayLiteralExpression(value)) throw new Error(literal)
		pages = value.elements.map((element) => {
			const item = unwrapValue(element)
			if (!ts.isStringLiteral(item) && !ts.isNoSubstitutionTemplateLiteral(item)) throw new Error(literal)
			const reason = invalidPattern(item.text)
			if (reason) throw new Error(`${file}: "${item.text}" no es un patrón de páginas válido: ${reason}`)
			return { text: item.text, offset: script.contentStart + item.getStart(scriptFile) }
		})
	}
	if (!pages) throw new Error(`${file}: defineLayout necesita pages, la lista de patrones de las páginas que envuelve`)
	return pages
}

/** Whether one segment of a page path matches one segment of a pattern, where `*` is any text. */
function segmentMatches(pattern: string, segment: string): boolean {
	if (!pattern.includes('*')) return pattern === segment
	const source = pattern
		.split('*')
		.map((part) => part.replace(/[.+?^${}()|[\]\\]/g, '\\$&'))
		.join('.*')
	return new RegExp(`^${source}$`).test(segment)
}

function segmentsMatch(pattern: readonly string[], path: readonly string[], at = 0, index = 0): boolean {
	if (at === pattern.length) return index === path.length
	const part = pattern[at]!
	if (part === '**') {
		for (let next = index; next <= path.length; next++) if (segmentsMatch(pattern, path, at + 1, next)) return true
		return false
	}
	return index < path.length && segmentMatches(part, path[index]!) && segmentsMatch(pattern, path, at + 1, index + 1)
}

/**
 * Whether a positive pattern of `pages` (without `!`) matches a page path relative to `app/pages`,
 * with `/` and without `.meeko`: `*` within a segment, `**` any number of segments, none included.
 */
export function layoutPatternMatches(pattern: string, page: string): boolean {
	return segmentsMatch(pattern.split('/'), page.split('/'))
}

/** Whether `pages` claims the page: it matches a positive pattern and no `!` pattern. */
export function layoutPagesClaim(pages: readonly { readonly text: string }[], page: string): boolean {
	let claimed = false
	for (const { text } of pages) {
		if (text.startsWith('!')) {
			if (layoutPatternMatches(text.slice(1), page)) return false
		} else if (!claimed && layoutPatternMatches(text, page)) claimed = true
	}
	return claimed
}

/** Path of a page file relative to its `app/pages`, with `/` and without `.meeko`, as `pages` matches it. */
export function layoutPagePath(pagesRoot: string, file: string): string {
	return relative(pagesRoot, file).slice(0, -'.meeko'.length).split(sep).join('/')
}

/**
 * The claims of the named layouts of one source (`app/layouts`), sorted by name. `default` does not
 * claim pages: it already wraps every page without another layout.
 *
 * @param layouts The source's own layouts by name, as `discoverLayouts` returns them.
 */
export async function discoverLayoutClaims(layouts: Readonly<Record<string, string>>): Promise<readonly LayoutClaim[]> {
	const claims: LayoutClaim[] = []
	for (const [name, file] of Object.entries(layouts).sort(([left], [right]) => left.localeCompare(right))) {
		const pages = extractLayoutPages(file, await readFile(file, 'utf8'))
		if (!pages) continue
		if (name === 'default') throw new Error(`${file}: defineLayout no se admite en el layout default, que ya envuelve todas las páginas que no eligen otro layout; usa defineLayout en otro layout con nombre`)
		claims.push({ name, file, pages })
	}
	return claims
}

/** The pages of a source's `app/pages` as {@link layoutPagePath} gives them: `.meeko` files not starting with `+`. */
async function pagePaths(pagesRoot: string): Promise<string[]> {
	const pages: string[] = []
	async function walk(directory: string): Promise<void> {
		let entries
		try {
			entries = await readdir(directory, { withFileTypes: true })
		} catch (error) {
			const code = (error as NodeJS.ErrnoException).code
			if (code === 'ENOENT' || code === 'ENOTDIR') return
			throw error
		}
		for (const entry of entries) {
			const path = join(directory, entry.name)
			if (entry.isDirectory()) await walk(path)
			else if (entry.isFile() && entry.name.endsWith('.meeko') && !entry.name.startsWith('+')) pages.push(layoutPagePath(pagesRoot, path))
		}
	}
	await walk(pagesRoot)
	return pages
}

/**
 * `MEEK145`: a positive pattern of `defineLayout({ pages })` that matches no page of its source.
 * It is a warning, not a discovery error, so deleting a page while `meeko dev` runs does not stop
 * the server. A layout whose `defineLayout` cannot be read is left to discovery.
 *
 * @param sources Each source with its own layouts by name.
 */
export async function unmatchedLayoutPages(sources: readonly { readonly root: string; readonly layouts: Readonly<Record<string, string>> }[]): Promise<CompileDiagnostic[]> {
	const diagnostics: CompileDiagnostic[] = []
	for (const source of sources) {
		let claims: readonly LayoutClaim[]
		try {
			claims = await discoverLayoutClaims(source.layouts)
		} catch {
			continue
		}
		if (!claims.length) continue
		const pages = await pagePaths(join(source.root, 'app', 'pages'))
		for (const claim of claims) {
			const text = await readFile(claim.file, 'utf8')
			for (const pattern of claim.pages) {
				if (pattern.text.startsWith('!') || pages.some((page) => layoutPatternMatches(pattern.text, page))) continue
				diagnostics.push({
					code: 'MEEK145',
					filename: claim.file,
					location: locate(text, pattern.offset),
					severity: 'warning',
					message: `El patrón "${pattern.text}" de defineLayout no coincide con ninguna página de app/pages: se compara con la ruta de la página sin .meeko ("(dashboard)/reports/index"), con * dentro de un segmento y ** para cualquier número de carpetas. Corrige el patrón o quítalo`,
				})
			}
		}
	}
	return diagnostics
}
