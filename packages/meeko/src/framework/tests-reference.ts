import ts from '@typescript/typescript6'
import { existsSync } from 'node:fs'
import { readFile } from 'node:fs/promises'
import { join, resolve } from 'node:path'

import type { CompileDiagnostic } from '../compiler/parser/sfc'

/** The folder of the app's own tests; with it, `.meeko/tsconfig.tests.json` type-checks them. */
export const testsDirectory = 'tests'

/** The diagnostic code of a `tsconfig.json` that does not reference the project of `tests/`. */
export const testsReferenceDiagnostic = 'MEEK152'

/** The project of `tests/` that `meeko check` generates, as `tsconfig.json` references it. */
const testsProjectPath = './.meeko/tsconfig.tests.json'

/** The entry that `tsconfig.json` needs in `references`, as the warning shows it. */
const testsReference = `{ "path": "${testsProjectPath}" }`

/** Whether a `references` entry points at the tests project, with or without `./` and `.json`. */
function pointsToTestsProject(root: string, path: unknown): boolean {
	return typeof path === 'string' && resolve(root, path).replace(/\.json$/, '') === resolve(root, testsProjectPath).replace(/\.json$/, '')
}

/**
 * Whether the `tsconfig.json` of `root` references the tests project; `undefined` without a
 * `tsconfig.json` or with one that cannot be read.
 */
async function tsconfigReferencesTests(root: string): Promise<boolean | undefined> {
	const file = join(root, 'tsconfig.json')
	if (!existsSync(file)) return undefined
	const { config, error } = ts.parseConfigFileTextToJson(file, await readFile(file, 'utf8'))
	if (error) return undefined
	const references: unknown = (config as { references?: unknown } | undefined)?.references
	return Array.isArray(references) && references.some((reference) => pointsToTestsProject(root, (reference as { path?: unknown } | null)?.path))
}

/**
 * Whether `.meeko/tsconfig.tests.json` must exist: the app has `tests/`, or its `tsconfig.json`
 * references the project. Vite fails on a missing reference, and `tests/` is often left out of a
 * Docker context.
 */
export async function needsTestsProject(projectRoot: string): Promise<boolean> {
	const root = resolve(projectRoot)
	return existsSync(join(root, testsDirectory)) || (await tsconfigReferencesTests(root)) === true
}

/**
 * `MEEK152` of `meeko check`, as a warning: the app has `tests/` but its `tsconfig.json` does not
 * reference `./.meeko/tsconfig.tests.json`, so the editor treats the tests as an inferred project
 * without the aliases of the server. Nothing is reported without `tests/`, without a
 * `tsconfig.json` (there is no file to add the reference to) or with one that cannot be read.
 *
 * @param projectRoot Root of the application.
 */
export async function testsProjectReferenceDiagnostics(projectRoot: string): Promise<CompileDiagnostic[]> {
	const root = resolve(projectRoot)
	if (!existsSync(join(root, testsDirectory)) || (await tsconfigReferencesTests(root)) !== false) return []
	return [
		{
			code: testsReferenceDiagnostic,
			message: `La carpeta ${testsDirectory}/ existe, pero tsconfig.json no referencia su proyecto: el editor trata las pruebas como un proyecto inferido, sin los aliases (#server/, #shared/, @/). Añade a "references" de tsconfig.json: ${testsReference}`,
			filename: join(root, 'tsconfig.json'),
			location: { offset: 0, line: 1, column: 1 },
			severity: 'warning',
		},
	]
}
