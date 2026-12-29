import { readFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'

/** El worktree de git más interno que contiene una ruta, por debajo de una carpeta que también la contiene. */
export type WorktreeLookup = (path: string, folder: string) => string | undefined

/** El archivo `.git` de un worktree enlazado; el de un submódulo apunta a `modules/`. */
const linkedGitFile = /^gitdir: .*[\\/]worktrees[\\/][^\\/]+\s*$/

function isLinkedWorktree(directory: string): boolean {
	try {
		return linkedGitFile.test(readFileSync(join(directory, '.git'), 'utf8'))
	} catch {
		// Without `.git`, or it is the folder of a repository.
		return false
	}
}

/**
 * Busca worktrees de git anidados, como los de `.claude/worktrees/`: son otra copia del proyecto que
 * los contiene, no parte de él. Lee cada carpeta una vez, así que sirve para un grupo de cambios.
 */
export function worktreeLookup(): WorktreeLookup {
	const known = new Map<string, boolean>()
	return (path, folder) => {
		const limit = resolve(folder).length
		for (let directory = dirname(resolve(path)); directory.length > limit; directory = dirname(directory)) {
			let linked = known.get(directory)
			if (linked === undefined) known.set(directory, (linked = isLinkedWorktree(directory)))
			if (linked) return directory
		}
		return undefined
	}
}
