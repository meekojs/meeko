import type { Stats } from 'node:fs'

import { readdirSync, readFileSync, realpathSync, statSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'

import type { Turn } from './turns'

import { ignoredDirectories, isCodeFile, pathKey } from './project'

/** Un paquete del workspace: una carpeta con `package.json` o una de las que abre el editor. */
export interface WorkspacePackage {
	readonly root: string
	/** La misma carpeta sin enlaces. */
	readonly real: string
	/** `false` si está fuera de las carpetas del editor: lo usa un paquete de ellas, pero no se edita. */
	readonly open: boolean
	/** Sus archivos de código, sin los de los paquetes que tiene dentro. */
	readonly code: readonly string[]
	/** Los archivos y carpetas que no se pueden leer. */
	readonly unreadable: Set<string>
	/** Los nombres con los que otros paquetes lo importan: el suyo y los que le da una dependencia. */
	readonly names: Set<string>
	/** Los paquetes que nombra o a los que lleva alguna de sus rutas. */
	readonly uses: Set<WorkspacePackage>
}

/** Un paquete mientras se leen todos. */
interface ReadPackage extends WorkspacePackage {
	readonly code: string[]
	/** Su manifiesto y sus tsconfig. */
	readonly texts: string[]
}

/** Lo que un archivo dice de otros paquetes. */
interface FileFacts {
	readonly stamp: string
	readonly names: readonly string[]
	readonly paths: readonly string[]
}

const isManifest = (name: string): boolean => name === 'package.json'
const isConfiguration = (name: string): boolean => /^[jt]sconfig.*\.json$/.test(name)
const missing = (error: unknown): boolean => (error as NodeJS.ErrnoException).code === 'ENOENT'

function realPath(path: string): string {
	try {
		return realpathSync(path)
	} catch {
		return path
	}
}

function fileStat(path: string): Stats | undefined {
	try {
		return statSync(path, { throwIfNoEntry: false })
	} catch {
		return undefined
	}
}

/** El nombre de un manifiesto, también si no es un JSON válido. */
function manifestName(text: string): string | undefined {
	try {
		const { name } = JSON.parse(text.replace(/^\uFEFF/, '')) as { name?: unknown }
		return typeof name === 'string' && name ? name : undefined
	} catch {
		return /"name"\s*:\s*"([^"]+)"/.exec(text)?.[1]
	}
}

/** La carpeta del paquete al que pertenece un archivo. */
export function packageRoot(filename: string): string | undefined {
	for (let folder = dirname(resolve(filename)); folder !== dirname(folder); folder = dirname(folder)) if (fileStat(join(folder, 'package.json'))) return folder
	return undefined
}

/**
 * Los paquetes del workspace y cuáles alcanzan a cuáles, por cualquier vía que se escriba: una
 * dependencia, también con otro nombre o de una carpeta superior, un import, una ruta relativa, el
 * tsconfig o la configuración. Se guía por el texto de los archivos, así que un manifiesto roto vale
 * igual y una mención de más sólo hace mirar un paquete que no lo usa.
 */
export class WorkspacePackages {
	/** Lo que dice cada archivo, mientras no cambie. */
	private facts = new Map<string, FileFacts>()
	private factNames = ''

