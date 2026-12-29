import ts from '@typescript/typescript6'
import { existsSync, readdirSync, readFileSync, realpathSync, statSync } from 'node:fs'
import { basename, dirname, isAbsolute, join, relative, resolve } from 'node:path'

import type { AutoImport, ComponentDirectory, DiscoveredComponent } from '../autoimports/registry'
import type { TypeTargets } from '../autoimports/typescript'
import type { ProjectAliases } from '../framework/aliases'
import type { ResolvedClassProvider } from '../framework/class-providers'
import type { MeekoConfig } from '../framework/config'
import type { AppIndex } from './app-index'
import type { ProjectCompilerOptions, VirtualComponent } from './model'
import type { Turn } from './turns'

import { autoImportDirectories, collectComponentsSync, discoverAutoImports, discoverAutoImportsSync, discoverComponentDirectories, discoverComponentDirectoriesSync } from '../autoimports/registry'
import { autoImportDeclarations, exportedAgainTargets, moduleAutoImports, transformTypeScriptAutoImports, typeScriptScope, untypedComponentDeclaration } from '../autoimports/typescript'
import { generatedServicesDeclaration, projectDeclarationFiles } from '../compiler/project-declarations'
import { projectRoot } from '../compiler/project-root'
import { resolveProjectAliases, resolveProjectAliasesSync } from '../framework/aliases'
import { classProvidersManifestFile, mergeClassProviders, readClassProvidersManifestSync } from '../framework/class-providers'
import { configuredClassProviders, readClassProvidersSync, readMeekoConfigSync, readThemeOptionSync, resolveConfigSources } from '../framework/config'
import { writeConfigTypesSync } from '../framework/config-types'
import { generatedThemeLines } from '../framework/generate'
import { frameworkCompilerOptions } from '../framework/type-declarations'
import { resolveThemeConfig } from '../shared/theme'
import { emptyAppIndex, loadAppIndex } from './app-index'
import { t } from './l10n'
import { createVirtualComponent, diskVersion, resolveProjectCompilerOptions, serverVirtualSuffix, virtualFilenameOf } from './model'
import { completeUnfinishedTemplate } from './regions'
import { type WorktreeLookup, worktreeLookup } from './worktrees'

/** Políticas comunes a todos los proyectos de un servidor de lenguaje. */
export interface WorkspaceOptions {
	/**
	 * En un workspace de confianza se ejecuta la configuración del proyecto como `meeko check`.
	 * Si no, sólo se lee su forma estática y nunca se importa código del proyecto.
	 */
	readonly trusted: boolean
	/** `false` si no se comprueba el proyecto: entonces nadie escribe `.meeko/types`. Por defecto es `true`. */
	readonly projectContracts?: boolean
	readonly log?: (message: string) => void
}

interface ComponentEntry {
	readonly filename: string
	readonly virtualFilename: string
	source: string
	version: number
	open: boolean
	component?: VirtualComponent | undefined
	error?: unknown
}

/** Index of the declarations of the modules, relative to `.meeko`: the check of every component loads it. */
const moduleTypes = 'types/modules.d.ts'
/** Carpetas sin código del proyecto: dependencias y salidas de build. */
export const ignoredDirectories: ReadonlySet<string> = new Set(['node_modules', 'dist', '.output'])
const maximumComponents = 2000
const maximumModules = 10_000

/**
 * The `@meekojs/meeko` the project resolves, by {@link pathKey}: its folder (also the real one, for a
 * package linked with `link:` or a junction) and the files of its public `exports` entries, each
 * with its module specifier (`@meekojs/meeko/framework`).
 */
interface PackageFiles {
	readonly roots: readonly string[]
	readonly entries: ReadonlyMap<string, string>
}

/** Subpaths of `exports` that only compiled components import. */
const privateEntries = new Set(['./internal'])

function meekoPackage(root: string): PackageFiles | undefined {
	for (let directory = root; ; directory = dirname(directory)) {
		const folder = join(directory, 'node_modules', '@meekojs', 'meeko')
		if (existsSync(join(folder, 'package.json'))) {
			let real = folder
			try {
				real = realpathSync(folder)
			} catch {
				/* A broken link: only its own path. */
			}
			const roots = [...new Set([pathKey(folder), pathKey(real)])]
			const entries = new Map<string, string>()
			try {
				const manifest = JSON.parse(readFileSync(join(folder, 'package.json'), 'utf8')) as { exports?: Record<string, unknown> }
				for (const [subpath, target] of Object.entries(manifest.exports ?? {})) {
					if (privateEntries.has(subpath)) continue
					const files = typeof target === 'string' ? [target] : target && typeof target === 'object' ? Object.values(target).filter((value): value is string => typeof value === 'string') : []
					const specifier = `@meekojs/meeko${subpath === '.' ? '' : subpath.slice(1)}`
					for (const file of files) for (const base of [folder, real]) if (!entries.has(pathKey(join(base, file)))) entries.set(pathKey(join(base, file)), specifier)
				}
			} catch {
				/* Without a readable manifest, no file of the package is an entry. */
			}
			return { roots, entries }
		}
		if (dirname(directory) === directory) return undefined
	}
}

