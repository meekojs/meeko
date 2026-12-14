import { mkdir } from 'node:fs/promises'
import { resolve } from 'node:path'

import { meekoLogo } from '../shared/meeko-logo'
import { defaultErrorPageFile, frameworkClientEntry, frameworkNodeEntry, frameworkServerEntry } from './app-manifest'
import { clientEntrySource, defaultErrorPageSource, nodeEntrySource, serverEntrySource } from './project-templates'
import { writeIfChanged } from './type-declarations'

/**
 * Writes framework-owned Vite entries; no application file is overwritten. An entry that already has
 * its source is left alone: Vite watches them, and rewriting one reloads every page open on every
 * `meeko dev` of the project, with the state it had.
 */
export async function prepareProject(projectRoot: string): Promise<void> {
	const root = resolve(projectRoot)
	const generated = resolve(root, '.meeko/generated')
	await mkdir(generated, { recursive: true })
	await Promise.all([
		writeIfChanged(resolve(root, frameworkClientEntry), clientEntrySource),
		writeIfChanged(resolve(root, defaultErrorPageFile), defaultErrorPageSource),
		writeIfChanged(resolve(generated, 'meeko-logo.svg'), meekoLogo),
		writeIfChanged(resolve(root, frameworkServerEntry), serverEntrySource),
		writeIfChanged(resolve(root, frameworkNodeEntry), nodeEntrySource),
	])
}
