import { existsSync } from 'node:fs'
import { readFile } from 'node:fs/promises'
import { dirname, relative, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const root = fileURLToPath(new URL('../../', import.meta.url))
const source = resolve(root, 'src')
const distribution = resolve(root, 'dist')

/**
 * The source file of a component by its name: `Button` is `components/Button/Index.meeko`, `LayoutDefault`
 * is `components/Layout/Default/Index.meeko`, `Icon` is the internal `components/internal/Icon.meeko` and
 * `ModalInstance` the one in `components/App/internal/`. `undefined` for a name that is no component.
 */
export function componentFile(name) {
	const components = resolve(source, 'app/components')
	const candidates = [resolve(components, name, 'Index.meeko'), resolve(components, 'internal', `${name}.meeko`), resolve(components, 'App/internal', `${name}.meeko`), resolve(source, 'editor/components', name, 'Index.meeko')]
	// A component in a subfolder takes its folder in the name: `LayoutDefault` is `Layout/Default`, `ItemGroup` is `Item/Group`.
	candidates.push(resolve(components, name.replace(/([a-z])([A-Z])/, '$1/$2'), 'Index.meeko'))
	return candidates.find((file) => existsSync(file))
}

/** The sources that a test has read, by the name it gives their copy: the page of a test has none, even if a component is called alike. */
const read = new Map()

/** The source of a component by its name, as {@link componentFile} finds it. */
export async function readComponent(name) {
	const file = componentFile(name)
	if (!file) throw new Error(`No component ${name}`)
	read.set(name, file)
	return readFile(file, 'utf8')
}

/** The name that the copy of a component gets beside the page of a test: `Button/Index.meeko` is `Button.ts`. */
function copyName(file) {
	const parts = relative(resolve(source, 'app/components'), file)
		.replace(/\.meeko$/, '')
		.split(/[\\/]/)
	if (parts.at(-1) === 'Index') parts.pop()
	if (parts.includes('internal')) return parts.at(-1)
	return parts.join('')
}

/** The names of the copies that a component imports: the other components of the package, internal or not. */
export function importedCopies(name, code) {
	return [...code.matchAll(/from ["'](\.[^"']*\.meeko)["']/g)].map(([, specifier]) => copyName(resolve(dirname(read.get(name)), specifier)))
}

/**
 * Rewrites the relative import of a component compiled in a temporary folder: another component is
 * its copy beside it (`./Icon.ts`), and a module of the package is its build in `dist`. `name` is the
 * component that holds the import, as it was read with {@link readComponent}; the page of a test, that is no
 * component, only imports the copies.
 *
 * @param {string} specifier The specifier as the component wrote it.
 * @param {string} name Name of the component, for {@link componentFile}.
 * @returns {string} The `from "..."` that replaces it.
 */
export function relink(specifier, name) {
	const file = read.get(name)
	if (!file) return `from "${specifier.replace(/\.meeko$/, '.ts')}"`
	const target = resolve(dirname(file), specifier)
	if (target.endsWith('.meeko')) return `from "./${copyName(target)}.ts"`
	const built = resolve(distribution, relative(source, target))
	return `from ${JSON.stringify(pathToFileURL(`${built}.js`).href)}`
}

/** Applies {@link relink} to every relative import of the compiled `code` of a component. */
export const relinkImports = (code, name) => code.replace(/from ["'](\.[^"']*)["']/g, (_, specifier) => relink(specifier, name))