/** The file that exports an auto-import entry, and its module specifier once TypeScript resolved it. */
function entryModule(entry: ts.CompletionEntry): { file?: string; specifier?: string } {
	const specifier = entry.data?.moduleSpecifier ?? (entry.source && !/^[a-zA-Z]:[\\/]|^\//.test(entry.source) ? entry.source : undefined)
	const file = entry.data?.fileName
	return { ...(file ? { file } : {}), ...(specifier ? { specifier } : {}) }
}

/**
 * How the completion offers an auto-import of `@meekojs/meeko`: `undefined` as TypeScript does (an
 * import from a public entry, or another module), `hidden` if no public entry exports it (a file of
 * its `dist/` or `src/`, its `internal` entry), or the public entry to import it from. A package
 * linked with `link:` resolves outside node_modules, so TypeScript may write a path into it
 * (`../../Clients/meeko/packages/meeko/dist/app/middleware/runtime.js`) even for a public export.
 * TypeScript names the module that declares the export (`dist/modules/define-meeko-module.d.ts`), also for
 * `MeekoModule` from `@meekojs/meeko/framework`: the module specifier and the public exports decide.
 */
export function meekoAutoImport(project: MeekoProject, entry: ts.CompletionEntry, publicExports: ReadonlyMap<string, string>): { readonly hidden: true } | { readonly specifier: string } | undefined {
	if (!entry.hasAction) return undefined
	const specifier = entry.data?.moduleSpecifier
	const name = entry.data?.exportName ?? entry.name
	if (specifier && /^@meekojs\/meeko(?:\/|$)/.test(specifier)) {
		const subpath = `.${specifier.slice('@meekojs/meeko'.length)}`
		if (!privateEntries.has(subpath) && !/^\.\/(?:dist|src)(?:\/|$)/.test(subpath)) return undefined
		const publicEntry = publicExports.get(name)
		return publicEntry ? { specifier: publicEntry } : { hidden: true }
	}
	const meeko = project.meekoPackage()
	const file = entry.data?.fileName
	if (!meeko || !file) return undefined
	const key = pathKey(file)
	if (!meeko.roots.some((root) => key.startsWith(`${root}/`))) return undefined
	const publicEntry = publicExports.get(name)
	return publicEntry ? { specifier: publicEntry } : { hidden: true }
}

/**
 * An auto-import from a package (`@meekojs/meeko/framework`, a dependency), which the completion
 * lists after the local names and the project's own auto-imports.
 */
export function packageCompletion(project: MeekoProject, entry: ts.CompletionEntry): boolean {
	if (!entry.hasAction) return false
	const { file, specifier } = entryModule(entry)
	if (file && /[\\/]node_modules[\\/]/.test(file)) return true
	const meeko = project.meekoPackage()
	if (file && meeko?.roots.some((root) => pathKey(file).startsWith(`${root}/`))) return true
	return specifier !== undefined && !/^[.#~]|^@\/|^[a-zA-Z]:[\\/]|^\//.test(specifier) && !project.isPathAlias(specifier)
}

/** Una carpeta sin los enlaces de su ruta; la misma si no existe. */
function realFolder(folder: string): string {
	try {
		return realpathSync(folder)
	} catch {
		return folder
	}
}

let lastVersion = 0
/**
 * Una versión que ningún otro texto tiene: los proyectos comparten los archivos analizados, y dos con
 * el mismo archivo le dan textos distintos si cambian sus autoimports o lo que no se ha guardado.
 */
const nextVersion = (): number => ++lastVersion

/** A path with forward slashes, lowercase where the file system ignores case. */
const comparablePath = (file: string): string => {
	const normalized = file.replaceAll('\\', '/')
	return ts.sys.useCaseSensitiveFileNames ? normalized : normalized.toLowerCase()
}

/** The folder of the libraries of the TypeScript the server runs. */
const typeScriptLibraries = `${comparablePath(dirname(ts.getDefaultLibFilePath({})))}/`

/**
 * A file that only an install changes: one under `node_modules` or a TypeScript library. A package
 * linked with `link:` resolves to its real folder, outside `node_modules`, and is still read each time.
 */
function installedFile(file: string): boolean {
	return /[\\/]node_modules[\\/]/.test(file) || comparablePath(file).startsWith(typeScriptLibraries)
}

/** Clave estable de una ruta, sin distinguir mayúsculas donde el sistema no lo hace. */
export function pathKey(path: string): string {
	return comparablePath(resolve(path))
}

/** The module specifier cache of tsserver; `ts.server.createModuleSpecifierCache` is internal. */
interface SpecifierCache {
	clear(): void
}

/**
 * tsserver's cache of auto-import paths, keyed by the importing file. It is internal to
 * TypeScript 6, so without it the completions still work, only slower.
 */
function createSpecifierCache(root: string): SpecifierCache | undefined {
	const internal = ts as unknown as {
		toPath?: (file: string, base: string, canonical: (file: string) => string) => string
		server?: { createModuleSpecifierCache?: (host: { toPath(file: string): string; watchNodeModulesForPackageJsonChanges(directory: string): { close(): void } }) => SpecifierCache }
	}
	const create = internal.server?.createModuleSpecifierCache
	const toPath = internal.toPath
	if (!create || !toPath) return undefined
	const canonical = (file: string): string => (ts.sys.useCaseSensitiveFileNames ? file : file.toLowerCase())
	// Changes inside node_modules are not watched; an install changes the project's package.json or
	// lockfile, and filesChanged clears the cache then.
	return create({ toPath: (file) => toPath(file, root, canonical), watchNodeModulesForPackageJsonChanges: () => ({ close() {} }) })
}

const moduleName = (name: string): boolean => /\.[cm]?[jt]sx?$/.test(name) && !/\.d\.(?:\w+\.)?[cm]?ts$/.test(name)

/** Si un archivo es un componente o un módulo, no una declaración ni una salida generada. */
export const isCodeFile = (name: string): boolean => name.endsWith('.meeko') || moduleName(name)

/** Los archivos de código de una carpeta, sin dependencias, salidas de build ni carpetas ocultas o que cumplan `skip`. */
export function codeFiles(folder: string, skip: (directory: string) => boolean, matches: (name: string) => boolean, limit: number = maximumModules): string[] {
	const found: string[] = []
	const visit = (directory: string): void => {
		if (skip(directory)) return
		let items
		try {
			items = readdirSync(directory, { withFileTypes: true })
		} catch {
			return
		}
		for (const item of items) {
			if (found.length >= limit) return
			const path = join(directory, item.name)
			if (item.isDirectory()) {
				if (!item.name.startsWith('.') && !ignoredDirectories.has(item.name)) visit(path)
			} else if (matches(item.name)) found.push(path)
		}
	}
	visit(folder)
	return found
}

/** Si una ruta está dentro de una carpeta, sin contar sus dependencias ni lo que genera Meeko en `.meeko/`. */
function codeInside(folder: string, file: string): boolean {
	const path = relative(folder, resolve(file))
	return path !== '' && !isAbsolute(path) && !path.split(/[\\/]/).some((part, index) => part === 'node_modules' || (index === 0 && (part === '.meeko' || part === '..')))
}

/**
 * Proyecto TypeScript compartido por los componentes de un paquete. Incluye los archivos del
 * tsconfig y todos los `.meeko` del proyecto para que referencias y renombrados crucen archivos.
 */
export class MeekoProject {
	readonly root: string
	readonly service: ts.LanguageService
	private compiler: ProjectCompilerOptions
	/**
	 * Module resolutions shared by every file of the program. Without it each import walks the
	 * `node_modules` folders again with `stat` and `realpath`: about 20 s on the first diagnostics.
	 */
	private moduleCache: ts.ModuleResolutionCache
	/** Import paths already computed for auto-import completions, as tsserver keeps them. */
	private specifierCache: SpecifierCache | undefined
	/** Files whose imports this host resolved, by TypeScript path. */
	private readonly resolvedFiles = new Set<string>()
	/**
	 * Disk versions of the installed files (`node_modules`, the TypeScript libraries), which change
	 * only with an install. TypeScript asks for the version of every file of the program on each
	 * request, and a `stat` of hundreds of them is slow on Windows or across WSL.
	 */
	private readonly installedVersions = new Map<string, string>()
	/**
	 * Files that must resolve their imports again: a created or removed file can change them, and
	 * the language service otherwise keeps the program while no script version changes.
	 */
	private invalidatedFiles = new Set<string>()
	private registry: readonly AutoImport[] = []
	private registryKey = ''
	private registryVersion = 0
	/** Where the autoimported types of a version of the registry are declared, until {@link filesChanged}. */
	private typeTargets: { readonly version: number; readonly targets: TypeTargets } | undefined
	/** The path aliases in the compiler options: read statically first, then as the configuration gives them. */
	private aliases: ProjectAliases
	private roots: readonly string[]
	private readonly entries = new Map<string, ComponentEntry>()
	/** Characters that the autoimports add before the text of each module, by {@link pathKey}. */
	private readonly autoImportOffsets = new Map<string, number>()
	/** The folders whose components are autoimported; {@link componentsAfter} names a moved file with them. */
	private componentDirectories: readonly ComponentDirectory[] = []
	/** The TypeScript and JavaScript files of the project, until {@link filesChanged}. */
	private modules: readonly string[] | undefined
	/** Modules that a request adds to the program until it ends; see {@link includeModules}. */
	private readonly extraModules = new Set<string>()
	/** Text of the modules open with unsaved changes, by {@link pathKey}, while {@link withUnsaved} runs. */
	private unsaved: ReadonlyMap<string, string> = new Map()
	private unsavedVersion = 0
	/** The real folders of {@link packages}, and the package that each link of the project leads to. */
	private readonly packageFolders: readonly { readonly root: string; readonly real: string }[]
	private readonly links = new Map<string, string>()
	private loading: Promise<void>
	private scanned = false
	private index: Promise<AppIndex> | undefined
	private packageFiles: PackageFiles | undefined | null = null
	private publicExports: { readonly program: ts.Program; readonly names: ReadonlyMap<string, string> } | undefined
	/** Error de la configuración dinámica, si se tuvo que recurrir a la lectura estática. */
	configError: string | undefined
	/** The themes of `meeko.config.*` that the program declares; see {@link editorThemeDeclaration}. */
	private theme: EditorTheme | undefined
	/** Class providers of the executed configuration and its modules; `undefined` until known or after a failure. */
	private liveClassProviders: readonly ResolvedClassProvider[] | undefined

	constructor(
		root: string,
		private readonly options: WorkspaceOptions,
		registry?: ts.DocumentRegistry,
		/**
		 * Paquetes del workspace que son parte de este proyecto, aunque los alcance por un enlace de
		 * `node_modules`: sus archivos cuentan por su ruta real y se pueden editar. Es para buscar y
		 * renombrar entre paquetes, así que el programa conserva los módulos que se le añaden.
		 */
		private readonly packages?: readonly string[],
	) {
		this.root = resolve(root)
		this.packageFolders = (packages ?? []).map((folder) => ({ root: folder, real: realFolder(folder) }))
		this.aliases = resolveProjectAliasesSync(this.root)
		this.compiler = resolveProjectCompilerOptions(this.root, this.aliases)
		this.theme = editorThemeDeclaration(this.root, this.compiler, undefined)
		this.moduleCache = this.createModuleCache()
		this.specifierCache = createSpecifierCache(this.root)
		this.roots = [this.root]
		// The language service passes getModuleResolutionCache on to the program, which shares its
		// package.json cache with auto-import completions; it is not in the public host type.
		const host: ts.LanguageServiceHost & {
			getModuleResolutionCache(): ts.ModuleResolutionCache
			getModuleSpecifierCache(): SpecifierCache | undefined
			hasInvalidatedResolutions(path: string): boolean
		} = {
			getCompilationSettings: () => this.compiler.options,
			hasInvalidatedResolutions: (path) => this.invalidatedFiles.has(path),
			getModuleResolutionCache: () => this.moduleCache,
			getModuleSpecifierCache: () => this.specifierCache,
			getScriptFileNames: () => [
				...this.compiler.fileNames,
				...this.extraModules,
				// Augmentations such as MeekoSession reach components only as program roots.
				...this.roots.flatMap((root) => projectDeclarationFiles(root)),
				// Project-specific names and module contracts, also when tsconfig.json excludes .meeko/.
				...(existsSync(join(this.root, '.meeko', 'types', 'components.d.ts')) ? [join(this.root, '.meeko', 'types', 'components.d.ts')] : []),
				// The type of RequestContext.services, from server/runtime.ts.
				...generatedServicesDeclaration(this.root),
				...(this.theme ? [this.theme.file] : []),
				...[...this.entries.values()].flatMap((entry) => (entry.component ? [entry.virtualFilename, ...(entry.component.server ? [entry.component.server.virtualFilename] : [])] : [])),
			],
			getScriptVersion: (file) => {
				const entry = this.virtualOwner(file)
				if (entry) return String(entry.version)
				if (this.theme && pathKey(file) === pathKey(this.theme.file)) return `theme:${this.theme.version}`
				const version = this.unsaved.has(pathKey(file)) ? `unsaved:${this.unsavedVersion}` : this.diskVersion(file)
				return typeScriptScope(this.root, file, this.roots) ? `${version}:autoimports:${this.registryVersion}` : version
			},
			getScriptSnapshot: (file) => {
				const content = this.readFile(file)
				return content === undefined ? undefined : ts.ScriptSnapshot.fromString(content)
			},
			getCurrentDirectory: () => this.root,
			getDefaultLibFileName: (settings) => ts.getDefaultLibFilePath(settings),
			fileExists: (file) => this.virtualEntry(file) !== undefined || this.themeText(file) !== undefined || ts.sys.fileExists(file),
			readFile: (file) => this.readFile(file),
			readDirectory: ts.sys.readDirectory,
			directoryExists: ts.sys.directoryExists,
			getDirectories: ts.sys.getDirectories,
			realpath: (file) => this.packageFile(ts.sys.realpath?.(file) ?? file),
			useCaseSensitiveFileNames: () => ts.sys.useCaseSensitiveFileNames,
			getNewLine: () => ts.sys.newLine,
			// With NodeNext or Bundler resolution TypeScript prefers the `X.d.meeko.ts` that `meeko dev` or
			// `meeko types` generate, which may be stale and lack what the editor models (the type
			// arguments of a generic tag, for example): a component of this project resolves to its
			// live virtual module instead.
			resolveModuleNameLiterals: (literals, containingFile, redirectedReference, options, containingSourceFile) => {
				// TypeScript paths are canonical: forward slashes, lowercase without case sensitivity.
				const path = ts.sys.useCaseSensitiveFileNames ? containingFile : containingFile.toLowerCase()
				this.resolvedFiles.add(path)
				this.invalidatedFiles.delete(path)
				return this.resolveLiterals(host, literals, containingFile, redirectedReference, options, containingSourceFile)
			},
		}
		this.service = ts.createLanguageService(host, registry ?? ts.createDocumentRegistry(ts.sys.useCaseSensitiveFileNames, this.root))
		this.loading = this.reloadRegistry()
	}

	private resolveLiterals(host: ts.ModuleResolutionHost, literals: readonly ts.StringLiteralLike[], containingFile: string, redirectedReference: ts.ResolvedProjectReference | undefined, options: ts.CompilerOptions, containingSourceFile: ts.SourceFile): ts.ResolvedModuleWithFailedLookupLocations[] {
		return literals.map((literal) => {
			const resolved = ts.resolveModuleName(literal.text, containingFile, options, host, this.moduleCache, redirectedReference, ts.getModeForUsageLocation(containingSourceFile, literal, options))
			const owner = resolved.resolvedModule && this.declarationOwner(resolved.resolvedModule.resolvedFileName)
			return owner ? { ...resolved, resolvedModule: { ...resolved.resolvedModule!, resolvedFileName: owner, extension: ts.Extension.Ts } } : resolved
		})
	}

	/** El archivo al que lleva un especificador escrito en otro; de un componente, su documento virtual. */
	resolveModule(specifier: string, importer: string): string | undefined {
		const host: ts.ModuleResolutionHost = { ...ts.sys, fileExists: (file) => this.virtualEntry(file) !== undefined || ts.sys.fileExists(file), realpath: (file) => this.packageFile(ts.sys.realpath?.(file) ?? file) }
		const found = ts.resolveModuleName(specifier, importer, this.compiler.options, host).resolvedModule?.resolvedFileName
		return found === undefined ? undefined : (this.declarationOwner(found) ?? found)
	}

	/** Espera la configuración y el registro de autoimports vigentes. */
	async ready(): Promise<void> {
		for (;;) {
			const current = this.loading
			await current
			if (current === this.loading) return
		}
	}

	/**
	 * Carga la configuración y crea el programa TypeScript y su checker antes de que se abra un
	 * componente: la primera petición (tokens semánticos, hover) no paga ese coste.
	 */
	async warm(): Promise<void> {
		await this.ready()
		// Cede el turno: una petición que llegue mientras tanto se atiende antes del trabajo síncrono.
		await new Promise((resolve) => setImmediate(resolve))
		this.scan()
		this.service.getProgram()?.getTypeChecker()
	}

	/** Registro de autoimports vigente, dinámico o estático según la confianza. */
	autoImports(): readonly AutoImport[] {
		return this.registry
	}

	/**
	 * The files of `.meeko` with the autoimports, by their path, for the check of a component where the
	 * server does not write them: an untrusted workspace or one without the project check. They take the
	 * place of those that an earlier `meeko dev` left. `undefined` if the project check writes them;
	 * empty if there is nothing better than what is on disk.
	 */
	memoryDeclarations(): ReadonlyMap<string, string> | undefined {
		if (this.options.trusted && this.options.projectContracts !== false) return undefined
		if (this.configError !== undefined || !existsSync(join(this.root, 'app'))) return new Map()
		let config: MeekoConfig = {}
		try {
			config = readMeekoConfigSync(this.root)
		} catch {
			/* Only running this configuration tells its options. */
		}
		const registry = this.options.trusted ? this.registry : [...this.registry, ...moduleAutoImports(this.root, this.autoImportFolders(config))]
		const files = autoImportDeclarations(this.root, registry, this.autoImportTargets())
		const generated = (name: string): string => join(this.root, '.meeko', name)
		// Its types never change, but it imports every component there was when it was written.
		const loader = ts.sys.readFile(generated('generated/components.ts'))
		if (loader !== undefined) files.set(generated('generated/components.ts'), `// @ts-nocheck\n${loader}`)
		// Before the first generation: the options of the project, and its components without types.
		const compilerOptions = frameworkCompilerOptions(config)
		for (const name of ['tsconfig.app.json', 'tsconfig.server.json']) if (!existsSync(generated(name))) files.set(generated(name), JSON.stringify({ compilerOptions }))
		if (!existsSync(generated(moduleTypes)) && !existsSync(generated('manifests/component-types.json'))) files.set(generated(moduleTypes), untypedComponentDeclaration)
		return files
	}

	/** The folders whose files the registry already knows. */
	private autoImportFolders(config: MeekoConfig): readonly string[] {
		const directories = autoImportDirectories(config.imports)
		return [join(this.root, '.meeko'), ...this.componentDirectories.map(({ dir }) => dir), ...this.roots.flatMap((root) => directories.map((directory) => join(root, directory)))]
	}

	private autoImportTargets(): TypeTargets {
		if (this.typeTargets?.version !== this.registryVersion) this.typeTargets = { version: this.registryVersion, targets: exportedAgainTargets(this.root, this.registry) }
		return this.typeTargets.targets
	}

	get trusted(): boolean {
		return this.options.trusted
	}

	/**
	 * Proveedores externos de clases que declara el proyecto (`addClassProvider` de sus módulos y
	 * `css.classProviders`). En un workspace de confianza, los de la configuración ejecutada; si no,
	 * o mientras no se conocen, los que se leen sin ejecutar nada: `css.classProviders` literal y el
	 * manifiesto que escriben `meeko dev` y `meeko check`.
	 */
	classProviders(): readonly ResolvedClassProvider[] {
		return this.liveClassProviders ?? staticClassProviders(this.root)
	}

	get compilerOptions(): ts.CompilerOptions {
		return this.compiler.options
	}

	/** Sincroniza el texto de un documento abierto en el editor. */
	setDocument(filename: string, source: string): VirtualComponent | undefined {
		this.scan()
		const entry = this.entry(filename)
		entry.open = true
		if (entry.source !== source || (!entry.component && entry.error === undefined)) {
			entry.source = source
			this.rebuild(entry)
		}
		return entry.component
	}

	/** Al cerrar un documento se vuelve a usar su contenido guardado. */
	closeDocument(filename: string): void {
		const entry = this.entries.get(pathKey(filename))
		if (!entry) return
		entry.open = false
		this.reloadFromDisk(entry)
	}

	/** Componente analizado de un archivo `.meeko`, abierto o del disco. */
	component(filename: string): VirtualComponent | undefined {
		this.scan()
		return this.entries.get(pathKey(filename))?.component
	}

	/**
	 * Los `.meeko` del proyecto con su texto: el del editor si están abiertos, si no el guardado.
	 * Lo leen los índices que no necesitan el modelo, como el de clases CSS.
	 */
	componentSources(): readonly { readonly filename: string; readonly source: string }[] {
		this.scan()
		return [...this.entries.values()]
	}

	/** Error que impidió modelar un componente, por ejemplo HTML inválido. */
	componentError(filename: string): unknown {
		return this.entries.get(pathKey(filename))?.error
	}

	/**
	 * Documento virtual con este nombre en los resultados de TypeScript: el de un componente
	 * (`x.meeko.ts`) o el de su bloque `<script server>` (`x.meeko.server.ts`).
	 */
	virtualEntry(fileName: string): VirtualComponent | undefined {
		const entry = this.virtualOwner(fileName)
		if (!entry?.component) return undefined
		return fileName.endsWith(`.meeko${serverVirtualSuffix}`) ? entry.component.server : entry.component
	}

	/**
	 * Páginas, endpoints API y procedimientos RPC del proyecto, descubiertos como los manifiestos de
	 * `.meeko/manifests`. Se calcula al primer uso y se invalida con cualquier cambio en disco.
	 */
	appIndex(): Promise<AppIndex> {
		this.index ??= loadAppIndex(this.root, this.options.trusted).catch(() => emptyAppIndex)
		return this.index
	}

	/** El `@meekojs/meeko` que resuelve el proyecto, enlazado o instalado; se calcula al primer uso. */
	meekoPackage(): PackageFiles | undefined {
		if (this.packageFiles === null) this.packageFiles = meekoPackage(this.root)
		return this.packageFiles
	}

	/**
	 * Nombres que exportan las entradas públicas de `@meekojs/meeko` presentes en el programa actual,
	 * con el especificador de la entrada (`@meekojs/meeko/framework`); gana la primera de `exports`.
	 */
	publicMeekoExports(program: ts.Program | undefined): ReadonlyMap<string, string> {
		const meeko = this.meekoPackage()
		if (!program || !meeko) return new Map()
		if (this.publicExports?.program === program) return this.publicExports.names
		const checker = program.getTypeChecker()
		const found = new Map<string, Map<string, string>>()
		for (const source of program.getSourceFiles()) {
			const specifier = meeko.entries.get(pathKey(source.fileName))
			const symbol = specifier === undefined ? undefined : checker.getSymbolAtLocation(source)
			if (!symbol) continue
			const names = new Map<string, string>()
			for (const exported of checker.getExportsOfModule(symbol)) names.set(exported.name, specifier!)
			found.set(specifier!, names)
		}
		// In the order of `exports`: `@meekojs/meeko` before `@meekojs/meeko/framework`.
		const names = new Map<string, string>()
		for (const specifier of new Set(meeko.entries.values())) {
			for (const [name, entry] of found.get(specifier) ?? []) if (!names.has(name)) names.set(name, entry)
		}
		this.publicExports = { program, names }
		return names
	}

	/** Si un especificador empieza por un alias de `paths` del tsconfig, como `@lib/greet.js`. */
	isPathAlias(specifier: string): boolean {
		return Object.keys(this.compiler.options.paths ?? {}).some((pattern) => {
			const star = pattern.indexOf('*')
			return star < 0 ? specifier === pattern : specifier.startsWith(pattern.slice(0, star))
		})
	}

	/** Raíces de código del proyecto (app, capas y módulos) según su configuración. */
	sourceRoots(): readonly string[] {
		return this.roots
	}

	/** Texto de un archivo del programa, virtual o real. */
	readFile(file: string): string | undefined {
		const generated = this.virtualEntry(file)?.code ?? this.themeText(file)
		if (generated !== undefined) return generated
		const source = this.sourceText(file)
		if (source === undefined || /[\\/]node_modules[\\/]/.test(file)) return source
		const key = pathKey(file)
		this.autoImportOffsets.delete(key)
		try {
			const transformed = transformTypeScriptAutoImports(source, file, this.root, this.registry, this.roots) ?? source
			// The transform only writes imports before the text.
			if (transformed !== source) this.autoImportOffsets.set(key, transformed.length - source.length)
			return transformed
		} catch {
			// El diagnóstico del autoimport se presenta desde el componente que consume el módulo.
			return source
		}
	}

	/** Texto de un módulo tal como lo ve el usuario: el que tiene sin guardar o el del disco. */
	sourceText(file: string): string | undefined {
		return this.unsaved.get(pathKey(file)) ?? ts.sys.readFile(file)
	}

	/**
	 * Caracteres que los autoimports añaden delante de un módulo en el programa: una posición de
	 * TypeScript menos este valor es la del archivo, y una negativa cae en un import generado.
	 */
	autoImportOffset(file: string): number {
		return this.autoImportOffsets.get(pathKey(file)) ?? 0
	}

	/**
	 * Si un archivo es código que este proyecto puede editar: está en su carpeta y no es de una
	 * dependencia (también una capa instalada) ni lo genera Meeko en `.meeko/`.
	 */
	owns(file: string): boolean {
		return this.ownerRoot(file) !== undefined
	}

	/** The folder of this project, or of one of its packages, that a file belongs to. */
	private ownerRoot(file: string): string | undefined {
		return this.codeRoots.find((root) => codeInside(root, file))
	}

	/** La carpeta desde la que se dan las rutas en los mensajes: la suya o, si tiene otros paquetes, la que los contiene a todos. */
	get displayRoot(): string {
		let folder = this.root
		while (!this.codeRoots.every((root) => `${pathKey(root)}/`.startsWith(`${pathKey(folder)}/`)) && folder !== dirname(folder)) folder = dirname(folder)
		return folder
	}

	private get codeRoots(): readonly string[] {
		return [...(this.packages ?? []), this.root]
	}

	/** The path of a file inside its package, when the project reaches it through a link of `node_modules`. */
	private packageFile(file: string): string {
		if (!this.packageFolders.length) return file
		const path = resolve(file)
		const link = /^.*[\\/]node_modules[\\/](?:@[^\\/]+[\\/])?[^\\/]+/.exec(path)?.[0]
		if (link !== undefined && !this.links.has(link)) this.links.set(link, realFolder(link))
		const real = link === undefined ? path : `${this.links.get(link)}${path.slice(link.length)}`
		const owner = this.packageFolders.find((folder) => `${pathKey(real)}/`.startsWith(`${pathKey(folder.real)}/`))
		return owner ? join(owner.root, relative(owner.real, real)) : file
	}

	/**
	 * If a folder is another project: it has a `package.json`, as for `projectRoot`, and this one does
	 * not take sources from it. The names of an application in `examples/demo` are its own; a layer or
	 * a folder of components with a `package.json` belongs to the application that configures it.
	 */
	private foreign(folder: string): boolean {
		const key = pathKey(folder)
		if (this.codeRoots.some((root) => key === pathKey(root)) || !existsSync(join(folder, 'package.json'))) return false
		return ![...this.roots, ...this.componentDirectories.map(({ dir }) => dir)].some((source) => pathKey(source) === key || pathKey(source).startsWith(`${key}/`))
	}

	/** Si un archivo es código de este proyecto y no de otro que esté en una de sus carpetas. */
	includes(file: string): boolean {
		const root = this.ownerRoot(file)
		if (root === undefined) return false
		for (let folder = resolve(file); pathKey(folder) !== pathKey(root); folder = dirname(folder)) if (this.foreign(folder)) return false
		return true
	}

	/** The saved `.meeko` files of this project under a folder. */
	private meekoFiles(folder: string): string[] {
		return codeFiles(
			folder,
			(directory) => this.foreign(directory),
			(name) => name.endsWith('.meeko'),
			maximumComponents,
		)
	}

	/** Archivos `.ts` y `.js` del proyecto, sin declaraciones, dependencias ni salidas generadas. */
	moduleFiles(): readonly string[] {
		this.modules ??= [...new Set(this.codeRoots.flatMap((root) => codeFiles(root, (folder) => this.foreign(folder), moduleName)))]
		return this.modules
	}

	/** Si se leyeron todos los archivos: uno demasiado grande no admite un cambio completo. */
	complete(): boolean {
		return this.componentSources().length < maximumComponents && this.moduleFiles().length < maximumModules
	}

	/**
	 * Añade al programa los módulos TypeScript cuyo texto cumple `matches`. Un tsconfig con sólo
	 * `references` no lista archivos, así que sin esto el editor sólo conoce los módulos que alcanza
	 * algún componente. Salen al terminar {@link withUnsaved}: un script global o una declaración
	 * que nadie importa cambiarían los diagnósticos.
	 */
	includeModules(matches: (text: string, file: string) => boolean): void {
		// The components are roots of the program too, once they are read.
		this.scan()
		for (const file of this.moduleFiles()) {
			if (!/\.[cm]?tsx?$/.test(file) || this.extraModules.has(file)) continue
			const text = this.sourceText(file)
			if (text !== undefined && matches(text, file)) this.extraModules.add(file)
		}
	}

	/**
	 * Los componentes autoimportados que tendría el proyecto después de mover unos archivos (ruta
	 * actual → ruta nueva). Lanza un error si dos quedarían con el mismo nombre o uno no es válido.
	 */
	componentsAfter(moved: ReadonlyMap<string, string>): readonly DiscoveredComponent[] {
		return collectComponentsSync(this.componentDirectories, moved)
	}

	/**
	 * Ejecuta `run` con el texto sin guardar de los módulos que el servidor no tiene abiertos, también
	 * en los autoimports que declaran. `run` es síncrono: ninguna otra petición ve ese estado, ni los
	 * módulos que añade con {@link includeModules}.
	 */
	async withUnsaved<T>(documents: readonly { readonly filename: string; readonly text: string }[], run: () => T): Promise<T> {
		await this.ready()
		const texts = new Map(documents.filter(({ filename, text }) => this.ownerRoot(filename) !== undefined && !filename.endsWith('.meeko') && ts.sys.readFile(filename) !== text).map(({ filename, text }) => [pathKey(filename), text]))
		if (!texts.size) return this.withoutExtraModules(run)
		const read = (file: string): string | undefined => texts.get(pathKey(this.packageFile(file)))
		const registry = await (this.options.trusted && this.configError === undefined ? discoverAutoImports(this.root, read) : Promise.resolve().then(() => discoverAutoImportsSync(this.root, read))).catch(() => undefined)
		await this.ready()
		const saved = { registry: this.registry, key: this.registryKey }
		this.unsaved = texts
		this.unsavedVersion = nextVersion()
		this.applyRegistry(registry ? this.packageRegistry(registry) : saved.registry)
		try {
			return this.withoutExtraModules(run)
		} finally {
			this.unsaved = new Map()
			this.applyRegistry(saved.registry, saved.key)
		}
	}

	private withoutExtraModules<T>(run: () => T): T {
		try {
			return run()
		} finally {
			// The program of a project with packages only answers requests like this one, which add them again.
			if (!this.packages) this.extraModules.clear()
		}
	}

	/** The autoimports with the files of the packages at their own path. */
	private packageRegistry(registry: readonly AutoImport[]): readonly AutoImport[] {
		return this.packageFolders.length ? registry.map((entry) => ({ ...entry, file: this.packageFile(entry.file) })) : registry
	}

	/** Text of the declaration of the themes, when `file` is it. */
	private themeText(file: string): string | undefined {
		return this.theme && pathKey(file) === pathKey(this.theme.file) ? this.theme.text : undefined
	}

	/** Atiende cambios del sistema de archivos y devuelve si afectan a este proyecto. */
	filesChanged(paths: readonly string[], worktreeOf: WorktreeLookup = worktreeLookup()): boolean {
		let affected = false
		let configuration = false
		let sources = false
		for (const path of paths) {
			// A git worktree inside the project (`.claude/worktrees/*`) is another copy, not its code.
			if (!this.codeRoots.some((root) => pathKey(path).startsWith(`${pathKey(root)}/`) && worktreeOf(path, root) === undefined)) continue
			affected = true
			const name = basename(path)
			if (!name.endsWith('.meeko')) this.typeTargets = undefined
			if (/^tsconfig.*\.json$/.test(name) || /^meeko\.config\.[cm]?[jt]s$/.test(name)) configuration = true
			// Not the generated files of a `.meeko/` inside the project; the folders above it do not count.
			if (/\.(?:meeko|[cm]?ts)$/.test(name) && !relative(this.root, path).split(/[\\/]/).slice(0, -1).includes('.meeko')) sources = true
			if (name.endsWith('.meeko')) {
				const entry = this.entries.get(pathKey(path))
				if (entry && !entry.open) this.reloadFromDisk(entry)
				else if (!entry && this.scanned && this.includes(path)) this.reloadFromDisk(this.entry(path))
			} else if (this.directoryChanged(path)) sources = true
		}
		if (affected) {
			this.index = undefined
			// An install or a `link:` may change which @meekojs/meeko the project resolves.
			this.packageFiles = null
			this.modules = undefined
		}
		if (configuration) {
			this.aliases = resolveProjectAliasesSync(this.root)
			this.compiler = resolveProjectCompilerOptions(this.root, this.aliases)
			this.theme = editorThemeDeclaration(this.root, this.compiler, this.theme)
		}
		// A file created, removed or renamed can change where an import resolves.
		if (configuration) this.moduleCache = this.createModuleCache()
		else if (affected) this.moduleCache.clear()
		if (affected) {
			this.specifierCache?.clear()
			this.installedVersions.clear()
			this.invalidatedFiles = new Set(this.resolvedFiles)
			this.links.clear()
		}
		if (configuration || sources) this.loading = this.loading.then(() => this.reloadRegistry())
		return affected
	}

	dispose(): void {
		this.service.dispose()
	}

	/**
	 * A folder created, removed or renamed (`app/components/Layout`): the editor's watcher may report
	 * only the folder, not each file inside. Returns whether it changed the components or the autoimports.
	 */
	private directoryChanged(path: string): boolean {
		let directory = false
		try {
			directory = statSync(path).isDirectory()
		} catch {
			/* Removed. */
		}
		if (directory) {
			if (!this.includes(path)) return false
			if (!this.scanned) return true
			let changed =
				codeFiles(
					path,
					(directory) => this.foreign(directory),
					(name) => /\.[cm]?ts$/.test(name),
					1,
				).length > 0
			for (const file of this.meekoFiles(path)) {
				const entry = this.entries.get(pathKey(file))
				if (entry?.open) continue
				this.reloadFromDisk(entry ?? this.entry(file))
				changed = true
			}
			return changed
		}
		const prefix = `${pathKey(path)}/`
		let removed = this.registry.some((entry) => entry.specifier === undefined && pathKey(entry.file).startsWith(prefix))
		for (const [key, entry] of this.entries) {
			if (!key.startsWith(prefix) || entry.open) continue
			this.entries.delete(key)
			removed = true
		}
		return removed
	}

	/** The disk version of a file; that of an installed one is kept until {@link filesChanged}. */
	private diskVersion(file: string): string {
		if (!installedFile(file)) return diskVersion(file)
		let version = this.installedVersions.get(file)
		if (version === undefined) {
			version = diskVersion(file)
			this.installedVersions.set(file, version)
		}
		return version
	}

	private createModuleCache(): ts.ModuleResolutionCache {
		const canonical = (file: string): string => (ts.sys.useCaseSensitiveFileNames ? file : file.toLowerCase())
		return ts.createModuleResolutionCache(this.root, canonical, this.compiler.options)
	}

	/**
	 * Módulo virtual del componente de este proyecto cuya declaración generada `X.d.meeko.ts`
	 * (junto a `X.meeko` o bajo `.meeko/types`) resolvió TypeScript, si existe.
	 */
	private declarationOwner(fileName: string): string | undefined {
		if (!fileName.endsWith('.d.meeko.ts')) return undefined
		const sibling = `${fileName.slice(0, -'.d.meeko.ts'.length)}.meeko`
		const types = join(this.root, '.meeko', 'types')
		const generated = pathKey(sibling).startsWith(`${pathKey(types)}/`)
		const virtual = virtualFilenameOf(generated ? join(this.root, relative(types, sibling)) : sibling)
		return this.virtualEntry(virtual) ? virtual : undefined
	}

	/** Entrada del componente al que pertenece un archivo virtual, si existe. */
	private virtualOwner(name: string): ComponentEntry | undefined {
		const fileName = this.packageFile(name)
		const server = fileName.endsWith(`.meeko${serverVirtualSuffix}`)
		if (!server && !fileName.endsWith('.meeko.ts')) return undefined
		const entry = this.entries.get(pathKey(fileName.slice(0, -(server ? serverVirtualSuffix : '.ts').length)))
		const virtual = server ? entry?.component?.server : entry?.component
		return virtual && pathKey(virtual.virtualFilename) === pathKey(fileName) ? entry : undefined
	}

	private entry(filename: string): ComponentEntry {
		const key = pathKey(filename)
		let entry = this.entries.get(key)
		if (!entry) {
			entry = { filename: resolve(filename), virtualFilename: virtualFilenameOf(filename), source: '', version: 0, open: false }
			this.entries.set(key, entry)
		}
		return entry
	}

	private rebuild(entry: ComponentEntry): void {
		entry.version = nextVersion()
		try {
			entry.component = createVirtualComponent(entry.source, entry.filename, { registry: this.registry, tolerant: true })
			entry.error = undefined
		} catch (error) {
			entry.error = error
			entry.component = this.unfinishedComponent(entry)
		}
	}

	/**
	 * While a tag or an element is being typed the template does not parse: the component of its
	 * text completed before `</template>` still answers completion and hover up to there. Its text is
	 * not the document's, so the diagnostics keep reporting the parse error.
	 */
	private unfinishedComponent(entry: ComponentEntry): VirtualComponent | undefined {
		const completed = completeUnfinishedTemplate(entry.source)
		if (completed === undefined) return undefined
		try {
			return createVirtualComponent(completed, entry.filename, { registry: this.registry, tolerant: true })
		} catch {
			return undefined
		}
	}

	private reloadFromDisk(entry: ComponentEntry): void {
		// Without the byte order mark, which does not count in the positions of the editor either.
		const source = ts.sys.readFile(entry.filename)
		if (source === undefined) {
			this.entries.delete(pathKey(entry.filename))
			return
		}
		if (source !== entry.source || !entry.component) {
			entry.source = source
			this.rebuild(entry)
		}
	}

	/** Incorpora los componentes guardados del proyecto la primera vez que se necesitan. */
	private scan(): void {
		if (this.scanned) return
		this.scanned = true
		for (const path of this.codeRoots.flatMap((root) => this.meekoFiles(root))) {
			const entry = this.entry(path)
			if (!entry.open && !entry.component) this.reloadFromDisk(entry)
		}
	}

	/** Prepara el proyecto como la primera petición que lo necesita, pero cediendo el turno mientras lee los componentes. */
	async load(turn: Turn): Promise<void> {
		await this.ready()
		if (this.scanned) return
		for (const path of this.codeRoots.flatMap((root) => this.meekoFiles(root))) {
			if (!this.entries.has(pathKey(path))) this.reloadFromDisk(this.entry(path))
			await turn()
		}
		await this.ready()
		// What changed meanwhile.
		this.scan()
		await turn()
		// Creating the program and checking it are the two longest steps.
		this.service.getProgram()
		await turn()
	}

	private async reloadRegistry(): Promise<void> {
		let registry: readonly AutoImport[]
		this.configError = undefined
		if (this.options.trusted) this.writeConfigTypes()
		if (this.options.trusted) {
			try {
				registry = await discoverAutoImports(this.root)
			} catch (error) {
				this.configError = error instanceof Error ? error.message : String(error)
				this.options.log?.(t('{0}: Meeko dynamic configuration failed; using the static reader: {1}', this.root, this.configError))
				registry = this.staticRegistry()
			}
		} else registry = this.staticRegistry()
		// The modules already ran for the registry: their resolution is cached by configuration.
		this.liveClassProviders = this.options.trusted && this.configError === undefined ? await configuredClassProviders(this.root).catch(() => undefined) : undefined
		this.componentDirectories = (await this.resolveComponentDirectories()).map((directory) => ({ ...directory, dir: this.packageFile(directory.dir), ...(directory.sourceRoot === undefined ? {} : { sourceRoot: this.packageFile(directory.sourceRoot) }) }))
		const { roots } = this
		this.roots = (await this.resolveSourceRoots()).map((root) => this.packageFile(root))
		// The files of a layer with its own `package.json` count from now on.
		if (roots.join('\n') !== this.roots.join('\n')) {
			this.modules = undefined
			this.scanned = false
		}
		await this.reloadAliases()
		this.applyRegistry(this.packageRegistry(registry))
	}

	private applyRegistry(registry: readonly AutoImport[], key = JSON.stringify(registry)): void {
		if (key === this.registryKey) return
		this.registry = registry
		this.registryKey = key
		this.registryVersion = nextVersion()
		for (const entry of this.entries.values()) this.rebuild(entry)
	}

	/**
	 * The path aliases as `meeko check` reads them in a trusted workspace (a computed `alias`, the
	 * layers of the modules); the compiler options change only when they differ from the static ones.
	 */
	private async reloadAliases(): Promise<void> {
		if (!this.options.trusted) return
		const aliases = await resolveProjectAliases(this.root, undefined, { warn: false }).catch(() => this.aliases)
		if (JSON.stringify(aliases) === JSON.stringify(this.aliases)) return
		this.aliases = aliases
		this.compiler = resolveProjectCompilerOptions(this.root, aliases)
		this.theme = editorThemeDeclaration(this.root, this.compiler, this.theme)
		this.moduleCache = this.createModuleCache()
		this.specifierCache?.clear()
		this.invalidatedFiles = new Set(this.resolvedFiles)
	}

	/**
	 * `.meeko/types/config.d.ts` and `.meeko/tsconfig.config.json` from the strings of `modules`,
	 * read without running anything: TypeScript types the keys of the modules in `meeko.config.ts`
	 * also before the first `meeko dev` or `meeko check`. Only in a trusted workspace, the one
	 * whose modules already write under `.meeko/`.
	 */
	private writeConfigTypes(): void {
		try {
			writeConfigTypesSync(this.root, readMeekoConfigSync(this.root))
		} catch (error) {
			this.options.log?.(t('{0}: could not write the meeko.config types: {1}', this.root, error instanceof Error ? error.message : String(error)))
		}
	}

	/** Como `meeko check`: la configuración se ejecuta sólo en un workspace de confianza. */
	private async resolveSourceRoots(): Promise<readonly string[]> {
		if (this.options.trusted) {
			try {
				return (await resolveConfigSources(this.root)).map((source) => source.root)
			} catch {
				/* The static reader below reports the same configuration problem. */
			}
		}
		try {
			return (await resolveConfigSources(this.root, readMeekoConfigSync(this.root))).map((source) => source.root)
		} catch {
			return [this.root]
		}
	}

	private async resolveComponentDirectories(): Promise<readonly ComponentDirectory[]> {
		try {
			return this.options.trusted && this.configError === undefined ? await discoverComponentDirectories(this.root) : discoverComponentDirectoriesSync(this.root)
		} catch {
			/* The registry reports the same configuration problem. */
			return []
		}
	}

	private staticRegistry(): readonly AutoImport[] {
		try {
			return discoverAutoImportsSync(this.root)
		} catch (error) {
			const message = error instanceof Error ? error.message : String(error)
			this.configError ??= message
			this.options.log?.(t('{0}: Meeko static configuration failed: {1}', this.root, message))
			return []
		}
	}
}

/** Static class providers by project root, with the `mtimeMs:size` stamps of the files they come from. */
const staticProviders = new Map<string, { readonly stamp: string; readonly providers: readonly ResolvedClassProvider[] }>()

function fileStamp(file: string): string {
	try {
		const stat = statSync(file, { throwIfNoEntry: false })
		return stat?.isFile() ? `${stat.mtimeMs}:${stat.size}` : '-'
	} catch {
		return '-'
	}
}

/**
 * The class providers of a project read without running anything: `css.classProviders` when it is
 * a literal, joined with the manifest of the modules. Completion and hover ask on every request:
 * the files are only read again when their stamps change.
 */
export function staticClassProviders(root: string): readonly ResolvedClassProvider[] {
	const configs = ['meeko.config.ts', 'meeko.config.mts', 'meeko.config.js', 'meeko.config.mjs'].map((name) => join(root, name))
	const stamp = [...configs, join(root, classProvidersManifestFile)].map(fileStamp).join('|')
	const key = pathKey(root)
	const cached = staticProviders.get(key)
	if (cached?.stamp === stamp) return cached.providers
	let fromConfig: readonly ResolvedClassProvider[] = []
	try {
		fromConfig = readClassProvidersSync(root)
	} catch {
		/* A configuration that does not parse declares nothing until it changes. */
	}
	const providers = mergeClassProviders(readClassProvidersManifestSync(root), fromConfig)
	staticProviders.set(key, { stamp, providers })
	return providers
}

/**
 * A registry of parsed files that several projects share. That of TypeScript keeps the files of each
 * `pathsBasePath` apart, the folder of the `tsconfig.json` that has `paths`, so no two projects would
 * share any. It only counts to resolve imports, which each program does on its own.
 */
function createSharedRegistry(): ts.DocumentRegistry {
	const registry = ts.createDocumentRegistry(ts.sys.useCaseSensitiveFileNames)
	return { ...registry, getKeyForCompilationSettings: (settings) => registry.getKeyForCompilationSettings({ ...settings, pathsBasePath: undefined }) }
}

/** Conjunto de proyectos, uno por raíz de paquete. */
export class MeekoWorkspace {
	private readonly projects = new Map<string, MeekoProject>()
	private readonly linked = new Map<string, MeekoProject>()
	/** Compartido entre proyectos: las bibliotecas de TypeScript y las dependencias se analizan una vez. */
	private readonly registry = createSharedRegistry()

	constructor(readonly options: WorkspaceOptions) {}

	/** Proyecto que contiene un archivo; se crea al primer uso. */
	projectFor(filename: string): MeekoProject {
		const root = projectRoot(filename)
		const key = pathKey(root)
		let project = this.projects.get(key)
		if (!project) {
			project = new MeekoProject(root, this.options, this.registry)
			this.projects.set(key, project)
		}
		return project
	}

	/** Un proyecto con otros paquetes del workspace como parte de él; sin `application`, el de uno que no es de Meeko. */
	linkedProject(root: string, packages: readonly string[], application: boolean): MeekoProject {
		const key = [root, ...packages].map(pathKey).join('\n')
		const project = this.linked.get(key) ?? new MeekoProject(root, application ? this.options : { trusted: false }, this.registry, packages)
		// The last one used goes last.
		this.linked.delete(key)
		this.linked.set(key, project)
		return project
	}

	/** Cierra los de {@link linkedProject}, salvo los `keep` últimos que se usaron: cada uno tiene su programa de TypeScript. */
	releaseLinked(keep: number): void {
		for (const [key, project] of [...this.linked].slice(0, Math.max(0, this.linked.size - keep))) {
			project.dispose()
			this.linked.delete(key)
		}
	}

	/**
	 * Si un cambio está en un worktree de git dentro de una de las carpetas y ninguno de sus archivos
	 * se abrió: nadie pidió comprobar esa copia.
	 */
	inUnusedWorktree(path: string, folders: readonly string[], worktreeOf: WorktreeLookup = worktreeLookup()): boolean {
		return folders.some((folder) => {
			const worktree = pathKey(path).startsWith(`${pathKey(folder)}/`) ? worktreeOf(path, folder) : undefined
			return worktree !== undefined && !this.all().some((project) => `${pathKey(project.root)}/`.startsWith(`${pathKey(worktree)}/`))
		})
	}

	/** Proyectos afectados por cambios en disco. */
	filesChanged(paths: readonly string[], worktreeOf: WorktreeLookup = worktreeLookup()): MeekoProject[] {
		for (const project of this.linked.values()) project.filesChanged(paths, worktreeOf)
		return [...this.projects.values()].filter((project) => project.filesChanged(paths, worktreeOf))
	}

	all(): readonly MeekoProject[] {
		return [...this.projects.values()]
	}

	dispose(): void {
		for (const project of this.projects.values()) project.dispose()
		this.projects.clear()
		this.releaseLinked(0)
	}
}

/** Versions of the declarations of the themes: a new text is never an older version. */
let editorThemeVersion = 0

/** The declaration of the themes that the editor adds to a project's program. */
interface EditorTheme {
	readonly file: string
	readonly text: string
	readonly version: number
}

/**
 * `GeneratedTheme` from `theme` of `meeko.config.*`, read without running it, as
 * `.meeko/types/routes.d.ts` declares it for `meeko check`: the editor types `useTheme()`, the
 * props and the snippets of `<UIThemeToggle>` with the application's themes, also before the
 * first `meeko check` or `meeko dev`. None when the tsconfig already includes that file, without
 * `theme` or when only running the configuration tells (`ThemeChoice` stays `string`). The file
 * is virtual: the editor never writes it.
 */
function editorThemeDeclaration(root: string, compiler: ProjectCompilerOptions, previous: EditorTheme | undefined): EditorTheme | undefined {
	const generated = pathKey(join(root, '.meeko', 'types', 'routes.d.ts'))
	if (compiler.fileNames.some((file) => pathKey(file) === generated)) return undefined
	let theme
	// An invalid theme is an error of `meeko check` and of the server; the editor then leaves it out.
	try {
		theme = resolveThemeConfig(readThemeOptionSync(root))
	} catch {
		theme = undefined
	}
	if (!theme) return undefined
	const text = [
		'// The themes of meeko.config.* for the editor; meeko check declares them in .meeko/types/routes.d.ts.',
		'import "@meekojs/meeko/framework";',
		'declare module "@meekojs/meeko/framework" {',
		...generatedThemeLines(theme),
		'}',
		'export {};',
		'',
	].join('\n')
	if (previous?.text === text) return previous
	return { file: join(root, '.meeko', 'types', 'theme.editor.d.ts'), text, version: ++editorThemeVersion }
}
