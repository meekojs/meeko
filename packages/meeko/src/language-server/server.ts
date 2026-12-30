import type { Connection, Diagnostic, DocumentFormattingParams, InitializeResult, Position, Range, SemanticTokens, TextDocumentIdentifier, TextEdit } from 'vscode-languageserver/node'

import ts from '@typescript/typescript6'
import { createHash } from 'node:crypto'
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, dirname, isAbsolute, join, relative, sep } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { TextDocument } from 'vscode-languageserver-textdocument'
import { CodeActionKind, CodeLensRefreshRequest, CompletionRequest, createConnection, DefinitionRequest, DiagnosticSeverity, DidChangeConfigurationNotification, DidChangeTextDocumentNotification, DidChangeWatchedFilesNotification, DidCloseTextDocumentNotification, DidOpenTextDocumentNotification, ErrorCodes, HoverRequest, ReferencesRequest, RenameRequest, RequestType, ResponseError, TextDocuments, TextDocumentSyncKind, WatchKind } from 'vscode-languageserver/node'

import type { ResolvedClassProvider } from '../framework/class-providers'
import type { ClassSettings } from './classes'
import type { CssVariableSettings } from './css-variables'
import type { CompletionData, FeatureContext, FormattingTarget, LocatedDocument, MeekoFormatSettings } from './features'
import type { ExecutionZoneKind, ExecutionZoneReason } from './zones'

import { MeekoCompileError } from '../compiler/parser/sfc'
import { generatedDeclarationsVersion } from '../compiler/project-declarations'
import { projectRoot } from '../compiler/project-root'
import { mergeClassProviders } from '../framework/class-providers'
import { checkFrameworkPageContracts } from '../framework/page-contracts-check'
import { classCompletion, classDefinition, classHover, ClassIndex, classView, configuredClassView, isClassCompletionData, resolveClassCompletion, withItemDefaults } from './classes'
import { componentDrop, ComponentDropRequest } from './component-drop'
import { collectCssVariableProject, cssVariableReferences, prepareCssVariableRename, renameCssVariable } from './css-variable-refactor'
import { cssVariableCompletion, cssVariableDefinition, cssVariableHover, cssVariableTokenAt, isCssVariableCompletionData, resolveCssVariableCompletion } from './css-variables'
import { componentDiagnostics, contractRange, frameworkContractRoot, projectCheckRoot, tokenEnd } from './diagnostics'
import { editorCapabilities, registerEditorRequests } from './editor-requests'
import { colorPresentations, cssCompletion, cssHover, documentColors, htmlCompletion, htmlHover, linkedEditingRanges, specialTemplateHover, styleDiagnostics, tagCompletion } from './embedded'
import { extractComponentActions, extractComponentKind } from './extract-component'
import { codeActions, completionList, componentNameCompletion, componentTagMembers, definition, directiveNameCompletion, documentSymbols, foldingRanges, formatting, hover, resolveCompletion, semanticTokens, semanticTokensEdits, semanticTokensInRange, semanticTokensLegend, shadowedTagsOf, signatureHelp } from './features'
import { setLocale, t } from './l10n'
import { codeLenses } from './lenses'
import { documentLinks, inlayHints, linkRouteCompletion, workspaceSymbols } from './nav'
import { organizeImportsActions, organizeImportsKinds } from './organize-imports'
import { MeekoProject, MeekoWorkspace, pathKey, staticClassProviders } from './project'
import { cleanupActions, conditionalAliasActions, createComponentActions, doubleBraceActions, listItemActions, nativeFormActions, propsReadActions } from './quick-fixes'
import { reactivityDependencies, ReactivityDependenciesRequest } from './reactivity-graph'
import { registerRename, willRenameFilters } from './rename-requests'
import { teleportCompletion, teleportHover } from './teleport'
import { Foreground } from './turns'
import { worktreeLookup } from './worktrees'
import { executionZones } from './zones'

/** A zone of `meeko/executionZones`: whole lines of a component and where they run. */
export interface ExecutionZoneItem {
	readonly kind: ExecutionZoneKind
	readonly reason: ExecutionZoneReason
	readonly range: Range
	readonly label: string
	readonly detail: string
}

/**
 * `meeko/executionZones`: the lines of a `.meeko` that run only on the server (`<script server>`),
 * on both sides (the setup) and only in the browser (after the first browser `await` and inside
 * `onMounted`). It is computed statically, without a running app.
 */
/**
 * The closing tag that typing `>` or `</` completes in the template, as a snippet (`$0</div>`).
 * The VS Code extension asks for it after those keystrokes, like the HTML extension does.
 */
export const TagCompletionRequest = new RequestType<{ textDocument: TextDocumentIdentifier; position: Position }, string | null, void>('meeko/tagComplete')

export const ExecutionZonesRequest = new RequestType<{ textDocument: TextDocumentIdentifier }, { zones: ExecutionZoneItem[] } | null, void>('meeko/executionZones')

/** Respuesta de {@link ClassProvidersRequest}. */
export interface ClassProvidersResult {
	readonly providers: readonly ResolvedClassProvider[]
}

/**
 * `meeko/classProviders` (desde `1.12`): los proveedores externos de clases que declara el proyecto
 * de `textDocument` (sus módulos con `addClassProvider` y `css.classProviders`), o los de todos los
 * proyectos conocidos sin él. El cliente comprueba cuáles de sus extensiones (`vscode`) están
 * activas y las envía en `activeExtensions` de `meeko.classes`. Un servidor anterior responde con
 * `MethodNotFound`: el cliente lo trata como un proyecto sin proveedores.
 */
export const ClassProvidersRequest = new RequestType<{ textDocument?: TextDocumentIdentifier } | null | undefined, ClassProvidersResult, void>('meeko/classProviders')

/** Opciones de inicialización que acepta el servidor (`initializationOptions`). */
export interface LanguageServerInitializationOptions {
	/**
	 * `false` en workspaces no confiables: no se ejecuta la configuración del proyecto, se lee
	 * su forma estática, no se comprueban los contratos de páginas y no se escribe nada en él; los
	 * autoimports se declaran en memoria. Por defecto es `true`.
	 */
	readonly trusted?: boolean
	/** Desactiva la comprobación de contratos de páginas al guardar, que escribe `.meeko/types`: los autoimports se declaran en memoria. Por defecto está activa. */
	readonly projectContracts?: boolean
	/** Espera en milisegundos antes de comprobar un documento editado. Por defecto 300. */
	readonly diagnosticsDelay?: number
	/**
	 * Prepara en segundo plano las aplicaciones de las carpetas del workspace al iniciar, para que
	 * el primer componente abierto reciba colores y hover sin esperar al programa TypeScript.
	 * Por defecto es `true`.
	 */
	readonly warmup?: boolean
	/**
	 * Componentes abiertos en el editor al iniciar (rutas de archivo): sus proyectos se preparan
	 * primero. Sin ellos se preparan las aplicaciones que se encuentren en las carpetas.
	 */
	readonly warmupFiles?: readonly string[]
	/**
	 * Opciones de formato para clientes sin `workspace/configuration`. Si el cliente la admite,
	 * prevalece su sección `meeko.format`.
	 */
	readonly format?: MeekoFormatSettings
	/** Ajustes de clases para clientes sin workspace/configuration. */
	readonly classes?: ClassSettings
	/** Controles independientes de completado, hover y definición de variables CSS. */
	readonly cssVariables?: CssVariableSettings
	/** Ajustes del CSS de `<style>` para clientes sin workspace/configuration. */
	readonly css?: CssSettings
}

/**
 * Sección `meeko.css`: `completion: false` desactiva el completado genérico de propiedades y valores
 * CSS dentro de `<style>`. El hover, los colores y los diagnósticos de CSS no cambian, ni tampoco el
 * completado de variables (`meeko.cssVariables`) y de clases (`meeko.classes`).
 */
export interface CssSettings {
	readonly completion?: boolean
}

