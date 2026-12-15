import ts from '@typescript/typescript6'
import { readFile, realpath } from 'node:fs/promises'
import { join, relative, resolve } from 'node:path'

import type { CheckInput } from '../check'
import type { CompileDiagnostic, SfcSection } from '../compiler/parser/sfc'
import type { TemplateAttribute, TemplateNode } from '../compiler/parser/template'

import { discoverAutoImports, discoverComponents } from '../autoimports/registry'
import { freeReferences } from '../autoimports/transform'
import { locate, MeekoCompileError, parseSfc } from '../compiler/parser/sfc'
import { attributeValueStart, decodeTemplateExpression, expressionSourceOffset, parseTemplate, templateElements } from '../compiler/parser/template'
import { compareVersions, installedPackageDirectory, minimumVersion } from './module-loader'
import { parseExpression, plainProperty } from './template-expression'

/** The diagnostic code of a symbol of `@meekojs/ui` newer than the version that `package.json` declares. */
export const uiSinceDiagnostic = 'MEEK153'

const uiPackage = '@meekojs/ui'

/** The version of a symbol that no release of the package has. */
const unreleasedVersion = 'unreleased'

/** The fields of `package.json` that declare the version of a dependency, the one that installs it first. */
const dependencyFields = ['dependencies', 'devDependencies', 'optionalDependencies', 'peerDependencies'] as const

/** Names by the version of the package that added them. */
type NamesByVersion = Readonly<Record<string, readonly string[]>>

/** `since.json` of `@meekojs/ui`, which `pnpm skill:catalog` of the repository of Meeko writes. */
interface UISinceIndex {
	readonly exports: NamesByVersion
	readonly components: Readonly<Record<string, { readonly since: string; readonly props: NamesByVersion; readonly members?: NamesByVersion }>>
}

/** What a component of the index has that the declared version may not: itself, or some of its props and members. */
interface NewerComponent {
	readonly since?: string
	readonly props: ReadonlyMap<string, string>
	/** Events, models, snippets and fields of the props, as the index names them: `on:select`, `model:open`, `snippet:row`, `items.badge`. */
	readonly members: ReadonlyMap<string, string>
}

/** The symbols that the declared version may not have, with the version that added each one. */
interface NewerSymbols {
	readonly exports: ReadonlyMap<string, string>
	readonly components: ReadonlyMap<string, NewerComponent>
}

/** A use of a symbol: the symbol as the message names it, its version and its offset in the file. */
interface NewerUse {
	readonly symbol: string
	readonly since: string
	readonly offset: number
}

async function readJson(file: string): Promise<unknown> {
	try {
		return JSON.parse(await readFile(file, 'utf8')) as unknown
	} catch {
		// Without the file there is nothing to compare; an invalid package.json fails elsewhere.
		return undefined
	}
}

function declaredRange(manifest: unknown): string | undefined {
	const fields = (manifest ?? {}) as Readonly<Record<string, Readonly<Record<string, unknown>> | undefined>>
	const range = dependencyFields.map((field) => fields[field]?.[uiPackage]).find((value) => value !== undefined)
	return typeof range === 'string' ? range : undefined
}

function newerSymbols(index: UISinceIndex, minimum: string): NewerSymbols {
	const isNewer = (version: string): boolean => version === unreleasedVersion || compareVersions(version, minimum) > 0
	const newer = (names: NamesByVersion): Map<string, string> => new Map(Object.entries(names).flatMap(([version, list]) => (isNewer(version) ? list.map((name) => [name, version] as const) : [])))
	const components = new Map<string, NewerComponent>()
	for (const [name, { since, props, members = {} }] of Object.entries(index.components)) {
		const entry: NewerComponent = isNewer(since) ? { since, props: new Map(), members: new Map() } : { props: newer(props), members: newer(members) }
		if (entry.since || entry.props.size || entry.members.size) components.set(name, entry)
	}
	return { exports: newer(index.exports), components }
}

/** The name in the index of a component of the package by its file, whatever `ui.prefix` the application uses. */
function indexedComponent(packageDirectory: string, file: string): string | undefined {
	const path = relative(packageDirectory, file).replaceAll('\\', '/')
	const name = path.startsWith('../') ? undefined : /(?:^|\/)components\/(.+)\.meeko$/.exec(path)?.[1]
	return name && `UI${name.replace(/\/Index$/, '').replaceAll('/', '')}`
}

/** The tags of the application that are newer components, or components with newer props or members. */
async function newerTags(root: string, packageDirectory: string, newer: NewerSymbols): Promise<Map<string, NewerComponent>> {
	const directory = await realpath(packageDirectory)
	const tags = new Map<string, NewerComponent>()
	for (const { name, file } of await discoverComponents(root)) {
		const component = indexedComponent(directory, await realpath(file))
		const entry = component === undefined ? undefined : newer.components.get(component)
		if (entry) tags.set(name, entry)
	}
	return tags
}

