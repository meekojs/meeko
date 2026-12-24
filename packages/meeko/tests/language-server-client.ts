import type { InitializeResult, Location, Position, ProtocolConnection, TextEdit, WorkspaceEdit } from 'vscode-languageserver/node'

import assert from 'node:assert/strict'
import { mkdirSync, readFileSync, symlinkSync } from 'node:fs'
import { dirname, relative } from 'node:path'
import { PassThrough } from 'node:stream'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { TextDocument } from 'vscode-languageserver-textdocument'
import { createConnection, createProtocolConnection, DidOpenTextDocumentNotification, InitializedNotification, InitializeRequest, PublishDiagnosticsNotification, ReferencesRequest, RenameRequest, ShutdownRequest, StreamMessageReader, StreamMessageWriter, TextDocumentEdit } from 'vscode-languageserver/node'

import { startLanguageServer } from '../src/language-server/server.ts'
import { languageProject } from './language-server-workspace.ts'

/** A server and its client over a temporary project, with the edits applied in memory. */
export interface LanguageClient {
	readonly connection: ProtocolConnection
	readonly initialized: InitializeResult
	uri(name: string): string
	/** Opens a file with its text on disk or an unsaved `text`; returns its URI. */
	open(name: string, text?: string): Promise<string>
	/** Position of `needle` in a file plus `delta` characters. */
	at(name: string, needle: string, delta?: number): Position
	/** Every changed file by its name, as the edit leaves it. A moved file has its new name. */
	apply(edit: WorkspaceEdit | null): Record<string, string>
	/** Each location as `file:text`, sorted. */
	texts(locations: readonly { uri: string; range: { start: Position; end: Position } }[] | null): string[]
	/** Waits until the messages of the diagnostics published for a file are `messages`. */
	diagnosed(name: string, messages: readonly string[]): Promise<void>
	dispose(): Promise<void>
}

export interface LanguageClientOptions {
	/** The operations the client accepts in a `WorkspaceEdit`; VS Code accepts them all. */
	readonly resourceOperations?: ('create' | 'delete' | 'rename')[]
	readonly trusted?: boolean
	/** Folders linked as a package manager links the packages of a workspace: the link and its target. */
	readonly links?: Readonly<Record<string, string>>
	/** The folders the editor opens; the whole project by default. A link given in {@link links} is also a folder. */
	readonly folders?: readonly string[]
	/** Changes the files on disk before the server starts, for example their permissions. */
	readonly prepare?: (file: (name: string) => string) => void
	/** Checks the open components and their project, as in the editor; without it nothing is checked. */
	readonly diagnostics?: boolean
	/** `false` checks the open components but not their project, whose `.meeko/types` nobody writes then. */
	readonly projectContracts?: boolean
}

/** A check starts several `tsc`; under load they take seconds. */
const diagnosticsTimeout = 60_000

