import ts from '@typescript/typescript6'
import { existsSync } from 'node:fs'
import { access, mkdir, readdir, readFile, realpath, unlink, writeFile } from 'node:fs/promises'
import { dirname, isAbsolute, join, relative, resolve, sep } from 'node:path'

import type { CheckInput } from '../check'
import type { CompileDiagnostic } from '../compiler/parser/sfc'
import type { GenerateTypesOptions } from '../types'

import { discoverAutoImports, discoverComponents } from '../autoimports/registry'
import { checkSources } from '../check'
import { componentImportFile } from '../compiler/component-import'
import { moduleSpecifiers } from '../compiler/import-graph'
import { MeekoCompileError } from '../compiler/parser/sfc'
import { onceByRoot } from '../compiler/project-root'
import { assertRouteBlockPlacement } from '../compiler/transforms/route-block'
import { componentTypeDeclarationMarker, componentTypesPath, generateTypes } from '../types'
import { checkAliasScopes, resolveProjectAliases } from './aliases'
import { loadConfiguredModules, resolveConfigSources } from './config'
import { unusedInvalidations } from './data-keys-check'
import { unmatchedLayoutPages } from './layout-pages'
import { routesWithoutAuth } from './route-auth-check'
import { discoverLayouts } from './routes-discovery'
import { testsDirectory } from './tests-reference'
import { uiSinceDiagnostics } from './ui-since'

const componentTypesManifest = 'component-types.json'
const componentTypeSuffix = '.d.meeko.ts'

interface ComponentTypesOwnership {
	readonly version: 1
	readonly files: readonly string[]
}

function inside(root: string, target: string): boolean {
	const path = relative(root, target)
	return path === '' || (path !== '..' && !path.startsWith(`..${sep}`) && !isAbsolute(path))
}

function ownedTypePath(typesRoot: string, file: string): string | undefined {
	const path = relative(typesRoot, resolve(file))
	if (!path || path === '..' || path.startsWith(`..${sep}`) || isAbsolute(path) || !path.endsWith(componentTypeSuffix)) return undefined
	return path.replaceAll('\\', '/')
}

async function readTypeOwnership(file: string): Promise<readonly string[] | undefined> {
	let source: string
	try {
		source = await readFile(file, 'utf8')
	} catch (error) {
		if ((error as NodeJS.ErrnoException).code === 'ENOENT') return undefined
		throw error
	}
	let value: unknown
	try {
		value = JSON.parse(source) as unknown
	} catch (error) {
		throw new Error(`Manifiesto de tipos de componentes de Meeko no válido: ${file}`, { cause: error })
	}
	if (!value || typeof value !== 'object' || (value as Partial<ComponentTypesOwnership>).version !== 1 || !Array.isArray((value as Partial<ComponentTypesOwnership>).files) || (value as Partial<ComponentTypesOwnership>).files!.some((entry) => typeof entry !== 'string' || !entry)) {
		throw new Error(`Manifiesto de tipos de componentes de Meeko no válido: ${file}`)
	}
	return (value as ComponentTypesOwnership).files
}

