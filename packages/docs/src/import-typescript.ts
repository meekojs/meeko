import { createRequire } from 'node:module'
import { pathToFileURL } from 'node:url'

/**
 * Imports a TypeScript module whose relative imports have no extension. Bun runs it by itself; Node needs `tsx`, which
 * only a build or `meeko dev` have. `reload` are the files to read again instead of taking them from the module cache:
 * Bun keeps every module it has loaded, and `tsx` gives each import its own.
 */
export async function importTypeScript(module: string, parent: string, reload: Iterable<string> = []): Promise<unknown> {
	if (!process.versions.bun) return (await import('tsx/esm/api')).tsImport(module, parent)
	const require = createRequire(parent)
	for (const file of reload) delete require.cache[file]
	// Not `import.meta.resolve(module, parent)`: on Windows, Bun does not resolve from a `file:` URL.
	return import(pathToFileURL(require.resolve(module)).href)
}
