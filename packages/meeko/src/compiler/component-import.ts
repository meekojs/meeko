import ts from '@typescript/typescript6'
import { existsSync } from 'node:fs'
import { dirname, resolve } from 'node:path'

import type { PathAlias } from './aliases'

import { aliasCandidates } from './aliases'

const declarationSuffix = '.d.meeko.ts'
const packageResolution: ts.CompilerOptions = { module: ts.ModuleKind.ESNext, moduleResolution: ts.ModuleResolutionKind.Bundler }

/**
 * The `.meeko` that a package publishes in its `exports` as `specifier`. TypeScript finds its
 * declaration as it does for any import, and the component is beside it, as `meeko build:module`
 * writes them.
 */
function packageComponent(specifier: string, importer: string): string | undefined {
	const declaration = ts.resolveModuleName(specifier, importer, packageResolution, ts.sys).resolvedModule?.resolvedFileName
	if (!declaration?.endsWith(declarationSuffix)) return undefined
	const file = resolve(`${declaration.slice(0, -declarationSuffix.length)}.meeko`)
	return existsSync(file) ? file : undefined
}

/**
 * The file of a component that `importer` imports as `specifier`: a relative path, a path alias (the
 * first of its files that exists) or the name of a package. A relative path or an alias may name a
 * file that does not exist; `undefined` when the specifier is none of the three.
 */
export function componentImportFile(specifier: string, importer: string, aliases: readonly PathAlias[] = []): string | undefined {
	if (specifier.startsWith('.')) return resolve(dirname(importer), specifier)
	const aliased = aliasCandidates(aliases, specifier)
	return aliased ? (aliased.find((candidate) => existsSync(candidate)) ?? aliased[0]) : packageComponent(specifier, importer)
}
