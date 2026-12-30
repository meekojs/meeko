import type { DevEnvironment, Rolldown } from 'vite'

import { readFile } from 'node:fs/promises'
import { dirname } from 'node:path'
import { transformWithOxc } from 'vite'

import type { AutoImport } from '../autoimports/registry'
import type { TemplateNode } from '../compiler/parser/template'

import { autoImportsByName } from '../autoimports/registry'
import { applyAutoImports, freeReferences } from '../autoimports/transform'
import { transformTypeScriptAutoImports } from '../autoimports/typescript'
import { scanInterpolations } from '../compiler/parser/interpolation'
import { parseSfc } from '../compiler/parser/sfc'
import { decodeTemplateExpression, parseTemplate } from '../compiler/parser/template'
import { isComponentName, isLeaves } from '../compiler/transforms/dynamic-tag'
import { checkDependency, dependencyScanName, inNodeModules, knownDependency, nestedDependency, optimizable, packageImport, resolveWithoutOptimizer, runtimeImport } from './dependency-bundle'

/**
 * The attributes without `:` whose value is an expression, on any tag: `is` belongs to `<component>`
 * and `for` to `<MeekoAwait>`, and their text elsewhere names nothing. Any other plain attribute is text.
 */
const expressionAttributes: ReadonlySet<string> = new Set(['if', 'else-if', 'html', 'model', 'args', 'snippet', 'bind', 'is', 'for'])

/** Words that TypeScript reads as names, but that a module reserves. */
const reservedInModules: ReadonlySet<string> = new Set(['await', 'implements', 'interface', 'let', 'package', 'private', 'protected', 'public', 'static', 'yield'])

/** The expressions of a template node: its directives, its text and the component that it renders. */
function nodeExpressions(node: TemplateNode, source: string): string[] {
	const found = node.componentName === undefined ? [] : [node.componentName]
	for (const { name, value } of node.attrs ?? []) {
		if (!name.includes(':') && !expressionAttributes.has(name)) continue
		found.push(value)
		// `is="to ? 'MeekoLink' : 'a'"`: a string names a component too.
		if (name === 'is') found.push(...isLeaves(value).flatMap(({ literal }) => (literal !== undefined && isComponentName(literal) ? [literal] : [])))
	}
	if (node.nodeName === '#text') for (const { expression } of scanInterpolations(source.slice(node.start, node.end)).segments) found.push(decodeTemplateExpression(expression).text)
	return found
}

function addTemplateNames(node: TemplateNode, source: string, names: Set<string>): void {
	for (const expression of nodeExpressions(node, source)) {
		for (const { name, value } of freeReferences(`(${expression})`, 'expression.ts')) if (value && name && !reservedInModules.has(name)) names.add(name)
	}
	for (const child of [...(node.childNodes ?? []), ...(node.content?.childNodes ?? [])]) addTemplateNames(child, source, names)
}

const browserRegistries = new WeakMap<readonly AutoImport[], readonly AutoImport[]>()

/**
 * The autoimports that a component can use in the browser. The template is read without its scopes,
 * so a loop variable may look like one of the server or like an ambiguous one, which is an error.
 */
function browserAutoImports(registry: readonly AutoImport[]): readonly AutoImport[] {
	let usable = browserRegistries.get(registry)
	if (!usable) {
		const browser = registry.filter(({ scope }) => scope !== 'server')
		const names = autoImportsByName(browser)
		usable = browser.filter(({ name }) => names.get(name)!.length === 1)
		browserRegistries.set(registry, usable)
	}
	return usable
}

/**
 * TypeScript that imports what a component imports in the browser: its `<script>`, a read of each
 * name of its template and the autoimports of both. Compiling the component gives the same imports,
 * but takes some ten times longer, and the scan reads every component before the first page.
 */
