import type { CancellationToken, Connection, Location, Position, RenameFilesParams, RequestHandler, TextDocumentIdentifier, TextDocuments, TextEdit, WorkspaceEdit } from 'vscode-languageserver/node'

import { existsSync, statSync } from 'node:fs'
import { basename, dirname, extname, join, relative } from 'node:path'
import { fileURLToPath } from 'node:url'
import { getHeapStatistics } from 'node:v8'
import { TextDocument } from 'vscode-languageserver-textdocument'
import { LSPErrorCodes, RequestType, ResponseError } from 'vscode-languageserver/node'

import type { FeatureContext, LocatedDocument } from './features'
import type { FileMove, TextChange } from './file-rename'
import type { MeekoProject } from './project'
import type { ProgramPosition, RenameCapabilities, RenameResult, SharedName, SharedPackage } from './rename'
import type { Turn } from './turns'
import type { WorkspacePackage } from './workspace-packages'

import { readMeekoConfigSync } from '../framework/config'
import { fileMoveChanges, textEdits } from './file-rename'
import { t } from './l10n'
import { pathKey } from './project'
import { declarationAt, mergeEdits, modulePosition, prepareRename, programPosition, references, referencesToShared, rename, renameShared, scriptReferences, scriptRename, sharedComponent, sharedNameAt, writesName } from './rename'
import { turnsOf } from './turns'
import { filesWith, packageRoot, packagesBetween, WorkspacePackages } from './workspace-packages'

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
	/** Un proyecto con otros paquetes del workspace como parte de él, hasta que se llame a `releaseLinked`. */
	readonly linkedProject: (root: string, packages: readonly string[], application: boolean) => MeekoProject
	/** Cierra los que más tiempo llevan sin usarse, salvo los `keep` últimos. */
	readonly releaseLinked: (keep: number) => void
	/** La aplicación de un archivo del disco, sin abrir su proyecto; `undefined` si no es de ninguna. */
	readonly applicationRoot: (filename: string) => string | undefined
	/** Los proyectos ya abiertos. */
	readonly projects: () => readonly MeekoProject[]
	/** Las carpetas del workspace. */
	readonly folders: () => readonly string[]
	readonly capabilities: () => RenameCapabilities
	readonly log: (message: string) => void
}

/** Manejadores de las peticiones estándar que comparten posición con otras funciones del servidor. */
export interface RenameHandlers {
	references(uri: string, position: Position, includeDeclaration: boolean, params: object, token?: CancellationToken): Promise<Location[] | null>
	prepareRename(uri: string, position: Position): Promise<ReturnType<typeof prepareRename> | null>
	rename(uri: string, position: Position, newName: string, params: object, token?: CancellationToken): Promise<WorkspaceEdit | null>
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
	/** El primer archivo que no se puede leer y podría usarlo. */
	readonly unreadable: string | undefined
	/** Recorre sus proyectos, con un archivo de cada aplicación que escribe el nombre. */
	each(action: (project: MeekoProject, file: string | undefined) => Promise<void>): Promise<void>
}

/** Cuánto se conservan los programas de los demás paquetes después de una petición, por si llega otra. */
const linkedLifetime = 60_000
/** Cuántos se conservan como mucho; ninguno si una petición necesita más o si ya se usa la mitad de la memoria disponible. */
const maximumLinked = 8