function generatedComponentDeclaration(source: string): boolean {
	if (source.startsWith(`${componentTypeDeclarationMarker}\n`) || source.startsWith(`${componentTypeDeclarationMarker}\r\n`)) return true
	// Releases before the ownership manifest did not preserve a comment marker.
	// Parse their complete generated runtime surface so comments and strings cannot impersonate it.
	const file = ts.createSourceFile('component.d.meeko.ts', source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS)
	const modifiers = (node: { readonly modifiers?: ts.NodeArray<ts.ModifierLike> }): readonly ts.ModifierLike[] => node.modifiers ?? []
	const exportedDeclaration = (node: { readonly modifiers?: ts.NodeArray<ts.ModifierLike> }): boolean => modifiers(node).some((modifier) => modifier.kind === ts.SyntaxKind.ExportKeyword) && modifiers(node).some((modifier) => modifier.kind === ts.SyntaxKind.DeclareKeyword)
	const typeName = (node: ts.TypeNode | undefined): string | undefined => {
		if (!node || !ts.isTypeReferenceNode(node)) return undefined
		if (ts.isIdentifier(node.typeName)) return node.typeName.text
		return ts.isIdentifier(node.typeName.left) && ts.isIdentifier(node.typeName.right) ? `${node.typeName.left.text}.${node.typeName.right.text}` : undefined
	}
	const generatedFunction = (name: string, expected: readonly (readonly [string, string])[]): boolean =>
		file.statements.some(
			(statement) =>
				ts.isFunctionDeclaration(statement) &&
				statement.name?.text === name &&
				exportedDeclaration(statement) &&
				expected.every(([parameterName, parameterType], index) => {
					const parameter = statement.parameters[index]
					return parameter !== undefined && ts.isIdentifier(parameter.name) && parameter.name.text === parameterName && typeName(parameter.type) === parameterType
				}),
		)
	const internalImport = file.statements.some((statement) => {
		if (!ts.isImportDeclaration(statement) || !ts.isStringLiteral(statement.moduleSpecifier) || statement.moduleSpecifier.text !== '@meekojs/meeko/internal') return false
		const bindings = statement.importClause?.namedBindings
		return bindings !== undefined && ts.isNamespaceImport(bindings) && bindings.name.text === '__meeko'
	})
	const componentProps = file.statements.some((statement) => ts.isTypeAliasDeclaration(statement) && statement.name.text === 'ComponentProps' && modifiers(statement).some((modifier) => modifier.kind === ts.SyntaxKind.ExportKeyword))
	const css = file.statements.some((statement) => ts.isVariableStatement(statement) && exportedDeclaration(statement) && statement.declarationList.declarations.some((declaration) => ts.isIdentifier(declaration.name) && declaration.name.text === 'css' && declaration.initializer !== undefined && ts.isStringLiteral(declaration.initializer)))
	return (
		internalImport &&
		componentProps &&
		css &&
		generatedFunction('renderWithState', [['__inputProps', 'ComponentProps']]) &&
		generatedFunction('renderToString', [['__inputProps', 'ComponentProps']]) &&
		generatedFunction('hydrate', [
			['root', 'Element'],
			['__inputProps', 'ComponentProps'],
		]) &&
		generatedFunction('hydrateScope', [
			['__scope', '__meeko.DomScope'],
			['__inputProps', 'ComponentProps'],
		])
	)
}

/** Adopts only orphaned declarations with a current marker or the complete legacy generator fingerprint. */
async function adoptGeneratedTypes(projectRoot: string, typesRoot: string): Promise<readonly string[]> {
	const files: string[] = []
	async function walk(directory: string): Promise<void> {
		for (const entry of await readdir(directory, { withFileTypes: true })) {
			const file = join(directory, entry.name)
			if (entry.isDirectory()) await walk(file)
			else if (entry.isFile() && entry.name.endsWith(componentTypeSuffix) && generatedComponentDeclaration(await readFile(file, 'utf8'))) {
				const path = ownedTypePath(typesRoot, file)
				if (!path) continue
				const source = resolve(projectRoot, `${path.slice(0, -componentTypeSuffix.length)}.meeko`)
				try {
					await access(source)
				} catch (error) {
					if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
						files.push(path)
						continue
					}
					throw error
				}
			}
		}
	}
	await walk(typesRoot)
	return files
}

/** Removes only declarations recorded by a previous successful generation. */
async function reconcileOwnedTypes(projectRoot: string, outputs: readonly string[]): Promise<void> {
	const root = resolve(projectRoot)
	const typesRoot = resolve(root, '.meeko', 'types')
	const manifest = resolve(root, '.meeko', 'manifests', componentTypesManifest)
	const current = new Set(outputs.map((output) => ownedTypePath(typesRoot, output)).filter((path): path is string => path !== undefined))
	const recorded = await readTypeOwnership(manifest)
	await mkdir(typesRoot, { recursive: true })
	const actualRoot = await realpath(root)
	const actualTypesRoot = await realpath(typesRoot)
	if (!inside(actualRoot, actualTypesRoot)) throw new Error(`La carpeta de tipos de Meeko sale de la raíz del proyecto: ${typesRoot}`)
	const previous = recorded ?? (await adoptGeneratedTypes(root, typesRoot))
	for (const path of previous) {
		const target = resolve(typesRoot, path)
		if (path.includes('\\') || ownedTypePath(typesRoot, target) !== path) {
			throw new Error(`Ruta de tipo de componente de Meeko no válida: ${path}`)
		}
		if (current.has(path)) continue
		let actualTarget: string
		try {
			actualTarget = await realpath(target)
		} catch (error) {
			if ((error as NodeJS.ErrnoException).code === 'ENOENT') continue
			throw error
		}
		if (!inside(actualTypesRoot, actualTarget)) throw new Error(`Un tipo de componente de Meeko sale de la carpeta generada: ${target}`)
		await unlink(target)
	}
	const body = `${JSON.stringify({ version: 1, files: [...current].sort() } satisfies ComponentTypesOwnership, null, 2)}\n`
	await mkdir(dirname(manifest), { recursive: true })
	try {
		if ((await readFile(manifest, 'utf8')) === body) return
	} catch (error) {
		if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error
	}
	await writeFile(manifest, body, 'utf8')
}

