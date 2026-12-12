import ts from '@typescript/typescript6'
import { readFile, realpath } from 'node:fs/promises'
import { join, relative, resolve } from 'node:path'

import type { CheckInput } from '../check'
import type { CompileDiagnostic, SfcSection } from '../compiler/parser/sfc'

import { discoverAutoImports, discoverComponents } from '../autoimports/registry'
import { freeReferences } from '../autoimports/transform'
import { locate, MeekoCompileError, parseSfc } from '../compiler/parser/sfc'
import { parseTemplate, templateElements } from '../compiler/parser/template'
import { compareVersions, installedPackageDirectory, minimumVersion } from './module-loader'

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
	readonly components: Readonly<Record<string, { readonly since: string; readonly props: NamesByVersion }>>
}

/** The symbols that the declared version may not have, with the version that added each one. */
interface NewerSymbols {
	readonly exports: ReadonlyMap<string, string>
	readonly components: ReadonlyMap<string, { readonly since?: string; readonly props: ReadonlyMap<string, string> }>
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
	const components = new Map<string, { since?: string; props: Map<string, string> }>()
	for (const [name, { since, props }] of Object.entries(index.components)) {
		const entry = isNewer(since) ? { since, props: new Map<string, string>() } : { props: newer(props) }
		if (entry.since || entry.props.size) components.set(name, entry)
	}
	return { exports: newer(index.exports), components }
}

/** The name in the index of a component of the package by its file, whatever `ui.prefix` the application uses. */
function indexedComponent(packageDirectory: string, file: string): string | undefined {
	const path = relative(packageDirectory, file).replaceAll('\\', '/')
	const name = path.startsWith('../') ? undefined : /(?:^|\/)components\/(.+)\.meeko$/.exec(path)?.[1]
	return name && `UI${name.replace(/\/Index$/, '').replaceAll('/', '')}`
}

/** The tags of the application that are newer components, or components with newer props. */
async function newerTags(root: string, packageDirectory: string, newer: NewerSymbols): Promise<Map<string, { readonly since?: string; readonly props: ReadonlyMap<string, string> }>> {
	const directory = await realpath(packageDirectory)
	const tags = new Map<string, { readonly since?: string; readonly props: ReadonlyMap<string, string> }>()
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

function templateUses(source: string, filename: string, template: SfcSection, tags: ReadonlyMap<string, { readonly since?: string; readonly props: ReadonlyMap<string, string> }>): NewerUse[] {
	if (![...tags.keys()].some((name) => template.content.includes(`<${name}`))) return []
	const uses: NewerUse[] = []
	for (const { componentName, start, attrs } of templateElements(parseTemplate(source, template, filename))) {
		const entry = componentName === undefined ? undefined : tags.get(componentName)
		if (!entry) continue
		if (entry.since) uses.push({ symbol: `<${componentName}>`, since: entry.since, offset: start })
		for (const attribute of attrs ?? []) {
			// The source keeps the case of the name, which the HTML parser loses.
			const prop = /^(?:bind:)?([\w$-]+)/.exec(source.slice(attribute.start, attribute.end))?.[1]
			const since = prop === undefined ? undefined : entry.props.get(prop)
			if (since) uses.push({ symbol: `La prop ${prop} de <${componentName}>`, since, offset: attribute.start })
		}
	}
	return uses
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
 * `MEEK153` of `meeko check`, as a warning: the application uses a component, a prop or an export of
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