const linkedToKeep = (): number => {
	const { used_heap_size: used, heap_size_limit: limit } = getHeapStatistics()
	return used > limit / 2 ? 0 : maximumLinked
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
	const workspacePackages = new WorkspacePackages()
	let issued: IssuedRename | undefined
	let working = 0
	let release: ReturnType<typeof setTimeout> | undefined

	/** Runs something that uses the linked projects, which are released some time after the last one. */
	const withLinked = async <T>(action: () => Promise<T>): Promise<T> => {
		clearTimeout(release)
		working++
		try {
			return await action()
		} finally {
			if (--working === 0) release = setTimeout(() => host.releaseLinked(0), linkedLifetime).unref()
		}
	}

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

	/** Refuses the edits if an open document changed while they were computed: their positions would be those of the old text. */
	const unchanged = async <T>(action: () => Promise<T>): Promise<T> => {
		const versions = new Map(documents.all().map(({ uri, version }) => [uri, version]))
		const edit = await action()
		for (const [uri, version] of versions) if ((documents.get(uri)?.version ?? version) !== version) throw new ResponseError(LSPErrorCodes.RequestFailed, t('An open file changed while the rename was being prepared. Try again.'))
		return edit
	}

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

	/** The path of a file as the editor shows it: from its workspace folder. */
	const shown = (file: string): string => {
		const folder = host.folders().find((item) => `${pathKey(file)}/`.startsWith(`${pathKey(item)}/`))
		return (folder === undefined ? file : relative(folder, file)).replaceAll('\\', '/')
	}

	/** Why an application cannot tell what its files use: its configuration, which gives its layers and autoimports, did not run. */
	const configurationProblem = (project: MeekoProject): string | undefined => {
		if (project.configError !== undefined) return project.configError
		if (project.trusted) return undefined
		try {
			if (!readMeekoConfigSync(project.root).modules?.length) return undefined
		} catch {
			/* Only running it tells its layers. */
		}
		return t('the workspace is not trusted, so it does not run')
	}

	/** An application of the workspace, by the folder of its package. */
	const isApplication = (root: string): boolean => pathKey(host.applicationRoot(join(root, 'package.json')) ?? '') === pathKey(root)

	/** The packages that can use the code of a folder, with it first, but not those that already take part in its project. */
	const packagesReaching = async (root: string, own: MeekoProject | undefined, params: object, turn: Turn) => {
		const texts = openTexts(params)
		const reaching = await workspacePackages.reaching(root, host.folders(), texts, turn)
		const owner = own && pathKey(root) !== pathKey(own.root) ? host.projectOf(join(root, 'package.json')) : own
		const known = [...(own ? [own] : []), ...(owner ? [owner, ...(await applicationsOf(owner))] : [])]
		const inside = (item: WorkspacePackage): boolean => known.some((project) => pathKey(project.root) === pathKey(item.root) || project.includes(item.root))
		return { texts, reaching, users: reaching.filter((item) => item.open && item !== reaching[0] && !inside(item)) }
	}

	/**
	 * Runs on the projects where some packages use the code of the first of `reaching`, whose folder is
	 * `root`: one for each application and one for all the other packages, with those in between. They
	 * are opened one at a time, because the program of each one takes a lot of memory.
	 */
	const eachProjectOf = async (root: string, own: string, users: readonly WorkspacePackage[], reaching: readonly WorkspacePackage[], turn: Turn, action: (project: MeekoProject, application?: WorkspacePackage) => Promise<void>): Promise<void> => {
		const applications = users.filter((user) => isApplication(user.root))
		const modules = users.filter((user) => !isApplication(user.root))
		// Used in the same order again, more projects than those kept would each be closed just before its turn.
		const reusable = applications.length + (modules.length ? 1 : 0) <= maximumLinked
		const open = async (folder: string, from: readonly WorkspacePackage[], application: boolean): Promise<MeekoProject> => {
			const between = packagesBetween(from, reaching).filter((item) => item.open || item === reaching[0])
			const packages = new Set(between.map((item) => (item === reaching[0] ? root : item.root)))
			// Another request may be using them.
			if (working === 1) host.releaseLinked(reusable ? linkedToKeep() : 0)
			const project = host.linkedProject(folder, [...packages].filter((item) => pathKey(item) !== pathKey(folder)).sort(), application)
			await project.load(turn)
			return project
		}
		for (const user of applications) await action(await open(user.root, [user], true), user)
		if (modules.length) await action(await open(own, modules, isApplication(own)))
	}

	/** Who uses a name outside its package and the applications that contain it, whose code already takes part. */
	const usersOf = async (own: MeekoProject, shared: SharedName, params: object, turn: Turn): Promise<NameUsers | undefined> => {
		const { filename } = shared
		const root = packageRoot(filename)
		if (root === undefined) return undefined
		const { texts, reaching, users } = await packagesReaching(root, own, params, turn)
		const writing = new Map(users.map((user) => [user, filesWith(user, texts, (text) => writesName(shared, text))]))
		const [unreadable] = users.flatMap((user) => [...user.unreadable])
		const using = users.filter((user) => writing.get(user)!.length)
		if (!using.length && unreadable === undefined) return undefined
		const republished = (file: string): boolean => {
			const folder = packageRoot(file)
			return reaching.some((item) => [...item.uses].some((used) => folder !== undefined && pathKey(used.root) === pathKey(folder)))
		}
		return {
			from: { root, names: new Set(reaching.flatMap((item) => [...item.names])), republished },
			unreadable,
			each: (action) => eachProjectOf(root, own.root, using, reaching, turn, (project, application) => action(project, application && writing.get(application)![0])),
		}
	}

	/** Completes a rename with the edits of the other packages that use the name. */
	const renameEverywhere = async (own: MeekoProject, params: object, named: Named<RenameResult> | null, newName: string, turn: Turn): Promise<RenameResult | undefined> => {
		const { answer, shared } = named ?? {}
		const move = answer?.component?.move
		// A component that keeps its name moves nothing.
		const users = shared && (shared.start !== undefined || move) ? await usersOf(own, shared, params, turn) : undefined
		if (!shared || !users) return answer
		const reject = (message: string): never => {
			throw new ResponseError(LSPErrorCodes.RequestFailed, message)
		}
		if (users.unreadable !== undefined) reject(t('Cannot rename {0}: {1} cannot be read and may use it.', shared.name, shown(users.unreadable)))
		const next = answer?.newName ?? newName
		let edit = answer?.edit
		const add = async (project: MeekoProject, from: SharedPackage): Promise<void> => {
			await turn()
			const found = await run(project, params, (locate) => renameShared({ project, locate }, shared, from, next, move))
			if (found) edit = edit ? mergeEdits(edit, found) : found
		}
		// Without an answer, that of TypeScript was enough for this package: now its edits are needed too.
		if (!answer) await add(own, { ...users.from, names: new Set() })
		await users.each(async (project, file) => {
			const problem = file === undefined ? undefined : configurationProblem(project)
			if (problem !== undefined) reject(t('Cannot rename {0}: {1} writes it and the configuration of its application is not known: {2}', shared.name, shown(file!), problem))
			await add(project, users.from)
		})
		return edit && { ...answer, edit }
	}

	/** Completes the references with those of the other packages that use the name. */
	const referencesEverywhere = async (own: MeekoProject, params: object, named: Named<Location[]> | null, includeDeclaration: boolean, script: boolean, turn: Turn): Promise<Location[] | null> => {
		const { answer, shared } = named ?? {}
		const users = shared && (await usersOf(own, shared, params, turn))
		if (!shared || !users) return answer ?? null
		const found = [...(answer ?? [])]
		await users.each(async (project) => {
			await turn()
			found.push(...((await run(project, params, (locate) => referencesToShared({ project, locate }, shared, includeDeclaration, script))) ?? []))
		})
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
	const usedByComponents = async (root: string, filename: string, params: ScriptParams, turn: Turn): Promise<boolean> => {
		const document = host.locate(filename)?.document
		const text = openTexts(params).get(pathKey(filename)) ?? document?.getText()
		if (!document || text === undefined) return false
		const offset = TextDocument.create(document.uri, document.languageId, 0, text).offsetAt(params.position)
		const word = `${/[\w$]*$/.exec(text.slice(0, offset))![0]}${/^[\w$]*/.exec(text.slice(offset))![0]}`
		if (word === '') return false
		const { users, texts } = await packagesReaching(root, undefined, params, turn)
		// A file that cannot be read may have it.
		return users.some((user) => isApplication(user.root) && (filesWith(user, texts, (source) => source.includes(word)).some((file) => file.endsWith('.meeko')) || user.unreadable.size > 0))
	}

	/** Runs on the project of a module; one of a package that is not of Meeko only counts if a component may use the name. */
	const inScript = async <T, R>(params: ScriptParams, turn: Turn, action: (position: ProgramPosition) => T | undefined, complete: (own: MeekoProject, named: Named<T> | null) => Promise<R | null | undefined>, inComponents: (answer: R) => boolean): Promise<R | null> => {
		const filename = filePath(params.textDocument.uri)
		if (!filename || !/\.[cm]?tsx?$/.test(filename)) return null
		const project = host.projectOf(filename)
		const root = project ? undefined : packageRoot(filename)
		if (project ? !project.owns(filename) : root === undefined || !(await usedByComponents(root, filename, params, turn))) return null
		const own = project ?? host.linkedProject(root!, [], false)
		const positionIn = (target: MeekoProject, locate: RenameHost['locate']): ProgramPosition | undefined => {
			const document = locate(filename)?.document
			return document && modulePosition({ project: target, locate }, filename, document.offsetAt(params.position))
		}
		const named = await runShared(own, params, positionIn, (target, locate): Named<T> | undefined => {
			const position = positionIn(target, locate)
			return position && { answer: action(position), shared: sharedNameAt(position) }
		})
		const answer = (await complete(own, named)) ?? null
		return project || (answer !== null && inComponents(answer)) ? answer : null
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

	const willRename = async (params: RenameFilesParams, turn: Turn): Promise<WorkspaceEdit | null> => {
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
		const changes: Record<string, TextEdit[]> = {}
		const move = async (project: MeekoProject): Promise<void> => {
			await turn()
			await run(project, params, (locate) => {
				const { changes: found, failure } = fileMoveChanges(project, moves)
				if (failure !== undefined) host.log(t('{0}: the component tags were not renamed: {1}', project.root, failure))
				for (const [filename, list] of found) {
					const target = textEdits({ locate }, filename, list as readonly TextChange[])
					if (target) changes[target.uri] ??= target.edits
				}
			}).catch(nothing)
		}
		for (const project of new Set(applications)) await move(project)
		// A file that is not affected writes neither the name of the component nor that of its file, which are the same without hyphens.
		const plain = (text: string): string => text.replaceAll(/[-_]/g, '').toLowerCase()
		const words = moves.map(({ from }) => plain(basename(from, extname(from))))
		const mayUse = (text: string): boolean => words.some((word) => word === 'index' || plain(text).includes(word))
		for (const root of new Set(moves.flatMap(({ from }) => packageRoot(from) ?? []))) {
			const own = owners.find((project) => pathKey(project.root) === pathKey(root))
			const { reaching, users, texts } = await packagesReaching(root, own, params, turn)
			await eachProjectOf(
				root,
				root,
				users.filter((user) => isApplication(user.root) && filesWith(user, texts, mayUse).length),
				reaching,
				turn,
				move,
			)
		}
		const loaded = host.projects().filter((project) => host.folders().some((folder) => `${pathKey(project.root)}/`.startsWith(`${pathKey(folder)}/`)))
		for (const project of new Set([...owners, ...loaded])) if (!applications.includes(project)) await move(project)
		return Object.keys(changes).length ? { changes } : null
	}
	const onWillRename: RequestHandler<RenameFilesParams, WorkspaceEdit | null, never> = (params, token) => withLinked(() => unchanged(() => willRename(params, turnsOf(token))))
	connection.workspace.onWillRenameFiles(onWillRename)
	connection.onRequest(ScriptReferencesRequest, (params, token) => {
		const { includeDeclaration } = params.context
		const turn = turnsOf(token)
		return withLinked(() =>
			inScript(
				params,
				turn,
				(position) => scriptReferences(position, includeDeclaration),
				(own, named) => referencesEverywhere(own, params, named, includeDeclaration, true, turn),
				(found) => found.some(({ uri }) => uri.endsWith('.meeko')),
			),
		).catch(nothing)
	})
	connection.onRequest(ScriptRenameRequest, (params, token) => {
		const turn = turnsOf(token)
		return withLinked(() =>
			unchanged(() =>
				inScript(
					params,
					turn,
					(position) => issue(scriptRename(position, params.newName, host.capabilities()), position.locate),
					async (own, named) => (await renameEverywhere(own, params, named, params.newName, turn))?.edit,
					({ changes, documentChanges }) => documentChanges !== undefined || Object.keys(changes ?? {}).some((uri) => uri.endsWith('.meeko')),
				),
			),
		).catch(rejected)
	})

	/** Runs on a component and completes the answer with the other packages that use the name. */
	const inComponentAndUsers = async <T, R>(uri: string, position: Position, params: object, action: (context: FeatureContext) => T | undefined, complete: (own: MeekoProject, named: Named<T> | null) => Promise<R>): Promise<R> => {
		const named = await inComponent(uri, position, params, (context): Named<T> => ({ answer: action(context), shared: sharedIn(context, position) }))
		return withLinked(() => complete(host.documentProject(uri, host.documentPath(uri) ?? ''), named))
	}

	return {
		references: (uri, position, includeDeclaration, params, token) =>
			inComponentAndUsers(
				uri,
				position,
				params,
				(context) => references(context, position, includeDeclaration),
				(own, named) => referencesEverywhere(own, params, named, includeDeclaration, false, turnsOf(token)),
			).catch(nothing),
		prepareRename: (uri, position) => inComponent(uri, position, {}, (context) => prepareRename(context, position, host.capabilities())).catch(nothing),
		rename: (uri, position, newName, params, token) =>
			unchanged(() =>
				inComponentAndUsers(
					uri,
					position,
					params,
					(context) => issue(rename(context, position, newName, host.capabilities()), context.locate),
					async (own, named) => (await renameEverywhere(own, params, named, newName, turnsOf(token)))?.edit ?? null,
				),
			).catch(rejected),
	}
}
