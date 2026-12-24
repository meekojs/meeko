import type { Connection, Location, Position, RenameFilesParams, RequestHandler, TextDocumentIdentifier, TextDocuments, TextEdit, WorkspaceEdit } from 'vscode-languageserver/node'

import { statSync } from 'node:fs'
import { extname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { TextDocument } from 'vscode-languageserver-textdocument'
import { RequestType, ResponseError } from 'vscode-languageserver/node'

import type { FeatureContext, LocatedDocument } from './features'
import type { FileMove, TextChange } from './file-rename'
import type { MeekoProject } from './project'
import type { ProgramPosition, RenameCapabilities, RenameResult } from './rename'

import { fileMoveChanges, textEdits } from './file-rename'
import { t } from './l10n'
import { pathKey } from './project'
import { prepareRename, references, rename, scriptReferences, scriptRename } from './rename'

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
	/** Texto de cada `.meeko` con la edición aplicada, por URI. */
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
		try {
			return (
				(await project.withUnsaved(unsavedModules(params), () => {
					// Another open component may still wait for its check to reach the project.
					for (const document of documents.all()) {
						const filename = host.documentPath(document.uri)
						if (filename?.endsWith('.meeko') && host.documentProject(document.uri, filename) === project) project.setDocument(filename, document.getText())
					}
					return action((filename) => {
						const located = host.locate(filename)
						const text = located && !filename.endsWith('.meeko') ? project.sourceText(filename) : undefined
						return located && text !== undefined && text !== located.document.getText() ? { uri: located.uri, document: TextDocument.create(located.uri, located.document.languageId, located.document.version, text) } : located
					})
				})) ?? null
			)
		} catch (error) {
			// A refusal explains itself to the user; anything else is a failure of the server.
			if (error instanceof ResponseError) throw error
			host.log(`${project.root}: ${error instanceof Error ? (error.stack ?? error.message) : String(error)}`)
			return null
		}
	}

	const inComponent = async <T>(uri: string, params: object, action: (context: FeatureContext) => T | undefined): Promise<T | null> => {
		const filename = host.documentPath(uri)
		if (!documents.get(uri) || !filename?.endsWith('.meeko')) return null
		const project = host.documentProject(uri, filename)
		return run(project, params, (locate) => {
			const document = documents.get(uri)
			const component = document && project.component(filename)
			return document && component ? action({ project, component, document, locate }) : undefined
		})
	}

	const inScript = async <T>(params: ScriptParams, action: (position: ProgramPosition) => T | undefined): Promise<T | null> => {
		const filename = filePath(params.textDocument.uri)
		const project = filename && /\.[cm]?tsx?$/.test(filename) ? host.projectOf(filename) : undefined
		if (!filename || !project?.owns(filename)) return null
		return run(project, params, (locate) => {
			const document = locate(filename)?.document
			if (!document) return undefined
			project.includeModules((_, file) => pathKey(file) === pathKey(filename))
			// Reading the program first: it tells how many characters the autoimports add.
			project.service.getProgram()
			return action({ project, locate, fileName: filename.replaceAll('\\', '/'), offset: document.offsetAt(params.position) + project.autoImportOffset(filename) })
		})
	}

	const issue = (result: RenameResult | undefined, locate: RenameHost['locate']): WorkspaceEdit | undefined => {
		if (result?.component) {
			const { move, changes } = result.component
			const expected = new Map<string, string>()
			for (const [filename, list] of changes) {
				const target = filename.endsWith('.meeko') ? textEdits({ locate }, filename, list) : undefined
				if (target) expected.set(target.uri, TextDocument.applyEdits(locate(filename)!.document, target.edits))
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
	 * would edit them twice. A rename that the user discarded in the preview leaves the open
	 * components as they were: a later move of the same file is then answered as any other.
	 */
	const alreadyApplied = (moves: readonly FileMove[]): boolean => {
		const last = issued
		if (!last || moves.length !== 1 || pathKey(moves[0]!.from) !== pathKey(last.move.from) || pathKey(moves[0]!.to) !== pathKey(last.move.to)) return false
		issued = undefined
		const open = [...last.expected].flatMap(([uri, text]) => {
			const document = documents.get(uri)
			return document ? [document.getText() === text] : []
		})
		return !open.length || open.includes(true)
	}

	const willRename: RequestHandler<RenameFilesParams, WorkspaceEdit | null, never> = async (params) => {
		const moves = params.files.flatMap(({ oldUri, newUri }): FileMove[] => {
			const from = filePath(oldUri)
			const to = filePath(newUri)
			if (!from || !to || !(/^\.(?:meeko|[cm]?[jt]s)$/.test(extname(from)) || statSync(from, { throwIfNoEntry: false })?.isDirectory())) return []
			return [{ from: from.replace(/[\\/]$/, ''), to: to.replace(/[\\/]$/, '') }]
		})
		if (!moves.length || alreadyApplied(moves)) return null
		const projects = new Set([...moves.flatMap(({ from }) => host.projectOf(from) ?? []), ...host.projects()])
		const changes: Record<string, TextEdit[]> = {}
		for (const project of projects) {
			await run(project, params, (locate) => {
				const { changes: found, failure } = fileMoveChanges(project, moves)
				if (failure !== undefined) host.log(t('{0}: the component tags were not renamed: {1}', project.root, failure))
				for (const [filename, list] of found) {
					const target = textEdits({ locate }, filename, list as readonly TextChange[])
					if (target) changes[target.uri] ??= target.edits
				}
			})
		}
		return Object.keys(changes).length ? { changes } : null
	}
	connection.workspace.onWillRenameFiles(willRename)
	connection.onRequest(ScriptReferencesRequest, (params) => inScript(params, (position) => scriptReferences(position, params.context.includeDeclaration)))
	connection.onRequest(ScriptRenameRequest, (params) => inScript(params, (position) => issue(scriptRename(position, params.newName, host.capabilities()), position.locate)))

	return {
		references: (uri, position, includeDeclaration, params) => inComponent(uri, params, (context) => references(context, position, includeDeclaration)),
		prepareRename: (uri, position) => inComponent(uri, {}, (context) => prepareRename(context, position, host.capabilities())),
		rename: (uri, position, newName, params) => inComponent(uri, params, (context) => issue(rename(context, position, newName, host.capabilities()), context.locate)),
	}
}
