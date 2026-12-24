import { existsSync } from 'node:fs'
import { mkdir, readFile, unlink, writeFile } from 'node:fs/promises'
import { isAbsolute, join, relative, resolve, sep } from 'node:path'

import type { AppTypesOptions } from './check-app'

import { generateComponentRegistry, linkComponentName, linkComponentSpecifier } from '../autoimports/components'
import { discoverAutoImports, discoverComponents } from '../autoimports/registry'
import { generateTypeScriptAutoImports } from '../autoimports/typescript'
import { generateRouteBlockTypes, routeBlockTypesDirectory } from '../compiler/codegen/route-block-types'
import { declarationFolders } from '../compiler/project-declarations'
import { onceByRoot } from '../compiler/project-root'
import { generateTypes } from '../types'
import { frameworkTsconfigPaths, resolveProjectAliases } from './aliases'
import { generateAppTypes } from './check-app'
import { writeClassProvidersManifest } from './class-providers'
import { configuredClassProviders, discoverConfiguredRoutes, loadConfiguredModules, loadMeekoConfig, resolveConfigSources } from './config'
import { writeConfigTypesSync } from './config-types'
import { generateServerContracts } from './contracts-generate'
import { isComponentSource } from './dev-watch'
import { generateRoutes } from './generate'
import { generateModuleTypes } from './module-types'
import { generatePageContracts } from './page-contracts-generate'
import { generateServicesTypes, servicesDeclaration } from './services-types'
import { needsTestsProject, testsDirectory } from './tests-reference'

export const projectNames = ['app', 'server', 'shared'] as const

/**
 * The TypeScript projects to check in `projectRoot`: the three of `projectNames`, plus `tests`
 * when the app has a `tests/` folder.
 */
export function frameworkProjectNames(projectRoot: string): Array<(typeof projectNames)[number] | 'tests'> {
	return existsSync(join(resolve(projectRoot), testsDirectory)) ? [...projectNames, 'tests'] : [...projectNames]
}

const compilerOptions = {
	target: 'ES2022',
	module: 'ESNext',
	moduleResolution: 'Bundler',
	lib: ['ES2022', 'DOM'],
	types: ['node', 'vite/client'],
	strict: true,
	noEmit: true,
	allowArbitraryExtensions: true,
	exactOptionalPropertyTypes: true,
	noUncheckedIndexedAccess: true,
	verbatimModuleSyntax: true,
	skipLibCheck: true,
} as const

/**
 * The projects list the `.meeko` files too. TypeScript ignores that extension, but Vite takes the
 * compiler options of each module from the project that includes it and, when none does, goes on to
 * the `tsconfig.json` of the folders above the application, whose references may not exist.
 */
const componentFiles = '**/*.meeko'

const generatedIncludes: Record<(typeof projectNames)[number], string[]> = {
	app: [
		'types/modules/**/*.d.ts',
		'generated/entry-client.ts',
		'generated/clients.client.ts',
		'generated/socket-contracts.ts',
		'generated/components.ts',
		'types/**/*.d.meeko.ts',
		'types/components.d.ts',
		'types/routes.d.ts',
		'types/virtual-pages.d.ts',
		'types/server-contracts.d.ts',
		'types/autoimports/client.d.ts',
		'types/i18n.d.ts',
	],
	server: [
		'types/modules/**/*.d.ts',
		'generated/entry-server.ts',
		'generated/clients.server.ts',
		'generated/socket-contracts.ts',
		'generated/components.ts',
		'generated/page-contracts.server.ts',
		'types/virtual-pages.d.ts',
		'types/routes.d.ts',
		'types/**/*.d.meeko.ts',
		'types/components.d.ts',
		'types/autoimports/server.d.ts',
		'types/i18n.d.ts',
		`${routeBlockTypesDirectory}/**/*.route.ts`,
		// The type of RequestContext.services, from server/runtime.ts.
		servicesDeclaration,
	],
	shared: ['types/autoimports/shared.d.ts', 'types/modules/**/*.d.ts'],
}