/** Normaliza la sección `meeko.format`; `undefined` si el cliente no la define. */
function formatSettingsOf(value: unknown): MeekoFormatSettings | undefined {
	if (!value || typeof value !== 'object') return undefined
	const indent = (value as { indentSections?: unknown }).indentSections
	return typeof indent === 'boolean' ? { indentSections: indent } : undefined
}

const transports = ['--stdio', '--node-ipc']
/** How long `meeko.classes` settings that report no active class provider extension stay cached for a document. */
const classSettingsRecheckMs = 10_000

function packageVersion(): string | undefined {
	let directory = dirname(fileURLToPath(import.meta.url))
	for (;;) {
		const manifest = join(directory, 'package.json')
		if (existsSync(manifest)) {
			try {
				const parsed = JSON.parse(readFileSync(manifest, 'utf8')) as { name?: string; version?: string }
				if (parsed.name === '@meekojs/meeko') return parsed.version
			} catch {
				/* Keep looking upwards. */
			}
		}
		const parent = dirname(directory)
		if (parent === directory) return undefined
		directory = parent
	}
}

function uriToPath(uri: string): string | undefined {
	if (!uri.startsWith('file:')) return undefined
	try {
		return fileURLToPath(uri)
	} catch {
		return undefined
	}
}

/** Most applications prepared on start: each TypeScript program holds memory until the server stops. */
const warmupLimit = 2
/** Most applications whose class providers are read on start, without running anything, for the CSS languages. */
const providerScanLimit = 32
const skippedFolders = new Set(['node_modules', 'dist', 'build', 'out', 'coverage'])

/**
 * Aplicaciones Meeko (carpetas con `meeko.config.*`) de las carpetas del workspace: primero las
 * propias carpetas y después hasta dos niveles por debajo (`apps/web`), como mucho {@link warmupLimit}.
 * @param folders Carpetas del workspace.
 * @param limit Número máximo de aplicaciones; por defecto, las que se preparan al iniciar.
 * @returns Raíces de las aplicaciones encontradas.
 */
export function applicationRoots(folders: readonly string[], limit = warmupLimit): string[] {
	const found: string[] = []
	const isApplication = (folder: string): boolean => ['ts', 'mts', 'js', 'mjs'].some((extension) => existsSync(join(folder, `meeko.config.${extension}`)))
	const children = (folder: string): string[] => {
		try {
			return readdirSync(folder, { withFileTypes: true })
				.filter((entry) => entry.isDirectory() && !entry.name.startsWith('.') && !skippedFolders.has(entry.name))
				.map((entry) => join(folder, entry.name))
				.sort()
		} catch {
			return []
		}
	}
	let level = [...folders]
	for (let depth = 0; depth <= 2 && level.length && found.length < limit; depth++) {
		for (const folder of level) if (found.length < limit && isApplication(folder)) found.push(folder)
		level = level.filter((folder) => !isApplication(folder)).flatMap(children)
	}
	return found
}

/**
 * Generated output (.meeko/) and dependencies never trigger checks; checks write there themselves.
 * The rule also holds relative to each workspace folder: a project reached through `node_modules`
 * (a package linked with `link:`, whose own temporary projects the editor's watcher reports) or
 * nested in a `.meeko/` directory (temporary projects of tools and tests) is not workspace code,
 * and checking its contracts would load its configuration and write into it.
 */
function ignoredChange(path: string, folders: readonly string[]): boolean {
	const parts = relative(projectRoot(path), path).split(/[\\/]/)
	if (parts.some((part) => part === 'node_modules' || part === '.git') || parts[0] === '.meeko') return true
	return folders.some((folder) => {
		const inner = relative(folder, path)
		if (!inner || inner === '..' || inner.startsWith(`..${sep}`) || isAbsolute(inner)) return false
		const segments = inner.split(/[\\/]/)
		return segments.some((part) => part === 'node_modules' || part === '.git') || segments.slice(0, -1).includes('.meeko')
	})
}

/**
 * Changes that can affect a project: components, modules, configuration, dependencies and folders.
 * The folder watcher also reports other files of `app/` (images, fonts…), which change nothing.
 */
function relevantChange(path: string): boolean {
	return /\.(?:meeko|[cm]?[jt]s|json|ya?ml|lock)$/i.test(path) || !basename(path).includes('.')
}

