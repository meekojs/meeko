import type { Rolldown } from 'vite'

import { createHash } from 'node:crypto'
import { isAbsolute, join, relative, resolve } from 'node:path'

/** Name of the group of {@link clientCodeSplitting} in the bundler timing report. */
const groupDebugName = 'meeko:route-modules'

/** Name of the chunk with the modules that both the entry and the routes load. */
const entryGroupName = 'shared-entry'

const slashes = (path: string): string => path.replaceAll('\\', '/')

/**
 * The `output.codeSplitting` of the client build: it joins in one chunk the modules that exactly the
 * same routes load.
 *
 * Rolldown makes a chunk boundary at every dynamic import. The loader of `resolveComponent`
 * (`.meeko/generated/components.ts`) imports each registered component with its own `import()`,
 * and any client plugin that uses it puts it in the entry graph: every component then becomes an
 * entry of its own and the build splits it, and the helpers that two of them share, into chunks of
 * a few hundred bytes. Those lookups by name are not routes, so here only the static entry and the
 * other dynamic imports (pages, layouts, sidecars, middleware, catalogs, `import()` in the code of
 * the app) are the roots. Each module that does not run with the entry goes to the group of the
 * roots that reach it through static imports: a route loads the same modules as before, in fewer
 * files. The modules that the entry shares with any route, mostly Meeko's runtime, are one chunk:
 * every page loads them, and since the packages declare their `sideEffects`, Rolldown would split
 * them by the exact names that each route uses. The entry and what only it reaches, each root and
 * the modules only `resolveComponent` reaches stay in Rolldown's automatic chunks.
 *
 * A group's name hashes the project-relative ids of its roots: it does not depend on the folder of
 * the build, and it changes only when the routes that share those modules change.
 *
 * @param projectRoot The project folder.
 * @returns Rolldown's `codeSplitting` options for the client build.
 */
export function clientCodeSplitting(projectRoot: string): Rolldown.CodeSplittingOptions {
	const root = resolve(projectRoot)
	const registry = slashes(join(root, '.meeko', 'generated', 'components.ts'))
	return {
		// A group already holds every module its roots share; following dependencies would pull
		// modules that more routes need, or the entry's, into the chunk of fewer routes.
		includeDependenciesRecursively: false,
		groups: [{ debugName: groupDebugName, name: routeGroupName(root, registry) }],
	}
}

/** The `name` function of the group: `null` leaves a module to Rolldown's automatic chunking. */
function routeGroupName(root: string, registry: string): Rolldown.CodeSplittingNameFunction {
	const roots = new Map<string, boolean>()
	const key = (id: string): string => {
		const path = id.startsWith('\0') ? id.slice(1) : id
		return slashes(isAbsolute(path) ? relative(root, path) : path)
	}
	let withEntry: ReadonlySet<string> | undefined
	return (id, context) => {
		const isEntry = (moduleId: string): boolean => Boolean(context.getModuleInfo(moduleId)?.isEntry)
		const isRoot = (moduleId: string): boolean => {
			let known = roots.get(moduleId)
			if (known === undefined) {
				const info = context.getModuleInfo(moduleId)
				known = Boolean(info && (info.isEntry || info.dynamicImporters.some((importer) => slashes(importer) !== registry)))
				roots.set(moduleId, known)
			}
			return known
		}
		if (isRoot(id)) return null
		const reached = new Set<string>()
		const seen = new Set([id])
		const pending = [id]
		while (pending.length) {
			for (const importer of context.getModuleInfo(pending.pop()!)?.importers ?? []) {
				if (seen.has(importer)) continue
				seen.add(importer)
				if (isRoot(importer)) reached.add(importer)
				else pending.push(importer)
			}
		}
		// Only resolveComponent loads it: Rolldown places it as before.
		if (!reached.size) return null
		const entry = [...reached].find(isEntry)
		if (entry !== undefined) {
			if (reached.size === 1) return null
			// A root that the entry also imports statically keeps its own chunk. Joining what it uses with
			// the modules that import it would make the two chunks import each other.
			withEntry ??= staticGraph(entry, context)
			return [...reached].some((moduleId) => moduleId !== entry && withEntry!.has(moduleId)) ? null : entryGroupName
		}
		const hash = createHash('sha256')
			.update([...reached].map(key).sort().join('\n'))
			.digest('hex')
			.slice(0, 8)
		return `shared-${hash}`
	}
}

/** The modules that `entry` loads through static imports, itself included. */
function staticGraph(entry: string, context: Rolldown.ChunkingContext): ReadonlySet<string> {
	const graph = new Set([entry])
	for (const id of graph) for (const imported of context.getModuleInfo(id)?.importedIds ?? []) graph.add(imported)
	return graph
}
