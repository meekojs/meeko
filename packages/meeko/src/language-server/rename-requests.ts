import type { Connection, Location, Position, RenameFilesParams, RequestHandler, TextDocumentIdentifier, TextDocuments, TextEdit, WorkspaceEdit } from 'vscode-languageserver/node'

import { existsSync, statSync } from 'node:fs'
import { dirname, extname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { TextDocument } from 'vscode-languageserver-textdocument'
import { LSPErrorCodes, RequestType, ResponseError } from 'vscode-languageserver/node'

import type { FeatureContext, LocatedDocument } from './features'
import type { FileMove, TextChange } from './file-rename'
import type { MeekoProject } from './project'
import type { ProgramPosition, RenameCapabilities, RenameResult } from './rename'

import { fileMoveChanges, textEdits } from './file-rename'
import { t } from './l10n'
import { pathKey } from './project'
import { declarationAt, prepareRename, programPosition, references, rename, scriptReferences, scriptRename } from './rename'

/** Un módulo abierto en el editor con cambios sin guardar, que el servidor no recibe de otra forma. */
export interface UnsavedDocument {
	readonly uri: string
	readonly text: string
}

/** Parámetros comunes a las peticiones sobre un módulo `.ts`. */
interface ScriptParams {
	readonly textDocument: TextDocumentIdentifier
	readonly position: Position
	/** Los `.ts` y `.js` del workspace con cambios sin guardar; valen sólo para esta petición. */
	readonly documents?: readonly UnsavedDocument[]
}

/**
 * `meeko/scriptReferences`: las referencias que TypeScript no da de lo que hay en una posición de un
 * `.ts` del proyecto, para sumarlas a las suyas sin repetir ninguna. Son las de los `.meeko` y, según
 * de dónde se parta, las de los `.ts` que usan el nombre por autoimport (desde la declaración o un
 * import explícito) o la declaración y los imports explícitos (desde un uso por autoimport).
 */
export const ScriptReferencesRequest = new RequestType<ScriptParams & { readonly context: { readonly includeDeclaration: boolean } }, Location[] | null, void>('meeko/scriptReferences')

/**
 * `meeko/scriptRename`: todas las ediciones, de `.ts` y de `.meeko`, de renombrar lo que hay en una
 * posición de un `.ts`. `null` sólo si el renombrado de TypeScript sería completo: ningún `.meeko`
 * cambia y todos los módulos importan el nombre de forma explícita.
 */
export const ScriptRenameRequest = new RequestType<ScriptParams & { readonly newName: string }, WorkspaceEdit | null, void>('meeko/scriptRename')

/** Archivos y carpetas cuyo cambio de ruta puede afectar a un `.meeko`. */
export const willRenameFilters = [
	{ scheme: 'file', pattern: { glob: '**/*.{meeko,ts,mts,js,mjs}', matches: 'file' as const } },
	{ scheme: 'file', pattern: { glob: '**/*', matches: 'folder' as const } },
]

/** Lo que las peticiones de renombrado necesitan del servidor. */
export interface RenameHost {
	readonly documents: TextDocuments<TextDocument>
	readonly locate: (filename: string) => LocatedDocument | undefined
	/** Ruta de un documento abierto, también la de uno virtual. */
	readonly documentPath: (uri: string) => string | undefined
	readonly documentProject: (uri: string, filename: string) => MeekoProject
	/** El proyecto Meeko de un archivo del disco; `undefined` si no es de ninguna aplicación. */
	readonly projectOf: (filename: string) => MeekoProject | undefined
	/** Los proyectos ya abiertos. */
	readonly projects: () => readonly MeekoProject[]
	/** Las carpetas del workspace. */
	readonly folders: () => readonly string[]
	readonly capabilities: () => RenameCapabilities
	readonly log: (message: string) => void
}

/** Manejadores de las peticiones estándar que comparten posición con otras funciones del servidor. */
export interface RenameHandlers {
	references(uri: string, position: Position, includeDeclaration: boolean, params: object): Promise<Location[] | null>
	prepareRename(uri: string, position: Position): Promise<ReturnType<typeof prepareRename> | null>
	rename(uri: string, position: Position, newName: string, params: object): Promise<WorkspaceEdit | null>
}

/** Un renombrado de componente ya enviado, para reconocerlo cuando el cliente anuncie su archivo. */
interface IssuedRename {
	readonly move: FileMove
	/** Texto de cada archivo con la edición aplicada. */
	readonly expected: ReadonlyMap<string, string>
}

function filePath(uri: string): string | undefined {
	if (!uri.startsWith('file:')) return undefined
	try {
		return fileURLToPath(uri)
	} catch {
		return undefined
	}
}

/** Registra `meeko/scriptReferences`, `meeko/scriptRename` y `workspace/willRenameFiles`. */
export function registerRename(connection: Connection, host: RenameHost): RenameHandlers {
	const { documents } = host
	let issued: IssuedRename | undefined

	/** Unsaved modules: those the client sends, also as an extra parameter of a standard request, and those open here. */
	const unsavedModules = (params: object): { filename: string; text: string }[] => {
		const sent = (params as { documents?: unknown }).documents
		const open = documents.all().map((document) => ({ uri: document.uri, text: document.getText() }))
		return [...open, ...(Array.isArray(sent) ? (sent as UnsavedDocument[]) : [])].flatMap(({ uri, text }) => {
			const filename = typeof uri === 'string' && typeof text === 'string' ? filePath(uri) : undefined
			return filename && /\.[cm]?[jt]sx?$/.test(filename) ? [{ filename, text }] : []
		})
	}

	/** Runs on a project whose open components and unsaved modules have the text of the editor. */
	const run = async <T>(project: MeekoProject, params: object, action: (locate: RenameHost['locate']) => T | undefined): Promise<T | null> => {
		const lent: string[] = []
		try {
			return (
				(await project.withUnsaved(unsavedModules(params), () => {
					// Another open component may still wait for its check to reach the project.
					for (const document of documents.all()) {
						const filename = host.documentPath(document.uri)
						if (!filename?.endsWith('.meeko')) continue
						const own = host.documentProject(document.uri, filename) === project
						if (!own && !project.includes(filename)) continue
						project.setDocument(filename, document.getText())
						if (!own) lent.push(filename)
					}
					return action((filename) => {
						const located = host.locate(filename)
						const text = located && !filename.endsWith('.meeko') ? project.sourceText(filename) : undefined
						return located && text !== undefined && text !== located.document.getText() ? { uri: located.uri, document: TextDocument.create(located.uri, located.document.languageId, located.document.version, text) } : located
					})
				})) ?? null
			)
		} finally {
			// A document only reaches its own project as it changes: here it would keep this text.
			for (const filename of lent) project.closeDocument(filename)
		}
	}

	/** What to answer when something fails that is not a refusal, which explains itself to the user. */
	const onFailure =
		<T>(answer: (message: string) => T) =>
		(error: unknown): T => {
			if (error instanceof ResponseError) throw error
			host.log(error instanceof Error ? (error.stack ?? error.message) : String(error))
			return answer(error instanceof Error ? error.message : String(error))
		}
	const nothing = onFailure(() => null)
	/** For a rename, `null` means that there is nothing to change or, in a module, that TypeScript changes it all. */
	const rejected = onFailure((message): never => {
		throw new ResponseError(LSPErrorCodes.RequestFailed, t('Could not rename: {0}', message))
	})

	/** The applications of the workspace that use a project as a layer, which contain it: the outermost first. */
	const applicationsOf = async ({ root }: MeekoProject): Promise<MeekoProject[]> => {
		const found: MeekoProject[] = []
		for (let folder = dirname(root); folder !== dirname(folder) && host.folders().some((item) => `${pathKey(folder)}/`.startsWith(`${pathKey(item)}/`)); folder = dirname(folder)) {
			const project = existsSync(join(folder, 'package.json')) ? host.projectOf(join(folder, 'package.json')) : undefined
			await project?.ready()
			if (project?.sourceRoots().some((source) => pathKey(source) === pathKey(root))) found.unshift(project)
		}
		return found
	}

	/**
	 * Runs on the outermost application where the position names the same as in its own project: a
	 * layer does not know who uses it. It may name something else there, if the application has a
	 * component with that name, or only there, if the application declares it.
	 */
	const runShared = async <T>(own: MeekoProject, params: object, positionIn: (project: MeekoProject, locate: RenameHost['locate']) => ProgramPosition | undefined, action: (project: MeekoProject, locate: RenameHost['locate']) => T | undefined): Promise<T | null> => {
		const applications = await applicationsOf(own)
		const declaration = applications.length ? await run(own, params, (locate) => declarationAt(positionIn(own, locate))) : null
		for (const project of applications) {
			const found = await run(project, params, (locate) => {
				const named = declarationAt(positionIn(project, locate))
				return named !== undefined && (declaration === null || named === declaration) ? { answer: action(project, locate) } : undefined
			})
			if (found) return found.answer ?? null
		}
		return run(own, params, (locate) => action(own, locate))
	}

	const inComponent = async <T>(uri: string, position: Position, params: object, action: (context: FeatureContext) => T | undefined): Promise<T | null> => {
		const filename = host.documentPath(uri)
		if (!documents.get(uri) || !filename?.endsWith('.meeko')) return null
		const contextIn = (project: MeekoProject, locate: RenameHost['locate']): FeatureContext | undefined => {
			const document = documents.get(uri)
			const component = document && project.component(filename)
			return document && component && { project, component, document, locate }
		}
		return runShared(
			host.documentProject(uri, filename),
			params,
			(project, locate) => {
				const context = contextIn(project, locate)
				return context && programPosition(context, position).at
			},
			(project, locate) => {
				const context = contextIn(project, locate)
				return context && action(context)
			},
		)
	}

	const inScript = async <T>(params: ScriptParams, action: (position: ProgramPosition) => T | undefined): Promise<T | null> => {
		const filename = filePath(params.textDocument.uri)
		const own = filename && /\.[cm]?tsx?$/.test(filename) ? host.projectOf(filename) : undefined
		if (!filename || !own?.owns(filename)) return null
		const positionIn = (project: MeekoProject, locate: RenameHost['locate']): ProgramPosition | undefined => {
			const document = locate(filename)?.document
			if (!document) return undefined
			project.includeModules((_, file) => pathKey(file) === pathKey(filename))
			// Reading the program first: it tells how many characters the autoimports add.
			project.service.getProgram()
			return { project, locate, fileName: filename.replaceAll('\\', '/'), offset: document.offsetAt(params.position) + project.autoImportOffset(filename) }
		}
		return runShared(own, params, positionIn, (project, locate) => {
			const position = positionIn(project, locate)
			return position && action(position)
		})
	}

	const issue = (result: RenameResult | undefined, locate: RenameHost['locate']): WorkspaceEdit | undefined => {
		if (result?.component) {
			const { move, changes } = result.component
			const expected = new Map<string, string>()
			for (const [filename, list] of changes) {
				const target = textEdits({ locate }, filename, list)
				if (target) expected.set(filename, TextDocument.applyEdits(locate(filename)!.document, target.edits))
			}
			issued = { move, expected }
		}
		return result?.edit
	}

	/**
	 * VS Code also sends `workspace/willRenameFiles` for the file that a rename edit moves:
	 * `onWillRenameFiles` fires "from the explorer, and from the workspace.applyEdit-api" (its
	 * vscode.d.ts), and the rename provider applies its edit through the same bulk edit service,
	 * whose rename operation runs the file participants. By then the text edits are applied and
	 * nothing is left to change; the `.ts` ones may still be unsaved, so reading them from the disk
	 * would edit them twice. A rename that failed or was discarded in the preview changed no file: a
	 * later move is then answered as any other.
	 */
	const alreadyApplied = (moves: readonly FileMove[], params: object): boolean => {
		const last = issued
		if (!last || moves.length !== 1 || pathKey(moves[0]!.from) !== pathKey(last.move.from) || pathKey(moves[0]!.to) !== pathKey(last.move.to)) return false
		issued = undefined
		const unsaved = new Map(unsavedModules(params).map(({ filename, text }) => [pathKey(filename), text]))
		if ([...last.expected].some(([filename, text]) => (unsaved.get(pathKey(filename)) ?? host.locate(filename)?.document.getText()) === text)) return true
		// The editor opens the components that it edits. Only a client that sends its unsaved modules lets the server see the other files.
		return !('documents' in params) && ![...last.expected.keys()].some((filename) => filename.endsWith('.meeko'))
	}

	const willRename: RequestHandler<RenameFilesParams, WorkspaceEdit | null, never> = async (params) => {
		const moves = params.files.flatMap(({ oldUri, newUri }): FileMove[] => {
			const from = filePath(oldUri)
			const to = filePath(newUri)
			if (!from || !to || !(/^\.(?:meeko|[cm]?[jt]s)$/.test(extname(from)) || statSync(from, { throwIfNoEntry: false })?.isDirectory())) return []
			return [{ from: from.replace(/[\\/]$/, ''), to: to.replace(/[\\/]$/, '') }]
		})
		if (!moves.length || alreadyApplied(moves, params)) return null
		const owners = moves.flatMap(({ from }) => host.projectOf(from) ?? [])
		// An application knows more about its layer than the layer itself: its edits go first.
		const projects = new Set([...(await Promise.all(owners.map(applicationsOf))).flat(), ...owners, ...host.projects()])
		const changes: Record<string, TextEdit[]> = {}
		for (const project of projects) {
			await run(project, params, (locate) => {
				const { changes: found, failure } = fileMoveChanges(project, moves)
				if (failure !== undefined) host.log(t('{0}: the component tags were not renamed: {1}', project.root, failure))
				for (const [filename, list] of found) {
					const target = textEdits({ locate }, filename, list as readonly TextChange[])
					if (target) changes[target.uri] ??= target.edits
				}
			}).catch(nothing)
		}
		return Object.keys(changes).length ? { changes } : null
	}
	connection.workspace.onWillRenameFiles(willRename)
	connection.onRequest(ScriptReferencesRequest, (params) => inScript(params, (position) => scriptReferences(position, params.context.includeDeclaration)).catch(nothing))
	connection.onRequest(ScriptRenameRequest, (params) => inScript(params, (position) => issue(scriptRename(position, params.newName, host.capabilities()), position.locate)).catch(rejected))

	return {
		references: (uri, position, includeDeclaration, params) => inComponent(uri, position, params, (context) => references(context, position, includeDeclaration)).catch(nothing),
		prepareRename: (uri, position) => inComponent(uri, position, {}, (context) => prepareRename(context, position, host.capabilities())).catch(nothing),
		rename: (uri, position, newName, params) => inComponent(uri, position, params, (context) => issue(rename(context, position, newName, host.capabilities()), context.locate)).catch(rejected),
	}
}