/**
 * What the `tests` project changes: `node --test` strips the types of `.ts` files without
 * rewriting their imports, so a specifier such as `#server/core/total.ts` carries its extension. It
 * keeps `vite/client`: the auto-import declarations pull in the app's modules, and those import
 * `?raw` and `import.meta.glob`.
 */
const testsCompilerOptions = { allowImportingTsExtensions: true } as const

/**
 * The declarations of the `tests` project. The tests run in Node and import the server and shared
 * modules, so they get the declarations those modules need, but not the generated entries, which
 * would check the whole app a second time. `routes.d.ts` always exists: a `tests/` folder still
 * empty is not a TS18003 "no inputs".
 */
const testsGeneratedIncludes = ['types/modules/**/*.d.ts', 'types/autoimports/server.d.ts', 'types/routes.d.ts', 'types/i18n.d.ts', 'types/services.d.ts']

export async function writeIfChanged(file: string, source: string): Promise<void> {
	try {
		if ((await readFile(file, 'utf8')) === source) return
	} catch (error) {
		if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error
	}
	await writeFile(file, source, 'utf8')
}

export async function developmentComponentDirectories(root: string): Promise<string[]> {
	const { modules } = await loadConfiguredModules(root)
	return modules.componentsDirs.filter(({ dir, generateTypesInDev }) => generateTypesInDev && !dir.split(sep).includes('node_modules')).map(({ dir }) => dir)
}

/** Updates a declaration next to a workspace component without invoking the CLI. */
export async function generateDevelopmentComponentType(file: string, options: AppTypesOptions = {}, autoImports = onceByRoot(discoverAutoImports)): Promise<void> {
	try {
		await generateTypes(options.read?.(file) ?? (await readFile(file, 'utf8')), file, { ...options, adjacent: true, autoImports })
	} catch (error) {
		if (!options.onError) throw error
		options.onError(file, error)
	}
}

/** Augments the public module with the modules discovered for one project. */
export async function generateComponentRegistryTypes(projectRoot: string, options: AppTypesOptions = {}): Promise<string> {
	const root = resolve(projectRoot)
	const output = join(root, '.meeko', 'types', 'components.d.ts')
	const names = new Map<string, string>()
	const developmentDirectories = await developmentComponentDirectories(root)
	const autoImports = onceByRoot(discoverAutoImports)
	const typed = new Set<string>()
	for (const entry of await discoverComponents(root)) {
		const location = relative(root, entry.file)
		const external = location === '..' || location.startsWith(`..${sep}`) || isAbsolute(location) || location.split(sep).includes('node_modules')
		const developmentSource = isComponentSource(entry.file, developmentDirectories)
		if (developmentSource && !typed.has(entry.file)) {
			await generateDevelopmentComponentType(entry.file, options, autoImports)
			typed.add(entry.file)
		}
		if (external && !developmentSource && !existsSync(entry.file.replace(/\.meeko$/, '.d.meeko.ts'))) {
			throw new Error(`El componente externo ${entry.name} necesita una declaración adyacente .d.meeko.ts: ${entry.file}`)
		}
		const previous = names.get(entry.name)
		if (previous && previous !== entry.file) {
			throw new Error(`Componente ${entry.name} ambiguo: ${previous}, ${entry.file}. Cambia el prefijo o el nombre de uno de ellos.`)
		}
		names.set(entry.name, entry.file)
	}
	const entries = [...names]
		.sort(([left], [right]) => left.localeCompare(right))
		.map(([name, file]) => {
			const path = relative(join(root, '.meeko', 'types'), file).replaceAll('\\', '/')
			const specifier = path.startsWith('.') ? path : `./${path}`
			return `    readonly ${JSON.stringify(name)}: typeof import(${JSON.stringify(specifier)});`
		})
	// Since 1.8, `<MeekoLink>` is registered too, unless the project has a component called MeekoLink.
	if (!names.has(linkComponentName)) entries.push(`    readonly ${JSON.stringify(linkComponentName)}: typeof import(${JSON.stringify(linkComponentSpecifier)});`)
	const source = [
		'// Generated by Meeko. Component modules registered for this project.',
		'import type {} from "@meekojs/meeko";',
		'declare module "@meekojs/meeko" {',
		'  interface ComponentRegistry {',
		...entries,
		'  }',
		'}',
		'export {};',
		'',
	].join('\n')
	await mkdir(join(root, '.meeko', 'types'), { recursive: true })
	await writeIfChanged(output, source)
	return output
}