export function componentImports(source: string, filename: string, registry: readonly AutoImport[]): string {
	const sfc = parseSfc(source, filename)
	const names = new Set<string>()
	addTemplateNames(parseTemplate(source, sfc.template, filename), source, names)
	return applyAutoImports(`${sfc.script.content}\nvoid [${[...names].join(', ')}];\n`, filename, browserAutoImports(registry), 'client')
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
 * A file that does not parse, or an import that does not resolve, would stop the whole scan, and a
 * package that Vite cannot bundle, the whole optimization: they are left out, and only the page that
 * needs them fails, with its own error, when it loads.
 *
 * A dependency that a package nests in another version than the application is optimized too, under a
 * name of its own.
 *
 * Vite runs the same plugins when it bundles the dependencies; there this one does nothing.
 */
export function dependencyScanPlugin({ root, registry, sourceRoots, environment, virtualModules }: DependencyScanOptions): Rolldown.Plugin {
	const generated = virtualModules.map((id) => id.replace(/[^\w:-]/g, String.raw`\$&`)).join('|')
	const routeBlock = String.raw`\.meeko\?meeko-route&lang\.ts$`
	const crawled = new RegExp(String.raw`^\0?(?:${generated})$|\.meeko$|${routeBlock}`)
	let scanning = false
	/** What the optimizer takes for the application: the file of each import. */
	const applicationFiles = new Map<string, string>()
	/** What the packages import, with one importer of each folder. */
	const packageImports = new Map<string, { readonly id: string; readonly importer: string }>()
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
			applicationFiles.clear()
			packageImports.clear()
		},
		resolveId: {
			// Those modules, any package and any alias.
			filter: { id: [crawled, packageImport, /^[#~]/] },
			async handler(id, importer) {
				const client = environment()
				if (!scanning || !importer || !client) return undefined
				const generatedOrComponent = crawled.test(id)
				// Vite serves what a package or an installed layer imports as it is. The optimizer knows each
				// dependency by its name alone: the application would get the version that the package nests.
				if (!generatedOrComponent && inNodeModules.test(importer)) {
					if (runtimeImport.test(id)) return { id, external: true }
					if (packageImport.test(id)) packageImports.set(`${dirname(importer)}\0${id}`, { id, importer })
					// Those files import packages too, which may nest others.
					const file = (await resolveWithoutOptimizer(client, id, importer).catch(() => null))?.id
					return file !== undefined && optimizable.test(file) ? file : { id, external: true }
				}
				// An alias that the scope of the importer does not have is an error (MEEK108, MEEK118).
				const file = (await resolveWithoutOptimizer(client, id, importer).catch(() => null))?.id
				if (file === undefined) return { id, external: true }
				if (generatedOrComponent) return file
				if (!packageImport.test(id)) return undefined
				if (!(await checkDependency(client, id, file)).bundles) return { id, external: true }
				applicationFiles.set(id, file)
				return undefined
			},
		},
		async buildEnd(error) {
			const client = environment()
			if (!scanning || error || !client) return
			// Now it is known which of them the application imports too.
			for (const { id, importer } of packageImports.values()) {
				const applicationFile = applicationFiles.get(id) ?? knownDependency(client, id)?.src
				const nested = applicationFile && (await nestedDependency(client, id, importer, applicationFile))
				// Vite's scan adds to the optimizer what it resolves.
				if (nested) await this.resolve(nested, importer)
			}
		},
		load: {
			filter: { id: [crawled, optimizable] },
			async handler(id) {
				if (!scanning) return undefined
				// Rolldown stops the whole scan at a file that is not UTF-8.
				if (optimizable.test(id)) return { code: await readFile(id, 'utf8').catch(() => ''), moduleType: 'js' }
				if (id.endsWith('.meeko')) return { code: await readFile(id, 'utf8'), moduleType: 'ts' }
				const loaded = await environment()?.pluginContainer.load(id)
				const code = typeof loaded === 'string' ? loaded : loaded?.code
				return code === undefined ? undefined : { code, moduleType: 'ts' }
			},
		},
		transform: {
			filter: { id: /\.(?:meeko|[cm]?[jt]s)$/ },
			async handler(source, id) {
				if (!scanning) return undefined
				const lang = /\.[cm]?js$/.test(id) ? 'js' : 'ts'
				try {
					const { code } = await transformWithOxc(await withAutoImports(source, id), `${id}.${lang}`, { lang, sourcemap: false })
					return { code, moduleType: 'js' }
				} catch {
					return { code: '', moduleType: 'js' }
				}
			},
		},
	}
}