async function appMeekoFiles(projectRoot: string): Promise<string[]> {
	const root = resolve(projectRoot)
	const files: string[] = []
	async function walk(directory: string): Promise<void> {
		let entries
		try {
			entries = await readdir(directory, { withFileTypes: true })
		} catch (error) {
			if ((error as NodeJS.ErrnoException).code === 'ENOENT') return
			throw error
		}
		for (const entry of entries) {
			const path = join(directory, entry.name)
			if (entry.isDirectory()) await walk(path)
			else if (entry.isFile() && entry.name.endsWith('.meeko')) files.push(path)
		}
	}
	const { config, modules } = await loadConfiguredModules(root)
	for (const source of await resolveConfigSources(root, config)) {
		await walk(join(source.root, 'app', 'pages'))
		await walk(join(source.root, 'app', 'layouts'))
		await walk(join(source.root, 'app', 'components'))
		for (const file of [join(source.root, 'app', 'app.meeko'), join(source.root, 'app', 'error.meeko')]) {
			try {
				await readFile(file)
				files.push(file)
			} catch (error) {
				if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error
			}
		}
	}
	// The component catalog owns configured directories, including nested directories and layers.
	// Generate declarations only for sources owned by this project; installed modules must ship
	// their own adjacent declarations instead of being written to by the consuming project.
	for (const { file } of await discoverComponents(root)) {
		if (inside(root, file) && !relative(root, file).split(sep).includes('node_modules') && !files.includes(file)) files.push(file)
	}
	// Components of a module inside the project (not an installed package) are project sources too.
	for (const { dir } of modules.componentsDirs) {
		if (inside(root, dir) && !relative(root, dir).split(sep).includes('node_modules')) await walk(dir)
	}
	// So are the layouts that a module adds, whose props pages and +group.ts files are checked against.
	for (const { file } of modules.layouts) {
		if (inside(root, file) && !relative(root, file).split(sep).includes('node_modules')) files.push(file)
	}
	return [...new Set(files)].sort()
}

/**
 * `MEEK115`: a `+group.ts` that is not in `app/pages` of the project or a layer configures nothing.
 * Only the `app` folder of each source is searched.
 */
async function strayGroupFiles(sourceRoots: readonly string[]): Promise<CompileDiagnostic[]> {
	const diagnostics: CompileDiagnostic[] = []
	async function walk(directory: string, pages: string): Promise<void> {
		let entries
		try {
			entries = await readdir(directory, { withFileTypes: true })
		} catch (error) {
			if ((error as NodeJS.ErrnoException).code === 'ENOENT') return
			throw error
		}
		for (const entry of entries) {
			const path = join(directory, entry.name)
			if (entry.isDirectory()) {
				if (path !== pages && entry.name !== 'node_modules') await walk(path, pages)
			} else if (entry.isFile() && entry.name === '+group.ts') {
				diagnostics.push({
					code: 'MEEK115',
					message: '+group.ts sólo configura las carpetas de app/pages; aquí no tiene efecto. Muévelo a la carpeta de app/pages cuyas páginas debe configurar.',
					filename: path,
					location: { offset: 0, line: 1, column: 1 },
					severity: 'warning',
				})
			}
		}
	}
	for (const root of sourceRoots) await walk(join(root, 'app'), join(root, 'app', 'pages'))
	return diagnostics
}

/** The TypeScript modules of some folders, without `node_modules`, hidden folders nor declarations. */
async function typeScriptFiles(directories: readonly string[]): Promise<string[]> {
	const files: string[] = []
	async function walk(directory: string): Promise<void> {
		let entries
		try {
			entries = await readdir(directory, { withFileTypes: true })
		} catch (error) {
			if ((error as NodeJS.ErrnoException).code === 'ENOENT') return
			throw error
		}
		for (const entry of entries) {
			const path = join(directory, entry.name)
			if (entry.isDirectory()) {
				if (entry.name !== 'node_modules' && !entry.name.startsWith('.')) await walk(path)
			} else if (entry.isFile() && /\.[cm]?tsx?$/.test(entry.name) && !/\.d\.[cm]?tsx?$/.test(entry.name)) files.push(path)
		}
	}
	for (const directory of directories) await walk(directory)
	return files
}