/** Keeps TypeScript's three execution scopes under Meeko's generated directory. */
export async function generateFrameworkTsconfigs(projectRoot: string): Promise<string[]> {
	const generatedRoot = join(resolve(projectRoot), '.meeko')
	const config = await loadMeekoConfig(projectRoot)
	const sourceRoots = (await resolveConfigSources(projectRoot, config)).map(({ root }) => relative(generatedRoot, root).replaceAll('\\', '/'))
	const aliases = await resolveProjectAliases(projectRoot, config)
	await mkdir(generatedRoot, { recursive: true })
	const configs: string[] = []
	const withTests = await needsTestsProject(projectRoot)
	for (const name of withTests ? ([...projectNames, 'tests'] as const) : projectNames) {
		const file = join(generatedRoot, `tsconfig.${name}.json`)
		const includes = name === 'tests' ? [...testsGeneratedIncludes, `../${testsDirectory}/**/*.ts`] : [...generatedIncludes[name]]
		const excludes: string[] = []
		for (const root of sourceRoots) {
			// The project's own declarations, such as a `MeekoUser` of server/types, hold in every project.
			includes.push(...declarationFolders.map((folder) => `${root}/${folder}/**/*.d.ts`))
			if (name === 'tests') continue
			if (name === 'app') {
				includes.push(`${root}/app/**/*.ts`, `${root}/app/${componentFiles}`, `${root}/server/**/*.client.ts`, `${root}/shared/**/*.client.ts`)
				excludes.push(`${root}/app/pages/**/*.route.ts`, `${root}/app/**/*.server.ts`, `${root}/app/**/*.shared.ts`)
			} else if (name === 'server') {
				includes.push(`${root}/server/**/*.ts`, `${root}/server/${componentFiles}`, `${root}/app/**/*.server.ts`, `${root}/app/pages/**/*.route.ts`, `${root}/shared/**/*.server.ts`)
				excludes.push(`${root}/server/**/*.client.ts`, `${root}/server/**/*.shared.ts`)
			} else {
				includes.push(`${root}/shared/**/*.ts`, `${root}/shared/${componentFiles}`, `${root}/app/**/*.shared.ts`, `${root}/server/**/*.shared.ts`)
				excludes.push(`${root}/shared/**/*.client.ts`, `${root}/shared/**/*.server.ts`)
			}
		}
		// `#server/` only in the server project, `@/` not in shared/: see `aliasesForScope`.
		// The tests import from the server and `shared/`, so they see what the server project sees.
		const paths = frameworkTsconfigPaths(projectRoot, aliases, name === 'app' ? 'client' : name === 'tests' ? 'server' : name, generatedRoot)
		const source =
			JSON.stringify(
				{
					compilerOptions: { ...compilerOptions, ...(name === 'tests' ? testsCompilerOptions : {}), ...config.typescript?.compilerOptions, rootDirs: name === 'shared' ? undefined : ['..', './types'], ...(Object.keys(paths).length ? { paths } : {}) },
					include: includes,
					...(excludes.length ? { exclude: excludes } : {}),
				},
				null,
				2,
			) + '\n'
		await writeIfChanged(file, source)
		configs.push(file)
	}
	// The entries and pages Meeko generates belong to no project, so that `meeko check` skips them.
	// Vite finds here their compiler options, instead of looking above the application.
	await mkdir(join(generatedRoot, 'generated'), { recursive: true })
	await writeIfChanged(join(generatedRoot, 'generated', 'tsconfig.json'), `${JSON.stringify({ extends: '../tsconfig.server.json', include: ['*.ts'], exclude: [] }, null, 2)}\n`)
	// A `tests/` folder that was removed, and its reference with it, leaves no project behind.
	if (!withTests)
		await unlink(join(generatedRoot, 'tsconfig.tests.json')).catch((error: NodeJS.ErrnoException) => {
			if (error.code !== 'ENOENT') throw error
		})
	return configs
}

