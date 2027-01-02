import { existsSync, realpathSync } from 'node:fs'
import { dirname, parse, resolve, sep } from 'node:path'

/**
 * The project that installed `packageRoot`, when it is a Meeko layer (a package with `app/pages`)
 * under `node_modules`. Its files are sources of that project, not of a project of their own: they
 * see its autoimports and path aliases, as the files of a local layer do.
 */
function installedLayerConsumer(packageRoot: string): string | undefined {
	const segments = packageRoot.split(sep)
	// The first one: pnpm nests the package in `node_modules/.pnpm/<id>/node_modules/<name>`.
	const index = segments.indexOf('node_modules')
	if (index < 1 || !existsSync(resolve(packageRoot, 'app', 'pages'))) return undefined
	return projectRoot(resolve(segments.slice(0, index).join(sep) || sep, 'package.json'))
}

/** The package owns generated Meeko artifacts; a standalone TS project is a fallback. An installed layer belongs to the project that installed it. */
export function projectRoot(filename: string): string {
	let directory = dirname(resolve(filename))
	let tsProject: string | undefined
	for (;;) {
		if (existsSync(resolve(directory, 'package.json'))) return installedLayerConsumer(directory) ?? directory
		if (!tsProject && existsSync(resolve(directory, 'tsconfig.json'))) tsProject = directory
		const parent = dirname(directory)
		if (parent === directory || directory === parse(directory).root) return tsProject ?? dirname(resolve(filename))
		directory = parent
	}
}

/**
 * The folder that `path` names, with its symbolic links resolved. Vite resolves every module to its
 * real file: under a root reached through a link, the paths relative to that root (chunk names, the
 * id of the code) would climb out of it and name the folder of the build. A missing folder stays as
 * asked, for the error of whoever reads it.
 */
export function realProjectRoot(path: string): string {
	const absolute = resolve(path)
	return existsSync(absolute) ? realpathSync(absolute) : absolute
}

/**
 * `load` once per project root: the components of one check or one declaration generation share
 * what is read from their project, such as its autoimports, which run the configuration and parse
 * every autoimport folder.
 */
export function onceByRoot<T>(load: (root: string) => T | Promise<T>): (root: string) => Promise<T> {
	const loaded = new Map<string, Promise<T>>()
	return (root) => {
		let value = loaded.get(root)
		if (!value) {
			value = Promise.resolve().then(() => load(root))
			loaded.set(root, value)
		}
		return value
	}
}
