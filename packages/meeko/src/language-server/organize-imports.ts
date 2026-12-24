import type { CodeAction, TextEdit } from 'vscode-languageserver/node'

import ts from '@typescript/typescript6'
import { CodeActionKind } from 'vscode-languageserver/node'

import type { SfcSection } from '../compiler/parser/sfc'
import type { FeatureContext } from './features'

import { sectionAttribute } from '../compiler/generic'
import { parseSfc } from '../compiler/parser/sfc'
import { sections } from './features'
import { t } from './l10n'
import { toRange } from './locations'
import { templateExpressionRanges } from './regions'

// Ordenar y limpiar los imports de `<script>` y `<script server>`, cada uno por su lado, con el
// organizador de TypeScript sobre el texto de la sección (sin los autoimports del código virtual).
// Lo que usa la plantilla se declara usado, y los imports de efecto secundario no se tocan.

/** Las acciones de origen, con el título que ve el usuario. */
const actions = [
	{ kind: CodeActionKind.SourceOrganizeImports, mode: ts.OrganizeImportsMode.All, title: () => t('Organize imports') },
	{ kind: `${CodeActionKind.Source}.sortImports`, mode: ts.OrganizeImportsMode.SortAndCombine, title: () => t('Sort imports') },
	{ kind: `${CodeActionKind.Source}.removeUnusedImports`, mode: ts.OrganizeImportsMode.RemoveUnused, title: () => t('Remove unused imports') },
] as const

/** Los `kind` que anuncia el servidor. */
export const organizeImportsKinds: readonly string[] = actions.map((action) => action.kind)

/** El archivo suelto que organiza TypeScript. */
const standalone = '/imports.ts'

function isolatedService(code: string): ts.LanguageService {
	const read = (file: string): string | undefined => (file === standalone ? code : undefined)
	return ts.createLanguageService({
		getCompilationSettings: () => ({ noLib: true, noResolve: true, target: ts.ScriptTarget.Latest, module: ts.ModuleKind.ESNext }),
		getScriptFileNames: () => [standalone],
		getScriptVersion: () => '1',
		getScriptSnapshot: (file) => (file === standalone ? ts.ScriptSnapshot.fromString(code) : undefined),
		getCurrentDirectory: () => '/',
		getDefaultLibFileName: () => 'lib.d.ts',
		fileExists: (file) => file === standalone,
		readFile: read,
	})
}

/** `code` con los imports organizados por TypeScript; `undefined` si no se puede analizar. */
function organized(code: string, mode: ts.OrganizeImportsMode, format: ts.FormatCodeSettings): string | undefined {
	const service = isolatedService(code)
	try {
		if (service.getSyntacticDiagnostics(standalone).length) return undefined
		const changes = service.organizeImports({ type: 'file', fileName: standalone, mode }, format, {}).flatMap((change) => change.textChanges)
		return [...changes].sort((a, b) => b.span.start - a.span.start).reduce((text, { span, newText }) => text.slice(0, span.start) + newText + text.slice(span.start + span.length), code)
	} finally {
		service.dispose()
	}
}

const parse = (code: string): ts.SourceFile => ts.createSourceFile(standalone, code, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS)

const importsOf = (file: ts.SourceFile): ts.ImportDeclaration[] => file.statements.filter(ts.isImportDeclaration)

/** Los nombres que un import declara. */
function bindings({ importClause }: ts.ImportDeclaration): string[] {
	if (!importClause) return []
	const named = importClause.namedBindings
	const names = importClause.name ? [importClause.name.text] : []
	if (named) names.push(...(ts.isNamespaceImport(named) ? [named.name.text] : named.elements.map((element) => element.name.text)))
	return names
}

/** `import "./x.css"` e `import {} from "x"`: sólo se importan por su efecto. */
const sideEffectOnly = (declaration: ts.ImportDeclaration): boolean => bindings(declaration).length === 0

/**
 * Los grupos de imports seguidos que se pueden reordenar entre sí: los separa una línea en blanco,
 * otra sentencia o un import de efecto secundario, cuyo orden no se cambia.
 */
function importRuns(file: ts.SourceFile): ts.ImportDeclaration[][] {
	const runs: ts.ImportDeclaration[][] = []
	let run: ts.ImportDeclaration[] | undefined
	for (const statement of file.statements) {
		if (!ts.isImportDeclaration(statement) || sideEffectOnly(statement)) {
			run = undefined
			continue
		}
		const previous = run?.at(-1)
		if (!previous || /\n[ \t\r]*\n/.test(file.text.slice(previous.end, statement.getStart(file)))) runs.push((run = []))
		run!.push(statement)
	}
	return runs
}

