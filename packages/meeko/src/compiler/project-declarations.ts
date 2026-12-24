import { existsSync, readdirSync, statSync } from 'node:fs'
import { join, relative, sep } from 'node:path'

/** Folders whose declaration files belong to every TypeScript program of the project. */
export const declarationFolders = ['app', 'server', 'shared'] as const

/** Lists are reused this long: the editor asks for them on every program update. */
const cacheMs = 1000
const cache = new Map<string, { readonly at: number; readonly files: readonly string[] }>()

/**
 * The project's own declaration files under `app/`, `server/` and `shared/`, such as a
 * `MeekoSession` augmentation in `server/types/session.d.ts`. The generated
 * projects include them through their globs; the program of a single component (in `meeko check`
 * and in the editor) only reaches the files it imports, so it adds these explicitly. Generated
 * `.d.meeko.ts` declarations and `node_modules` are left out.
 */
export function projectDeclarationFiles(root: string): readonly string[] {
	const now = Date.now()
	const cached = cache.get(root)
	if (cached && now - cached.at < cacheMs) return cached.files
	const files: string[] = []
	for (const folder of declarationFolders) {
		const directory = join(root, folder)
		if (!existsSync(directory)) continue
		let entries
		try {
			entries = readdirSync(directory, { recursive: true, withFileTypes: true })
		} catch {
			continue
		}
		for (const entry of entries) {
			if (!entry.isFile() || !entry.name.endsWith('.d.ts') || entry.name.endsWith('.d.meeko.ts')) continue
			const path = join(entry.parentPath, entry.name)
			if (relative(directory, path).split(sep).includes('node_modules')) continue
			files.push(path)
		}
	}
	files.sort()
	cache.set(root, { at: now, files })
	return files
}

/** TypeScript copy of `server/runtime.ts` that the declaration of its services reads, relative to `.meeko`. */
export const serverRuntimeCopy = 'types/server-runtime.ts'

/**
 * `.meeko/types/services.d.ts` when `meeko check`, `meeko dev` or the editor generated it: the type
 * of `RequestContext.services` from `server/runtime.ts`. The editor's component programs add it as
 * a root, like the project's own declarations, so `<script server>` reads typed services.
 */
export function generatedServicesDeclaration(root: string): readonly string[] {
	const file = join(root, '.meeko', 'types', 'services.d.ts')
	return existsSync(file) ? [file] : []
}

/** Generated declarations of the routes, the translations and the modules, relative to `.meeko/types`, that the check of a component loads. */
export const sharedCheckDeclarations = ['routes.d.ts', 'i18n.d.ts', 'modules.d.ts'] as const

/**
 * The loader of `resolveComponent`, which imports every component, and the list of the declarations
 * that those imports find, relative to `.meeko/types`.
 */
const componentDeclarationFiles = ['../generated/components.ts', '../manifests/component-types.json'] as const

/**
 * Identifies the generated declarations that the check of a component reads from `.meeko`: it
 * changes when `meeko dev`, `meeko check` or the editor writes one of them. Their writers leave a file alone if its
 * text is the same.
 */
export function generatedDeclarationsVersion(root: string): string {
	const types = join(root, '.meeko', 'types')
	const names = [...sharedCheckDeclarations, 'services.d.ts', 'server-runtime.ts', ...componentDeclarationFiles]
	for (const folder of ['autoimports', 'modules']) {
		const directory = join(types, folder)
		if (existsSync(directory)) names.push(...readdirSync(directory, { recursive: true, encoding: 'utf8' }).map((name) => join(folder, name)))
	}
	return names
		.map((name) => {
			const stats = statSync(join(types, name), { throwIfNoEntry: false })
			return stats?.isFile() ? `${name}:${stats.mtimeMs}:${stats.size}` : ''
		})
		.join('|')
}
