import { existsSync, readdirSync, readFileSync, realpathSync } from 'node:fs'
import { dirname, join, relative, resolve } from 'node:path'

import type { LinkedPackage, MeekoProject } from './project'

import { codeFiles, pathKey } from './project'

/** Un paquete del workspace con código que depende de otro. */
export interface PackageUser {
	readonly root: string
	/** El paquete del que depende, como lo alcanza este. */
	readonly link: LinkedPackage
}

/** Niveles de carpetas del workspace donde se buscan paquetes: `packages/ui`, `apps/shop/web`. */
const packageDepth = 3
const ignoredFolders = new Set(['node_modules', 'dist', 'build', 'out', 'coverage', 'src', 'app', 'public', 'server'])
const dependencyFields = ['dependencies', 'devDependencies', 'peerDependencies', 'optionalDependencies'] as const

type Manifest = { readonly name?: unknown } & { readonly [field in (typeof dependencyFields)[number]]?: Readonly<Record<string, string>> }

function readManifest(folder: string): Manifest | undefined {
	try {
		const manifest: unknown = JSON.parse(readFileSync(join(folder, 'package.json'), 'utf8'))
		return manifest && typeof manifest === 'object' ? manifest : undefined
	} catch {
		return undefined
	}
}

function realFolder(folder: string): string | undefined {
	try {
		return realpathSync(folder)
	} catch {
		return undefined
	}
}

/** El nombre con el que otros paquetes importan el de una carpeta. */
export function packageName(root: string): string | undefined {
	const name = readManifest(root)?.name
	return typeof name === 'string' && name ? name : undefined
}

/** La carpeta del paquete al que pertenece un archivo. */
export function packageRoot(filename: string): string | undefined {
	for (let folder = dirname(resolve(filename)); folder !== dirname(folder); folder = dirname(folder)) if (existsSync(join(folder, 'package.json'))) return folder
	return undefined
}

/** Un paquete del workspace con su manifiesto. */
export interface WorkspacePackage {
	readonly root: string
	/** Los nombres de sus dependencias. */
	readonly dependencies: ReadonlySet<string>
}

/** Los paquetes de las carpetas del workspace. Sólo lee sus `package.json`, no el código. */
export function workspacePackages(folders: readonly string[]): WorkspacePackage[] {
	const found: WorkspacePackage[] = []
	let level = [...folders]
	for (let depth = 0; depth <= packageDepth && level.length; depth++) {
		const next: string[] = []
		for (const folder of level) {
			try {
				for (const item of readdirSync(folder, { withFileTypes: true })) {
					if (item.name === 'package.json') {
						const manifest = readManifest(folder)
						found.push({ root: folder, dependencies: new Set(dependencyFields.flatMap((field) => Object.keys(manifest?.[field] ?? {}))) })
					} else if (item.isDirectory() && !item.name.startsWith('.') && !ignoredFolders.has(item.name)) next.push(join(folder, item.name))
				}
			} catch {
				/* Removed or without permission. */
			}
		}
		level = next
	}
	return found
}

/** El enlace de un paquete que resuelve Node desde una carpeta, si lleva a `root`. */
function linkFrom(folder: string, name: string, root: string): LinkedPackage['links'][number] | undefined {
	for (let current = folder; ; current = dirname(current)) {
		const from = join(current, 'node_modules', name)
		const to = existsSync(from) ? realFolder(from) : undefined
		if (to !== undefined) return pathKey(to) === pathKey(root) ? { from, to: root } : undefined
		if (current === dirname(current)) return undefined
	}
}

/**
 * Los paquetes del workspace que usan el de `root`: los que lo declaran como dependencia y lo tienen
 * enlazado, y los proyectos abiertos que toman de él un layer por otro camino.
 */
export function packageUsers(root: string, packages: readonly WorkspacePackage[], projects: readonly MeekoProject[]): PackageUser[] {
	const target = realFolder(root)
	if (target === undefined) return []
	const users = new Map<string, PackageUser>()
	const name = packageName(root)
	for (const { root: folder, dependencies } of packages) {
		if (name === undefined || pathKey(folder) === pathKey(root) || !dependencies.has(name)) continue
		const link = linkFrom(folder, name, target)
		if (link) users.set(pathKey(folder), { root: folder, link: { root, links: [{ ...link, to: root }] } })
	}
	for (const project of projects) {
		if (users.has(pathKey(project.root)) || pathKey(project.root) === pathKey(root)) continue
		const links = project.sourceRoots().flatMap((from) => {
			const to = /[\\/]node_modules[\\/]/.test(relative(project.root, from)) || relative(project.root, from).startsWith('node_modules') ? realFolder(from) : undefined
			return to !== undefined && `${pathKey(to)}/`.startsWith(`${pathKey(target)}/`) ? [{ from, to: join(root, relative(target, to)) }] : []
		})
		if (links.length) users.set(pathKey(project.root), { root: project.root, link: { root, links } })
	}
	return [...users.values()]
}

/**
 * Si el código de un paquete contiene alguna de unas palabras, con el texto sin guardar de sus
 * archivos. Con `nested`, también el de los paquetes de sus carpetas, que pueden ser layers suyos; con
 * `only`, sólo los archivos con ese final.
 */
export function packageMentions(root: string, words: readonly string[], unsaved: ReadonlyMap<string, string>, { nested = false, only }: { readonly nested?: boolean; readonly only?: string } = {}): boolean {
	const skip = (folder: string): boolean => !nested && pathKey(folder) !== pathKey(root) && existsSync(join(folder, 'package.json'))
	return codeFiles(root, skip).some((file) => {
		if (only !== undefined && !file.endsWith(only)) return false
		let text = unsaved.get(pathKey(file))
		try {
			text ??= readFileSync(file, 'utf8')
		} catch {
			return false
		}
		return words.some((word) => text.includes(word))
	})
}