/** Los tokens de un fragmento, sin lo que no cambia su significado: espacios, `;` y comas finales. */
function tokens(code: string): string {
	const scanner = ts.createScanner(ts.ScriptTarget.Latest, true, ts.LanguageVariant.Standard, code)
	const found: string[] = []
	while (scanner.scan() !== ts.SyntaxKind.EndOfFileToken) {
		const token = scanner.getTokenText()
		if (token === '}' && found.at(-1) === ',') found.pop()
		if (token !== ';') found.push(token)
	}
	return found.join(' ')
}

/** La sangría de la línea en la que empieza `position`; vacía si no es lo primero de la línea. */
const indentAt = (content: string, position: number): string => /(?:^|\n)([ \t]*)$/.exec(content.slice(0, position))?.[1] ?? ''

/** El texto entre `start` y `end` sin la sangría de su primera línea. */
function dedented(content: string, start: number, end: number): string {
	const indent = indentAt(content, start)
	const text = content.slice(start, end)
	return indent ? text.replaceAll(`\n${indent}`, '\n') : text
}

/** El estilo con el que están escritos los imports de la sección. */
interface ImportStyle {
	readonly semicolons: boolean
	readonly trailingCommas: boolean
	readonly format: ts.FormatCodeSettings
}

function importStyle(file: ts.SourceFile, newline: string): ImportStyle {
	const written = importsOf(file).map((declaration) => dedented(file.text, declaration.getStart(file), declaration.end))
	const unit =
		written
			.flatMap((text) => text.split('\n').slice(1))
			.map((line) => /^([ \t]+)\S/.exec(line)?.[1])
			.find((indent) => indent !== undefined) ?? (/^\t/m.test(file.text) ? '\t' : '  ')
	return {
		semicolons: written[0]?.endsWith(';') ?? true,
		trailingCommas: written.some((text) => /,\s*\n\s*\}/.test(text)),
		format: {
			newLineCharacter: newline,
			convertTabsToSpaces: !unit.startsWith('\t'),
			indentSize: unit.startsWith('\t') ? 4 : unit.length,
			tabSize: unit.startsWith('\t') ? 4 : unit.length,
			insertSpaceAfterCommaDelimiter: true,
			insertSpaceAfterOpeningAndBeforeClosingNonemptyBraces: !written.some((text) => /\{\S[^\n]*\}/.test(text)),
		},
	}
}

/** Devuelve a cada import que no cambia su texto original y pone a los demás el `;` y la coma final del archivo. */
function withOriginalText(block: string, originals: ReadonlyMap<string, string>, { semicolons, trailingCommas }: ImportStyle): string {
	const file = parse(block)
	return importsOf(file)
		.reverse()
		.reduce((text, declaration) => {
			const printed = declaration.getText(file)
			const bare = (trailingCommas ? printed.replace(/([^,{\s])(\r?\n[ \t]*\})/, '$1,$2') : printed).replace(/;$/, '')
			const replacement = originals.get(tokens(printed)) ?? (semicolons ? `${bare};` : bare)
			return text.slice(0, declaration.getStart(file)) + replacement + text.slice(declaration.end)
		}, block)
}

/** Las líneas enteras de un grupo que se queda vacío, con la línea en blanco que sobraría. */
function removal(content: string, start: number, end: number): [number, number] {
	const lineStart = content.lastIndexOf('\n', start - 1) + 1
	const from = content.slice(lineStart, start).trim() ? start : lineStart
	const lineEnd = content.indexOf('\n', end)
	let to = lineEnd < 0 || content.slice(end, lineEnd).trim() ? end : lineEnd + 1
	const blankBefore = /(?:^\s*|\n[ \t\r]*\n)$/.test(content.slice(0, from))
	const blankAfter = /^[ \t\r]*\n/.exec(content.slice(to))
	if (blankBefore && blankAfter) to += blankAfter[0].length
	return [from, to]
}