	/**
	 * Lee los paquetes de unas carpetas y el de `target`, aunque esté fuera de ellas.
	 *
	 * @param texts Texto sin guardar de los archivos abiertos, por {@link pathKey}.
	 * @returns Los paquetes que alcanzan el de `target`, con él: de los demás no hace falta saber nada.
	 */
	async reaching(target: string, folders: readonly string[], texts: ReadonlyMap<string, string>, turn: Turn): Promise<readonly WorkspacePackage[]> {
		const packages = new Map<string, ReadPackage>()
		const visited = new Set<string>()
		const visit = async (folder: string, real: string, owner: string | undefined, open: boolean): Promise<void> => {
			if (visited.has(real)) return
			visited.add(real)
			await turn()
			let items
			try {
				items = readdirSync(folder, { withFileTypes: true })
			} catch (error) {
				if (owner !== undefined && !missing(error)) packages.get(owner)!.unreadable.add(folder)
				return
			}
			const own = owner === undefined || items.some((item) => isManifest(item.name)) ? pathKey(folder) : owner
			if (own !== owner) packages.set(own, { root: folder, real, open, code: [], texts: [], unreadable: new Set(), names: new Set(), uses: new Set() })
			const found = packages.get(own)!
			for (const item of items) {
				const path = join(folder, item.name)
				if (item.isDirectory()) {
					if (!item.name.startsWith('.') && !ignoredDirectories.has(item.name)) await visit(path, join(real, item.name), own, open)
				} else if (isCodeFile(item.name)) found.code.push(path)
				else if (isManifest(item.name) || isConfiguration(item.name)) found.texts.push(path)
			}
		}
		// The same folder may be open by its path and by a link: the one of the file that asks counts.
		const inside = (folder: string): boolean => `${pathKey(target)}/`.startsWith(`${pathKey(folder)}/`)
		for (const folder of [...folders].sort((left, right) => Number(inside(right)) - Number(inside(left)))) await visit(folder, realPath(folder), undefined, true)
		const targetPath = realPath(target)
		await visit(target, targetPath, undefined, false)

		const packageAt = (path: string): WorkspacePackage | undefined => {
			for (let folder = path; ; folder = dirname(folder)) {
				const found = packages.get(pathKey(folder))
				if (found || folder === dirname(folder)) return found
			}
		}
		const read = (file: string, owner: WorkspacePackage): string => {
			try {
				return texts.get(pathKey(file)) ?? readFileSync(file, 'utf8')
			} catch (error) {
				if (!missing(error)) owner.unreadable.add(file)
				return ''
			}
		}
		// A dependency may lead to a package outside the folders, and give any of them another name.
		const aliases: { readonly alias: string; readonly to: string }[] = []
		for (const owner of packages.values()) {
			const file = owner.texts.find((path) => path.endsWith('package.json'))
			const manifest = file === undefined ? '' : read(file, owner)
			const name = manifestName(manifest)
			if (name) owner.names.add(name)
			for (const [, alias, kind, spec] of manifest.matchAll(/"([^"]+)"\s*:\s*"(workspace|npm|link|file|portal):([^"]*)"/g)) {
				const path = kind !== 'npm' && /^\.{1,2}(?:\/|$)/.test(spec!) ? resolve(owner.root, spec!) : undefined
				if (path !== undefined && !packageAt(path)) await visit(path, realPath(path), undefined, false)
				const to = path ?? /^(@?[^@]+)@/.exec(spec!)?.[1]
				if (to !== undefined) aliases.push({ alias: alias!, to })
			}
		}
		for (const { alias, to } of aliases) for (const item of packages.values()) if (item.names.has(to) || item.root === to) item.names.add(alias)
		const names = [...new Set([...packages.values()].flatMap((item) => [...item.names]))].sort((left, right) => right.length - left.length)
		if (names.join('\n') !== this.factNames) {
			this.facts.clear()
			this.factNames = names.join('\n')
		}
		// Between quotes or after `workspace:`; `node_modules/` also in a template with the folder of the application.
		const mention = names.length ? new RegExp(`(?<=["'\`:]|node_modules/)(?:${names.map((name) => name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|')})(?=["'\`/@])`, 'g') : undefined
		const factsOf = (file: string, owner: WorkspacePackage): FileFacts | undefined => {
			const key = pathKey(file)
			const open = texts.get(key)
			const stat = open === undefined ? fileStat(file) : undefined
			const stamp = open ?? (stat ? `${stat.mtimeMs}:${stat.size}` : '')
			const known = this.facts.get(key)
			if (known?.stamp === stamp) return known
			const text = read(file, owner)
			if (owner.unreadable.has(file)) return undefined
			const outermost = dirname(file) === owner.root
			const paths = [...text.matchAll(/(?<=["'`:])\.\.?\/[^"'`$*?\n]*/g)].flatMap(([path]) => (outermost || path.startsWith('../') ? [resolve(dirname(file), path)] : []))
			const found = { stamp, names: mention ? [...new Set(Array.from(text.matchAll(mention), ([name]) => name))] : [], paths: [...new Set(paths)] }
			this.facts.set(key, found)
			return found
		}
		for (const owner of packages.values()) {
			for (const file of [...owner.texts, ...owner.code]) {
				await turn()
				const said = factsOf(file, owner)
				if (!said) continue
				for (const item of packages.values()) if (item !== owner && said.names.some((name) => item.names.has(name))) owner.uses.add(item)
				for (const path of said.paths) {
					const item = packageAt(path)
					if (item && item !== owner) owner.uses.add(item)
				}
			}
		}
		const found = new Set([...packages.values()].filter((item) => item.real === targetPath))
		for (const item of found) for (const user of packages.values()) if (user.uses.has(item)) found.add(user)
		return [...found]
	}
}

/** Los paquetes por los que otro alcanza el primero de `reaching`, sin él mismo. */
export function packagesBetween(from: readonly WorkspacePackage[], reaching: readonly WorkspacePackage[]): WorkspacePackage[] {
	const found = new Set(from)
	for (const item of found) for (const used of item.uses) if (reaching.includes(used)) found.add(used)
	return [...found]
}

/** Los archivos de un paquete cuyo texto cumple `matches`, con el que está sin guardar; apunta los que no se pueden leer. */
export function filesWith({ code, unreadable }: WorkspacePackage, texts: ReadonlyMap<string, string>, matches: (text: string) => boolean): string[] {
	return code.filter((file) => {
		try {
			return matches(texts.get(pathKey(file)) ?? readFileSync(file, 'utf8'))
		} catch (error) {
			if (!missing(error)) unreadable.add(file)
			return false
		}
	})
}