/** Registra los manejadores del servidor de lenguaje Meeko en una conexión LSP. */
export function startLanguageServer(connection: Connection): void {
	const documents = new TextDocuments(TextDocument)
	let workspace = new MeekoWorkspace({ trusted: true })
	/** Each virtual URI gets an isolated project; its synthetic path never targets the provider. */
	const virtualProjects = new Map<string, { filename: string; project: MeekoProject }>()
	const virtualDocument = (uri: string): { filename: string; project: MeekoProject } | undefined => {
		if (uri.startsWith('file:')) return undefined
		let path: string
		try {
			path = new URL(uri).pathname
		} catch {
			return undefined
		}
		if (!path.toLowerCase().endsWith('.meeko')) return undefined
		let entry = virtualProjects.get(uri)
		if (!entry) {
			const id = createHash('sha256').update(uri).digest('hex')
			const root = join(tmpdir(), 'meeko-virtual-documents', id)
			const filename = join(root, 'component.meeko')
			entry = { filename, project: new MeekoProject(root, { trusted: false, log }) }
			virtualProjects.set(uri, entry)
		}
		return entry
	}
	const documentPath = (uri: string): string | undefined => uriToPath(uri) ?? virtualProjects.get(uri)?.filename
	const documentProject = (uri: string, filename: string): MeekoProject => virtualProjects.get(uri)?.project ?? workspace.projectFor(filename)
	let contracts = true
	let delay = 300
	let semanticRefresh = false
	let watchedRegistration = false
	let configurationSupport = false
	let configurationRegistration = false
	let codeLensRefresh = false
	/** Prepares the applications of the workspace folders before a component opens; see {@link warmProjects}. */
	let warmup = true
	/** The running warm-up: shutdown awaits it, since loading a configuration writes under `.meeko/`. */
	let warming: Promise<void> = Promise.resolve()
	let warmupFiles: readonly string[] = []
	let deleteFiles = false
	let createFiles = false
	let renameFiles = false
	let disabledActions = false
	let versionedEdits = false
	/** The client reads `editRange` and `data` from `itemDefaults` of a completion list (LSP 3.17). */
	let completionDefaults = false
	let formatFallback: MeekoFormatSettings = {}
	let classesFallback: ClassSettings = {}
	let variablesFallback: CssVariableSettings = {}
	let cssFallback: CssSettings = {}
	let cssRegistration: { completion: boolean; hover: boolean; definition: boolean; references: boolean; rename: boolean } | undefined
	/**
	 * Languages of the `.css` files that get the CSS variable functions: `css` and those the class
	 * providers of the projects declare (`languages`), each registered once, from `initialized` on.
	 */
	const stylesheetLanguages = new Set<string>()
	let initialized = false
	/** Workspace folders of the client, the reference of {@link ignoredChange}. */
	let folders: string[] = []
	/** After `shutdown` nothing reaches the client: late results of running work are dropped. */
	let stopped = false
	/** Writes to the client log; silent once stopped or when the connection is already closed. */
	const log = (message: string): void => {
		if (stopped) return
		try {
			connection.console.log(message)
		} catch {
			/* The client closed the connection: there is nobody to tell. */
		}
	}
	/**
	 * Lleva al registro el fallo de una petición del servidor al cliente cuya respuesta nadie
	 * espera, para que nunca quede como rechazo sin manejar. Al cerrarse la conexión (tras
	 * `shutdown`, o si el cliente se va) sus respuestas pendientes se rechazan: eso no es un error.
	 */
	const settle = (request: Promise<unknown>, what: string): void => {
		request.catch((error: unknown) => {
			if (error instanceof ResponseError && (error.code === ErrorCodes.PendingResponseRejected || error.code === ErrorCodes.ConnectionInactive)) return
			log(`${what}: ${error instanceof Error ? error.message : String(error)}`)
		})
	}
	const timers = new Map<string, ReturnType<typeof setTimeout>>()
	/** The formatting of a document, which an editor waits for to save it. */
	const foreground = new Foreground()
	const openVersions = new Map<string, number>()
	const ownDiagnostics = new Map<string, Diagnostic[]>()
	/** The `.meeko/types` that the last check of each open component read; see {@link recheckStale}. */
	const checkedDeclarations = new Map<string, string>()
	const contractDiagnostics = new Map<string, Diagnostic[]>()
	/** Failures of `meeko.config.*` found by component checks, by the URI of the configuration file. */
	const configDiagnostics = new Map<string, Diagnostic[]>()
	/** URI under which each configuration file (by {@link pathKey}) has diagnostics. */
	const configUris = new Map<string, string>()
	const contractTimers = new Map<string, ReturnType<typeof setTimeout>>()
	const contractVersions = new Map<string, number>()
	const contractRuns = new Map<string, Promise<void>>()
	const contractUris = new Map<string, Set<string>>()
	const semanticCache = new Map<string, { version: number; tokens: SemanticTokens }>()
	/** CSS classes of each project, by {@link pathKey} of its root. */
	const classIndexes = new Map<string, ClassIndex>()
	const indexOf = (root: string): ClassIndex => {
		const key = pathKey(root)
		let index = classIndexes.get(key)
		if (!index) {
			index = new ClassIndex(root)
			classIndexes.set(key, index)
		}
		return index
	}
	const classesOf = (project: MeekoProject): ClassIndex => indexOf(project.root)
	/** CSS sólo aporta variables: no crea un proyecto TypeScript ni ejecuta configuración. */
	const stylesheetIndex = (uri: string): ClassIndex | undefined => {
		const filename = uriToPath(uri)
		if (!filename?.toLowerCase().endsWith('.css') || ignoredChange(filename, folders)) return undefined
		const root = projectRoot(filename)
		if (!['ts', 'js', 'mts', 'mjs', 'cts', 'cjs'].some((extension) => existsSync(join(root, `meeko.config.${extension}`)))) return undefined
		return indexOf(root)
	}
	const syncStylesheet = (document: TextDocument): void => {
		const filename = uriToPath(document.uri)
		if (filename) stylesheetIndex(document.uri)?.setStylesheet(filename, document.getText())
	}
	/** Registers the CSS variable functions for the stylesheet languages not registered yet. */
	const registerStylesheetLanguages = (languages: Iterable<string>): void => {
		if (!initialized || stopped || !cssRegistration) return
		const added = [...new Set(languages)].filter((language) => !stylesheetLanguages.has(language))
		if (!added.length) return
		for (const language of added) stylesheetLanguages.add(language)
		const registration = cssRegistration
		const patterns = folders.length ? folders.map((folder) => `${folder.replaceAll('\\', '/').replace(/\/$/, '')}/**/*.css`) : ['**/*.css']
		const documentSelector = patterns.flatMap((pattern) => added.map((language) => ({ language, scheme: 'file', pattern })))
		void Promise.all([
			connection.client.register(DidOpenTextDocumentNotification.type, { documentSelector }),
			connection.client.register(DidChangeTextDocumentNotification.type, { documentSelector, syncKind: TextDocumentSyncKind.Incremental }),
			connection.client.register(DidCloseTextDocumentNotification.type, { documentSelector }),
			...(registration.completion ? [connection.client.register(CompletionRequest.type, { documentSelector, triggerCharacters: ['-'], resolveProvider: true })] : []),
			...(registration.hover ? [connection.client.register(HoverRequest.type, { documentSelector })] : []),
			...(registration.definition ? [connection.client.register(DefinitionRequest.type, { documentSelector })] : []),
			...(registration.references ? [connection.client.register(ReferencesRequest.type, { documentSelector })] : []),
			...(registration.rename ? [connection.client.register(RenameRequest.type, { documentSelector, prepareProvider: true })] : []),
		]).catch((error: unknown) => log(t('Could not register the CSS variable features: {0}', String(error))))
	}
	/** The class providers of a project, once its configuration is known; their languages get the CSS functions. */
	const providersOf = (project: MeekoProject): readonly ResolvedClassProvider[] => {
		const providers = project.classProviders()
		registerStylesheetLanguages(providers.flatMap((provider) => provider.languages))
		return providers
	}
	/** An open component with its project ready, for the features that read classes. */
	const componentOf = async (uri: string): Promise<{ document: TextDocument; filename: string; project: MeekoProject } | undefined> => {
		const document = documents.get(uri)
		const filename = documentPath(uri)
		if (!document || !filename?.endsWith('.meeko')) return undefined
		const project = documentProject(uri, filename)
		await project.ready()
		return { document, filename, project }
	}
	const variableViewOf = async (uri: string) => {
		const document = documents.get(uri)
		const filename = documentPath(uri)
		if (!document || !filename) return undefined
		if (filename.toLowerCase().endsWith('.css')) {
			const index = stylesheetIndex(uri)
			return index ? { document, view: () => index.view(filename, document.getText(), []) } : undefined
		}
		const open = await componentOf(uri)
		return open ? { document, view: () => classView(document, filename, classesOf(open.project), open.project.componentSources()) } : undefined
	}
	/** La búsqueda de variables no inicializa TypeScript ni ejecuta configuración de la app. */
	const variableProjectOf = (uri: string, position: Position) => {
		const document = documents.get(uri)
		const filename = documentPath(uri)
		if (!document || !filename || !cssVariableTokenAt(document.getText(), document.offsetAt(position), document.languageId)) return undefined
		const css = filename.toLowerCase().endsWith('.css')
		const index = css ? stylesheetIndex(uri) : indexOf(projectRoot(filename))
		if (!index) return undefined
		return { document, project: collectCssVariableProject(index.root, document, documents.all(), index.view(filename, document.getText(), []).sources) }
	}

	const openDocument = (filename: string): TextDocument | undefined => {
		const key = pathKey(filename)
		return documents.all().find((document) => {
			const path = documentPath(document.uri)
			return path !== undefined && pathKey(path) === key
		})
	}

	const locate = (filename: string): LocatedDocument | undefined => {
		const open = openDocument(filename)
		if (open) return { uri: open.uri, document: open }
		const text = ts.sys.readFile(filename)
		if (text === undefined) return undefined
		const uri = pathToFileURL(filename).href
		return { uri, document: TextDocument.create(uri, filename.endsWith('.meeko') ? 'meeko' : 'typescript', 0, text) }
	}

	const publish = (uri: string): void => {
		if (stopped) return
		const failed = (error: unknown): void => log(t('{0}: could not publish the diagnostics: {1}', uri, error instanceof Error ? error.message : String(error)))
		try {
			connection.sendDiagnostics({ uri, diagnostics: [...(ownDiagnostics.get(uri) ?? []), ...(contractDiagnostics.get(uri) ?? []), ...(configDiagnostics.get(uri) ?? [])] }).catch(failed)
		} catch (error) {
			failed(error)
		}
	}

	/** Publishes a configuration failure on `meeko.config.*` itself, once; `[]` clears it. */
	const reportConfig = (filename: string, diagnostics: Diagnostic[]): void => {
		const key = pathKey(filename)
		const previous = configUris.get(key)
		if (!diagnostics.length) {
			if (previous === undefined) return
			configUris.delete(key)
			configDiagnostics.delete(previous)
			publish(previous)
			return
		}
		const uri = previous ?? locate(filename)?.uri ?? pathToFileURL(filename).href
		if (JSON.stringify(configDiagnostics.get(uri)) === JSON.stringify(diagnostics)) return
		configUris.set(key, uri)
		configDiagnostics.set(uri, diagnostics)
		publish(uri)
	}

	/** Runs a feature on an open component; `app` waits for the application index (routes, API, RPC). */
	async function withContext<T>(uri: string, run: (context: FeatureContext) => T | undefined, app = false): Promise<T | null> {
		const document = documents.get(uri)
		const filename = documentPath(uri)
		if (!document || !filename?.endsWith('.meeko')) return null
		const project = documentProject(uri, filename)
		await project.ready()
		const component = project.setDocument(filename, document.getText())
		if (!component) return null
		const index = app ? await project.appIndex() : undefined
		try {
			return run({ project, component, document, locate, ...(index ? { app: index } : {}) }) ?? null
		} catch (error) {
			log(`${filename}: ${error instanceof Error ? (error.stack ?? error.message) : String(error)}`)
			return null
		}
	}

	const scheduleCheck = (document: TextDocument): void => {
		const filename = documentPath(document.uri)
		if (stopped || !filename?.endsWith('.meeko')) return
		clearTimeout(timers.get(document.uri))
		const version = document.version
		timers.set(
			document.uri,
			setTimeout(() => {
				timers.delete(document.uri)
				const project = documentProject(document.uri, filename)
				project.setDocument(filename, document.getText())
				checkedDeclarations.set(document.uri, generatedDeclarationsVersion(project.root))
				// Another check is on its way for a text that changed meanwhile.
				const superseded = {
					get isCancellationRequested() {
						return (documents.get(document.uri)?.version ?? version) !== version
					},
				}
				componentDiagnostics(project, document, filename, locate, reportConfig, foreground.turns(superseded)).then(
					(found) => {
						if (documents.get(document.uri)?.version !== version) return
						// CSS errors and unused classes of <style>: read from the text, also when the script fails.
						ownDiagnostics.set(document.uri, [...found, ...styleDiagnostics(document)])
						publish(document.uri)
					},
					(error: unknown) => {
						if (superseded.isCancellationRequested) return
						log(`${filename}: ${error instanceof Error ? error.message : String(error)}`)
					},
				)
			}, delay),
		)
	}

	/**
	 * Checks again the open components of a project whose last check read a previous `.meeko/types`.
	 * A module that uses an autoimport takes it from there, and the project check writes those files
	 * after the check of the components: without this, a renamed function stays unknown until an edit.
	 */
	const recheckStale = (root: string): void => {
		if (stopped) return
		const current = generatedDeclarationsVersion(root)
		for (const document of documents.all()) {
			const filename = uriToPath(document.uri)
			const checked = checkedDeclarations.get(document.uri)
			if (checked !== undefined && checked !== current && filename && pathKey(workspace.projectFor(filename).root) === pathKey(root)) scheduleCheck(document)
		}
	}

	/**
	 * The project check (component declarations and page contracts) runs off the typing rhythm, after
	 * a save or a change on disk, with the text of the open components. Each run replaces every
	 * diagnostic of the previous one, its failure included.
	 */
	const scheduleContractCheck = (root: string, trigger?: TextDocument): void => {
		if (stopped || !workspace.options.trusted || !contracts) return
		const key = pathKey(root)
		clearTimeout(contractTimers.get(key))
		const version = (contractVersions.get(key) ?? 0) + 1
		contractVersions.set(key, version)
		contractTimers.set(
			key,
			setTimeout(() => {
				contractTimers.delete(key)
				const previous = contractRuns.get(key) ?? Promise.resolve()
				const grouped = new Map<string, Diagnostic[]>()
				const add = (target: LocatedDocument, start: number, end: number, message: string, code: string): void => {
					grouped.set(target.uri, [
						...(grouped.get(target.uri) ?? []),
						{
							range: { start: target.document.positionAt(start), end: target.document.positionAt(end) },
							message,
							code,
							source: 'Meeko',
							severity: DiagnosticSeverity.Error,
						},
					])
				}
				/** A component that does not compile, at its own position; its document reports it if open. */
				const componentFailure = (filename: string, error: unknown): void => {
					if (openDocument(filename)) return
					const target = locate(filename)
					if (!target) return
					const diagnostic = error instanceof MeekoCompileError ? error.diagnostic : undefined
					const offset = diagnostic?.location.offset ?? 0
					add(target, offset, tokenEnd(target.document.getText(), offset), diagnostic?.message ?? (error instanceof Error ? error.message : String(error)), diagnostic?.code ?? 'MEEK_PROJECT_CHECK')
				}
				/** Publishes this run and clears what the previous one published that is gone, a failure included. */
				const apply = (): void => {
					for (const uri of contractUris.get(key) ?? []) {
						if (!grouped.has(uri)) {
							contractDiagnostics.delete(uri)
							publish(uri)
						}
					}
					for (const [uri, items] of grouped) {
						contractDiagnostics.set(uri, items)
						publish(uri)
					}
					contractUris.set(key, new Set(grouped.keys()))
				}
				const run = previous
					.then(async () => {
						if (stopped || contractVersions.get(key) !== version) return
						// Open components count with their unsaved text, like their own diagnostics; one being
						// written (empty, or with a syntax error) does not stop the check of the others.
						const found = await checkFrameworkPageContracts(root, { read: (filename) => openDocument(filename)?.getText(), onError: componentFailure, turn: foreground.turns() }).finally(() => recheckStale(root))
						if (stopped || contractVersions.get(key) !== version) return
						for (const item of found) {
							const target = locate(item.filename)
							if (!target) continue
							const [start, end] = contractRange(target.document.getText(), item.filename, item.offset)
							add(target, start, end, item.message, item.code)
						}
						apply()
					})
					.catch((error: unknown) => {
						// A check stopped by shutdown fails on its own (its project may be gone): nobody reads it.
						if (stopped || contractVersions.get(key) !== version) return
						const message = error instanceof Error ? error.message : String(error)
						log(t('{0}: the project contract check failed: {1}', root, message))
						// A file that breaks the check (a page that does not compile) gets the error; otherwise the
						// document that started the check, or one open component of the project. Never all of them.
						const compile = error instanceof MeekoCompileError ? error.diagnostic : undefined
						const fallback = [trigger, ...documents.all()].find((document) => {
							const filename = document && documents.get(document.uri) ? uriToPath(document.uri) : undefined
							return filename?.endsWith('.meeko') && pathKey(projectRoot(filename)) === key
						})
						// An open file already reports its own compile error.
						const target = compile ? (openDocument(compile.filename) ? undefined : locate(compile.filename)) : fallback && { uri: fallback.uri, document: fallback }
						if (target && compile) add(target, compile.location.offset, tokenEnd(target.document.getText(), compile.location.offset), compile.message, compile.code)
						else if (target) add(target, 0, 1, t('The project contract check failed: {0}', message), 'MEEK_PROJECT_CHECK')
						apply()
					})
				contractRuns.set(key, run)
				void run.finally(() => {
					if (contractRuns.get(key) === run) contractRuns.delete(key)
				})
			}, 450),
		)
	}

	const contractRootOf = (document: TextDocument): string | undefined => {
		const filename = uriToPath(document.uri)
		return filename?.endsWith('.meeko') ? frameworkContractRoot(filename) : undefined
	}

	connection.onInitialize((params): InitializeResult => {
		// The language of every user-facing text: the client's `locale`; Spanish (the original language) without one.
		setLocale(params.locale)
		const options = (params.initializationOptions ?? {}) as LanguageServerInitializationOptions
		workspace = new MeekoWorkspace({ trusted: options.trusted !== false, projectContracts: options.projectContracts !== false, log })
		folders = (params.workspaceFolders?.map((folder) => folder.uri) ?? (params.rootUri ? [params.rootUri] : [])).flatMap((uri) => uriToPath(uri) ?? [])
		contracts = options.projectContracts !== false
		if (typeof options.diagnosticsDelay === 'number' && options.diagnosticsDelay >= 0) delay = options.diagnosticsDelay
		warmup = options.warmup !== false
		warmupFiles = Array.isArray(options.warmupFiles) ? options.warmupFiles.filter((file): file is string => typeof file === 'string' && file.endsWith('.meeko')) : []
		semanticRefresh = params.capabilities.workspace?.semanticTokens?.refreshSupport === true
		watchedRegistration = params.capabilities.workspace?.didChangeWatchedFiles?.dynamicRegistration === true
		configurationSupport = params.capabilities.workspace?.configuration === true
		configurationRegistration = params.capabilities.workspace?.didChangeConfiguration?.dynamicRegistration === true
		codeLensRefresh = params.capabilities.workspace?.codeLens?.refreshSupport === true
		const workspaceEdit = params.capabilities.workspace?.workspaceEdit
		versionedEdits = workspaceEdit?.documentChanges === true
		deleteFiles = workspaceEdit?.documentChanges === true && (workspaceEdit.resourceOperations ?? []).includes('delete')
		createFiles = workspaceEdit?.documentChanges === true && (workspaceEdit.resourceOperations ?? []).includes('create')
		renameFiles = workspaceEdit?.documentChanges === true && (workspaceEdit.resourceOperations ?? []).includes('rename')
		disabledActions = params.capabilities.textDocument?.codeAction?.disabledSupport === true
		formatFallback = formatSettingsOf(options.format) ?? {}
		classesFallback = options.classes ?? {}
		variablesFallback = options.cssVariables ?? {}
		cssFallback = options.css ?? {}
		cssRegistration =
			params.capabilities.textDocument?.synchronization?.dynamicRegistration === true
				? {
						completion: params.capabilities.textDocument?.completion?.dynamicRegistration === true,
						hover: params.capabilities.textDocument?.hover?.dynamicRegistration === true,
						definition: params.capabilities.textDocument?.definition?.dynamicRegistration === true,
						references: params.capabilities.textDocument?.references?.dynamicRegistration === true,
						rename: params.capabilities.textDocument?.rename?.dynamicRegistration === true,
					}
				: undefined
		const defaults = params.capabilities.textDocument?.completion?.completionList?.itemDefaults ?? []
		completionDefaults = defaults.includes('editRange') && defaults.includes('data')
		const version = packageVersion()
		return {
			capabilities: {
				textDocumentSync: { openClose: true, change: TextDocumentSyncKind.Incremental, save: { includeText: false } },
				completionProvider: { triggerCharacters: ['.', ':', '<', '/', '"', '-'], resolveProvider: true },
				linkedEditingRangeProvider: true,
				documentLinkProvider: { resolveProvider: false },
				workspaceSymbolProvider: true,
				inlayHintProvider: true,
				colorProvider: true,
				hoverProvider: true,
				definitionProvider: true,
				referencesProvider: true,
				renameProvider: { prepareProvider: true },
				signatureHelpProvider: { triggerCharacters: ['(', ','], retriggerCharacters: [')'] },
				documentSymbolProvider: true,
				foldingRangeProvider: true,
				documentFormattingProvider: true,
				...editorCapabilities,
				codeActionProvider: { codeActionKinds: [CodeActionKind.QuickFix, CodeActionKind.RefactorRewrite, extractComponentKind, ...organizeImportsKinds] },
				codeLensProvider: { resolveProvider: false },
				semanticTokensProvider: { legend: semanticTokensLegend, full: { delta: true }, range: true },
				workspace: { fileOperations: { willRename: { filters: willRenameFilters } } },
				// Requests of Meeko that the extension sends only to a server that announces them.
				experimental: { meeko: { scriptReferences: true, scriptRename: true, componentDrop: true, reactivityDependencies: true } },
			},
			serverInfo: { name: 'meeko-language-server', ...(version ? { version } : {}) },
		}
	})

	/**
	 * Builds the TypeScript program of the workspace applications in the background. Without it the
	 * first semantic tokens of a component wait ~1 s and the editor first paints it without colors.
	 */
	const warmProjects = async (): Promise<void> => {
		// The open tabs say which applications the user works on; in a monorepo the folder search
		// alone would pick the first ones by name.
		const projects = new Map<string, MeekoProject>()
		for (const file of warmupFiles.slice(0, warmupLimit * 4)) {
			const project = workspace.projectFor(file)
			projects.set(pathKey(project.root), project)
		}
		if (!projects.size) for (const root of applicationRoots(folders)) projects.set(pathKey(root), workspace.projectFor(join(root, 'app', 'app.meeko')))
		for (const project of [...projects.values()].slice(0, warmupLimit)) {
			if (stopped) return
			const started = performance.now()
			try {
				await project.warm()
				providersOf(project)
				log(t('{0}: project ready in {1} ms', project.root, Math.round(performance.now() - started)))
			} catch (error) {
				log(t('{0}: could not prepare the project: {1}', project.root, error instanceof Error ? error.message : String(error)))
			}
		}
	}

	connection.onInitialized(() => {
		// Registros específicos: CSS no recibe formato, diagnósticos ni otras funciones de .meeko. Además de
		// `css`, los lenguajes de las hojas de los proveedores de clases que declaran las aplicaciones de las
		// carpetas, leídos sin ejecutar nada; los de los demás proyectos se registran al conocerlos.
		initialized = true
		registerStylesheetLanguages(['css', ...applicationRoots(folders, providerScanLimit).flatMap((root) => staticClassProviders(root).flatMap((provider) => provider.languages))])
		// A pull-model client (VS Code) only notifies setting changes for a registered section; the
		// notification clears the cached meeko.classes settings of each document.
		if (configurationSupport && configurationRegistration) settle(connection.client.register(DidChangeConfigurationNotification.type, { section: 'meeko' }), t('Could not register meeko in workspace/didChangeConfiguration'))
		if (warmup) warming = warmProjects()
		if (!watchedRegistration) return
		settle(
			connection.client.register(DidChangeWatchedFilesNotification.type, {
				watchers: [
					{ globPattern: '**/*.{ts,mts,cts,meeko}' },
					// Class completion: app/styles/main.css, its imports and the processed .meeko/styles/main.css.
					{ globPattern: '**/*.css' },
					{ globPattern: '**/{tsconfig*.json,meeko.config.*}' },
					// Installing or removing a dependency changes where imports resolve (see MeekoProject).
					{ globPattern: '**/{package.json,package-lock.json,pnpm-lock.yaml,yarn.lock,bun.lock}' },
					// Folders of an application created, removed or renamed: the watcher may report only the
					// folder (`app/components/Layout`), not each component inside.
					{ globPattern: '**/{app,server,shared}/**', kind: WatchKind.Create | WatchKind.Delete },
				],
			}),
			t('Could not register the file watchers'),
		)
	})

	documents.onDidOpen(({ document }) => {
		syncStylesheet(document)
		openVersions.set(document.uri, document.version)
		const entry = virtualDocument(document.uri)
		const filename = entry?.filename ?? uriToPath(document.uri)
		if (filename?.endsWith('.meeko')) (entry?.project ?? workspace.projectFor(filename)).setDocument(filename, document.getText())
		const root = contractRootOf(document)
		if (root) scheduleContractCheck(root, document)
	})

	documents.onDidChangeContent(({ document }) => {
		syncStylesheet(document)
		if (openVersions.get(document.uri) !== document.version && contractDiagnostics.delete(document.uri)) publish(document.uri)
		scheduleCheck(document)
	})

	documents.onDidSave(({ document }) => {
		scheduleCheck(document)
		// Any component or module of the application: a component's declaration feeds the pages' contracts.
		const filename = uriToPath(document.uri)
		const root = filename?.endsWith('.meeko') && projectCheckRoot(filename)
		if (root) scheduleContractCheck(root, document)
	})

	documents.onDidClose(({ document }) => {
		classSettingsCache.delete(document.uri)
		variableSettingsCache.delete(document.uri)
		cssSettingsCache.delete(document.uri)
		clearTimeout(timers.get(document.uri))
		timers.delete(document.uri)
		const edited = openVersions.get(document.uri) !== document.version
		openVersions.delete(document.uri)
		semanticCache.delete(document.uri)
		sentTokens.delete(document.uri)
		const virtual = virtualProjects.get(document.uri)
		const filename = virtual?.filename ?? uriToPath(document.uri)
		if (filename?.toLowerCase().endsWith('.css')) {
			stylesheetIndex(document.uri)?.closeStylesheet(filename)
			return
		}
		if (virtual) {
			virtual.project.dispose()
			virtualProjects.delete(document.uri)
		} else if (filename?.endsWith('.meeko')) workspace.projectFor(filename).closeDocument(filename)
		// Closed without saving: the project check counted its unsaved text, now the saved one counts.
		const root = !virtual && edited && filename ? projectCheckRoot(filename) : undefined
		if (root) scheduleContractCheck(root)
		ownDiagnostics.delete(document.uri)
		checkedDeclarations.delete(document.uri)
		publish(document.uri)
	})

	connection.onDidChangeWatchedFiles(({ changes }) => {
		const changed = changes.flatMap((change) => uriToPath(change.uri) ?? [])
		// Stylesheets only feed class completion, also the one `meeko dev` writes under `.meeko/`.
		const styles = changed.filter((path) => path.endsWith('.css'))
		if (styles.length) for (const index of classIndexes.values()) index.filesChanged(styles)
		const worktreeOf = worktreeLookup()
		const paths = changed.filter((path) => !path.endsWith('.css') && relevantChange(path) && !ignoredChange(path, folders) && !workspace.inUnusedWorktree(path, folders, worktreeOf))
		if (!paths.length) return
		// A changed configuration is checked again with the open components; none may be open.
		for (const path of paths) if (configUris.has(pathKey(path))) reportConfig(path, [])
		const projects = workspace.filesChanged(paths, worktreeOf)
		if (!projects.length) return
		// A configuration may declare other class providers: the client reports their extensions again.
		classSettingsCache.clear()
		const roots = new Set(projects.map((project) => pathKey(project.root)))
		semanticCache.clear()
		let contractDocument: TextDocument | undefined
		for (const document of documents.all()) {
			const filename = uriToPath(document.uri)
			if (!filename?.endsWith('.meeko') || !roots.has(pathKey(workspace.projectFor(filename).root))) continue
			scheduleCheck(document)
			if (!contractDocument && contractRootOf(document)) contractDocument = document
		}
		// A component, module or folder created, changed, removed or renamed checks its application again.
		const changedRoots = new Map(
			paths.flatMap((path) => {
				const root = projectCheckRoot(path)
				return root ? [[pathKey(root), root] as const] : []
			}),
		)
		const fallbackRoot = contractDocument && contractRootOf(contractDocument)
		if (!changedRoots.size && fallbackRoot) changedRoots.set(pathKey(fallbackRoot), fallbackRoot)
		for (const root of changedRoots.values()) scheduleContractCheck(root, contractDocument)
		if (semanticRefresh) settle(connection.languages.semanticTokens.refresh(), t('Could not refresh the semantic tokens'))
		if (codeLensRefresh) settle(connection.sendRequest(CodeLensRefreshRequest.type), t('Could not refresh the code lenses'))
	})

	// Clients without workspace/configuration may push `{ meeko: { format: {...} } }` instead.
	connection.onDidChangeConfiguration(({ settings }) => {
		const pushed = formatSettingsOf((settings as { meeko?: { format?: unknown } } | null | undefined)?.meeko?.format)
		if (pushed) formatFallback = pushed
		classesFallback = (settings as { meeko?: { classes?: ClassSettings } } | undefined)?.meeko?.classes ?? classesFallback
		variablesFallback = (settings as { meeko?: { cssVariables?: CssVariableSettings } } | undefined)?.meeko?.cssVariables ?? variablesFallback
		cssFallback = (settings as { meeko?: { css?: CssSettings } } | undefined)?.meeko?.css ?? cssFallback
		classSettingsCache.clear()
		variableSettingsCache.clear()
		cssSettingsCache.clear()
	})

	/** Opciones `meeko.format` vigentes para un documento, pedidas al cliente en cada formateo. */
	const formatSettingsFor = async (uri: string): Promise<MeekoFormatSettings> => {
		if (!configurationSupport) return formatFallback
		try {
			const value: unknown = await connection.workspace.getConfiguration({ scopeUri: uri, section: 'meeko.format' })
			return formatSettingsOf(value) ?? formatFallback
		} catch (error) {
			log(t('{0}: could not read meeko.format: {1}', uri, error instanceof Error ? error.message : String(error)))
			return formatFallback
		}
	}

	/**
	 * `meeko.classes` settings per document, asked once and kept until `didChangeConfiguration` or
	 * until the document closes, instead of a `workspace/configuration` request on every completion
	 * or hover. Settings that report no active class provider extension are kept only briefly: the
	 * extension may activate later, and that sends no notification.
	 */
	const classSettingsCache = new Map<string, { readonly settings: Promise<ClassSettings>; readonly until: number }>()
	const variableSettingsCache = new Map<string, Promise<CssVariableSettings>>()
	const variableSettingsFor = (uri: string): Promise<CssVariableSettings> => {
		if (!configurationSupport) return Promise.resolve(variablesFallback)
		let cached = variableSettingsCache.get(uri)
		if (!cached) {
			cached = Promise.resolve(connection.workspace.getConfiguration({ scopeUri: uri, section: 'meeko.cssVariables' }) as Promise<CssVariableSettings | null | undefined>).then(
				(value) => value ?? variablesFallback,
				() => variablesFallback,
			)
			variableSettingsCache.set(uri, cached)
		}
		return cached
	}
	const cssSettingsCache = new Map<string, Promise<CssSettings>>()
	const cssSettingsFor = (uri: string): Promise<CssSettings> => {
		if (!configurationSupport) return Promise.resolve(cssFallback)
		let cached = cssSettingsCache.get(uri)
		if (!cached) {
			cached = Promise.resolve(connection.workspace.getConfiguration({ scopeUri: uri, section: 'meeko.css' }) as Promise<CssSettings | null | undefined>).then(
				(value) => value ?? cssFallback,
				() => cssFallback,
			)
			cssSettingsCache.set(uri, cached)
		}
		return cached
	}
	const classSettingsFor = async (uri: string): Promise<ClassSettings> => {
		if (!configurationSupport) return classesFallback
		const cached = classSettingsCache.get(uri)
		if (cached && Date.now() < cached.until) return cached.settings
		const settings = Promise.resolve(connection.workspace.getConfiguration({ scopeUri: uri, section: 'meeko.classes' }) as Promise<ClassSettings | null | undefined>).then(
			(value) => value ?? classesFallback,
			() => classesFallback,
		)
		classSettingsCache.set(uri, { settings, until: Number.POSITIVE_INFINITY })
		const resolved = await settings
		const reported = Array.isArray(resolved.activeExtensions) ? resolved.activeExtensions.length > 0 : resolved.tailwindActive === true
		if (!reported && classSettingsCache.get(uri)?.settings === settings) classSettingsCache.set(uri, { settings, until: Date.now() + classSettingsRecheckMs })
		return resolved
	}

	// While the user types, the editor cancels each completion for the next one. A cancelled request
	// still waiting (behind another, or for the client's settings) is not computed: it would only
	// delay the one the editor shows.
	connection.onCompletion(async ({ textDocument, position, context: request }, token) => {
		// `<A` in the template: the component is usually unparsable while the tag is being typed.
		const document = documents.get(textDocument.uri)
		const filename = documentPath(textDocument.uri)
		const variableSettings = await variableSettingsFor(textDocument.uri)
		if (token.isCancellationRequested) return null
		if (document && variableSettings.completion === false && cssVariableTokenAt(document.getText(), document.offsetAt(position), document.languageId)) return null
		if (document && filename?.toLowerCase().endsWith('.css')) {
			if (variableSettings.completion === false) return null
			const open = await variableViewOf(textDocument.uri)
			const items = open && cssVariableCompletion(document, position, open.view)
			return items ? (completionDefaults ? withItemDefaults(items) : items) : null
		}
		if (document && filename?.endsWith('.meeko')) {
			const project = documentProject(textDocument.uri, filename)
			await project.ready()
			if (token.isCancellationRequested) return null
			// An unfinished lowercase Meeko tag has no virtual TypeScript node yet.
			// Offer its HTML completion before TypeScript's fallback captures the cursor.
			const partialTag = /<([a-z]+)$/.exec(document.getText().slice(0, document.offsetAt(position)))?.[1]
			if (partialTag && ['render', 'snippet'].some((tag) => tag.startsWith(partialTag))) {
				const special = htmlCompletion(document, position)
				if (special) return special
			}
			const tags = componentNameCompletion(project, document, filename, position)
			if (tags) return tags
			// `each:`, `if`, `bind:`… in a tag, also a component tag; the tag may not parse yet.
			const shadowed = shadowedTagsOf(project, document.getText())
			// `<MeekoTeleport>`: its attributes and the targets of to="…".
			const teleport = teleportCompletion(document, position, shadowed, project.root)
			if (teleport) return teleport
			// A component tag of the project also offers its props, events and models, from its check.
			const members = await withContext(textDocument.uri, (context) => (token.isCancellationRequested ? undefined : componentTagMembers(context, position)))
			if (token.isCancellationRequested) return null
			const directives = directiveNameCompletion(document, position, shadowed, members ?? undefined)
			if (directives) return directives
			const variables = variableSettings.completion === false ? undefined : cssVariableCompletion(document, position, () => classView(document, filename, classesOf(project), project.componentSources()))
			if (variables) return completionDefaults ? withItemDefaults(variables) : variables
			const classSettings = await classSettingsFor(textDocument.uri)
			if (token.isCancellationRequested) return null
			const classes = classCompletion(document, position, filename, classesOf(project), project.componentSources(), classSettings, providersOf(project))
			if (classes) return completionDefaults ? withItemDefaults(classes) : classes
			const app = await project.appIndex()
			if (token.isCancellationRequested) return null
			const routes = linkRouteCompletion(document, position, app, project.root, shadowed)
			if (routes) return routes
		}
		const typed = await withContext(textDocument.uri, (context) => (token.isCancellationRequested ? undefined : completionList(context, position, request?.triggerCharacter)))
		if (token.isCancellationRequested) return null
		if (typed || !document) return typed
		// Outside TypeScript: HTML tags and attribute values of the template, and CSS of <style>.
		const html = htmlCompletion(document, position)
		if (html) return html
		return (await cssSettingsFor(textDocument.uri)).completion === false ? null : (cssCompletion(document, position) ?? null)
	})
	connection.onCompletionResolve(async (item, token) => {
		if (isCssVariableCompletionData(item.data)) {
			if ((await variableSettingsFor(item.data.meekoCssVariable)).completion === false) return item
			const open = await variableViewOf(item.data.meekoCssVariable)
			return open ? resolveCssVariableCompletion(item, open.view()) : item
		}
		if (isClassCompletionData(item.data)) {
			const open = await componentOf(item.data.meekoClass)
			if (!open) return item
			return resolveClassCompletion(item, configuredClassView(classView(open.document, open.filename, classesOf(open.project), open.project.componentSources()), await classSettingsFor(item.data.meekoClass), providersOf(open.project)))
		}
		const data = item.data as CompletionData | undefined
		if (!data?.uri) return item
		return (await withContext(data.uri, (context) => (token.isCancellationRequested ? undefined : resolveCompletion(context, item)))) ?? item
	})
	connection.onHover(async ({ textDocument, position }) => {
		const document = documents.get(textDocument.uri)
		const variableSettings = await variableSettingsFor(textDocument.uri)
		if (document && variableSettings.hover === false && cssVariableTokenAt(document.getText(), document.offsetAt(position), document.languageId)) return null
		const variableDocument = variableSettings.hover === false ? undefined : await variableViewOf(textDocument.uri)
		const variables = variableDocument && cssVariableHover(variableDocument.document, position, variableDocument.view)
		if (variables) return variables
		if (documentPath(textDocument.uri)?.toLowerCase().endsWith('.css')) return null
		const open = await componentOf(textDocument.uri)
		const classes = open && classHover(open.document, position, open.filename, classesOf(open.project), open.project.componentSources(), await classSettingsFor(textDocument.uri), providersOf(open.project))
		if (classes) return classes
		const teleport = open && teleportHover(open.document, position, shadowedTagsOf(open.project, open.document.getText()))
		if (teleport) return teleport
		const special = open && specialTemplateHover(open.document, position)
		if (special) return special
		const typed = await withContext(textDocument.uri, (context) => hover(context, position), true)
		if (typed || !document) return typed
		return htmlHover(document, position) ?? cssHover(document, position) ?? null
	})
	connection.onDefinition(async ({ textDocument, position }) => {
		// A class in `class="…"` or `bind:class` goes to its selectors in <style> and the stylesheets.
		const variableDocument = (await variableSettingsFor(textDocument.uri)).definition === false ? undefined : await variableViewOf(textDocument.uri)
		const variables = variableDocument && cssVariableDefinition(variableDocument.document, position, variableDocument.view)
		if (variables) return variables
		if (documentPath(textDocument.uri)?.toLowerCase().endsWith('.css')) return null
		const open = await componentOf(textDocument.uri)
		const classes = open && classDefinition(open.document, position, open.filename, classesOf(open.project), open.project.componentSources(), await classSettingsFor(textDocument.uri))
		if (classes) return classes
		return withContext(textDocument.uri, (context) => definition(context, position), true)
	})
	connection.onDocumentLinks(({ textDocument }) => withContext(textDocument.uri, (context) => documentLinks(context), true))
	connection.languages.inlayHint.on(({ textDocument, range }) => withContext(textDocument.uri, (context) => inlayHints(context, range)))
	connection.onWorkspaceSymbol(({ query }) => {
		// The projects of the open files, and those of the workspace folders before any file opens.
		for (const folder of folders) {
			if (existsSync(join(folder, 'app', 'pages')) || existsSync(join(folder, 'meeko.config.ts'))) workspace.projectFor(join(folder, 'app', 'app.meeko'))
		}
		return workspaceSymbols(workspace.all(), query)
	})
	connection.languages.onLinkedEditingRange(({ textDocument, position }) => {
		const document = documents.get(textDocument.uri)
		const ranges = document && linkedEditingRanges(document, position)
		return ranges ? { ranges } : null
	})
	connection.onRequest(ClassProvidersRequest, async (params): Promise<ClassProvidersResult> => {
		const uri = params?.textDocument?.uri
		const filename = uri === undefined ? undefined : documentPath(uri)
		let providers: readonly ResolvedClassProvider[]
		if (uri !== undefined && filename?.endsWith('.meeko')) {
			const project = documentProject(uri, filename)
			await project.ready()
			providers = providersOf(project)
		} else if (filename !== undefined) providers = staticClassProviders(projectRoot(filename))
		else providers = mergeClassProviders(...workspace.all().map(providersOf), ...applicationRoots(folders, providerScanLimit).map(staticClassProviders))
		return { providers: providers.map(({ name, vscode, languages }) => ({ name, vscode: [...vscode], languages: [...languages] })) }
	})
	connection.onRequest(TagCompletionRequest, ({ textDocument, position }) => {
		const document = documents.get(textDocument.uri)
		return (document && tagCompletion(document, position)) ?? null
	})
	connection.onDocumentColor(({ textDocument }) => {
		const document = documents.get(textDocument.uri)
		return document ? documentColors(document) : []
	})
	connection.onColorPresentation(({ textDocument, color, range }) => {
		const document = documents.get(textDocument.uri)
		return document ? colorPresentations(document, color, range) : []
	})
	const renames = registerRename(connection, {
		documents,
		locate,
		documentPath,
		documentProject,
		projectOf: (filename) => (ignoredChange(filename, folders) || !projectCheckRoot(filename) ? undefined : workspace.projectFor(filename)),
		applicationRoot: (filename) => (ignoredChange(filename, folders) ? undefined : projectCheckRoot(filename)),
		linkedProject: (root, packages, application) => workspace.linkedProject(root, packages, application),
		releaseLinked: (keep) => workspace.releaseLinked(keep),
		projects: () => workspace.all(),
		folders: () => folders,
		capabilities: () => ({ renameFiles }),
		log,
	})
	connection.onReferences(async (params, token) => {
		const { textDocument, position, context: options } = params
		if ((await variableSettingsFor(textDocument.uri)).references !== false) {
			const variable = variableProjectOf(textDocument.uri, position)
			if (variable) return cssVariableReferences(variable.project, variable.document, position, options.includeDeclaration) ?? null
		}
		return renames.references(textDocument.uri, position, options.includeDeclaration, params, token)
	})
	connection.onPrepareRename(async ({ textDocument, position }) => {
		if ((await variableSettingsFor(textDocument.uri)).rename !== false) {
			const variable = variableProjectOf(textDocument.uri, position)
			if (variable) return prepareCssVariableRename(variable.project, variable.document, position) ?? null
		}
		return renames.prepareRename(textDocument.uri, position)
	})
	connection.onRenameRequest(async (params, token) => {
		const { textDocument, position, newName } = params
		if ((await variableSettingsFor(textDocument.uri)).rename !== false) {
			const variable = variableProjectOf(textDocument.uri, position)
			if (variable) return renameCssVariable(variable.project, variable.document, position, newName, versionedEdits) ?? null
		}
		return renames.rename(textDocument.uri, position, newName, params, token)
	})
	connection.onSignatureHelp(({ textDocument, position }) => withContext(textDocument.uri, (context) => signatureHelp(context, position)))
	connection.onDocumentSymbol(({ textDocument }) => withContext(textDocument.uri, (context) => documentSymbols(context)))
	connection.onFoldingRanges(({ textDocument }) => withContext(textDocument.uri, (context) => foldingRanges(context)))
	const openComponent = (uri: string): { document: TextDocument; filename: string } | undefined => {
		const document = documents.get(uri)
		const filename = documentPath(uri)
		return document && filename?.endsWith('.meeko') ? { document, filename } : undefined
	}
	/** Formatting does not wait for the project: an editor holds the save until it answers. */
	const formattingTarget = (uri: string): FormattingTarget | undefined => {
		const open = openComponent(uri)
		return open && { ...open, context: () => withContext(uri, (context) => context) }
	}
	const formatDocument = async ({ textDocument, options }: DocumentFormattingParams): Promise<TextEdit[] | null> => {
		const target = formattingTarget(textDocument.uri)
		// formatting() never rejects: a file that does not compile yields no edits.
		return target ? formatting(target, options, await formatSettingsFor(textDocument.uri), { trusted: workspace.options.trusted !== false, log }) : null
	}
	connection.onDocumentFormatting((params) => foreground.run(formatDocument(params)))
	registerEditorRequests(connection, {
		component: openComponent,
		formattingTarget,
		withContext,
		formatSettings: formatSettingsFor,
		environment: () => ({ trusted: workspace.options.trusted !== false, log }),
	})
	connection.onCodeAction(async ({ textDocument, range, context: request }) => {
		const compiled = await withContext(textDocument.uri, (context) => [
			...codeActions(context, range, request.diagnostics, { deleteFiles }, request.only),
			...propsReadActions(context, request.diagnostics),
			...createComponentActions(context, request.diagnostics, { createFiles }),
			...organizeImportsActions(context, request.only),
			...extractComponentActions(context, range, { createFiles, disabledActions }, request.only),
		])
		// A list without `each:as` and `{{ expr }}` do not compile: their fixes work on the text.
		const document = documents.get(textDocument.uri)
		const actions = [...(compiled ?? []), ...(document ? [...listItemActions(document, request.diagnostics), ...doubleBraceActions(document, request.diagnostics), ...cleanupActions(document, request.diagnostics), ...conditionalAliasActions(document, request.diagnostics), ...nativeFormActions(document, request.diagnostics)] : [])]
		const only = request.only
		return only?.length ? actions.filter((action) => action.kind !== undefined && only.some((kind) => action.kind === kind || action.kind!.startsWith(`${kind}.`))) : actions
	})
	connection.onCodeLens(({ textDocument }) => withContext(textDocument.uri, (context) => codeLenses(context), true))
	connection.onRequest(ComponentDropRequest, async ({ textDocument, position, file }) => {
		const dropped = documentPath(file)
		return dropped === undefined ? null : withContext(textDocument.uri, (context) => componentDrop(context, position, dropped))
	})
	connection.onRequest(ExecutionZonesRequest, ({ textDocument }) =>
		withContext(textDocument.uri, (context) => ({
			zones: executionZones(context.component, context.project.sourceRoots()).map((zone): ExecutionZoneItem => ({
				kind: zone.kind,
				reason: zone.reason,
				label: zone.label,
				detail: zone.detail,
				range: {
					start: { line: zone.startLine, character: 0 },
					end: { line: zone.endLine, character: context.document.getText({ start: { line: zone.endLine, character: 0 }, end: { line: zone.endLine + 1, character: 0 } }).replace(/\r?\n$|\r$/, '').length },
				},
			})),
		})),
	)
	connection.onRequest(ReactivityDependenciesRequest, ({ textDocument, position }) => withContext(textDocument.uri, (context) => reactivityDependencies(context, position)))
	/** Tokens of the whole document, cached per version: the full and range requests share them. */
	const documentTokens = async (uri: string): Promise<SemanticTokens> => {
		const empty: SemanticTokens = { data: [] }
		const document = documents.get(uri)
		if (!document) return empty
		const cached = semanticCache.get(uri)
		if (cached && cached.version === document.version) return cached.tokens
		const tokens = await withContext(uri, (context) => semanticTokens(context))
		if (!tokens) return empty
		if (documents.get(uri)?.version === document.version) semanticCache.set(uri, { version: document.version, tokens })
		return tokens
	}
	/** The last full or delta result sent per document: a delta request names it by its `resultId`. */
	const sentTokens = new Map<string, { resultId: string; data: number[] }>()
	let resultIds = 0
	const sent = (uri: string, tokens: SemanticTokens): SemanticTokens & { resultId: string } => {
		const resultId = String(++resultIds)
		sentTokens.set(uri, { resultId, data: tokens.data })
		return { resultId, data: tokens.data }
	}
	connection.languages.semanticTokens.on(async ({ textDocument }) => sent(textDocument.uri, await documentTokens(textDocument.uri)))
	connection.languages.semanticTokens.onDelta(async ({ textDocument, previousResultId }) => {
		const previous = sentTokens.get(textDocument.uri)
		const tokens = sent(textDocument.uri, await documentTokens(textDocument.uri))
		// An unknown result (another server, a restart) gets the whole document.
		if (previous?.resultId !== previousResultId) return tokens
		return { resultId: tokens.resultId, edits: semanticTokensEdits(previous.data, tokens.data) }
	})
	connection.languages.semanticTokens.onRange(async ({ textDocument, range }) => semanticTokensInRange(await documentTokens(textDocument.uri), range))

	// Pending checks are cancelled and running project checks are awaited, not abandoned: they
	// load configuration and write under `.meeko/`, so after the reply nothing touches the workspace.
	connection.onShutdown(async () => {
		stopped = true
		for (const timer of [...timers.values(), ...contractTimers.values()]) clearTimeout(timer)
		timers.clear()
		contractTimers.clear()
		await Promise.allSettled([...contractRuns.values(), warming])
		workspace.dispose()
		for (const entry of virtualProjects.values()) entry.project.dispose()
		virtualProjects.clear()
	})

	documents.listen(connection)
}

/**
 * Arranca el servidor en el proceso actual. Acepta `--stdio` o `--node-ipc`, además de
 * `--socket=<puerto>` y `--pipe=<nombre>`.
 */
export function runLanguageServer(argv: readonly string[]): boolean {
	const transport = argv.find((argument) => transports.includes(argument) || argument.startsWith('--socket=') || argument.startsWith('--pipe='))
	if (!transport) {
		process.stderr.write('Uso: meeko lsp --stdio | --node-ipc | --socket=<puerto> | --pipe=<nombre>\n')
		process.exitCode = 1
		return false
	}
	const connection = transport === '--stdio' ? createConnection(process.stdin, process.stdout) : createConnection()
	// stdout carries the protocol; route stray console output to the client log. Output that comes
	// after the client closed the connection (a module still running) is dropped, never thrown.
	const forward =
		(level: 'log' | 'info' | 'warn' | 'error') =>
		(...values: unknown[]): void => {
			try {
				connection.console[level](values.map(String).join(' '))
			} catch {
				/* The connection is closed. */
			}
		}
	console.log = forward('log')
	console.info = forward('info')
	console.warn = forward('warn')
	console.error = forward('error')
	console.debug = console.log
	startLanguageServer(connection)
	connection.listen()
	return true
}