/** The TypeScript modules of the application in each source. Of `server/`, only its `.client.ts` and `.shared.ts` run outside the server. */
const sourceTypeScriptFiles = (sourceRoots: readonly string[]): Promise<string[]> => typeScriptFiles(sourceRoots.flatMap((root) => ['app', 'shared', 'server'].map((name) => join(root, name))))

/**
 * The components of the project that some TypeScript modules import, wherever they are: the project
 * that checks those modules needs their types. One that nothing imports is not a source of the
 * project, and may not compile on purpose.
 */
async function importedComponents(root: string, importers: readonly string[]): Promise<string[]> {
	const { aliases } = await resolveProjectAliases(root)
	const files = new Set<string>()
	const sources = await Promise.all(importers.map((importer) => readFile(importer, 'utf8')))
	for (const [index, importer] of importers.entries()) {
		const source = sources[index]!
		if (!source.includes('.meeko')) continue
		for (const { value } of moduleSpecifiers(source, importer)) {
			if (!value.endsWith('.meeko')) continue
			const file = componentImportFile(value, importer, aliases)
			if (file && existsSync(file) && inside(root, file) && !relative(root, file).split(sep).includes('node_modules')) files.add(file)
		}
	}
	return [...files]
}

/** Checks every discovered application component, including new pages and layouts. */
export async function checkApp(projectRoot: string): Promise<CompileDiagnostic[]> {
	const diagnostics: CompileDiagnostic[] = []
	const sourceRoots = (await resolveConfigSources(projectRoot)).map((source) => source.root)
	const placements = new Map<string, CompileDiagnostic>()
	const inputs: CheckInput[] = []
	const files = await appMeekoFiles(projectRoot)
	for (const file of files) {
		const source = await readFile(file, 'utf8')
		try {
			assertRouteBlockPlacement(source, file, sourceRoots)
			inputs.push({ source, filename: file })
		} catch (error) {
			if (!(error instanceof MeekoCompileError)) throw error
			placements.set(file, error.diagnostic)
		}
	}
	// One TypeScript program for every component: each one imported by several is checked once.
	const checked = await checkSources(inputs, { withinProject: true })
	for (const file of files) {
		const placement = placements.get(file)
		diagnostics.push(...(placement ? [placement] : (checked.get(resolve(file)) ?? [])))
	}
	diagnostics.push(...(await strayGroupFiles(sourceRoots)))
	// MEEK145: a pattern of defineLayout({ pages }) that matches no page of its source.
	diagnostics.push(...(await unmatchedLayoutPages(await Promise.all(sourceRoots.map(async (root) => ({ root, layouts: await discoverLayouts(root) }))))))
	// MEEK141: a write that invalidates a key no read depends on.
	diagnostics.push(...(await unusedInvalidations(projectRoot, sourceRoots)))
	// MEEK157: an API route, RPC procedure or socket channel that does not say who may call it.
	diagnostics.push(...(await routesWithoutAuth(projectRoot)))
	// MEEK149: a file input of a form whose action is a POST route without `form: { files: true }`.
	const forms = inputs.filter((input) => input.source.includes('useForm'))
	if (forms.length) {
		const [{ discoverServerManifest }, { handlerContract }, { formFilesRouteDiagnostics }] = await Promise.all([import('../server/api/manifest-discovery'), import('../language-server/app-index'), import('../language-server/native-forms')])
		// A collision of routes is reported by its own check.
		const api = await discoverServerManifest(projectRoot, { layers: sourceRoots.slice(1) }).then(
			(manifest) => manifest.api,
			() => [],
		)
		const describe = (file: string): string => relative(projectRoot, file).replaceAll('\\', '/')
		for (const input of forms) diagnostics.push(...formFilesRouteDiagnostics(input.source, input.filename, api, (file) => handlerContract(file, 'api')?.form, describe))
	}
	// `#server/` in app/ or shared/ and `@/` in shared/: TypeScript alone would only say the module does not exist.
	const aliases = await resolveProjectAliases(projectRoot)
	const modules = await sourceTypeScriptFiles(sourceRoots)
	diagnostics.push(...(await checkAliasScopes(aliases, modules, (file) => readFile(file, 'utf8'))))
	// MEEK130 and MEEK129: `onCleanup` while a module is evaluated, or after an `await`.
	let moduleCleanup: ((text: string, filename: string) => CompileDiagnostic[]) | undefined
	for (const file of modules) {
		const text = await readFile(file, 'utf8')
		if (!text.includes('onCleanup')) continue
		moduleCleanup ??= (await import('../language-server/cleanup')).moduleCleanupDiagnostics
		diagnostics.push(...moduleCleanup(text, file))
	}
	// MEEK153: a symbol of `@meekojs/ui` that the version declared in package.json may not have.
	diagnostics.push(...(await uiSinceDiagnostics(projectRoot, inputs, modules)))
	return diagnostics
}

