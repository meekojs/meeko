import { readdirSync, readFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'

/** Lo que este módulo lee de un módulo del grafo de Rolldown. */
interface ModuleInfo {
	readonly code: string | null
	readonly importedIds: readonly string[]
	readonly dynamicallyImportedIds: readonly string[]
}

/** Lo que este módulo usa del contexto de un plugin durante el build. */
export interface ModuleGraph {
	/** Con `resolveDependencies` espera a que se resuelvan los imports del módulo; sin él, sus listas pueden llegar vacías. */
	load(options: { id: string; resolveDependencies: true }): Promise<ModuleInfo | null>
}

/** Las carpetas de UI que escanea `main.css`, relativas a `src/` y a `dist/`. */
const scanned = ['app/components', 'app/theme', 'editor/components'] as const

/** Lo que puede ser el nombre de un componente en cualquier texto: una etiqueta, `resolveComponent('UIButton')` o un dato. */
const componentName = /\b[A-Z]\w*/g

/** Un nombre de componente de UI que se compone en ejecución, `\`UIChart${type}\`` o `'UIChart' + type`: el grupo es su principio. */
const composedName = /`(UI\w*)\$\{|(['"])(UI\w*)\2\s*\+/g

/** Una entrada del registro de `resolveComponent`: `"UIButton": () => import("../ruta/Index.meeko")`. */
const registryEntry = /"(\w+)": \(\) => import\("([^"]+)"\)/g

/** Los archivos de un proyecto que pueden nombrar un componente. */
const nameable = /\.(?:meeko|[cm]?[jt]sx?|json|md)$/

const slashes = (path: string): string => path.replaceAll('\\', '/')

const filePath = (id: string): string => slashes(id.replace(/[?#].*$/, ''))

function readText(file: string): string | undefined {
	try {
		return readFileSync(file, 'utf8')
	} catch {
		return undefined
	}
}

/** Los archivos del proyecto que pueden nombrar un componente, sin dependencias ni carpetas generadas (`.meeko`). */
function* projectFiles(directory: string): Generator<string> {
	for (const entry of readdirSync(directory, { withFileTypes: true })) {
		if (entry.name.startsWith('.') || entry.name === 'node_modules') continue
		const path = join(directory, entry.name)
		if (entry.isDirectory()) yield* projectFiles(path)
		else if (nameable.test(entry.name)) yield path
	}
}

/** Lo que {@link unusedStyles} necesita saber de la aplicación. */
export interface UsedStylesOptions {
	/** La carpeta del proyecto. */
	readonly root: string
	/** Los módulos de entrada del build del cliente. */
	readonly entries: readonly string[]
	/** El registro de `resolveComponent` (`.meeko/generated/components.ts`), que importa todos los componentes. */
	readonly registry: string
	/** Las carpetas del paquete con las mismas rutas dentro, `src/` y `dist/`, con barra final. */
	readonly packageFolders: readonly string[]
	/** Recibe el aviso de cada nombre que se compone en ejecución. */
	readonly warn: (message: string) => void
}

/**
 * Las reglas `@source not` que sacan de la hoja los componentes y las recetas de UI que la aplicación no
 * alcanza. Recorre el grafo del build desde sus entradas. El registro de `resolveComponent` importa todos
 * los componentes, así que no cuenta: de él sólo entran los que nombra el código del proyecto o el de
 * otro paquete (`<UIButton>`, `resolveComponent('UIButton')`), y los que no se sepa cómo se llaman. Esos
 * nombres cubren también lo que sólo se renderiza en el servidor, que no está en el grafo del cliente.
 *
 * Se llama mientras se transforma la hoja: los `.css` no se recorren, porque esperar a la propia hoja
 * bloquearía el build.
 */
export async function unusedStyles(graph: ModuleGraph, { root, entries, registry, packageFolders, warn }: UsedStylesOptions): Promise<string> {
	const folders = packageFolders.map(slashes)
	/** La ruta de un archivo de UI dentro de su carpeta (`app/components/Button/Index.meeko`). */
	const packagePath = (file: string): string | undefined => {
		const folder = folders.find((candidate) => file.startsWith(candidate))
		return folder && file.slice(folder.length)
	}
	const registryFile = slashes(registry)
	const registryIds = new Map((await graph.load({ id: registryFile, resolveDependencies: true }))?.dynamicallyImportedIds.map((id) => [filePath(id), id]))
	// The registry always imports every component: without them the graph is not to be trusted, and the sheet stays whole.
	if (!registryIds.size) return ''
	const registered = new Map<string, string>()
	for (const [, name, specifier] of (readText(registry) ?? '').matchAll(registryEntry)) {
		const id = registryIds.get(slashes(resolve(dirname(registry), specifier)))
		if (id !== undefined) registered.set(name, id)
	}
	const named = new Set(registered.values())
	const unnamed = [...registryIds.values()].filter((id) => !named.has(id))

	const used = new Set<string>()
	const visited = new Set<string>()
	const composed = new Set<string>()
	const visitNamed = async (text: string): Promise<void> => {
		const names = Array.from(text.matchAll(componentName), ([name]) => name)
		// Which one it will be is unknown until it runs, so every component with that beginning keeps its styles.
		for (const [, template, , literal] of text.matchAll(composedName)) {
			const prefix = template ?? literal
			composed.add(prefix)
			names.push(...[...registered.keys()].filter((name) => name.startsWith(prefix)))
		}
		await Promise.all(names.map((name) => visit(registered.get(name))))
	}
	const visit = async (id: string | undefined): Promise<void> => {
		if (id === undefined || visited.has(id)) return
		visited.add(id)
		const file = filePath(id)
		if (file.endsWith('.css')) return
		const info = await graph.load({ id, resolveDependencies: true })
		if (!info) return
		const path = packagePath(file)
		if (path !== undefined) used.add(withoutExtension(path))
		const isRegistry = file === registryFile
		await Promise.all([
			...info.importedIds.map(visit),
			...(isRegistry ? [] : info.dynamicallyImportedIds.map(visit)),
			// The source, not the compiled code: the compiler leaves out of the client what only the server renders.
			path === undefined && !isRegistry ? visitNamed(readText(file) ?? info.code ?? '') : undefined,
		])
	}
	await Promise.all([...[...entries, ...unnamed].map(visit), ...[...projectFiles(root)].map((file) => visitNamed(readText(file) ?? ''))])

	for (const prefix of composed) warn(`El código compone en ejecución un nombre de componente que empieza por "${prefix}": el CSS conserva las clases de todos los que empiezan así. Para dejar sólo las que usa, escribe los nombres completos.`)

	const unused = packageFolders.flatMap((folder) =>
		scanned.flatMap((directory) =>
			filesIn(join(folder, directory))
				.map((file) => `${directory}/${file}`)
				.filter((path) => !used.has(withoutExtension(path)))
				.map((path) => slashes(join(folder, path))),
		),
	)
	return unused.map((file) => `@source not ${JSON.stringify(file)};\n`).join('')
}

const withoutExtension = (path: string): string => path.replace(/\.[^/]+$/, '')

/** Los archivos de una carpeta y sus subcarpetas, con rutas relativas; ninguno si no existe, como `src/` en el paquete publicado. */
function filesIn(directory: string): string[] {
	try {
		return readdirSync(directory, { recursive: true, withFileTypes: true })
			.filter((entry) => entry.isFile())
			.map((entry) => slashes(join(entry.parentPath, entry.name)).slice(slashes(directory).length + 1))
	} catch {
		return []
	}
}
