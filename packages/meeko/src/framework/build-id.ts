import type { Plugin } from 'vite'

import { createHash } from 'node:crypto'
import { existsSync } from 'node:fs'
import { readFile } from 'node:fs/promises'
import { dirname, join, resolve } from 'node:path'

import { lockfileNames } from '../package-managers'

/** What the first server bundle carries as `buildId` until {@link buildIdentifier} knows it: as long as an id, so the source maps stay right. */
export const pendingBuildId = 'meeko-pending-build-id'

/**
 * Plugin of the first server build that gives the build its id, `found`, and writes it in the bundle
 * in place of {@link pendingBuildId}. It is a hash of that bundle, which also carries the
 * configuration and the hash of every client and public file, and of the lockfile, because the bundle
 * imports the installed packages: the same code gives the same id in any folder, and two replicas
 * that build on their own serve the same build. Source maps stay out, since they hold paths.
 */
export function buildIdentifier(root: string, found: (id: string) => void): Plugin {
	return {
		name: 'meeko:build-id',
		generateBundle: {
			order: 'post',
			async handler(_options, bundle) {
				const hash = createHash('sha256')
				const add = (name: string, content: string | Uint8Array): void => {
					hash.update(`${name}\0${Buffer.byteLength(content)}\0`).update(content)
				}
				const lockfile = nearestLockfile(root)
				if (lockfile) add('lockfile', await readFile(lockfile))
				const outputs = Object.values(bundle)
					.filter((output) => !output.fileName.endsWith('.map'))
					.sort((a, b) => (a.fileName < b.fileName ? -1 : 1))
				for (const output of outputs) add(output.fileName, output.type === 'chunk' ? output.code : output.source)
				const id = hash.digest('base64url').slice(0, pendingBuildId.length)
				for (const output of outputs) if (output.type === 'chunk' && output.code.includes(pendingBuildId)) output.code = output.code.replaceAll(pendingBuildId, id)
				found(id)
			},
		},
	}
}

/** The lockfile that fixes the packages of the project: its own or the one of the workspace that holds it. */
function nearestLockfile(root: string): string | undefined {
	for (let directory = resolve(root); ; directory = dirname(directory)) {
		const name = lockfileNames.find((candidate) => existsSync(join(directory, candidate)))
		if (name) return join(directory, name)
		if (dirname(directory) === directory) return undefined
	}
}