/** Options of {@link generateAppTypes} for the editor, which checks the project while it is being edited. */
export interface AppTypesOptions {
	/** Text of a `.meeko` that is not the saved one: the editor passes its open documents. */
	readonly read?: (filename: string) => string | undefined
	/**
	 * Receives a component that does not compile instead of failing: the others are still generated
	 * and the component keeps its previous declaration. Empty components are skipped silently.
	 */
	readonly onError?: (filename: string, error: unknown) => void
	/** Se llama entre un contrato del servidor y otro: el editor atiende ahí lo que le hayan pedido. */
	readonly turn?: () => Promise<void>
}

async function generateAppType(root: string, file: string, options: AppTypesOptions & Pick<GenerateTypesOptions, 'autoImports' | 'projectRoot'>): Promise<string[]> {
	const source = options.read?.(file) ?? (await readFile(file, 'utf8'))
	try {
		return await generateTypes(source, file, options)
	} catch (error) {
		if (!options.onError) throw error
		// Preserve the last usable declaration while a component is being edited.
		if (source.trim()) options.onError(file, error)
		const previous = componentTypesPath(root, file)
		try {
			await access(previous)
			return [previous]
		} catch {
			return []
		}
	}
}

/** Updates a saved component and its imported .meeko declarations without scanning the app. */
export async function generateAppTypeForFile(projectRoot: string, filename: string, options: AppTypesOptions = {}): Promise<string[]> {
	const root = resolve(projectRoot)
	const file = resolve(filename)
	if (!file.endsWith('.meeko') || !inside(root, file) || relative(root, file).split(sep).includes('node_modules')) return []
	const manifest = resolve(root, '.meeko', 'manifests', componentTypesManifest)
	const recorded = await readTypeOwnership(manifest)
	// A missing manifest means there is no complete ownership snapshot to merge with.
	if (!recorded) return generateAppTypes(root, options)
	const outputs = await generateAppType(root, file, options)
	const existing = recorded.map((path) => resolve(root, '.meeko', 'types', path))
	const merged = [...new Set([...existing, ...outputs])]
	if (merged.length !== existing.length) await reconcileOwnedTypes(root, merged)
	return outputs
}

/** Mirrors the declarations of the app's components, and of those that its TypeScript and `tests/` import, into the project's virtual type tree. */
export async function generateAppTypes(projectRoot: string, options: AppTypesOptions = {}): Promise<string[]> {
	const root = resolve(projectRoot)
	const outputs = new Set<string>()
	// Every component reads the same autoimports, which writing declarations does not change.
	const shared = { ...options, autoImports: onceByRoot(discoverAutoImports) }
	const components = new Set(await appMeekoFiles(root))
	for (const file of components) {
		for (const output of await generateAppType(root, file, shared)) outputs.add(output)
	}
	// Such as the ones of a `defineLazyComponents` in app/utils, which may be outside the component folders.
	const sourceRoots = (await resolveConfigSources(root)).map((source) => source.root)
	for (const file of await importedComponents(root, await sourceTypeScriptFiles(sourceRoots))) {
		if (components.has(file)) continue
		for (const output of await generateAppType(root, file, { ...shared, projectRoot: root })) outputs.add(output)
	}
	for (const file of await importedComponents(root, await typeScriptFiles([join(root, testsDirectory)]))) {
		// One that does not compile may be what the test checks: it has no declaration, as if nothing imported it.
		for (const output of await generateAppType(root, file, { ...shared, projectRoot: root, onError: () => undefined })) outputs.add(output)
	}
	const generated = [...outputs].sort()
	await reconcileOwnedTypes(root, generated)
	return generated
}
