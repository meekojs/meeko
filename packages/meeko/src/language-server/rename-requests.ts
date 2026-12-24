import type { Connection, Location, Position, RenameFilesParams, RequestHandler, TextDocumentIdentifier, TextDocuments, TextEdit, WorkspaceEdit } from 'vscode-languageserver/node'

import { existsSync, statSync } from 'node:fs'
import { dirname, extname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { TextDocument } from 'vscode-languageserver-textdocument'
import { LSPErrorCodes, RequestType, ResponseError } from 'vscode-languageserver/node'

import type { FeatureContext, LocatedDocument } from './features'
import type { FileMove, TextChange } from './file-rename'
import type { LinkedPackage, MeekoProject } from './project'
import type { ProgramPosition, RenameCapabilities, RenameResult, SharedName, SharedPackage } from './rename'

import { fileMoveChanges, textEdits } from './file-rename'
import { t } from './l10n'
import { pathKey } from './project'
import { declarationAt, mergeEdits, modulePosition, prepareRename, programPosition, references, referencesToShared, rename, renameShared, scriptReferences, scriptRename, sharedComponent, sharedNameAt } from './rename'
import { packageMentions, packageName, packageRoot, packageUsers, workspacePackages } from './workspace-packages'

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
	/** Un proyecto para un paquete que no es de Meeko; lo cierra quien lo pide. */
	readonly temporaryProject: (root: string) => MeekoProject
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

/** La respuesta de un proyecto y el nombre al que se refiere, si pueden usarlo otros paquetes. */
interface Named<T> {
	readonly answer: T | undefined
	readonly shared: SharedName | undefined
}

/** El código de otros paquetes que usa un nombre. */
interface NameUsers {
	readonly from: SharedPackage
	/** Las aplicaciones, con el paquete que lo declara como parte de cada una. */
	readonly applications: readonly { readonly project: MeekoProject; readonly link: LinkedPackage }[]
	/** Los demás paquetes, que se suman al que lo declara. */
	readonly modules: readonly LinkedPackage[]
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
	const run = async <T>(project: MeekoProject, params: object, action: (locate: RenameHost['locate']) => T | undefined, packages: readonly LinkedPackage[] = []): Promise<T | null> => {
		const lent: string[] = []
		try {
			return (
				(await project.withUnsaved(
					unsavedModules(params),
					() => {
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
					},
					packages,
				)) ?? null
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

	/** The text of the open files, by path key. */
	const openTexts = (params: object): Map<string, string> => {
		const components = documents.all().flatMap((document) => {
			const filename = host.documentPath(document.uri)
			return filename?.endsWith('.meeko') ? [{ filename, text: document.getText() }] : []
		})
		return new Map([...components, ...unsavedModules(params)].map(({ filename, text }) => [pathKey(filename), text]))
	}

	/** Who uses a name outside its package and the applications that contain it, whose code already takes part. */
	const usersOf = async (own: MeekoProject, { filename, words }: SharedName, params: object): Promise<NameUsers | undefined> => {
		const root = packageRoot(filename)
		if (root === undefined) return undefined
		const owner = pathKey(root) === pathKey(own.root) ? own : host.projectOf(filename)
		const inside = new Set([root, own.root, ...(owner ? await applicationsOf(owner) : []).map((project) => project.root)].map(pathKey))
		const packages = workspacePackages(host.folders())
		const texts = openTexts(params)
		const applications: { project: MeekoProject; link: LinkedPackage }[] = []
		const modules: LinkedPackage[] = []
		for (const { root: folder, link } of packageUsers(root, packages, host.projects())) {
			if (inside.has(pathKey(folder))) continue
			const project = host.projectOf(join(folder, 'package.json'))
			if (!packageMentions(folder, words, texts, { nested: project !== undefined })) continue
			if (project) applications.push({ project, link })
			else modules.push({ root: folder, links: [] })
		}
		if (!applications.length && !modules.length) return undefined
		const republished = (file: string): boolean => {
			const folder = packageRoot(file)
			return folder !== undefined && packageUsers(folder, packages, []).length > 0
		}
		return { from: { root, name: packageName(root), republished }, applications, modules }
	}

	/** Completes a rename with the edits of the other packages that use the name. */
	const renameEverywhere = async (own: MeekoProject, params: object, named: Named<RenameResult> | null, newName: string): Promise<RenameResult | undefined> => {
		const { answer, shared } = named ?? {}
		const move = answer?.component?.move
		// A component that keeps its name moves nothing.
		const users = shared && (shared.start !== undefined || move) ? await usersOf(own, shared, params) : undefined
		if (!shared || !users) return answer
		const { from, applications, modules } = users
		const next = answer?.newName ?? newName
		let edit = answer?.edit
		const add = async (project: MeekoProject, packages: readonly LinkedPackage[]): Promise<void> => {
			const found = await run(project, params, (locate) => renameShared({ project, locate }, shared, from, next, move), packages)
			if (found) edit = edit ? mergeEdits(edit, found) : found
		}
		// Without an answer, that of TypeScript was enough for this package: now its edits are needed too.
		if (modules.length || !answer) await add(own, modules)
		for (const { project, link } of applications) await add(project, [link])
		return edit && { ...answer, edit }
	}

	/** Completes the references with those of the other packages that use the name. */
	const referencesEverywhere = async (own: MeekoProject, params: object, named: Named<Location[]> | null, includeDeclaration: boolean, script: boolean): Promise<Location[] | null> => {
		const { answer, shared } = named ?? {}
		const users = shared && (await usersOf(own, shared, params))
		if (!shared || !users) return answer ?? null
		const found = [...(answer ?? [])]
		for (const { project, packages } of [...(users.modules.length ? [{ project: own, packages: users.modules }] : []), ...users.applications.map(({ project, link }) => ({ project, packages: [link] }))]) {
			found.push(...((await run(project, params, (locate) => referencesToShared({ project, locate }, shared, includeDeclaration, script), packages)) ?? []))
		}
		return [...new Map(found.map((location) => [`${location.uri}:${JSON.stringify(location.range)}`, location])).values()]
	}

	const sharedIn = (context: FeatureContext, position: Position): SharedName | undefined => {
		const { at, tag } = programPosition(context, position)
		if (tag?.file) return context.project.owns(tag.file) ? sharedComponent(context, tag.file) : undefined
		return at && sharedNameAt(at)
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

	/** If a component of the applications that use a package has the word at a position of one of its modules. */
	const usedByComponents = (root: string, filename: string, params: ScriptParams): boolean => {
		const texts = openTexts(params)
		const document = host.locate(filename)?.document
		const text = texts.get(pathKey(filename)) ?? document?.getText()
		if (!document || text === undefined) return false
		const offset = TextDocument.create(document.uri, document.languageId, 0, text).offsetAt(params.position)
		const word = `${/[\w$]*$/.exec(text.slice(0, offset))![0]}${/^[\w$]*/.exec(text.slice(offset))![0]}`
		return word !== '' && packageUsers(root, workspacePackages(host.folders()), host.projects()).some((user) => host.projectOf(join(user.root, 'package.json')) && packageMentions(user.root, [word], texts, { nested: true, only: '.meeko' }))
	}

	/** Runs on the project of a module; one of a package that is not of Meeko only counts if a component may use the name. */
	const inScript = async <T, R>(params: ScriptParams, action: (position: ProgramPosition) => T | undefined, complete: (own: MeekoProject, named: Named<T> | null) => Promise<R | null | undefined>, inComponents: (answer: R) => boolean): Promise<R | null> => {
		const filename = filePath(params.textDocument.uri)
		if (!filename || !/\.[cm]?tsx?$/.test(filename)) return null
		const project = host.projectOf(filename)
		const root = project ? undefined : packageRoot(filename)
		if (project ? !project.owns(filename) : root === undefined || !usedByComponents(root, filename, params)) return null
		const own = project ?? host.temporaryProject(root!)
		const positionIn = (target: MeekoProject, locate: RenameHost['locate']): ProgramPosition | undefined => {
			const document = locate(filename)?.document
			return document && modulePosition({ project: target, locate }, filename, document.offsetAt(params.position))
		}
		try {
			const named = await runShared(own, params, positionIn, (target, locate): Named<T> | undefined => {
				const position = positionIn(target, locate)
				return position && { answer: action(position), shared: sharedNameAt(position) }
			})
			const answer = (await complete(own, named)) ?? null
			return project || (answer !== null && inComponents(answer)) ? answer : null
		} finally {
			if (!project) own.dispose()
		}
	}

	const issue = (result: RenameResult | undefined, locate: RenameHost['locate']): RenameResult | undefined => {
		if (result?.component) {
			const { move, changes } = result.component
			const expected = new Map<string, string>()
			for (const [filename, list] of changes) {
				const target = textEdits({ locate }, filename, list)
				if (target) expected.set(filename, TextDocument.applyEdits(locate(filename)!.document, target.edits))
			}
			issued = { move, expected }
		}
		return result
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
		const applications = (await Promise.all(owners.map(applicationsOf))).flat()
		const packages = owners.length ? workspacePackages(host.folders()) : []
		/** The packages of the moved files that each other project uses through a link. */
		const links = new Map<MeekoProject, LinkedPackage[]>()
		for (const { root } of new Set(owners)) {
			for (const user of packageUsers(root, packages, host.projects())) {
				const project = host.projectOf(join(user.root, 'package.json'))
				if (project) links.set(project, [...(links.get(project) ?? []), user.link])
			}
		}
		const projects = new Set([...applications, ...links.keys(), ...owners, ...host.projects()])
		const changes: Record<string, TextEdit[]> = {}
		for (const project of projects) {
			await run(
				project,
				params,
				(locate) => {
					const { changes: found, failure } = fileMoveChanges(project, moves)
					if (failure !== undefined) host.log(t('{0}: the component tags were not renamed: {1}', project.root, failure))
					for (const [filename, list] of found) {
						const target = textEdits({ locate }, filename, list as readonly TextChange[])
						if (target) changes[target.uri] ??= target.edits
					}
				},
				links.get(project),
			).catch(nothing)
		}
		return Object.keys(changes).length ? { changes } : null
	}
	connection.workspace.onWillRenameFiles(willRename)
	connection.onRequest(ScriptReferencesRequest, (params) => {
		const { includeDeclaration } = params.context
		return inScript(
			params,
			(position) => scriptReferences(position, includeDeclaration),
			(own, named) => referencesEverywhere(own, params, named, includeDeclaration, true),
			(found) => found.some(({ uri }) => uri.endsWith('.meeko')),
		).catch(nothing)
	})
	connection.onRequest(ScriptRenameRequest, (params) =>
		inScript(
			params,
			(position) => issue(scriptRename(position, params.newName, host.capabilities()), position.locate),
			async (own, named) => (await renameEverywhere(own, params, named, params.newName))?.edit,
			({ changes, documentChanges }) => documentChanges !== undefined || Object.keys(changes ?? {}).some((uri) => uri.endsWith('.meeko')),
		).catch(rejected),
	)

	/** Runs on a component and completes the answer with the other packages that use the name. */
	const inComponentAndUsers = async <T, R>(uri: string, position: Position, params: object, action: (context: FeatureContext) => T | undefined, complete: (own: MeekoProject, named: Named<T> | null) => Promise<R>): Promise<R> => {
		const named = await inComponent(uri, position, params, (context): Named<T> => ({ answer: action(context), shared: sharedIn(context, position) }))
		return complete(host.documentProject(uri, host.documentPath(uri) ?? ''), named)
	}

	return {
		references: (uri, position, includeDeclaration, params) =>
			inComponentAndUsers(
				uri,
				position,
				params,
				(context) => references(context, position, includeDeclaration),
				(own, named) => referencesEverywhere(own, params, named, includeDeclaration, false),
			).catch(nothing),
		prepareRename: (uri, position) => inComponent(uri, position, {}, (context) => prepareRename(context, position, host.capabilities())).catch(nothing),
		rename: (uri, position, newName, params) =>
			inComponentAndUsers(
				uri,
				position,
				params,
				(context) => issue(rename(context, position, newName, host.capabilities()), context.locate),
				async (own, named) => (await renameEverywhere(own, params, named, newName))?.edit ?? null,
			).catch(rejected),
	}
}