/** The newer exports that the application uses without importing them, by the name it uses. */
async function newerAutoImports(root: string, newer: NewerSymbols): Promise<Map<string, string>> {
	const names = new Map<string, string>()
	if (!newer.exports.size) return names
	const registry = await discoverAutoImports(root)
	for (const { name, imported, specifier } of registry) {
		const since = specifier && isUISpecifier(specifier) ? newer.exports.get(imported) : undefined
		if (since) names.set(name, since)
	}
	// A name that the application also defines is its own.
	for (const { name, specifier } of registry) if (!specifier || !isUISpecifier(specifier)) names.delete(name)
	return names
}

const isUISpecifier = (specifier: string): boolean => specifier === uiPackage || specifier.startsWith(`${uiPackage}/`)

function moduleUses(code: string, filename: string, newer: NewerSymbols, autoImports: ReadonlyMap<string, string>): NewerUse[] {
	const uses: NewerUse[] = []
	if (code.includes(uiPackage)) {
		const file = ts.createSourceFile(filename, code, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS)
		for (const statement of file.statements) {
			if (!ts.isImportDeclaration(statement) && !ts.isExportDeclaration(statement)) continue
			if (!statement.moduleSpecifier || !ts.isStringLiteral(statement.moduleSpecifier) || !isUISpecifier(statement.moduleSpecifier.text)) continue
			const bindings = ts.isImportDeclaration(statement) ? statement.importClause?.namedBindings : statement.exportClause
			if (!bindings || (!ts.isNamedImports(bindings) && !ts.isNamedExports(bindings))) continue
			for (const element of bindings.elements) {
				const imported = element.propertyName ?? element.name
				const since = newer.exports.get(imported.text)
				if (since) uses.push({ symbol: imported.text, since, offset: imported.getStart(file) })
			}
		}
	}
	if ([...autoImports.keys()].some((name) => code.includes(name))) {
		for (const { name, start } of freeReferences(code, filename)) {
			const since = autoImports.get(name)
			if (since) uses.push({ symbol: name, since, offset: start })
		}
	}
	return uses
}

/** The fields of the object literals of an expression, as `path.key` from the prop that takes them, with their offset in it. */
function literalFields(node: ts.Expression, file: ts.SourceFile, path: string): Array<{ readonly path: string; readonly offset: number }> {
	if (ts.isArrayLiteralExpression(node)) return node.elements.flatMap((element) => literalFields(element, file, path))
	if (ts.isParenthesizedExpression(node) || ts.isAsExpression(node) || ts.isSatisfiesExpression(node)) return literalFields(node.expression, file, path)
	if (!ts.isObjectLiteralExpression(node)) return []
	return node.properties.flatMap((property) => {
		const plain = plainProperty(property)
		if (!plain) return []
		const field = `${path}.${plain.key}`
		return [{ path: field, offset: property.getStart(file) }, ...literalFields(plain.value, file, field)]
	})
}

