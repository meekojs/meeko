import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { basename, dirname, join, resolve } from 'node:path'

import type { StarterFeatures } from './starter-app'

import { scaffoldDestinationEntries } from '../init'
import { defaultPackageManager, type PackageManager, packageManagerField, projectPackageManager } from '../package-managers'
import { writeSupplyChainFiles } from '../supply-chain'
import { starterFiles, starterPackages } from './starter'

/**
 * The `imports` of the starter's package.json: Node resolves `#shared/`, `#server/` and `#app/`
 * from `node --test`, where Meeko's aliases do not exist. They name the same folders as the
 * aliases, which is why Meeko keeps its own (see `buildProjectAliases`) without a warning.
 */
const subpathImports = { '#shared/*': './shared/*', '#server/*': './server/*', '#app/*': './app/*' }

/** The `test` script that `npm init` writes: it only fails, so the starter replaces it. */
const npmTestPlaceholder = 'echo "Error: no test specified" && exit 1'

function record(value: unknown): value is Record<string, unknown> {
	return typeof value === 'object' && value !== null && !Array.isArray(value)
}

/** Options of {@link initFrameworkProject}. */
export interface InitFrameworkOptions extends StarterFeatures {
	/**
	 * Version of `@meekojs/meeko` that the project pins. By default, the one of this package; `create-meeko`,
	 * which bundles this module, passes its own (both are released together).
	 */
	meekoVersion?: string
	/** Package manager that launched the command: the project is written for it unless the destination already has another. npm by default. */
	packageManager?: PackageManager
}

/** Version of the `@meekojs/meeko` package this module belongs to. */
async function ownMeekoVersion(): Promise<string> {
	const metadata: unknown = JSON.parse(await readFile(new URL('../../package.json', import.meta.url), 'utf8'))
	if (!record(metadata) || typeof metadata.version !== 'string') throw new Error('No se puede leer la versión del paquete de Meeko')
	return metadata.version
}

/** Creates a framework project without overwriting unrelated user files. */
export async function initFrameworkProject(directory: string, options: InitFrameworkOptions = {}): Promise<string> {
	const target = resolve(directory)
	const name =
		basename(target)
			.toLowerCase()
			.replace(/[^a-z0-9._-]+/g, '-')
			.replace(/^[._-]+|[._-]+$/g, '') || 'meeko-app'
	const version = options.meekoVersion ?? (await ownMeekoVersion())
	// The same destinations as `meeko init`.
	const entries = await scaffoldDestinationEntries(target)
	const existing: unknown = entries.includes('package.json') ? JSON.parse(await readFile(join(target, 'package.json'), 'utf8')) : {}
	if (!record(existing) || (existing.scripts !== undefined && !record(existing.scripts)) || (existing.dependencies !== undefined && !record(existing.dependencies)) || (existing.devDependencies !== undefined && !record(existing.devDependencies))) {
		throw new Error(`package.json no válido en ${target}`)
	}
	const scripts = {
		dev: 'meeko dev .',
		check: 'meeko check .',
		build: 'meeko build .',
		start: 'meeko start .',
	}
	const oldScripts = { ...(existing.scripts as Record<string, unknown> | undefined) }
	if (oldScripts.test === npmTestPlaceholder) delete oldScripts.test
	// These two yield to the ones of the existing package.json, which may have its own way to test.
	const optionalScripts = {
		preview: 'meeko preview .',
		test: 'meeko build . && node --import @meekojs/meeko/test-loader --test "tests/*.test.ts"',
	}
	const manager = projectPackageManager(entries, existing.packageManager, options.packageManager ?? defaultPackageManager)
	for (const command of Object.keys(scripts))
		if (command in oldScripts) {
			throw new Error(`El destino ya define el script ${command}: ${target}`)
		}
	const projectName = typeof existing.name === 'string' ? existing.name : name
	const extras = [options.ui ? starterPackages.ui : undefined, options.i18n ? starterPackages.i18n : undefined].filter((extra) => extra !== undefined)
	const manifest = {
		...existing,
		name: projectName,
		private: true,
		type: 'module',
		...(existing.packageManager === undefined ? packageManagerField(manager) : {}),
		engines: { ...(record(existing.engines) ? existing.engines : {}), node: '>=24' },
		// An entry of the existing package.json wins: the aliases of Meeko then yield to it.
		imports: { ...subpathImports, ...(record(existing.imports) ? existing.imports : {}) },
		scripts: { ...scripts, ...optionalScripts, ...oldScripts },
		dependencies: { ...(existing.dependencies as Record<string, unknown> | undefined), '@meekojs/meeko': version, ...Object.fromEntries(extras.map((extra) => [extra.name, extra.version])) },
		devDependencies: {
			...(existing.devDependencies as Record<string, unknown> | undefined),
			'@types/node': '^24.0.0',
			typescript: '^7.0.2',
			vite: '^8.3.5',
		},
	}
	await mkdir(target, { recursive: true })
	for (const [filename, content] of Object.entries(starterFiles({ name: projectName, manager, ui: options.ui, i18n: options.i18n }))) {
		const output = join(target, filename)
		await mkdir(dirname(output), { recursive: true })
		await writeFile(output, content, { encoding: 'utf8', flag: 'wx' })
	}
	await writeSupplyChainFiles(target, version, entries, manager, { securityReview: true, pinned: extras.map((extra) => `${extra.name}@${extra.version}`) })
	await writeFile(join(target, 'package.json'), JSON.stringify(manifest, null, 2) + '\n', {
		encoding: 'utf8',
		flag: entries.includes('package.json') ? 'w' : 'wx',
	})
	return target
}
