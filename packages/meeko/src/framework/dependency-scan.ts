import type { DevEnvironment, Rolldown } from 'vite'

import ts from '@typescript/typescript6'
import { readFile } from 'node:fs/promises'
import { transformWithOxc } from 'vite'

import type { AutoImport } from '../autoimports/registry'
import type { TemplateNode } from '../compiler/parser/template'

import { applyAutoImports } from '../autoimports/transform'
import { transformTypeScriptAutoImports } from '../autoimports/typescript'
import { parseSfc } from '../compiler/parser/sfc'
import { parseTemplate } from '../compiler/parser/template'
import { checkDependency, dependencyScanName, inNodeModules, packageImport, resolveWithoutOptimizer } from './dependency-bundle'

/** The directives without `:` whose value is an expression; any other plain attribute is text. */
const expressionAttributes: ReadonlySet<string> = new Set(['if', 'else-if', 'html', 'model', 'args', 'snippet'])

/** Adds to `names` the identifiers that `expression` reads, without the properties after a dot. */
function addIdentifiers(expression: string, names: Set<string>): void {
	const scanner = ts.createScanner(ts.ScriptTarget.Latest, true, ts.LanguageVariant.Standard, expression)
	let previous = ts.SyntaxKind.Unknown
	for (let token = scanner.scan(); token !== ts.SyntaxKind.EndOfFileToken; token = scanner.scan()) {
		if (token === ts.SyntaxKind.Identifier && previous !== ts.SyntaxKind.DotToken && previous !== ts.SyntaxKind.QuestionDotToken) names.add(scanner.getTokenText())
		previous = token
	}
}

function addTemplateNames(node: TemplateNode, names: Set<string>): void {
	if (node.componentName !== undefined) names.add(node.componentName.split('.')[0]!)
	for (const { name, value } of node.attrs ?? []) if (name.includes(':') || expressionAttributes.has(name)) addIdentifiers(value, names)
	if (node.nodeName === '#text') {
		const expressions = /\{([^]*)\}/.exec(node.value ?? '')?.[1]
		if (expressions) addIdentifiers(expressions, names)
	}
	for (const child of [...(node.childNodes ?? []), ...(node.content?.childNodes ?? [])]) addTemplateNames(child, names)
}

/**
 * TypeScript that imports what a component imports in the browser: its `<script>`, a read of each
 * name of its template and the autoimports of both. Compiling the component gives the same imports,
 * but takes some ten times longer, and the scan reads every component before the first page.
 */
export function componentImports(source: string, filename: string, registry: readonly AutoImport[]): string {
	const sfc = parseSfc(source, filename)
	const names = new Set<string>()
	addTemplateNames(parseTemplate(source, sfc.template, filename), names)
	const code = `${sfc.script.content}\nvoid [${[...names].join(', ')}];\n`
	try {
		return applyAutoImports(code, filename, registry, 'client')
	} catch {
		// An autoimport that the browser does not have, or an ambiguous one: the page reports it when it loads.
		return code
	}
}

/** What {@link dependencyScanPlugin} reads of the Meeko plugin that adds it. */
export interface DependencyScanOptions {
	readonly root: () => string
	readonly registry: () => Promise<readonly AutoImport[]>
	/** Folders of the project and its layers. */
	readonly sourceRoots: () => Promise<readonly string[]>
	/** Plugins of the browser environment, which resolve and load the modules that Meeko generates. */
	readonly environment: () => DevEnvironment | undefined
	/** Ids of the generated modules that import code of the application. */
	readonly virtualModules: readonly string[]
}

/**
 * Rolldown plugin that lets Vite's dependency scan follow a Meeko application from its client entry:
 * the generated modules that import the pages, and the `.meeko` files, which Vite cannot read. Pages
 * load with `import()`, so without it Vite finds what each one imports on its first visit, optimizes
 * again and renames the shared chunks. The modules that load from then on import a second copy of the
 * runtime: `onMounted() must be called while a component script runs`, `Missing Meeko context`.
 *
 * A file that does not parse, or a package that is not installed, would stop the whole scan, and a
 * package that Vite cannot bundle, the whole optimization: they are left out, and only the page that
 * needs them fails, with its own error, when it loads.
 *
 * Vite runs the same plugins when it bundles the dependencies; there this one does nothing.
 */
export function dependencyScanPlugin({ root, registry, sourceRoots, environment, virtualModules }: DependencyScanOptions): Rolldown.Plugin {
	const generated = virtualModules.map((id) => id.replace(/[^\w:-]/g, String.raw`\$&`)).join('|')
	const routeBlock = String.raw`\.meeko\?meeko-route&lang\.ts$`
	const crawled = new RegExp(String.raw`^\0?(?:${generated})$|\.meeko$|${routeBlock}`)
	let scanning = false
	const withAutoImports = async (source: string, id: string): Promise<string> => {
		if (id.endsWith('.meeko')) return componentImports(source, id, await registry())
		const scope = /\.route\.[cm]?ts$|\?meeko-route/.test(id) ? 'client' : undefined
		return transformTypeScriptAutoImports(source, id, root(), await registry(), await sourceRoots(), scope) ?? source
	}
	return {
		name: dependencyScanName,
		buildStart({ input }) {
			// The scan has a list of entry files; the optimizer, a name for each dependency.
			scanning = Array.isArray(input)
		},
		resolveId: {
			// Those modules, and any package.
			filter: { id: [crawled, packageImport] },
			async handler(id, importer) {
				const client = environment()
				if (!scanning || !importer || !client) return undefined
				const generatedOrComponent = crawled.test(id)
				// Vite serves what a package or an installed layer imports as it is. The optimizer knows each
				// dependency by its name alone: the application would get the version that the package nests.
				if (!generatedOrComponent && inNodeModules.test(importer)) return { id, external: true }
				const file = (await resolveWithoutOptimizer(client, id, importer))?.id
				if (generatedOrComponent) return file
				return file !== undefined && (await checkDependency(client, id, file)).bundles ? undefined : { id, external: true }
			},
		},
		load: {
			filter: { id: crawled },
			async handler(id) {
				if (!scanning) return undefined
				if (id.endsWith('.meeko')) return { code: await readFile(id, 'utf8'), moduleType: 'ts' }
				const loaded = await environment()?.pluginContainer.load(id)
				const code = typeof loaded === 'string' ? loaded : loaded?.code
				return code === undefined ? undefined : { code, moduleType: 'ts' }
			},
		},
		transform: {
			filter: { id: /\.(?:meeko|[cm]?ts)$/ },
			async handler(source, id) {
				if (!scanning) return undefined
				try {
					const { code } = await transformWithOxc(await withAutoImports(source, id), `${id}.ts`, { lang: 'ts', sourcemap: false })
					return { code, moduleType: 'js' }
				} catch {
					return { code: '', moduleType: 'js' }
				}
			},
		},
	}
}
