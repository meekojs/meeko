import type { Plugin, Rolldown } from 'vite'

import { existsSync, readdirSync, readFileSync, realpathSync } from 'node:fs'
import { basename, dirname, join, resolve, sep } from 'node:path'

import { registeredComponents, withoutComponents } from '../autoimports/components'

/** What may be the name of a component in any text: a tag, `resolveComponent('KitDialog')` or a piece of data. */
const componentName = /\b[A-Z]\w*/g

/** The name of a component as a whole string, which is how a package loads one of its own: it imports the others. */
const quotedName = /(['"`])([A-Z]\w*)\1/g

/** The beginning of a name that is composed when it runs: `\`Kit${type}\`` or `'Kit' + type`. */
const composedName = /`([A-Z]\w*)\$\{|(['"])([A-Z]\w*)\2\s*\+/g

/** `resolveComponent(name)` or `names.map(resolveComponent)`: the name is a value, which may come from the data of the app. */
const unknownName = /\bresolveComponent\s*(?:(?:<[^()]*>)?\(\s*(?:[^\s'"`)]|`\$\{)|[);\]])|=\s*resolveComponent\b(?!\s*[(<])/

/** The folders of an application or of a layer where Meeko looks for code. */
const codeFolders: ReadonlySet<string> = new Set(['app', 'shared', 'server'])

/** The files of a project that can name a component. */
const nameable = /\.(?:meeko|[cm]?[jt]sx?|json|md)$/

/** A plugin may wait for this plugin to transform a sheet, so waiting for a sheet could block the build. */
const stylesheet = /\.(?:css|less|sass|scss|styl|stylus|pcss|postcss)(?:[?#]|$)/

const external = /^(?:https?:|data:|\/\/)/

const slashes = (path: string): string => path.replaceAll('\\', '/')

const withoutQuery = (id: string): string => slashes(id.replace(/[?#].*$/, ''))

/** The real path of a file: a package manager links the folder of each package, and Vite reports the real one. */
function realFile(file: string): string {
	try {
		return slashes(realpathSync.native(file))
	} catch {
		return slashes(file)
	}
}

function readText(file: string): string | undefined {
	try {
		return readFileSync(file, 'utf8')
	} catch {
		return undefined
	}
}

/** The folder of the package that has `directory`: the nearest one with a `package.json`. */
function packageRoot(directory: string): string {
	let root = directory
	while (!existsSync(join(root, 'package.json'))) {
		const parent = dirname(root)
		if (parent === root) return directory
		root = parent
	}
	return root
}

/** The files of a folder that can name a component, without dependencies nor generated folders (`.meeko`). */
function* nameableFiles(directory: string, enters: (folder: string) => boolean = () => true): Generator<string> {
	for (const entry of readdirSync(directory, { withFileTypes: true })) {
		if (entry.name.startsWith('.') || entry.name === 'node_modules') continue
		const path = join(directory, entry.name)
		if (entry.isDirectory()) {
			if (enters(entry.name)) yield* nameableFiles(path)
		} else if (nameable.test(entry.name)) yield path
	}
}

/**
 * The files of an application or of a layer that can name a component: those beside its configuration
 * and those of its code folders. Any other folder may keep a copy of an earlier build, which names
 * every component that build had; the modules that the client imports from there are read as the build
 * reaches them.
 */
const sourceFiles = (root: string): Generator<string> => nameableFiles(root, (folder) => codeFolders.has(folder))

/** What {@link usedComponents} needs to know about the application. */
export interface UsedComponentsOptions {
	/** The entry of the client build. */
	readonly entry: string
	/** The registry of `resolveComponent`: `.meeko/generated/components.ts`. */
	readonly registry: string
	/** The folders of the application and of its layers. */
	readonly sourceRoots: readonly string[]
	/** The component folders that the modules add (`addComponentsDir`). */
	readonly moduleDirectories: readonly string[]
}

/**
 * Takes out of the registry of `resolveComponent` the components of packages that nothing names: the
 * registry imports every component, and the client build would write a chunk for each one.
 *
 * The components of the application and of its layers always stay: their names may only be in its
 * data. One of a package stays if its name, or the beginning of a name composed when it runs, is in the
 * code of the project ({@link sourceFiles}) or in a module that the build reaches. If the project calls
 * `resolveComponent(name)` with a value, any component may be the one, and all of them stay.
 *
 * `@meekojs/ui` reads this registry to leave out the styles of the components that nothing uses, with
 * the same rule: a component that stays there must stay here.
 */
export function usedComponents({ entry, registry, sourceRoots, moduleDirectories }: UsedComponentsOptions): Plugin {
	const inside = (file: string, directory: string): boolean => file.startsWith(`${directory}${sep}`)
	// The folder of a module that the project itself has is of the application too.
	const packages = moduleDirectories.filter((directory) => !sourceRoots.some((root) => inside(directory, root) && !directory.slice(root.length).split(sep).includes('node_modules'))).map((directory) => ({ directory, root: `${realFile(packageRoot(directory))}/` }))
	return {
		name: 'meeko:used-components',
		enforce: 'pre',
		transform: {
			order: 'pre',
			async handler(source, id) {
				// A plugin may give the registry the path of a link to the project.
				const registryFile = realFile(registry)
				if (!packages.length || !withoutQuery(id).endsWith(`/${basename(registry)}`) || realFile(withoutQuery(id)) !== registryFile) return
				const kept: string[] = []
				/** The components of packages that nothing has named yet. */
				const unused = new Map<string, { readonly specifier: string; readonly root: string }>()
				for (const { name, specifier } of registeredComponents(source)) {
					const file = resolve(dirname(registry), specifier)
					const owner = specifier.startsWith('.') ? packages.find(({ directory }) => inside(file, directory)) : undefined
					if (owner) unused.set(name, { specifier, root: owner.root })
					else kept.push(specifier)
				}
				const projectFiles = new Map(sourceRoots.flatMap((root) => Array.from(sourceFiles(root), (file) => [realFile(file), readText(file) ?? ''] as const)))
				if ([...projectFiles.values()].some((text) => unknownName.test(text))) return

				const projectRoots = sourceRoots.map((root) => `${realFile(root)}/`)
				/** Whether a file is code of the project, in any folder, and not of a package, which may be in its repository. */
				const ofProject = (file: string): boolean => !packages.some(({ root }) => file.startsWith(root)) && projectRoots.some((root) => file.startsWith(root) && !file.slice(root.length).split('/').includes('node_modules'))
				let anyComponent = false
				const visited = new Set<string>()
				const visitSpecifier = async (specifier: string): Promise<void> => {
					const resolved = await this.resolve(specifier, id)
					if (resolved && !resolved.external) await visit(resolved.id)
				}
				/** Keeps the components that a text names; `file` is the module of a package that has it. */
				const visitNamed = async (text: string, file?: string): Promise<void> => {
					const words = new Set(Array.from(text.matchAll(componentName), ([name]) => name))
					const quoted = new Set(Array.from(text.matchAll(quotedName), ([, , name]) => name!))
					const prefixes = Array.from(text.matchAll(composedName), ([, template, , literal]) => template ?? literal!)
					const found: string[] = []
					for (const [name, { specifier, root }] of unused) {
						// The comments and the messages of a package name its own components.
						const own = file !== undefined && file.startsWith(root)
						if (!(own ? quoted : words).has(name) && !prefixes.some((prefix) => name.startsWith(prefix))) continue
						unused.delete(name)
						found.push(specifier)
					}
					await Promise.all(found.map(visitSpecifier))
				}
				const visit = async (moduleId: string): Promise<void> => {
					if (visited.has(moduleId) || stylesheet.test(moduleId) || external.test(moduleId)) return
					visited.add(moduleId)
					const file = realFile(withoutQuery(moduleId))
					// This transform would wait for itself, or for the one of another path of the registry, which waits for this one.
					if (file === registryFile) return
					// Without `resolveDependencies` the lists of imports may arrive empty.
					const info: Rolldown.ModuleInfo | null = await this.load({ id: moduleId, resolveDependencies: true })
					if (!info) return
					// The source, not the compiled code: the compiler leaves out of the client what only the server renders.
					const text = projectFiles.has(file) ? undefined : (readText(file) ?? info.code ?? '')
					if (text !== undefined && unknownName.test(text) && ofProject(file)) anyComponent = true
					await Promise.all([text === undefined ? undefined : visitNamed(text, file), ...[...info.importedIds, ...info.dynamicallyImportedIds].map(visit)])
				}
				await Promise.all([visitSpecifier(entry), ...kept.map(visitSpecifier), ...[...projectFiles.values()].map((text) => visitNamed(text))])
				if (unused.size && !anyComponent) return { code: withoutComponents(source, unused), map: null }
			},
		},
	}
}
