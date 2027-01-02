import type { TextDocument } from 'vscode-languageserver-textdocument'
import type { Diagnostic, Range } from 'vscode-languageserver/node'

import ts from '@typescript/typescript6'
import { existsSync } from 'node:fs'
import { join, relative, resolve, sep } from 'node:path'
import { DiagnosticSeverity, DiagnosticTag } from 'vscode-languageserver/node'

import type { AutoImport } from '../autoimports/registry'
import type { CompileDiagnostic } from '../compiler/parser/sfc'
import type { LocatedDocument } from './features'
import type { VirtualComponent } from './model'
import type { MeekoProject } from './project'
import type { Turn } from './turns'

import { discoverAutoImportsSync } from '../autoimports/registry'
import { checkSource } from '../check'
import { doubleBracesMessage } from '../compiler/double-braces'
import { interpolationClose } from '../compiler/parser/interpolation'
import { MeekoCompileError, parseSfc } from '../compiler/parser/sfc'
import { projectRoot } from '../compiler/project-root'
import { assertRouteBlockPlacement } from '../compiler/transforms/route-block'
import { handlerContract } from './app-index'
import { configWarnings } from './config-diagnostics'
import { documentationMarkdown, identifierRange, virtualDocuments } from './features'
import { t } from './l10n'
import { sourceRange } from './locations'
import { formFilesRouteDiagnostics } from './native-forms'
import { pathKey } from './project'

/** Fin del token que empieza en `offset`; un carácter si no hay token reconocible. */
export function tokenEnd(source: string, offset: number): number {
	if (offset >= source.length) return source.length
	const scanner = ts.createScanner(ts.ScriptTarget.Latest, false, ts.LanguageVariant.Standard, source.slice(offset, offset + 4096))
	const kind = scanner.scan()
	const end = scanner.getTokenEnd()
	const trivia = kind === ts.SyntaxKind.WhitespaceTrivia || kind === ts.SyntaxKind.NewLineTrivia || kind === ts.SyntaxKind.Unknown || kind === ts.SyntaxKind.EndOfFileToken
	return trivia || end <= 0 ? offset + 1 : offset + end
}

function toRange(document: TextDocument, start: number, end: number): Range {
	return { start: document.positionAt(start), end: document.positionAt(end) }
}

function semanticDiagnostics(project: MeekoProject, component: VirtualComponent): readonly ts.Diagnostic[] {
	try {
		return [
			...project.service.getSyntacticDiagnostics(component.virtualFilename),
			...project.service.getSemanticDiagnostics(component.virtualFilename),
		]
	} catch {
		return []
	}
}

/** Lo que TypeScript no declara: comprobar sólo unos nodos de un archivo, como hace su servidor con la parte visible. */
type PartialCheck = (file: ts.SourceFile, token: undefined, nodes: readonly ts.Node[]) => unknown

/**
 * Comprueba un componente sentencia a sentencia y cede el turno entre ellas. TypeScript guarda lo que
 * resuelve, así que pedir después sus diagnósticos, que es una sola llamada, tarda muy poco.
 */
async function checkInTurns(project: MeekoProject, component: VirtualComponent, turn: Turn): Promise<void> {
	for (const { virtualFilename } of [...(component.server ? [component.server] : []), component]) {
		let file: ts.SourceFile | undefined
		let check: PartialCheck | undefined
		const attempt = (work: () => void): void => {
			try {
				work()
			} catch {
				// The call for all the diagnostics decides what to do with a failure of TypeScript.
				file = undefined
			}
		}
		attempt(() => {
			const program = project.service.getProgram()
			file = program?.getSourceFile(virtualFilename)
			check = program?.getSemanticDiagnostics as PartialCheck | undefined
		})
		await turn()
		for (const statement of file?.statements ?? []) {
			attempt(() => check?.(file!, undefined, [statement]))
			if (!file) break
			await turn()
		}
	}
}

/** Primera línea del script; ubica errores que no pertenecen a una posición concreta. */
function scriptStart(source: string, filename: string): number {
	try {
		return parseSfc(source, filename).script.start
	} catch {
		return 0
	}
}