/** The last generation of each project, by its root: see {@link prepareFrameworkTypeDeclarations}. */
const generations = new Map<string, Promise<unknown>>()

/**
 * Generates declarations without loading a Vite server into the editor host. `options` reach the
 * component declarations: the editor's open documents and its tolerance to a component being written.
 *
 * The generations of a project wait for each other. The editor starts one for every open component:
 * at once, one that began before a component was renamed would delete what another had just written.
 */
export async function prepareFrameworkTypeDeclarations(projectRoot: string, options: AppTypesOptions = {}): Promise<string[]> {
	const root = resolve(projectRoot)
	const generation = (generations.get(root) ?? Promise.resolve()).then(() => generateTypeDeclarations(root, options))
	const settled = generation.catch(() => undefined)
	generations.set(root, settled)
	void settled.then(() => {
		if (generations.get(root) === settled) generations.delete(root)
	})
	return generation
}

async function generateTypeDeclarations(root: string, options: AppTypesOptions): Promise<string[]> {
	const i18nTypes = join(root, '.meeko', 'types', 'i18n.d.ts')
	// Before the modules run: a failing setup still leaves the editor the types of its options.
	const configTypes = writeConfigTypesSync(root, await loadMeekoConfig(root))
	const { modules } = await loadConfiguredModules(root)
	const moduleTypes = await generateModuleTypes(root, modules.typeTemplates)
	// For the editor of an untrusted workspace, which does not run the modules.
	await writeClassProvidersManifest(root, await configuredClassProviders(root))
	if (!modules.names.includes('@meekojs/meeko/i18n')) {
		const existing = await readFile(i18nTypes, 'utf8').catch((error: NodeJS.ErrnoException) => {
			if (error.code !== 'ENOENT') throw error
			return undefined
		})
		if (existing?.startsWith('// Generated by @meekojs/meeko/i18n. Do not edit.\n')) await unlink(i18nTypes)
	}
	const routes = await generateRoutes(root)
	const server = await generateServerContracts(root)
	const componentRegistry = await generateComponentRegistry(root)
	const componentRegistryTypes = await generateComponentRegistryTypes(root, options)
	const components = await generateAppTypes(root, options)
	await generateRouteBlockTypes(root, await discoverConfiguredRoutes(root))
	const pageContracts = await generatePageContracts(root)
	const services = await generateServicesTypes(root)
	const imports = await generateTypeScriptAutoImports(root)
	const tsconfigs = await generateFrameworkTsconfigs(root)
	// What `meeko routes` lists: the declarations and manifests a project reads, not the copies.
	return [routes.types, routes.manifest, server.types, server.manifest, ...components, componentRegistryTypes, componentRegistry, pageContracts, services, imports.client, imports.server, imports.shared, ...moduleTypes, ...(existsSync(i18nTypes) ? [i18nTypes] : []), ...tsconfigs, ...configTypes]
}

/** Whether the project has the `.meeko/tsconfig.*.json` that Vite resolves from its `tsconfig.json`. */
export async function hasFrameworkTsconfigs(projectRoot: string): Promise<boolean> {
	const exists = (name: string): boolean => existsSync(join(resolve(projectRoot), '.meeko', `tsconfig.${name}.json`))
	return projectNames.every(exists) && (exists('tests') || !(await needsTestsProject(projectRoot)))
}