/** The newer fields of the objects written in a bound attribute, such as `bind:items="[{ label, badge }]"`. */
function fieldUses(source: string, attribute: TemplateAttribute, prop: string, tag: string, members: ReadonlyMap<string, string>): NewerUse[] {
	const valueStart = attributeValueStart(source, attribute)
	if (valueStart === undefined || ![...members.keys()].some((name) => name.startsWith(`${prop}.`))) return []
	const quoted = /["']/.test(source[attribute.end - 1]!)
	const decoded = decodeTemplateExpression(source.slice(valueStart, attribute.end - (quoted ? 1 : 0)))
	const parsed = parseExpression(decoded.text)
	if (!parsed) return []
	return literalFields(parsed.expression, parsed.file, prop).flatMap(({ path, offset }) => {
		const since = members.get(path)
		// The parenthesis of parseExpression() shifts one character.
		return since ? [{ symbol: `El campo ${path} de <${tag}>`, since, offset: valueStart + expressionSourceOffset(decoded, offset - 1) }] : []
	})
}

/** The newer props, events, models and snippets that a tag uses. */
function tagUses(source: string, node: TemplateNode, entry: NewerComponent): NewerUse[] {
	const tag = node.componentName!
	const uses: NewerUse[] = entry.since ? [{ symbol: `<${tag}>`, since: entry.since, offset: node.start }] : []
	const add = (symbol: string, since: string | undefined, offset: number): void => {
		if (since) uses.push({ symbol: `${symbol} de <${tag}>`, since, offset })
	}
	for (const attribute of node.attrs ?? []) {
		// The source keeps the case of the name, which the HTML parser loses.
		const [, directive, name] = /^(?:(bind|on|model):)?([\w$-]+)/.exec(source.slice(attribute.start, attribute.end)) ?? []
		if (name === undefined) continue
		if (directive === 'on') add(`El evento ${name}`, entry.members.get(`on:${name}`), attribute.start)
		else if (directive === 'model') add(`El modelo ${name}`, entry.members.get(`model:${name}`), attribute.start)
		else if (directive === undefined && name === 'model') add('El modelo', entry.members.get('model'), attribute.start)
		else {
			add(`La prop ${name}`, entry.props.get(name), attribute.start)
			if (directive === 'bind') uses.push(...fieldUses(source, attribute, name, tag, entry.members))
		}
	}
	for (const child of node.content?.childNodes ?? node.childNodes ?? []) {
		const name = child.tagName === 'snippet' ? child.attrs?.find((attribute) => attribute.name === 'name') : undefined
		if (name) add(`El snippet ${name.value}`, entry.members.get(`snippet:${name.value}`), name.start)
	}
	return uses
}

function templateUses(source: string, filename: string, template: SfcSection, tags: ReadonlyMap<string, NewerComponent>): NewerUse[] {
	if (![...tags.keys()].some((name) => template.content.includes(`<${name}`))) return []
	return [...templateElements(parseTemplate(source, template, filename))].flatMap((node) => {
		const entry = node.componentName === undefined ? undefined : tags.get(node.componentName)
		return entry ? tagUses(source, node, entry) : []
	})
}

function componentUses({ source, filename }: CheckInput, newer: NewerSymbols, tags: Parameters<typeof templateUses>[3], autoImports: ReadonlyMap<string, string>): NewerUse[] {
	try {
		const document = parseSfc(source, filename)
		const scripts = [document.script, document.server].filter((section) => section !== undefined && !section.implicit) as SfcSection[]
		return [...scripts.flatMap((section) => moduleUses(section.content, filename, newer, autoImports).map((use) => ({ ...use, offset: use.offset + section.contentStart }))), ...templateUses(source, filename, document.template, tags)]
	} catch (error) {
		// The check of the component already reports that it does not compile.
		if (error instanceof MeekoCompileError) return []
		throw error
	}
}

/**
 * `MEEK153` of `meeko check`, as a warning: the application uses a component, one of its props,
 * events, models or snippets, a field of an object written in the template, or an export of
 * `@meekojs/ui` that is newer than the oldest version its `package.json` admits, so it works with the
 * installed package (or a linked copy) and fails where that version is installed. The versions are
 * those of `since.json` of the installed package: without it, for a symbol it does not have or for a
 * range without versions (`workspace:`, `link:`, `catalog:`) there is no warning. Each symbol is
 * reported once per file.
 *
 * @param projectRoot Root of the application, whose `package.json` declares the version.
 * @param components The components of the application.
 * @param modules Its TypeScript modules.
 */
export async function uiSinceDiagnostics(projectRoot: string, components: readonly CheckInput[], modules: readonly string[]): Promise<CompileDiagnostic[]> {
	const root = resolve(projectRoot)
	const range = declaredRange(await readJson(join(root, 'package.json')))
	const minimum = range === undefined ? undefined : minimumVersion(range)
	const packageDirectory = installedPackageDirectory(root, uiPackage)
	if (minimum === undefined || packageDirectory === undefined) return []
	const index = (await readJson(join(packageDirectory, 'since.json'))) as UISinceIndex | undefined
	if (!index) return []
	const newer = newerSymbols(index, minimum)
	if (!newer.exports.size && !newer.components.size) return []
	const [tags, autoImports] = await Promise.all([newerTags(root, packageDirectory, newer), newerAutoImports(root, newer)])

	const diagnostics: CompileDiagnostic[] = []
	const report = (filename: string, source: string, uses: readonly NewerUse[]): void => {
		const reported = new Set<string>()
		for (const { symbol, since, offset } of [...uses].sort((left, right) => left.offset - right.offset)) {
			if (reported.has(symbol)) continue
			reported.add(symbol)
			const message = since === unreleasedVersion ? `${symbol} todavía no está en ninguna versión publicada de ${uiPackage}: la aplicación fallará al instalarla desde npm. Espera a que se publique o no uses todavía ese símbolo` : `${symbol} existe desde ${uiPackage} ${since}, pero package.json admite una versión anterior, la ${minimum} ("${range}"). Sube el rango a "^${since}"`
			diagnostics.push({ code: uiSinceDiagnostic, message, filename, location: locate(source, offset), severity: 'warning' })
		}
	}
	for (const component of components) report(component.filename, component.source, componentUses(component, newer, tags, autoImports))
	for (const file of modules) {
		const source = await readFile(file, 'utf8')
		report(file, source, moduleUses(source, file, newer, autoImports))
	}
	return diagnostics
}