/** Las ediciones de un grupo de imports, con posiciones relativas a la sección. */
function runEdit(file: ts.SourceFile, run: readonly ts.ImportDeclaration[], used: ReadonlySet<string>, mode: ts.OrganizeImportsMode, style: ImportStyle): { start: number; end: number; newText: string } | undefined {
	const content = file.text
	const newline = style.format.newLineCharacter!
	const start = run[0]!.getStart(file)
	const last = run.at(-1)!
	const end = ts.getTrailingCommentRanges(content, last.end)?.at(-1)?.end ?? last.end
	const indent = indentAt(content, start)
	const text = dedented(content, start, end)
	const kept = [...new Set(run.flatMap(bindings))].filter((name) => used.has(name))
	const usage = kept.length ? `export { ${kept.join(', ')} };` : ''
	const result = organized(`${text}${newline}${newline}${usage}${newline}`, mode, style.format)
	if (result === undefined) return undefined
	const block = (usage ? result.slice(0, result.lastIndexOf('export {')) : result).trimEnd()
	if (tokens(block) === tokens(text)) return undefined
	if (!block) {
		const [from, to] = removal(content, start, end)
		return { start: from, end: to, newText: '' }
	}
	const source = parse(text)
	const originals = new Map(importsOf(source).map((declaration) => [tokens(declaration.getText(source)), declaration.getText(source)]))
	const newText = withOriginalText(block, originals, style).replace(/\r?\n(?=[^\r\n])/g, `${newline}${indent}`)
	return { start, end, newText }
}

const identifiers = (text: string): string[] => text.match(/[\p{ID_Start}$_][\p{ID_Continue}$\u200c\u200d]*/gu) ?? []

/** Si el contenido de unas llaves de la plantilla es una expresión que TypeScript puede leer. */
const readable = (code: string): boolean => !ts.transpileModule(`(${code})`, { reportDiagnostics: true }).diagnostics?.length

/**
 * Los nombres del script que la sección `<script>` usa fuera de su código: etiquetas, expresiones y
 * valores de la plantilla y el atributo `generic`. Sobra antes que falta: un import de más no rompe
 * nada, así que ante la duda cuenta todo el texto de la plantilla.
 */
function namesUsedOutside(source: string, filename: string): string[] {
	const { script, template } = parseSfc(source, filename)
	const markup = `<template>${template.content}</template>`
	const { ranges } = templateExpressionRanges(markup)!
	const expressions = ranges.map(([start, end]) => markup.slice(start, end))
	// Unas llaves ilegibles indican que no se ha sabido dónde acaban (un `}` en una expresión
	// regular). Los valores entre comillas acaban en su comilla.
	const doubtful = ranges.some(([start, end]) => markup[start] === '{' && !/["']/.test(markup[start - 1]!) && !readable(markup.slice(start + 1, end - 1)))
	// Los comentarios no se quitan antes: un `<!--` dentro de un atributo escondería etiquetas.
	const tags = [...template.content.matchAll(/<\/?([^\s/>]+)/g)].map((match) => match[1]!)
	const unquoted = [...template.content.matchAll(/=([^\s"'`=<>{}]+)/g)].map((match) => match[1]!)
	const generic = script.implicit ? undefined : sectionAttribute(source, script, 'generic')?.value
	return [...(doubtful ? [template.content] : expressions), ...tags, ...unquoted, generic ?? ''].flatMap(identifiers)
}

/** Las ediciones de una sección; vacías si ya está como la dejaría la acción. */
function sectionEdits(context: FeatureContext, section: SfcSection, mode: ts.OrganizeImportsMode): TextEdit[] {
	const source = context.document.getText()
	const file = parse(section.content)
	if (!importsOf(file).length) return []
	const style = importStyle(file, source.includes('\r\n') ? '\r\n' : '\n')
	// Usado dentro de la sección: lo que TypeScript conservaría al quitar los que sobran.
	const cleaned = organized(section.content, ts.OrganizeImportsMode.RemoveUnused, style.format)
	if (cleaned === undefined) return []
	const used = new Set([...importsOf(parse(cleaned)).flatMap(bindings), ...(section.name === 'script' ? namesUsedOutside(source, context.component.filename) : [])])
	return importRuns(file).flatMap((run) => {
		const edit = runEdit(file, run, used, mode, style)
		return edit ? [{ range: toRange(context.document, section.contentStart + edit.start, section.contentStart + edit.end), newText: edit.newText }] : []
	})
}

/**
 * `source.organizeImports`, `source.sortImports` y `source.removeUnusedImports`. Sólo se calculan
 * cuando el cliente los pide con `only` (al guardar o desde «Acción de origen»), así que no
 * aparecen entre las correcciones rápidas.
 */
export function organizeImportsActions(context: FeatureContext, only: readonly string[] | undefined): CodeAction[] {
	const requested = actions.filter(({ kind }) => only?.some((wanted) => kind === wanted || kind.startsWith(`${wanted}.`)))
	if (!requested.length) return []
	const scripts = sections(context.document.getText(), context.component.filename).filter((section) => section.name === 'script' || section.name === 'server')
	return requested.flatMap(({ kind, mode, title }) => {
		const edits = scripts.flatMap((section) => sectionEdits(context, section, mode))
		return edits.length ? [{ title: title(), kind, edit: { changes: { [context.document.uri]: edits } } }] : []
	})
}
