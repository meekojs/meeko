import type { Plugin } from 'vite'

import { createHash } from 'node:crypto'
import { existsSync } from 'node:fs'
import { readdir, readFile } from 'node:fs/promises'
import { isBuiltin } from 'node:module'
import { dirname, join, resolve } from 'node:path'

import { lockfileNames } from '../package-managers'
import { readManifest } from './module-loader'

/** What the first server bundle carries as `codeId` until {@link codeIdentifier} knows it: as long as an id, so the source maps stay right. */
export const pendingCodeId = 'meeko-pending-code-id'

/**
 * Plugin of the first server build that finds the id of its code and writes it in the bundle in
 * place of {@link pendingCodeId}. It is a hash of that bundle, which also carries the configuration
 * and the hash of every client and public file, of the packages that the bundle imports and of the
 * lockfile: the same code gives the same id in any folder, and two replicas that build on their own
 * say so to an open tab. `buildId`, which is of this build alone, and the source maps, which hold
 * paths, stay out.
 *
 * It cannot see what the server reads when it runs (files, environment) nor a package that only
 * another package imports and was changed by hand: that is why no cache may depend on it.
 */
export function codeIdentifier(root: string, buildId: string, found: (id: string) => void): Plugin {
	return {
		name: 'meeko:code-id',
		generateBundle: {
			order: 'post',
			async handler(_options, bundle) {
				const hash = createHash('sha256')
				const add = (name: string, content: string | Uint8Array): void => {
					hash.update(`${name}\0${Buffer.byteLength(content)}\0`).update(content)
				}
				const outputs = Object.values(bundle)
					.filter((output) => !output.fileName.endsWith('.map'))
					.sort((a, b) => (a.fileName < b.fileName ? -1 : 1))
				const packages = new Set<string>()
				for (const output of outputs) {
					if (output.type === 'asset') add(output.fileName, output.source)
					else {
						add(output.fileName, output.code.replaceAll(buildId, ''))
						for (const specifier of [...output.imports, ...output.dynamicImports]) if (!bundle[specifier]) packages.add(packageName(specifier))
					}
				}
				for (const name of [...packages].sort()) await addPackage(root, name, add)
				const lockfile = nearest(root, lockfileNames)
				if (lockfile) add('lockfile', await readFile(lockfile))
				const id = hash.digest('base64url').slice(0, pendingCodeId.length)
				for (const output of outputs) if (output.type === 'chunk') output.code = output.code.replaceAll(pendingCodeId, id)
				found(id)
			},
		},
	}
}

/** `@scope/name` or `name` of an import such as `@scope/name/entry`. */
function packageName(specifier: string): string {
	return specifier.split('/', specifier.startsWith('@') ? 2 : 1).join('/')
}

/** Adds the version and the scripts of an installed package, so one patched in place or linked from the workspace counts too. */
async function addPackage(root: string, name: string, add: (name: string, content: string | Uint8Array) => void): Promise<void> {
	const directory = isBuiltin(name) ? undefined : nearest(root, [join('node_modules', name)])
	if (!directory) return
	add(name, String(readManifest(directory)?.version))
	const visit = async (folder: string, path: string): Promise<void> => {
		const entries = await readdir(folder, { withFileTypes: true })
		for (const entry of entries.sort((a, b) => (a.name < b.name ? -1 : 1))) {
			if (entry.name === 'node_modules' || entry.name.startsWith('.')) continue
			if (entry.isDirectory()) await visit(join(folder, entry.name), `${path}/${entry.name}`)
			else if (entry.isFile() && /\.[cm]?js$/.test(entry.name)) add(`${path}/${entry.name}`, await readFile(join(folder, entry.name)))
		}
	}
	await visit(directory, name)
}

/** The first of `names` that exists in `root` or, from there up, in the workspace that holds it. */
function nearest(root: string, names: readonly string[]): string | undefined {
	for (let directory = resolve(root); ; directory = dirname(directory)) {
		const name = names.find((candidate) => existsSync(join(directory, candidate)))
		if (name) return join(directory, name)
		if (dirname(directory) === directory) return undefined
	}
}