/** Starts the language server on a temporary project with `files`. */
export async function languageClient(files: Record<string, string>, options: LanguageClientOptions = {}): Promise<LanguageClient> {
	const project = await languageProject('lsp-client-', files)
	for (const [link, target] of Object.entries(options.links ?? {})) {
		mkdirSync(dirname(project.file(link)), { recursive: true })
		symlinkSync(project.file(target), project.file(link), 'junction')
	}
	options.prepare?.(project.file)
	const toServer = new PassThrough()
	const toClient = new PassThrough()
	const server = createConnection(new StreamMessageReader(toServer), new StreamMessageWriter(toClient))
	startLanguageServer(server)
	server.listen()
	const connection = createProtocolConnection(new StreamMessageReader(toClient), new StreamMessageWriter(toServer))
	connection.onNotification('window/logMessage', () => undefined)
	const published = new Map<string, readonly unknown[]>()
	const waiting = new Set<() => void>()
	connection.onNotification(PublishDiagnosticsNotification.type, ({ uri, diagnostics }) => {
		published.set(
			uri,
			diagnostics.map(({ message }) => message),
		)
		for (const check of [...waiting]) check()
	})
	connection.listen()
	const initialized = await connection.sendRequest(InitializeRequest.type, {
		processId: null,
		rootUri: pathToFileURL(project.root).href,
		workspaceFolders: (options.folders ?? ['']).map((name) => ({ uri: pathToFileURL(project.file(name)).href, name: name || 'fixture' })),
		capabilities: { workspace: { workspaceEdit: { documentChanges: true, resourceOperations: options.resourceOperations ?? ['create', 'rename', 'delete'] } } },
		// Without diagnostics, a request has to bring the open documents up to date by itself.
		initializationOptions: { trusted: options.trusted ?? false, projectContracts: options.projectContracts ?? options.diagnostics ?? false, warmup: false, diagnosticsDelay: options.diagnostics ? 0 : 60_000 },
	})
	await connection.sendNotification(InitializedNotification.type, {})
	const texts = new Map<string, string>()
	// As an editor: the byte order mark is not part of the text, so it does not count in a position.
	const saved = (file: string): string => readFileSync(file, 'utf8').replace(/^\uFEFF/, '')
	const uri = (name: string): string => pathToFileURL(project.file(name)).href
	const document = (target: string): TextDocument => TextDocument.create(target, 'meeko', 1, texts.get(target) ?? saved(fileURLToPath(target)))
	const nameOf = (target: string): string => relative(project.root, fileURLToPath(target)).replaceAll('\\', '/')
	return {
		connection,
		initialized,
		uri,
		async open(name, text) {
			const target = uri(name)
			texts.set(target, text ?? saved(project.file(name)))
			// A client only opens in the server the languages it registered; a `.ts` is not one of them.
			if (name.endsWith('.meeko')) await connection.sendNotification(DidOpenTextDocumentNotification.type, { textDocument: { uri: target, languageId: 'meeko', version: 1, text: texts.get(target)! } })
			return target
		},
		at(name, needle, delta = 0) {
			const target = document(uri(name))
			const offset = target.getText().indexOf(needle)
			assert.ok(offset >= 0, `Missing ${needle} in ${name}`)
			return target.positionAt(offset + delta)
		},
		apply(edit) {
			assert.ok(edit, 'The server returned no edit')
			const changed = new Map<string, string>()
			const change = (target: string, edits: readonly TextEdit[]): void => void changed.set(nameOf(target), TextDocument.applyEdits(document(target), [...edits]))
			for (const [target, edits] of Object.entries(edit.changes ?? {})) change(target, edits)
			for (const item of edit.documentChanges ?? []) {
				if (TextDocumentEdit.is(item)) change(item.textDocument.uri, item.edits as TextEdit[])
				else if (item.kind === 'rename') {
					const from = nameOf(item.oldUri)
					const moved = [...changed].filter(([name]) => name === from || name.startsWith(`${from}/`))
					for (const [name, text] of moved.length ? moved : from.endsWith('.meeko') ? [[from, document(item.oldUri).getText()] as const] : []) {
						changed.delete(name)
						changed.set(`${nameOf(item.newUri)}${name.slice(from.length)}`, text)
					}
				}
			}
			return Object.fromEntries([...changed].sort(([left], [right]) => (left < right ? -1 : 1)))
		},
		texts: (locations) => (locations ?? []).map((location) => `${nameOf(location.uri)}:${document(location.uri).getText(location.range)}`).sort(),
		diagnosed: (name, messages) =>
			new Promise((resolve, reject) => {
				const expected = JSON.stringify(messages)
				const current = (): string | undefined => JSON.stringify(published.get(uri(name)))
				const settle = (): void => {
					clearTimeout(timer)
					waiting.delete(check)
				}
				const check = (): void => {
					if (current() !== expected) return
					settle()
					resolve()
				}
				const timer = setTimeout(() => {
					settle()
					reject(new Error(`${name} has ${current()} and not ${expected}`))
				}, diagnosticsTimeout)
				waiting.add(check)
				check()
			}),
		async dispose() {
			await connection.sendRequest(ShutdownRequest.type)
			server.dispose()
			connection.dispose()
			await project.dispose()
		},
	}
}

/** Runs `action` with a server on `files`, always closed. */
export async function withClient(files: Record<string, string>, action: (client: LanguageClient) => Promise<void>, options?: LanguageClientOptions): Promise<void> {
	const client = await languageClient(files, options)
	try {
		await action(client)
	} finally {
		await client.dispose()
	}
}

/** Renames what `needle` starts with in a component opened with its text on disk or `text`. */
export async function renameAt(client: LanguageClient, name: string, needle: string, newName: string, delta = 1, text?: string): Promise<WorkspaceEdit | null> {
	const uri = await client.open(name, text)
	return client.connection.sendRequest(RenameRequest.type, { textDocument: { uri }, position: client.at(name, needle, delta), newName })
}

/** The references of what `needle` starts with in a component with its text on disk. */
export async function referencesAt(client: LanguageClient, name: string, needle: string, includeDeclaration = true): Promise<Location[] | null> {
	const uri = await client.open(name)
	return client.connection.sendRequest(ReferencesRequest.type, { textDocument: { uri }, position: client.at(name, needle, 1), context: { includeDeclaration } })
}
