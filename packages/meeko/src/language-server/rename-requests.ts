import type { Location, Position, TextDocuments, WorkspaceEdit } from 'vscode-languageserver/node'

import { fileURLToPath } from 'node:url'
import { TextDocument } from 'vscode-languageserver-textdocument'
import { ResponseError } from 'vscode-languageserver/node'

import type { FeatureContext, LocatedDocument } from './features'
import type { MeekoProject } from './project'
import type { RenameCapabilities } from './rename'

import { prepareRename, references, rename } from './rename'

/** Un módulo abierto en el editor con cambios sin guardar, que el servidor no recibe de otra forma. */
export interface UnsavedDocument {
	readonly uri: string
	readonly text: string
}

/** Lo que las peticiones de renombrado necesitan del servidor. */
export interface RenameHost {
	readonly documents: TextDocuments<TextDocument>
	readonly locate: (filename: string) => LocatedDocument | undefined
	/** Ruta de un documento abierto, también la de uno virtual. */
	readonly documentPath: (uri: string) => string | undefined
	readonly documentProject: (uri: string, filename: string) => MeekoProject
	readonly capabilities: () => RenameCapabilities
	readonly log: (message: string) => void
}

/** Manejadores de las peticiones estándar que comparten posición con otras funciones del servidor. */
export interface RenameHandlers {
	references(uri: string, position: Position, includeDeclaration: boolean, params: object): Promise<Location[] | null>
	prepareRename(uri: string, position: Position): Promise<ReturnType<typeof prepareRename> | null>
	rename(uri: string, position: Position, newName: string, params: object): Promise<WorkspaceEdit | null>
}

function filePath(uri: string): string | undefined {
	if (!uri.startsWith('file:')) return undefined
	try {
		return fileURLToPath(uri)
	} catch {
		return undefined
	}
}

/** Los manejadores de referencias y renombrado de un `.meeko`. */
export function renameHandlers(host: RenameHost): RenameHandlers {
	const { documents } = host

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

	return {
		references: (uri, position, includeDeclaration, params) => inComponent(uri, params, (context) => references(context, position, includeDeclaration)),
		prepareRename: (uri, position) => inComponent(uri, {}, (context) => prepareRename(context, position, host.capabilities())),
		rename: (uri, position, newName, params) => inComponent(uri, params, (context) => rename(context, position, newName, host.capabilities())?.edit),
	}
}