function lineRange(document: TextDocument, offset: number): Range {
	const start = document.positionAt(offset)
	const text = document.getText()
	const lineEnd = text.slice(offset).search(/\r?\n|\r|$/)
	return { start, end: document.positionAt(offset + Math.max(lineEnd, 0)) }
}

/** Etiqueta de apertura `<script ...>` que empieza en `offset`, si la hay. */
function openingTagRange(source: string, offset: number): [number, number] | undefined {
	const match = /<script\b[^>]*>/y
	match.lastIndex = offset
	return match.exec(source) ? [offset, match.lastIndex] : undefined
}

/**
 * The span of the attribute `name` (as written, any case) in the opening tag that starts at
 * `offset`: `bind:` in `<div bind: class="x">`. Values in quotes are skipped.
 */
function attributeInTag(source: string, offset: number, name: string): [number, number] | undefined {
	const lower = name.toLowerCase()
	const attribute = /\s([^\s=>"'/]+)|"[^"]*"|'[^']*'|(\/?>)/g
	attribute.lastIndex = offset + 1
	for (let match = attribute.exec(source); match; match = attribute.exec(source)) {
		if (match[2]) return undefined
		if (match[1]?.toLowerCase() === lower) return [match.index + 1, match.index + 1 + match[1].length]
	}
	return undefined
}

/** The errors of {@link assertRouteBlockPlacement} itself. */
const placementCodes: ReadonlySet<string> = new Set(['MEEK044', 'MEEK100', 'MEEK144', 'MEEK163'])

/**
 * MEEK044: `<script server>` fuera de una página de `app/pages` de alguna raíz configurada.
 * MEEK100: `generic` en una página, un layout, `app.meeko` o una página de error.
 * MEEK144: `defineLayout` fuera de un layout con nombre de `app/layouts` distinto de `default`.
 * MEEK163: `keep-mounted` donde `generic` tampoco se admite.
 */
function placementDiagnostic(project: MeekoProject, source: string, filename: string): CompileDiagnostic | undefined {
	try {
		assertRouteBlockPlacement(source, filename, project.sourceRoots())
	} catch (error) {
		// Other structural errors come from `meeko check` itself.
		if (error instanceof MeekoCompileError) return placementCodes.has(error.diagnostic.code) ? error.diagnostic : undefined
		throw error
	}
	return undefined
}

const severities: Partial<Record<ts.DiagnosticCategory, DiagnosticSeverity>> = {
	[ts.DiagnosticCategory.Error]: DiagnosticSeverity.Error,
	[ts.DiagnosticCategory.Warning]: DiagnosticSeverity.Warning,
}

/**
 * Diagnósticos de TypeScript y autoimports del bloque `<script server>`. `meeko check` sólo
 * compila el componente; el bloque se comprueba como un módulo propio en el proyecto del editor.
 */
function serverBlockDiagnostics(project: MeekoProject, component: VirtualComponent, document: TextDocument): Diagnostic[] {
	const server = component.server
	if (!server) return []
	const block = server.spans[0]!
	const fallback = lineRange(document, block.sourceStart)
	const result: Diagnostic[] = []
	for (const problem of server.problems) {
		result.push({
			range: identifierRange({ component: server, document }, problem.name) ?? fallback,
			message: problem.message,
			code: 'MEEK_AUTOIMPORT',
			source: 'Meeko',
			severity: DiagnosticSeverity.Error,
		})
	}
	for (const item of semanticDiagnostics(project, server)) {
		const severity = severities[item.category]
		if (severity === undefined) continue
		const range = item.start === undefined ? undefined : sourceRange(server, item.start, item.length ?? 0)
		const message = ts.flattenDiagnosticMessageText(item.messageText, '\n')
		result.push({
			range: range ? toRange(document, range[0], range[1] > range[0] ? range[1] : tokenEnd(document.getText(), range[0])) : fallback,
			message: range ? message : t('Generated TypeScript: {0}', message),
			code: `TS${item.code}`,
			source: 'Meeko',
			severity,
		})
	}
	return result
}

/** Sugerencias de TypeScript para usos de un símbolo `@deprecated`: 6385 (símbolo) y 6387 (firma). */
const deprecatedCodes = new Set([6385, 6387])

/**
 * Usos de símbolos marcados `@deprecated` en el script y la plantilla: una pista tachada con el motivo de su etiqueta `@deprecated`.
 */
function deprecatedDiagnostics(project: MeekoProject, component: VirtualComponent, document: TextDocument): Diagnostic[] {
	const result: Diagnostic[] = []
	const seen = new Set<string>()
	const source = document.getText()
	for (const virtual of virtualDocuments(component)) {
		let suggestions: readonly ts.DiagnosticWithLocation[]
		try {
			suggestions = project.service.getSuggestionDiagnostics(virtual.virtualFilename)
		} catch {
			continue
		}
		for (const item of suggestions) {
			if (item.reportsDeprecated === undefined && !deprecatedCodes.has(item.code)) continue
			const range = sourceRange(virtual, item.start, item.length)
			if (!range || range[1] <= range[0]) continue
			const key = `${range[0]}:${range[1]}:${item.code}`
			if (seen.has(key)) continue
			seen.add(key)
			const name = source.slice(range[0], range[1])
			let reason: string | undefined
			try {
				const tag = project.service.getQuickInfoAtPosition(virtual.virtualFilename, item.start)?.tags?.find((entry) => entry.name === 'deprecated')
				reason = tag?.text ? documentationMarkdown(tag.text).trim() : undefined
			} catch {
				reason = undefined
			}
			const subject = item.code === 6387 ? t("This signature of '{0}' is deprecated", name) : t("'{0}' is deprecated", name)
			result.push({
				range: toRange(document, range[0], range[1]),
				message: reason ? `${subject}: ${reason}` : `${subject}.`,
				code: `TS${item.code}`,
				source: 'Meeko',
				severity: DiagnosticSeverity.Hint,
				tags: [DiagnosticTag.Deprecated],
			})
		}
	}
	return result
}

function staticAutoImports(root: string): readonly AutoImport[] {
	try {
		return discoverAutoImportsSync(root)
	} catch {
		return []
	}
}

const configNames = ['meeko.config.ts', 'meeko.config.mts', 'meeko.config.js', 'meeko.config.mjs']

/** `meeko.config.*` of a project root, if there is one. */
function projectConfigFile(root: string): string | undefined {
	return configNames.map((name) => join(root, name)).find((file) => existsSync(file))
}

/**
 * A failure of `meeko.config.*` while a component is checked: `loadMeekoConfig` prefixes its
 * validation errors with the file (`<file>: document.head: …`) and wraps import errors in
 * `No se puede cargar <file>: …`.
 */
const configFailure = /^(No se puede cargar )?(.*?[\\/]meeko\.config\.(?:ts|mts|js|mjs))(?::[ \t]+|[ \t]+)([\s\S]*)$/

function unwrapExpression(node: ts.Expression): ts.Expression {
	let current = node
	while (ts.isParenthesizedExpression(current) || ts.isAsExpression(current) || ts.isSatisfiesExpression(current) || ts.isNonNullExpression(current) || ts.isTypeAssertionExpression(current)) {
		current = current.expression
	}
	return current
}

function memberName(name: ts.PropertyName): string | undefined {
	return ts.isIdentifier(name) || ts.isStringLiteral(name) || ts.isNumericLiteral(name) || ts.isNoSubstitutionTemplateLiteral(name) ? name.text : undefined
}

/**
 * Range in `meeko.config.*` of what a validation message names: `document.head: titleTemplate must
 * be a string` marks `titleTemplate` inside `document.head`. Each name of the message that is a
 * property of the current object literal (or `[n]`, an element of the current array) goes one level
 * down; the deepest one found is the range. Without one, the `export default` line, or the first one.
 */
export function configErrorRange(text: string, filename: string, message: string): [number, number] {
	const source = ts.createSourceFile(filename, text, ts.ScriptTarget.Latest, true, /\.m?js$/.test(filename) ? ts.ScriptKind.JS : ts.ScriptKind.TS)
	const exported = source.statements.find(ts.isExportAssignment)
	const lineEnd = (offset: number): number => offset + Math.max(text.slice(offset).search(/\r?\n|\r|$/), 0)
	if (!exported) return [0, Math.max(lineEnd(0), 1)]
	let start = exported.getStart(source)
	let end = lineEnd(start)
	let current: ts.Expression | undefined = unwrapExpression(exported.expression)
	// `export default config`, declared in the same file.
	if (ts.isIdentifier(current)) {
		const name = current.text
		const declaration = source.statements
			.filter(ts.isVariableStatement)
			.flatMap((statement) => [...statement.declarationList.declarations])
			.find((item) => ts.isIdentifier(item.name) && item.name.text === name)
		current = declaration?.initializer ? unwrapExpression(declaration.initializer) : undefined
	}
	// `defineMeekoConfig({ … })`.
	if (current && ts.isCallExpression(current)) current = current.arguments[0] ? unwrapExpression(current.arguments[0]) : undefined
	for (const token of message.match(/[A-Za-z_$][\w$]*|\[\d+\]/g) ?? []) {
		if (!current) break
		if (ts.isObjectLiteralExpression(current)) {
			if (token.startsWith('[')) break
			const member = current.properties.find((item) => item.name !== undefined && memberName(item.name) === token)
			if (!member?.name) continue
			start = member.name.getStart(source)
			end = member.name.getEnd()
			current = ts.isPropertyAssignment(member) ? unwrapExpression(member.initializer) : undefined
		} else if (ts.isArrayLiteralExpression(current) && token.startsWith('[')) {
			const element = current.elements[Number(token.slice(1, -1))]
			if (!element) break
			start = element.getStart(source)
			end = Math.min(element.getEnd(), lineEnd(start))
			current = unwrapExpression(element)
		} else {
			break
		}
	}
	return [start, end > start ? end : start + 1]
}

/**
 * Receives the diagnostics of a project's `meeko.config.*` found while a component is checked:
 * its validation error, or `[]` once the configuration loads again.
 */
export type ConfigDiagnosticsReporter = (filename: string, diagnostics: Diagnostic[]) => void

/** The diagnostic of a configuration failure, in the configuration file itself, or `undefined` if the error is another one. */
function configDiagnostic(message: string, locate: (filename: string) => LocatedDocument | undefined): { filename: string; uri: string; message: string; diagnostic: Diagnostic } | undefined {
	const failure = configFailure.exec(message)
	if (!failure) return undefined
	const filename = resolve(failure[2]!)
	const target = locate(filename)
	if (!target) return undefined
	const loadFailure = failure[1] !== undefined
	const detail = failure[3]!.trim()
	const [start, end] = configErrorRange(target.document.getText(), filename, loadFailure ? '' : detail)
	const text = loadFailure ? t('Cannot load the configuration: {0}', detail) : detail
	return {
		filename,
		uri: target.uri,
		message: text,
		diagnostic: { range: toRange(target.document, start, end), message: text, code: 'MEEK_CONFIG', source: 'Meeko', severity: DiagnosticSeverity.Error },
	}
}

/**
 * Diagnósticos de `meeko check` para un componente, con el rango completo de cada error.
 * El rango sale del diagnóstico equivalente del servicio TypeScript del editor o, si no
 * existe, del token que empieza en la posición informada por el CLI.
 *
 * Un error de `meeko.config.*` no es del componente: con `reportConfig` se entrega en el propio
 * archivo de configuración, en la propiedad que nombra, y no en cada componente; sin él, se marca
 * al principio del script con un enlace a esa propiedad.
 */
export async function componentDiagnostics(project: MeekoProject, document: TextDocument, filename: string, locate: (filename: string) => LocatedDocument | undefined, reportConfig?: ConfigDiagnosticsReporter, turn?: Turn): Promise<Diagnostic[]> {
	await project.ready()
	await turn?.()
	if (turn) {
		const opened = project.component(filename)
		if (opened?.source === document.getText()) await checkInTurns(project, opened, turn)
	}
	const source = document.getText()
	const component = project.component(filename)
	const current = component && component.source === source ? component : undefined
	const trusted = project.trusted
	const placement = placementDiagnostic(project, source, filename)
	const blockDiagnostics = current ? serverBlockDiagnostics(project, current, document) : []
	await turn?.()
	if (current) blockDiagnostics.push(...deprecatedDiagnostics(project, current, document))
	await turn?.()
	let found: CompileDiagnostic[]
	try {
		const memoryDeclarations = project.memoryDeclarations()
		found = await checkSource(source, filename, {
			withinProject: true,
			...(trusted ? {} : { autoImports: (root) => (pathKey(root) === pathKey(project.root) ? project.autoImports() : staticAutoImports(root)) }),
			...(memoryDeclarations ? { memoryDeclarations } : {}),
		})
	} catch (error) {
		const message = error instanceof Error ? error.message : String(error)
		const placed = placement ? [compileDiagnostic(document, placement)] : []
		const config = configDiagnostic(message, locate)
		if (config && reportConfig) {
			const target = locate(config.filename)
			reportConfig(config.filename, [config.diagnostic, ...(target ? configWarnings(target.document, config.filename) : [])])
			return [...placed, ...blockDiagnostics]
		}
		if (!config) clearConfig(project, reportConfig, locate)
		const autoImport = /^(?:Autoimport ambiguo (\S+?):|El autoimport (\S+) no está disponible)/.exec(message)
		const name = autoImport?.[1] ?? autoImport?.[2]
		const range = (name && component && component.source === source && identifierRange({ component, document }, name)) || lineRange(document, scriptStart(source, filename))
		return [
			...placed,
			{
				range,
				message,
				code: name ? 'MEEK_AUTOIMPORT' : 'MEEK_CHECK',
				source: 'Meeko',
				severity: DiagnosticSeverity.Error,
				...(config ? { relatedInformation: [{ location: { uri: config.uri, range: config.diagnostic.range }, message: config.message }] } : {}),
			},
			...blockDiagnostics,
		]
	}
	clearConfig(project, reportConfig, locate)
	if (placement) found = [placement, ...found]
	// MEEK149 of the routes: a file input of a form whose action does not accept files (as `meeko check`).
	if (source.includes('useForm')) {
		const index = await project.appIndex()
		found = [
			...found,
			...formFilesRouteDiagnostics(
				source,
				filename,
				index.api,
				(file) => handlerContract(file, 'api')?.form,
				(file) => relative(project.root, file).replaceAll('\\', '/'),
			),
		]
	}
	await turn?.()
	const typescript = current ? semanticDiagnostics(project, current) : []
	const own = resolve(filename)
	// The compiler emits template expressions for several render paths; report each error once.
	const seen = new Set<string>()
	found = found.filter((item) => {
		const key = `${item.filename}:${item.code}:${item.location.offset}:${item.message}`
		if (seen.has(key)) return false
		seen.add(key)
		return true
	})
	return found
		.map((item): Diagnostic => {
			const diagnostic: Diagnostic = { range: toRange(document, 0, 0), message: item.message, code: item.code, source: 'Meeko', severity: item.severity === 'warning' ? DiagnosticSeverity.Warning : DiagnosticSeverity.Error }
			if (pathKey(item.filename) !== pathKey(own)) {
				// Errors in imported modules are reported where the component starts, with a link to their file.
				const target = locate(item.filename)
				diagnostic.range = lineRange(document, scriptStart(source, filename))
				diagnostic.message = `${relative(project.root, item.filename).replaceAll('\\', '/')}:${item.location.line}:${item.location.column} ${item.message}`
				if (target) {
					const position = target.document.positionAt(item.location.offset)
					diagnostic.relatedInformation = [
						{
							location: { uri: target.uri, range: { start: position, end: target.document.positionAt(tokenEnd(target.document.getText(), item.location.offset)) } },
							message: item.message,
						},
					]
				}
				return diagnostic
			}
			const offset = item.location.offset
			// `bind` without a value is usually `bind:attr` being written: name both forms.
			if (item.code === 'MEEK113' && /^bind(?![\w$:.-])\s*(?!=)/.test(source.slice(offset, offset + 64))) {
				diagnostic.message = t('`bind` without a value: write `bind:attribute="expression"` for an attribute or a prop, or `bind="obj"` to pass an object')
			}
			// `{{ expr }}`: the whole interpolation, both pairs of braces.
			if (item.code === 'MEEK020' && item.message === doubleBracesMessage && source[offset] === '{') {
				const close = interpolationClose(source, offset)
				if (close !== undefined) {
					diagnostic.range = toRange(document, offset, close + 1)
					return diagnostic
				}
			}
			// A directive without its value yet (`bind:class`): what it needs, instead of TypeScript's words.
			const unvalued = item.code === 'MEEK020' ? /^((?:bind|on|model|if|each):[\w$.:-]+)(?![\w$.:-]|\s*=)/.exec(source.slice(offset, offset + 128)) : null
			if (unvalued) diagnostic.message = t('{0} needs a value: {1}="expression"', unvalued[1]!, unvalued[1]!)
			// MEEK012 is reported at the tag: mark the attribute itself (`bind:` while it is written).
			const invalid = item.code === 'MEEK012' ? /^(?:Atributo dinámico no válido: (.*)|Directiva de plantilla no admitida: (.*))$/.exec(item.message) : null
			if (invalid && source[offset] === '<') {
				const name = invalid[1] === undefined ? invalid[2]! : `bind:${invalid[1]}`
				const range = attributeInTag(source, offset, name)
				if (range) {
					if (name === 'bind:') diagnostic.message = t('`bind:` needs the name of an attribute or a prop: bind:class="expression"')
					diagnostic.range = toRange(document, range[0], range[1])
					return diagnostic
				}
			}
			const tag = item.code === 'MEEK043' || item.code === 'MEEK044' ? openingTagRange(source, offset) : undefined
			if (tag) {
				diagnostic.range = toRange(document, tag[0], tag[1])
				return diagnostic
			}
			let end: number | undefined
			if (component) {
				for (const candidate of typescript) {
					if (`TS${candidate.code}` !== item.code || candidate.start === undefined || candidate.length === undefined) continue
					const range = sourceRange(component, candidate.start, candidate.length)
					if (range?.[0] === offset && range[1] > offset) {
						end = range[1]
						break
					}
					// A quoted key, such as a hyphenated snippet name (`name="cell-email"`): the value inside the quotes.
					if (range?.[0] === offset - 1 && (source[offset - 1] === '"' || source[offset - 1] === "'") && range[1] - 1 > offset) {
						end = range[1] - 1
						break
					}
				}
			}
			// MEEK107 marks the whole value of `html="..."`, up to its closing quote, and so do MEEK112,
			// MEEK113 and MEEK031 when they are about a whole value (`is="..."`, `bind="..."`).
			if (end === undefined && (item.code === 'MEEK107' || item.code === 'MEEK112' || item.code === 'MEEK113' || item.code === 'MEEK031')) {
				const quote = source[offset - 1]
				const close = quote === '"' || quote === "'" ? source.indexOf(quote, offset) : -1
				if (close > offset) end = close
			}
			// `on:event`, `model:name` and `bind:prop` on a component are reported at the attribute name, and a missing
			// model, snippet or `<render args>` at the tag: mark the whole directive or tag name.
			// MEEK080 marks the whole `useElementRef("name")` call, and MEEK110 the `if` of a `<snippet>`.
			const directive = end === undefined ? (item.code === 'MEEK080' ? /^useElementRef\s*\(\s*(["'`])[^"'`]*\1\s*\)/ : item.code === 'MEEK110' ? /^if(?::when)?/ : /^(?:(?:on|model|bind):[\w$]+|model(?![\w$:])|<[A-Za-z][\w$.-]*)/).exec(source.slice(offset, offset + 256)) : null
			diagnostic.range = toRange(document, offset, end ?? (directive ? offset + directive[0].length : tokenEnd(source, offset)))
			return diagnostic
		})
		.concat(blockDiagnostics)
}

/**
 * The configuration loaded (it runs before the component compiles): its earlier failure is gone,
 * and only the retired entries of `modules` (MEEK126, read from the text) remain.
 */
function clearConfig(project: MeekoProject, reportConfig: ConfigDiagnosticsReporter | undefined, locate: (filename: string) => LocatedDocument | undefined): void {
	if (!reportConfig) return
	const file = projectConfigFile(project.root)
	const target = file ? locate(file) : undefined
	const warnings = file && target ? configWarnings(target.document, file) : []
	if (file && (project.trusted || warnings.length)) reportConfig(file, warnings)
}

function compileDiagnostic(document: TextDocument, item: CompileDiagnostic): Diagnostic {
	const source = document.getText()
	const [start, end] = openingTagRange(source, item.location.offset) ?? [item.location.offset, tokenEnd(source, item.location.offset)]
	return { range: toRange(document, start, end), message: item.message, code: item.code, source: 'Meeko', severity: DiagnosticSeverity.Error }
}

/** Rango del tipo de `defineProps` (u otro tipo) que empieza en `offset` dentro del script. */
export function contractRange(source: string, filename: string, offset: number): [number, number] {
	try {
		const script = parseSfc(source, filename).script
		const relativeOffset = offset - script.contentStart
		const ast = ts.createSourceFile(filename, script.content, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS)
		let end = -1
		const visit = (node: ts.Node): void => {
			if (node.getStart(ast) === relativeOffset && ts.isTypeNode(node)) end = Math.max(end, node.getEnd())
			if (node.getStart(ast) <= relativeOffset && relativeOffset < node.getEnd()) ts.forEachChild(node, visit)
		}
		visit(ast)
		if (end > relativeOffset) return [offset, script.contentStart + end]
	} catch {
		/* Fall back to the token below. */
	}
	return [offset, tokenEnd(source, offset)]
}

/**
 * Raíz de la aplicación cuya comprobación de proyecto (tipos de los componentes y contratos de
 * páginas) puede cambiar con esta ruta: cualquier `.meeko`, archivo TypeScript, configuración o
 * carpeta (creada, borrada o renombrada) de una aplicación con `app/`. Nunca lo generado en
 * `.meeko/` ni las dependencias.
 */
export function projectCheckRoot(path: string): string | undefined {
	const root = projectRoot(path)
	const inner = relative(root, resolve(path))
	if (!inner || inner === '..' || inner.startsWith(`..${sep}`)) return undefined
	const parts = inner.split(sep)
	if (parts[0] === '.meeko' || parts.some((part) => part === 'node_modules' || part === '.git')) return undefined
	const name = parts.at(-1)!
	const relevant =
		(/\.(?:meeko|[cm]?ts)$/.test(name) && !name.endsWith('.d.meeko.ts')) ||
		/^meeko\.config\.[cm]?[jt]s$/.test(name) ||
		/^tsconfig.*\.json$/.test(name) ||
		name === 'package.json' ||
		// A folder: it has no extension, and a removed one cannot be checked on disk.
		!name.includes('.')
	if (!relevant) return undefined
	return frameworkContractRoot(path) ?? (existsSync(join(root, 'app')) ? root : undefined)
}

/** Raíz del proyecto cuyo contrato de páginas depende de este archivo, si lo hay. */
export function frameworkContractRoot(filename: string): string | undefined {
	const root = projectRoot(filename)
	const parts = relative(root, resolve(filename)).split(sep)
	const app = parts.indexOf('app')
	if (app < 0) return undefined
	const area = parts[app + 1]
	const basename = parts.at(-1) ?? ''
	if (area === 'pages' && (basename.endsWith('.meeko') || basename.endsWith('.route.ts'))) return root
	if (area === 'layouts' && basename.endsWith('.meeko')) return root
	if (area === 'app.meeko' || area === 'error.meeko') return root
	return undefined
}
