import type { CodeAction, CompletionItem, Diagnostic, DocumentSymbol, InitializeResult, Location, MarkupContent, ProtocolConnection, TextEdit, WorkspaceEdit } from 'vscode-languageserver/node'

import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { existsSync } from 'node:fs'
import { cp, mkdir, readFile, rm, writeFile } from 'node:fs/promises'
import { dirname, join, resolve } from 'node:path'
import { PassThrough } from 'node:stream'
import { after, before, describe, test } from 'node:test'
import { pathToFileURL } from 'node:url'
import { TextDocument } from 'vscode-languageserver-textdocument'
import {
	CodeActionRequest,
	CompletionRequest,
	CompletionResolveRequest,
	ConfigurationRequest,
	createConnection,
	createProtocolConnection,
	DefinitionRequest,
	DidChangeConfigurationNotification,
	DidChangeTextDocumentNotification,
	DidChangeWatchedFilesNotification,
	DidCloseTextDocumentNotification,
	DidOpenTextDocumentNotification,
	DidSaveTextDocumentNotification,
	DocumentFormattingRequest,
	DocumentSymbolRequest,
	ExitNotification,
	FileChangeType,
	FoldingRangeRequest,
	HoverRequest,
	InitializedNotification,
	InitializeRequest,
	PrepareRenameRequest,
	PublishDiagnosticsNotification,
	ReferencesRequest,
	RegistrationRequest,
	RenameRequest,
	SemanticTokensRefreshRequest,
	SemanticTokensRequest,
	ShutdownRequest,
	SignatureHelpRequest,
	StreamMessageReader,
	StreamMessageWriter,
} from 'vscode-languageserver/node'

import type { CompletionData } from '../src/language-server/features.ts'
import type { LanguageServerInitializationOptions } from '../src/language-server/server.ts'

import { checkSource } from '../src/check.ts'
import { checkApp } from '../src/framework/check-app.ts'
import { prepareFrameworkTypes } from '../src/framework/check-project.ts'
import { startLanguageServer } from '../src/language-server/server.ts'
import { createTempProject, linkRepositoryPackages, repositoryRoot } from './helpers/temp-project.ts'

/** Cliente LSP mínimo que registra diagnósticos y documentos abiertos. */
class Client {
	readonly diagnostics = new Map<string, Diagnostic[]>()
	readonly documents = new Map<string, TextDocument>()
	registrations = 0
	/** Methods the server registered dynamically. */
	readonly registered: string[] = []
	result: InitializeResult | undefined
	private waiters: Array<() => void> = []

	constructor(
		readonly connection: ProtocolConnection,
		private readonly onDispose: () => void = () => undefined,
	) {
		connection.onNotification(PublishDiagnosticsNotification.type, (params) => {
			this.diagnostics.set(params.uri, params.diagnostics)
			for (const waiter of this.waiters.splice(0)) waiter()
		})
		connection.onRequest(RegistrationRequest.type, (params) => {
			this.registrations++
			this.registered.push(...params.registrations.map((registration) => registration.method))
		})
		connection.onRequest(SemanticTokensRefreshRequest.type, () => undefined)
		connection.onNotification('window/logMessage', () => undefined)
		connection.listen()
	}

	async initialize(root: string, initializationOptions: LanguageServerInitializationOptions = {}, workspace: { configuration?: boolean; didChangeConfiguration?: { dynamicRegistration?: boolean } } = {}): Promise<InitializeResult> {
		const result = await this.connection.sendRequest(InitializeRequest.type, {
			processId: null,
			rootUri: pathToFileURL(root).href,
			workspaceFolders: [{ uri: pathToFileURL(root).href, name: 'fixture' }],
			capabilities: {
				workspace: { didChangeWatchedFiles: { dynamicRegistration: true }, semanticTokens: { refreshSupport: true }, ...workspace },
				textDocument: { rename: { prepareSupport: true } },
			},
			initializationOptions: { diagnosticsDelay: 0, ...initializationOptions },
		})
		await this.connection.sendNotification(InitializedNotification.type, {})
		this.result = result
		return result
	}

	async open(file: string, text?: string): Promise<string> {
		const uri = pathToFileURL(file).href
		const content = text ?? (await readFile(file, 'utf8'))
		this.documents.set(uri, TextDocument.create(uri, 'meeko', 1, content))
		await this.connection.sendNotification(DidOpenTextDocumentNotification.type, { textDocument: { uri, languageId: 'meeko', version: 1, text: content } })
		return uri
	}

	async change(uri: string, text: string): Promise<void> {
		const previous = this.documents.get(uri)!
		const version = previous.version + 1
		this.documents.set(uri, TextDocument.create(uri, 'meeko', version, text))
		await this.connection.sendNotification(DidChangeTextDocumentNotification.type, { textDocument: { uri, version }, contentChanges: [{ text }] })
	}

	document(uri: string): TextDocument {
		return this.documents.get(uri)!
	}

	position(uri: string, needle: string, delta = 0, from?: string): { line: number; character: number } {
		const text = this.document(uri).getText()
		const start = from === undefined ? 0 : text.indexOf(from)
		const offset = text.indexOf(needle, start)
		assert.ok(offset >= 0, `Missing ${needle}`)
		return this.document(uri).positionAt(offset + delta)
	}

	async waitForDiagnostics(uri: string, predicate: (diagnostics: Diagnostic[]) => boolean, timeout = 90_000): Promise<Diagnostic[]> {
		const deadline = Date.now() + timeout
		for (;;) {
			const current = this.diagnostics.get(uri)
			if (current && predicate(current)) return current
			const remaining = deadline - Date.now()
			if (remaining <= 0) throw new Error(`Diagnostics for ${uri} did not arrive: ${JSON.stringify(current)}`)
			await new Promise<void>((resolve) => {
				const timer = setTimeout(resolve, Math.min(remaining, 500))
				this.waiters.push(() => {
					clearTimeout(timer)
					resolve()
				})
			})
		}
	}

	/**
	 * Cierra como un editor: `shutdown` y después la conexión. Una petición del servidor al
	 * cliente aún en vuelo (un refresco tras un cambio de archivos) se rechaza al cerrar; el
	 * servidor la descarta de forma explícita y cualquier otro rechazo sin manejar falla la prueba.
	 */
	async close(): Promise<void> {
		await this.connection.sendRequest(ShutdownRequest.type)
		this.onDispose()
		this.connection.dispose()
	}
}

async function inProcess(root: string, options: LanguageServerInitializationOptions = {}, workspace: Parameters<Client['initialize']>[2] = {}): Promise<Client> {
	const toServer = new PassThrough()
	const toClient = new PassThrough()
	const server = createConnection(new StreamMessageReader(toServer), new StreamMessageWriter(toClient))
	startLanguageServer(server)
	server.listen()
	const client = new Client(createProtocolConnection(new StreamMessageReader(toClient), new StreamMessageWriter(toServer)), () => server.dispose())
	await client.initialize(root, options, workspace)
	return client
}

function applyEdits(text: string, edits: readonly TextEdit[]): string {
	const document = TextDocument.create('file:///edit', 'meeko', 1, text)
	return TextDocument.applyEdits(document, [...edits])
}

/**
 * A temporary project outside the repository, so no editor of the machine checks it while the
 * test runs. With `linkPackage`, `@meekojs/meeko` resolves to the repository like an install.
 */
async function project(prefix: string, files: Record<string, string>, linkPackage = true): Promise<string> {
	const { root } = await createTempProject(prefix)
	await writeFile(join(root, 'package.json'), '{"private":true,"type":"module"}\n')
	if (linkPackage) await linkRepositoryPackages(root)
	for (const [name, content] of Object.entries(files)) {
		await mkdir(dirname(join(root, name)), { recursive: true })
		await writeFile(join(root, name), content)
	}
	return root
}

const componentA = `<script lang="ts">
import { greet } from "./lib/greet.js";
const count = signal(0);
const message = greet("Ada");
</script>
<template>
  <section class="a" bind:title="
    message
  ">
    <p>{greet("Bob")}</p>
    <button on:click="() => count.value++">{count.value}</button>
  </section>
</template>
<style>
.a {
  color: red;
}
</style>
`

const badComponent = `<script lang="ts">
const bad: number = "invalid";
const count = 1;
</script>
<template><p>{count.missing}</p></template>
`

describe('Meeko language server', () => {
	let root: string
	let client: Client
	const file = (name: string) => join(root, name)

	before(async () => {
		root = await project('lsp-', {
			'tsconfig.json': `${JSON.stringify({
				compilerOptions: {
					target: 'ES2022',
					module: 'NodeNext',
					moduleResolution: 'NodeNext',
					lib: ['ES2022', 'DOM'],
					types: [],
					strict: true,
					noEmit: true,
					skipLibCheck: true,
					allowArbitraryExtensions: true,
					rootDirs: ['.', '.meeko/types'],
					paths: { '@lib/*': ['./lib/*'] },
				},
				include: ['lib/**/*.ts'],
			})}\n`,
			'lib/greet.ts': '/** Greets someone. */\nexport function greet(name: string, punctuation = "!"): string { return `Hello ${name}${punctuation}`; }\n',
			'A.meeko': componentA,
			'B.meeko': '<script lang="ts">\nimport { greet } from "./lib/greet.js";\nconst text = greet("Eve");\n</script>\n<template><p>{text}</p></template>\n',
			'Bad.meeko': badComponent,
			'Paths.meeko': '<script lang="ts">\nimport { greet } from "@lib/greet.js";\nconst text = greet("Paths");\n</script>\n<template><p>{text}</p></template>\n',
			'lib/answer.ts': 'export const answer = 42;\n',
			'PathsTyped.meeko': '<script lang="ts">\nimport { answer } from "@lib/answer.js";\nconst text: string = answer;\n</script>\n<template><p>{text}</p></template>\n',
			'Missing.meeko': '<script lang="ts">\nconst text = greet("x");\n</script>\n<template><p>{text}</p></template>\n',
			'Href.meeko': `<script lang="ts">
import type { RouteRecord } from "@meekojs/meeko/framework";
declare const routes: readonly RouteRecord[];
const about = href(routes, "/about", { params: { id: "1" } });
const tab = href(routes, "/about", { params: { id: "1" }, search: { tab: "a" } });
const user = href(routes, "/users/[id]", { params: { id: "1" } });
const short = href("/about", { params: { id: "1" } });
</script>
<template><a bind:href="about">{tab}{user}{short}</a></template>
`,
			'Ambiguous.meeko': '<script lang="ts">\nconst value = useCount();\n</script>\n<template><p>{value}</p></template>\n',
			'app/composables/count.ts': 'export function useCount(): number { return 1; }\n',
			'shared/utils/count.ts': 'export function useCount(): number { return 2; }\n',
		})
		client = await inProcess(root)
	})

	after(async () => {
		await client?.close()
		if (root) await rm(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 })
	})

	test('announces every capability and registers file watchers', async () => {
		const other = await inProcess(root)
		try {
			const result = other.result!
			const capabilities = result.capabilities
			assert.equal(result.serverInfo?.name, 'meeko-language-server')
			for (const key of [
				'completionProvider',
				'hoverProvider',
				'definitionProvider',
				'referencesProvider',
				'renameProvider',
				'signatureHelpProvider',
				'documentSymbolProvider',
				'foldingRangeProvider',
				'documentFormattingProvider',
				'codeActionProvider',
				'semanticTokensProvider',
			] as const)
				assert.ok(capabilities[key], key)
			await new Promise((resolve) => setTimeout(resolve, 100))
			assert.ok(other.registrations > 0, 'the server registers file watchers dynamically')
		} finally {
			await other.close()
		}
	})

	test('publishes full-range diagnostics that match meeko check', async () => {
		const uri = await client.open(file('Bad.meeko'))
		const diagnostics = await client.waitForDiagnostics(uri, (items) => items.length >= 2)
		const document = client.document(uri)
		const cli = await checkSource(badComponent, file('Bad.meeko'))
		assert.deepEqual(diagnostics.map((item) => `${item.code}:${document.offsetAt(item.range.start)}`).sort(), [...new Set(cli.map((item) => `${item.code}:${item.location.offset}`))].sort())
		const assignment = diagnostics.find((item) => item.code === 'TS2322')!
		assert.equal(document.getText(assignment.range), 'bad')
		const missing = diagnostics.find((item) => item.code === 'TS2339')!
		assert.equal(document.getText(missing.range), 'missing')
		assert.ok(diagnostics.every((item) => item.source === 'Meeko'))

		await client.change(uri, badComponent.replace('"invalid"', '0').replace('count.missing', 'count'))
		await client.waitForDiagnostics(uri, (items) => items.length === 0)
	})

	test('hover, completion, definition and signature help cross script and template', async () => {
		const uri = await client.open(file('A.meeko'))
		const usage = client.position(uri, 'count.value', 2, '<template>')
		const hover = await client.connection.sendRequest(HoverRequest.type, { textDocument: { uri }, position: usage })
		assert.match((hover?.contents as MarkupContent).value, /const count: Signal<number>/)

		const completions = await client.connection.sendRequest(CompletionRequest.type, { textDocument: { uri }, position: client.position(uri, 'count.value', 'count.'.length, '<template>') })
		const items = Array.isArray(completions) ? completions : (completions?.items ?? [])
		const value = items.find((item) => item.label === 'value')
		assert.ok(value, 'signal completion')
		const resolved = (await client.connection.sendRequest(CompletionResolveRequest.type, value)) as CompletionItem
		assert.match(resolved.detail ?? '', /value/)

		const definitions = (await client.connection.sendRequest(DefinitionRequest.type, { textDocument: { uri }, position: usage })) as Location[]
		const declaration = client.document(uri).getText().indexOf('const count') + 'const '.length
		assert.ok(definitions.some((item) => item.uri === uri && client.document(uri).offsetAt(item.range.start) === declaration))

		const imported = (await client.connection.sendRequest(DefinitionRequest.type, { textDocument: { uri }, position: client.position(uri, 'greet("Bob")', 1) })) as Location[]
		assert.ok(
			imported.some((item) => item.uri.endsWith('/lib/greet.ts')),
			JSON.stringify(imported),
		)

		const help = await client.connection.sendRequest(SignatureHelpRequest.type, { textDocument: { uri }, position: client.position(uri, 'greet("Ada")', 'greet('.length) })
		assert.ok(help?.signatures[0]?.label.includes('name: string'), JSON.stringify(help))
		assert.equal(help?.activeParameter, 0)
		assert.equal(help?.signatures[0]?.parameters?.length, 2)
	})

	test('references and rename cross .meeko and .ts files', async () => {
		const uri = await client.open(file('A.meeko'))
		const position = client.position(uri, 'greet("Bob")', 1)
		const found = (await client.connection.sendRequest(ReferencesRequest.type, { textDocument: { uri }, position, context: { includeDeclaration: true } })) as Location[]
		const files = new Set(found.map((item) => item.uri.slice(item.uri.lastIndexOf('/') + 1)))
		assert.deepEqual([...files].sort(), ['A.meeko', 'B.meeko', 'Paths.meeko', 'greet.ts'], JSON.stringify(found))
		const withoutDeclaration = (await client.connection.sendRequest(ReferencesRequest.type, { textDocument: { uri }, position, context: { includeDeclaration: false } })) as Location[]
		assert.ok(withoutDeclaration.length < found.length)

		const prepared = await client.connection.sendRequest(PrepareRenameRequest.type, { textDocument: { uri }, position })
		assert.ok(prepared && 'range' in prepared)
		const edit = (await client.connection.sendRequest(RenameRequest.type, { textDocument: { uri }, position, newName: 'salute' })) as WorkspaceEdit
		const changes = edit.changes ?? {}
		const library = Object.keys(changes).find((key) => key.endsWith('/lib/greet.ts'))
		const other = Object.keys(changes).find((key) => key.endsWith('/B.meeko'))
		assert.ok(library && other && changes[uri], JSON.stringify(edit))
		assert.match(applyEdits(await readFile(file('lib/greet.ts'), 'utf8'), changes[library]!), /export function salute\(/)
		const renamedB = applyEdits(await readFile(file('B.meeko'), 'utf8'), changes[other]!)
		assert.match(renamedB, /import \{ salute \} from/)
		assert.match(renamedB, /const text = salute\("Eve"\)/)
		const renamedA = applyEdits(client.document(uri).getText(), changes[uri]!)
		assert.equal((renamedA.match(/salute/g) ?? []).length, 3)
	})

	test('uses the project tsconfig instead of fixed compiler options', async () => {
		const uri = await client.open(file('Paths.meeko'))
		const definitions = (await client.connection.sendRequest(DefinitionRequest.type, { textDocument: { uri }, position: client.position(uri, 'greet("Paths")', 1) })) as Location[]
		assert.ok(
			definitions.some((item) => item.uri.endsWith('/lib/greet.ts')),
			JSON.stringify(definitions),
		)

		// Diagnostics come from meeko check, which honours the same `paths`: the alias resolves
		// and only the real type error is published, exactly as the CLI reports it.
		const typed = await client.open(file('PathsTyped.meeko'))
		const diagnostics = await client.waitForDiagnostics(typed, (items) => items.length > 0)
		assert.deepEqual(
			diagnostics.map((item) => item.code),
			['TS2322'],
			JSON.stringify(diagnostics),
		)
		const cli = await checkSource(client.document(typed).getText(), file('PathsTyped.meeko'))
		assert.deepEqual(
			cli.map((item) => item.code),
			['TS2322'],
		)
		assert.equal(client.document(typed).getText(diagnostics[0]!.range), 'text')
	})

	test('document symbols and folding ranges describe every section', async () => {
		const uri = await client.open(file('A.meeko'))
		const symbols = (await client.connection.sendRequest(DocumentSymbolRequest.type, { textDocument: { uri } })) as DocumentSymbol[]
		assert.deepEqual(
			symbols.map((item) => item.name),
			['<script>', '<template>', '<style>'],
		)
		assert.deepEqual(
			symbols[0]!.children?.map((item) => item.name),
			['greet', 'count', 'message'],
		)
		assert.ok(symbols[1]!.children?.some((item) => item.name.startsWith('section')))
		assert.ok(symbols[2]!.children?.some((item) => item.name === '.a'))

		const ranges = (await client.connection.sendRequest(FoldingRangeRequest.type, { textDocument: { uri } })) ?? []
		const lines = client.document(uri).getText().split('\n')
		const lineOf = (needle: string) => lines.findIndex((line) => line.includes(needle))
		assert.ok(
			ranges.some((range) => range.startLine === lineOf('<script') && range.endLine >= lineOf('const message')),
			JSON.stringify(ranges),
		)
		assert.ok(
			ranges.some((range) => range.startLine === lineOf('<section')),
			'template element',
		)
		assert.ok(
			ranges.some((range) => range.startLine === lineOf('.a {')),
			'style rule',
		)
	})

	test('formats script, template and style sections', async () => {
		const source = '<script lang="ts">\nconst count=signal(0);\n</script>\n<template>\n<button  class="counter">{count.value}</button>\n</template>\n<style>.counter{color:red;}</style>\n'
		const uri = await client.open(file('Format.meeko'), source)
		const edits = (await client.connection.sendRequest(DocumentFormattingRequest.type, { textDocument: { uri }, options: { tabSize: 2, insertSpaces: true } })) ?? []
		const formatted = applyEdits(source, edits)
		assert.ok(formatted.includes('const count = signal(0);'), formatted)
		assert.ok(formatted.includes('<button class="counter">'), formatted)
		assert.ok(formatted.includes('color: red;'), formatted)
		assert.ok(formatted.includes('<template>\n'), formatted)
	})

	test('semantic tokens color template references like their declarations, including multi-line expressions', async () => {
		const uri = await client.open(file('A.meeko'))
		const legend = { types: ['class', 'enum', 'interface', 'namespace', 'typeParameter', 'type', 'parameter', 'variable', 'enumMember', 'property', 'function', 'method'] }
		const result = await client.connection.sendRequest(SemanticTokensRequest.type, { textDocument: { uri } })
		const data = result?.data ?? []
		const tokens: Array<{ line: number; character: number; length: number; type: string; modifiers: number }> = []
		let line = 0
		let character = 0
		for (let index = 0; index < data.length; index += 5) {
			line += data[index]!
			character = data[index] === 0 ? character + data[index + 1]! : data[index + 1]!
			tokens.push({ line, character, length: data[index + 2]!, type: legend.types[data[index + 3]!]!, modifiers: data[index + 4]! })
		}
		const document = client.document(uri)
		const tokenAt = (offset: number) => {
			const position = document.positionAt(offset)
			const token = tokens.find((item) => item.line === position.line && item.character <= position.character && position.character < item.character + item.length)
			assert.ok(token, `token at ${document.getText().slice(offset, offset + 10)}`)
			return token
		}
		const text = document.getText()
		const declaration = tokenAt(text.indexOf('const message') + 'const '.length)
		const usage = tokenAt(text.indexOf('message', text.indexOf('bind:title')))
		assert.deepEqual([usage.type, usage.modifiers], [declaration.type, declaration.modifiers])
		assert.ok(document.positionAt(text.indexOf('message', text.indexOf('bind:title'))).line > document.positionAt(text.indexOf('bind:title')).line)
		assert.equal(tokenAt(text.indexOf('count.value', text.indexOf('<template>'))).type, 'variable')
	})

	test('code actions add missing imports', async () => {
		const uri = await client.open(file('Missing.meeko'))
		const diagnostics = await client.waitForDiagnostics(uri, (items) => items.some((item) => item.code === 'TS2304'))
		const missing = diagnostics.find((item) => item.code === 'TS2304')!
		const actions = (await client.connection.sendRequest(CodeActionRequest.type, { textDocument: { uri }, range: missing.range, context: { diagnostics: [missing] } })) as CodeAction[]
		const action = actions.find((item) => /greet/.test(item.title) && /import/i.test(item.title))
		assert.ok(action?.edit?.changes?.[uri], JSON.stringify(actions.map((item) => item.title)))
		const fixed = applyEdits(client.document(uri).getText(), action.edit.changes[uri]!)
		assert.match(fixed, /^<script lang="ts">\nimport \{ greet \} from "\.\/lib\/greet\.js";\n/)
	})

	test('code actions resolve an ambiguous autoimport with an explicit import', async () => {
		const uri = await client.open(file('Ambiguous.meeko'))
		const diagnostics = await client.waitForDiagnostics(uri, (items) => items.some((item) => item.code === 'MEEK_AUTOIMPORT'))
		const ambiguous = diagnostics.find((item) => item.code === 'MEEK_AUTOIMPORT')!
		assert.equal(client.document(uri).getText(ambiguous.range), 'useCount')
		const actions = (await client.connection.sendRequest(CodeActionRequest.type, { textDocument: { uri }, range: ambiguous.range, context: { diagnostics: [ambiguous] } })) as CodeAction[]
		const titles = actions.map((item) => item.title).filter((title) => title.startsWith('Importar useCount'))
		assert.deepEqual(titles.sort(), ['Importar useCount desde app/composables/count.ts', 'Importar useCount desde shared/utils/count.ts'])
		const chosen = actions.find((item) => item.title === 'Importar useCount desde shared/utils/count.ts')!
		const fixed = applyEdits(client.document(uri).getText(), chosen.edit!.changes![uri]!)
		assert.match(fixed, /import \{ useCount \} from "\.\/shared\/utils\/count\.js";/)
		await client.change(uri, fixed)
		await client.waitForDiagnostics(uri, (items) => items.length === 0)
	})

	test('code actions remove params passed to a static route href', async () => {
		const uri = await client.open(file('Href.meeko'))
		const text = client.document(uri).getText()
		const at = (needle: string) => {
			const start = client.document(uri).positionAt(text.indexOf(needle))
			return { start, end: start }
		}
		const first = (await client.connection.sendRequest(CodeActionRequest.type, { textDocument: { uri }, range: at('href(routes, "/about", { params'), context: { diagnostics: [] } })) as CodeAction[]
		const removeAll = first.find((item) => item.title.startsWith('Quitar params de la ruta estática'))
		assert.ok(removeAll, JSON.stringify(first.map((item) => item.title)))
		assert.match(applyEdits(text, removeAll.edit!.changes![uri]!), /const about = href\(routes, "\/about"\);/)
		const second = (await client.connection.sendRequest(CodeActionRequest.type, { textDocument: { uri }, range: at('search: {'), context: { diagnostics: [] } })) as CodeAction[]
		const removeParams = second.find((item) => item.title.startsWith('Quitar params de la ruta estática'))
		assert.match(applyEdits(text, removeParams!.edit!.changes![uri]!), /const tab = href\(routes, "\/about", \{ search: \{ tab: "a" \} \}\);/)
		const short = (await client.connection.sendRequest(CodeActionRequest.type, { textDocument: { uri }, range: at('href("/about"'), context: { diagnostics: [] } })) as CodeAction[]
		const removeShort = short.find((item) => item.title.startsWith('Quitar params de la ruta estática'))
		assert.ok(removeShort, JSON.stringify(short.map((item) => item.title)))
		assert.match(applyEdits(text, removeShort.edit!.changes![uri]!), /const short = href\("\/about"\);/)
		const dynamic = (await client.connection.sendRequest(CodeActionRequest.type, { textDocument: { uri }, range: at('/users/[id]'), context: { diagnostics: [] } })) as CodeAction[]
		assert.ok(!dynamic.some((item) => item.title.includes('/users/[id]')), 'dynamic routes keep their params')
	})

	test('a saved dependency refreshes the diagnostics of open components', async () => {
		const uri = await client.open(file('B.meeko'))
		await client.waitForDiagnostics(uri, (items) => items.length === 0)
		const library = file('lib/greet.ts')
		const original = await readFile(library, 'utf8')
		try {
			await writeFile(library, original.replace('name: string', 'name: number'))
			await client.connection.sendNotification(DidChangeWatchedFilesNotification.type, { changes: [{ uri: pathToFileURL(library).href, type: FileChangeType.Changed }] })
			await client.waitForDiagnostics(uri, (items) => items.some((item) => item.code === 'TS2345'))
		} finally {
			await writeFile(library, original)
			await client.connection.sendNotification(DidChangeWatchedFilesNotification.type, { changes: [{ uri: pathToFileURL(library).href, type: FileChangeType.Changed }] })
		}
		await client.waitForDiagnostics(uri, (items) => items.length === 0)
	})
})

describe('Meeko language server configuration and contracts', () => {
	test('trusted workspaces execute the project config; untrusted ones read it statically', async () => {
		const root = await project('lsp-config-', {
			'meeko.config.ts': 'const layers = ["./layers/base"];\nexport default { extends: layers };\n',
			'layers/base/app/pages/index.meeko': '<script lang="ts"></script><template><p>Base</p></template>\n',
			'layers/base/app/composables/greeting.ts': 'export function layerGreeting(): string { return "hi"; }\n',
			'Use.meeko': '<script lang="ts">\nconst text: string = layerGreeting();\n</script>\n<template><p>{text}</p></template>\n',
		})
		try {
			const trusted = await inProcess(root, { trusted: true })
			try {
				const uri = await trusted.open(join(root, 'Use.meeko'))
				assert.deepEqual(await trusted.waitForDiagnostics(uri, () => true), [])
				const hover = await trusted.connection.sendRequest(HoverRequest.type, { textDocument: { uri }, position: trusted.position(uri, 'layerGreeting', 2) })
				assert.match((hover?.contents as MarkupContent).value, /layerGreeting\(\): string/)
			} finally {
				await trusted.close()
			}
			const untrusted = await inProcess(root, { trusted: false })
			try {
				const uri = await untrusted.open(join(root, 'Use.meeko'))
				const diagnostics = await untrusted.waitForDiagnostics(uri, () => true)
				assert.ok(
					diagnostics.some((item) => item.code === 'TS2304'),
					JSON.stringify(diagnostics),
				)
			} finally {
				await untrusted.close()
			}
		} finally {
			await rm(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 })
		}
	})

	test('module autoimports reach trusted workspaces; untrusted ones never run module code', async () => {
		const root = await project('lsp-module-', {
			'meeko.config.ts': 'import tools from "./modules/tools/index.ts";\nexport default { modules: [tools] };\n',
			'modules/tools/index.ts': [
				'import { writeFileSync } from "node:fs";',
				'import { defineMeekoModule } from "@meekojs/meeko/framework";',
				'export default defineMeekoModule({',
				'  meta: { name: "tools" },',
				'  setup(_options, meeko) {',
				'    writeFileSync(new URL("./ran.txt", import.meta.url), "yes");',
				'    meeko.addAutoImports({ name: "shout", from: new URL("./shout.ts", import.meta.url) });',
				'  },',
				'});',
				'',
			].join('\n'),
			'modules/tools/shout.ts': 'export function shout(text: string): string { return text.toUpperCase(); }\n',
			'app/pages/index.meeko': '<script lang="ts">\nconst text: string = shout("hi");\n</script>\n<template><p>{text}</p></template>\n',
		})
		try {
			const untrusted = await inProcess(root, { trusted: false })
			try {
				const uri = await untrusted.open(join(root, 'app', 'pages', 'index.meeko'))
				const diagnostics = await untrusted.waitForDiagnostics(uri, () => true)
				assert.ok(
					diagnostics.some((item) => item.code === 'TS2304'),
					JSON.stringify(diagnostics),
				)
				assert.equal(existsSync(join(root, 'modules', 'tools', 'ran.txt')), false, 'an untrusted workspace ran module code')
			} finally {
				await untrusted.close()
			}
			const trusted = await inProcess(root, { trusted: true })
			try {
				const uri = await trusted.open(join(root, 'app', 'pages', 'index.meeko'))
				assert.deepEqual(await trusted.waitForDiagnostics(uri, () => true), [])
				const hover = await trusted.connection.sendRequest(HoverRequest.type, { textDocument: { uri }, position: trusted.position(uri, 'shout', 2) })
				assert.match((hover?.contents as MarkupContent).value, /shout\(text: string\): string/)
				assert.equal(existsSync(join(root, 'modules', 'tools', 'ran.txt')), true)
			} finally {
				await trusted.close()
			}
		} finally {
			await rm(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 })
		}
	})

	// A check left running after shutdown failed once its project was removed, and its log reached
	// a closed connection: "Connection is disposed" escaped as an unhandled rejection.
	test('shutdown waits for a running project check, which never writes to the closed connection', async () => {
		const root = await project('lsp-shutdown-', {
			'app/pages/index.meeko': '<script lang="ts">\nconst text: string = "hi";\n</script>\n<template><p>{text}</p></template>\n',
			'app/pages/about.meeko': '<script lang="ts"></script>\n<template><p>About</p></template>\n',
		})
		try {
			const client = await inProcess(root, { trusted: true })
			let closed = false
			try {
				await client.open(join(root, 'app', 'pages', 'index.meeko'))
				// The project check starts after its debounce and first generates `.meeko/generated`.
				const generated = join(root, '.meeko', 'generated')
				const deadline = Date.now() + 30_000
				while (!existsSync(generated) && Date.now() < deadline) await new Promise((done) => setTimeout(done, 5))
				assert.ok(existsSync(generated), 'the project check did not start')
				closed = true
				await client.close()
				// The check got past its own tsconfig and ran tsc before the reply.
				assert.ok(existsSync(join(root, '.meeko', 'tsconfig.page-contracts.json')), 'shutdown replied while the project check was running')
			} finally {
				if (!closed) await client.close()
			}
		} finally {
			await rm(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 })
		}
	})

	test('imports.appDirs and sharedDirs reach completion, hover and definition, trusted or not', async () => {
		const root = await project('lsp-import-dirs-', {
			'meeko.config.ts': 'export default { imports: { appDirs: ["app/services"], sharedDirs: ["shared/validators"] } };\n',
			'app/services/price.ts': 'export function formatPrice(value: number): string { return `$${value}`; }\n',
			'shared/validators/email.ts': 'export function isEmail(value: string): boolean { return value.includes("@"); }\n',
			'app/pages/index.meeko': '<script lang="ts">\nconst text: string = formatPrice(2);\nconst valid: boolean = isEmail("a@b");\n</script>\n<template><p>{text} {valid}</p></template>\n',
		})
		try {
			for (const trusted of [true, false]) {
				const client = await inProcess(root, { trusted })
				try {
					const uri = await client.open(join(root, 'app', 'pages', 'index.meeko'))
					assert.deepEqual(await client.waitForDiagnostics(uri, () => true), [], `trusted: ${trusted}`)
					const completions = await client.connection.sendRequest(CompletionRequest.type, { textDocument: { uri }, position: client.position(uri, 'formatPrice(2)', 'formatP'.length) })
					const items = Array.isArray(completions) ? completions : (completions?.items ?? [])
					assert.ok(
						items.some((item) => item.label === 'formatPrice'),
						`trusted: ${trusted}`,
					)
					const hover = await client.connection.sendRequest(HoverRequest.type, { textDocument: { uri }, position: client.position(uri, 'isEmail', 2) })
					assert.match((hover?.contents as MarkupContent).value, /isEmail\(value: string\): boolean/)
					const definitions = (await client.connection.sendRequest(DefinitionRequest.type, { textDocument: { uri }, position: client.position(uri, 'formatPrice(2)', 2) })) as Location[]
					assert.ok(
						definitions.some((item) => item.uri.endsWith('/app/services/price.ts')),
						JSON.stringify(definitions),
					)
				} finally {
					await client.close()
				}
			}
		} finally {
			await rm(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 })
		}
	})

	// An editor's watcher also reports the files of a package linked into node_modules and of
	// temporary projects under .meeko/ (the tests of a linked Meeko checkout, for example):
	// checking their contracts would load their configuration and write into them.
	test('watched changes in linked packages and under .meeko/ do not check those projects', async () => {
		const page = '<script lang="ts"></script><template><p>Home</p></template>\n'
		const nested = ['node_modules/linked', '.meeko/tmp/fixture']
		const files: Record<string, string> = { 'app/pages/index.meeko': page, 'app/components/Card.meeko': page }
		for (const directory of nested) {
			files[`${directory}/package.json`] = '{"private":true,"type":"module"}\n'
			files[`${directory}/app/pages/index.meeko`] = page
		}
		const root = await project('lsp-ignored-', files)
		try {
			const trusted = await inProcess(root)
			try {
				// An open component loads the workspace's project, which every reported path is under.
				await trusted.waitForDiagnostics(await trusted.open(join(root, 'app', 'components', 'Card.meeko')), () => true)
				const changed = async (path: string): Promise<void> => {
					await trusted.connection.sendNotification(DidChangeWatchedFilesNotification.type, {
						changes: [{ uri: pathToFileURL(join(root, path, 'app', 'pages', 'index.meeko')).href, type: FileChangeType.Changed }],
					})
				}
				for (const directory of nested) await changed(directory)
				await changed('.')
				const generated = (directory: string): string => join(root, directory, '.meeko', 'generated')
				const deadline = Date.now() + 30_000
				while (!existsSync(generated('.')) && Date.now() < deadline) await new Promise((done) => setTimeout(done, 100))
				assert.ok(existsSync(generated('.')), "A change in the workspace's own pages checks its contracts")
				await new Promise((done) => setTimeout(done, 1500))
				for (const directory of nested) assert.ok(!existsSync(generated(directory)), `${directory} was checked`)
			} finally {
				await trusted.close()
			}
		} finally {
			await rm(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 })
		}
	})

	test('project page contracts run on save only in trusted workspaces, with the props type as range', async () => {
		const layoutSource = '<script lang="ts">const props = defineProps<{ outlet: object; missing: string }>();</script><template><p>Shell</p></template>\n'
		const root = await project('lsp-contract-', {
			'app/pages/index.meeko': '<script lang="ts"></script><template><p>Home</p></template>\n',
			'app/layouts/default.meeko': layoutSource,
		})
		try {
			const layout = join(root, 'app', 'layouts', 'default.meeko')
			const trusted = await inProcess(root)
			try {
				const uri = await trusted.open(layout)
				const diagnostics = await trusted.waitForDiagnostics(uri, (items) => items.some((item) => item.code === 'MEEK_LAYOUT_PROPS'))
				const contract = diagnostics.find((item) => item.code === 'MEEK_LAYOUT_PROPS')!
				assert.equal(trusted.document(uri).getText(contract.range), '{ outlet: object; missing: string }')
				const fixed = layoutSource.replace('; missing: string', '')
				await writeFile(layout, fixed)
				await trusted.change(uri, fixed)
				await trusted.connection.sendNotification(DidSaveTextDocumentNotification.type, { textDocument: { uri } })
				await trusted.waitForDiagnostics(uri, (items) => !items.some((item) => item.code === 'MEEK_LAYOUT_PROPS'))
			} finally {
				await trusted.close()
			}
			await writeFile(layout, layoutSource)
			const untrusted = await inProcess(root, { trusted: false })
			try {
				const uri = await untrusted.open(layout)
				await untrusted.waitForDiagnostics(uri, () => true)
				await new Promise((resolve) => setTimeout(resolve, 2500))
				assert.ok(!untrusted.diagnostics.get(uri)?.some((item) => item.code === 'MEEK_LAYOUT_PROPS'))
			} finally {
				await untrusted.close()
			}
		} finally {
			await rm(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 })
		}
	})
})

const serverPage = `<script server lang="ts">
import { definePage } from "@meekojs/meeko/framework";
const label: number = "wrong";
export const route = definePage({
  load: async () => findUser(),
});
</script>

<script lang="ts">
const props = defineProps<{ data: { name: string } }>();
const count = signal(1);
</script>
<template><p>{props.data.name}{count.value}</p></template>
`

const bodyPage = `<script server lang="ts">
const { url } = usePage();
const row = findUser();
export const user = { name: row.name, path: url.pathname };
export const head = { title: user.name };
</script>

<script lang="ts">
const label = signal(user.name);
</script>
<template><p>{user.path}{label.value}</p></template>
`

const modesPage = `<script server lang="ts">
export const route = definePage({ render: "" });
</script>
<script lang="ts">
const page = defin;
const later = 1;
</script>
<template><p>{later}</p></template>
`

const headPage = `<script server lang="ts">
const { url } = usePage();
useHead({ title: url.pathname });
const fix = useSe;
export const path = url.pathname;
</script>
<template><p>{path}</p></template>
`

const leakPage = `<script lang="ts">
const user = findUser();
</script>
<template><p>{user.name}</p></template>
`

describe('Meeko language server <script server> blocks', () => {
	let root: string
	let client: Client
	const file = (name: string) => join(root, name)

	before(async () => {
		root = await project('lsp-route-block-', {
			'server/utils/users.ts': '/** Loads the current user. */\nexport function findUser(): { name: string } { return { name: "Ada" }; }\n',
			'app/pages/index.meeko': serverPage,
			'app/pages/browser.meeko': `<script server lang="ts">
import { definePage } from "@meekojs/meeko/framework";
export const route = definePage({ render: "client", load: async () => findUser() });
</script>
<script lang="ts">
const props = defineProps<{ data: { name: string } }>();
</script>
<template><p>{props.data.name}</p></template>
`,
			'app/pages/profile.meeko': bodyPage,
			'app/pages/modes.meeko': modesPage,
			'app/pages/meta.meeko': headPage,
			'app/pages/leak.meeko': leakPage,
			'app/components/Widget.meeko': `<script server lang="ts">
export const route = {};
</script>
<script lang="ts">
const text = "widget";
</script>
<template><p>{text}</p></template>
`,
		})
		client = await inProcess(root, { projectContracts: false })
	})

	after(async () => {
		await client?.close()
		if (root) await rm(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 })
	})

	test('reports TypeScript errors inside the block at their .meeko line and column', async () => {
		const uri = await client.open(file('app/pages/index.meeko'))
		const diagnostics = await client.waitForDiagnostics(uri, (items) => items.some((item) => item.code === 'TS2322'))
		const error = diagnostics.find((item) => item.code === 'TS2322')!
		assert.deepEqual(error.range, { start: { line: 2, character: 6 }, end: { line: 2, character: 11 } })
		assert.equal(client.document(uri).getText(error.range), 'label')
		assert.ok(!diagnostics.some((item) => item.code === 'MEEK044' || item.code === 'MEEK_AUTOIMPORT'), JSON.stringify(diagnostics))
		assert.equal(diagnostics.length, 1, JSON.stringify(diagnostics))

		await client.change(uri, serverPage.replace('"wrong"', '1'))
		await client.waitForDiagnostics(uri, (items) => items.length === 0)
	})

	test('hover, completion and definition use server autoimports inside the block', async () => {
		const uri = await client.open(file('app/pages/index.meeko'))
		const page = await client.connection.sendRequest(HoverRequest.type, { textDocument: { uri }, position: client.position(uri, 'definePage({', 2) })
		assert.match((page?.contents as MarkupContent).value, /definePage/)
		const hover = await client.connection.sendRequest(HoverRequest.type, { textDocument: { uri }, position: client.position(uri, 'findUser()', 2) })
		assert.match((hover?.contents as MarkupContent).value, /findUser\(\): \{\s*name: string;\s*\}[\s\S]*Loads the current user/)
		assert.deepEqual(hover?.range?.start, client.position(uri, 'findUser()'))

		const completions = await client.connection.sendRequest(CompletionRequest.type, { textDocument: { uri }, position: client.position(uri, 'findUser()', 4) })
		const items = Array.isArray(completions) ? completions : (completions?.items ?? [])
		const entry = items.find((item) => item.label === 'findUser')
		assert.ok(entry, 'server autoimport completion')
		const resolved = (await client.connection.sendRequest(CompletionResolveRequest.type, entry)) as CompletionItem
		assert.match(resolved.detail ?? '', /findUser/)

		const definitions = (await client.connection.sendRequest(DefinitionRequest.type, { textDocument: { uri }, position: client.position(uri, 'findUser()', 2) })) as Location[]
		assert.ok(
			definitions.some((item) => item.uri.endsWith('/server/utils/users.ts')),
			JSON.stringify(definitions),
		)
		const local = (await client.connection.sendRequest(ReferencesRequest.type, { textDocument: { uri }, position: client.position(uri, 'label', 1), context: { includeDeclaration: true } })) as Location[]
		assert.deepEqual(
			local.map((item) => client.document(uri).getText(item.range)),
			['label'],
		)
	})

	test('the component script keeps working in a file with a block', async () => {
		const uri = await client.open(file('app/pages/index.meeko'))
		const hover = await client.connection.sendRequest(HoverRequest.type, { textDocument: { uri }, position: client.position(uri, 'count.value', 2, '<template>') })
		assert.match((hover?.contents as MarkupContent).value, /const count: Signal<number>/)
		const definitions = (await client.connection.sendRequest(DefinitionRequest.type, { textDocument: { uri }, position: client.position(uri, 'props.data', 1, '<template>') })) as Location[]
		assert.ok(definitions.some((item) => item.uri === uri && client.document(uri).offsetAt(item.range.start) === client.document(uri).getText().indexOf('const props') + 'const '.length))
		// The block's autoimports never leak into the component script, and vice versa.
		const completions = await client.connection.sendRequest(CompletionRequest.type, { textDocument: { uri }, position: client.position(uri, 'signal(1)', 2) })
		const items = Array.isArray(completions) ? completions : (completions?.items ?? [])
		assert.ok(items.some((item) => item.label === 'signal'))

		const symbols = (await client.connection.sendRequest(DocumentSymbolRequest.type, { textDocument: { uri } })) as DocumentSymbol[]
		assert.deepEqual(
			symbols.map((item) => item.name),
			['<script server>', '<script>', '<template>'],
		)
		assert.deepEqual(
			symbols[0]!.children?.map((item) => item.name),
			['definePage', 'label', 'route'],
		)
		assert.deepEqual(
			symbols[1]!.children?.map((item) => item.name),
			['props', 'count'],
		)
	})

	test('exports of top-level server code are typed in the script and template and lead to their export', async () => {
		const uri = await client.open(file('app/pages/profile.meeko'))
		await client.waitForDiagnostics(uri, (items) => items.length === 0)
		const hover = await client.connection.sendRequest(HoverRequest.type, { textDocument: { uri }, position: client.position(uri, 'user.name', 1, '<script lang') })
		assert.match((hover?.contents as MarkupContent).value, /const user: [\s\S]*name: string[\s\S]*path: string/)
		const exported = client.document(uri).getText().indexOf('export const user') + 'export const '.length
		for (const position of [client.position(uri, 'user.name', 1, '<script lang'), client.position(uri, 'user.path', 1, '<template>')]) {
			const definitions = (await client.connection.sendRequest(DefinitionRequest.type, { textDocument: { uri }, position })) as Location[]
			assert.deepEqual(
				definitions.map((item) => [item.uri, client.document(uri).offsetAt(item.range.start), client.document(uri).getText(item.range)]),
				[[uri, exported, 'user']],
			)
		}
		// usePage() in the block is the framework's typed request.
		const request = await client.connection.sendRequest(HoverRequest.type, { textDocument: { uri }, position: client.position(uri, 'url }', 1) })
		assert.match((request?.contents as MarkupContent).value, /url: URL/)
		// A wrong use of an export in the client script is a type error there.
		await client.change(uri, bodyPage.replace('const label = signal(user.name);', 'const label: number = user.name;'))
		const diagnostics = await client.waitForDiagnostics(uri, (items) => items.some((item) => item.code === 'TS2322'))
		assert.equal(client.document(uri).getText(diagnostics.find((item) => item.code === 'TS2322')!.range), 'label')
		await client.change(uri, bodyPage)
	})

	test('useHead and useSeoMeta are typed and completed in the block, other browser autoimports are not', async () => {
		const uri = await client.open(file('app/pages/meta.meeko'))
		// Only the unfinished `useSe`: the head APIs themselves type-check.
		const diagnostics = await client.waitForDiagnostics(uri, (items) => items.length > 0)
		assert.deepEqual(
			diagnostics.map((item) => client.document(uri).getText(item.range)),
			['useSe'],
			JSON.stringify(diagnostics),
		)
		const hover = await client.connection.sendRequest(HoverRequest.type, { textDocument: { uri }, position: client.position(uri, 'useHead(', 2) })
		assert.match((hover?.contents as MarkupContent).value, /useHead/)
		const completions = await client.connection.sendRequest(CompletionRequest.type, { textDocument: { uri }, position: client.position(uri, 'useSe;', 5) })
		const labels = (Array.isArray(completions) ? completions : (completions?.items ?? [])).map((item) => item.label)
		assert.ok(labels.includes('useSeoMeta'), JSON.stringify(labels.filter((item) => /^use/.test(item))))
		await client.change(uri, headPage.replace('useSe;', 'useTheme();'))
		const theme = await client.waitForDiagnostics(uri, (items) => items.some((item) => client.document(uri).getText(item.range) === 'useTheme'))
		assert.deepEqual(theme.map((item) => item.code).sort(), ['MEEK_AUTOIMPORT', 'TS2304'], JSON.stringify(theme))
		assert.match(String(theme.find((item) => item.code === 'MEEK_AUTOIMPORT')!.message), /useTheme no está disponible en el ámbito server/)
		const labelsAt = await client.connection.sendRequest(CompletionRequest.type, { textDocument: { uri }, position: client.position(uri, 'useTheme()', 5) })
		assert.ok(!(Array.isArray(labelsAt) ? labelsAt : (labelsAt?.items ?? [])).some((item) => item.label === 'useTheme' || item.label === 'useForm'))
		await client.change(uri, headPage)
	})

	test('a render: "client" block resolves autoimports in the client scope', async () => {
		const uri = await client.open(file('app/pages/browser.meeko'))
		const diagnostics = await client.waitForDiagnostics(uri, (items) => items.some((item) => item.code === 'MEEK_AUTOIMPORT'))
		const problem = diagnostics.find((item) => item.code === 'MEEK_AUTOIMPORT')!
		assert.equal(client.document(uri).getText(problem.range), 'findUser')
		assert.match(String(problem.message), /no está disponible en el ámbito client/)
	})

	test('definePage completes the four render modes in the block', async () => {
		const uri = await client.open(file('app/pages/modes.meeko'))
		const completions = await client.connection.sendRequest(CompletionRequest.type, { textDocument: { uri }, position: client.position(uri, 'render: "', 9) })
		const items = Array.isArray(completions) ? completions : (completions?.items ?? [])
		assert.deepEqual(items.map((item) => item.label).sort(), ['client', 'prerender', 'ssr', 'stream'])
	})

	test('the component script and template neither complete nor accept server-only APIs', async () => {
		const uri = await client.open(file('app/pages/modes.meeko'))
		const labels = async (position: { line: number; character: number }): Promise<string[]> => {
			const completions = await client.connection.sendRequest(CompletionRequest.type, { textDocument: { uri }, position })
			return (Array.isArray(completions) ? completions : (completions?.items ?? [])).map((item) => item.label)
		}
		const serverOnly = ['definePage', 'usePage', 'redirect', 'notFound', 'defineApiRoute', 'defineRpc', 'defineServerMiddleware', 'defineSocketChannel', 'defineServerRuntime', 'ApiError', 'createServerApp', 'hashPassword', 'findUser']
		for (const position of [client.position(uri, 'defin;', 5), client.position(uri, '{later}', 1)]) {
			const items = await labels(position)
			assert.ok(items.includes('defineProps') && items.includes('defineRouteMiddleware'), JSON.stringify(items.filter((item) => /^define/.test(item))))
			assert.deepEqual(
				items.filter((item) => serverOnly.includes(item)),
				[],
			)
		}
		// Without a dependency in package.json TypeScript would import the linked package by its path:
		// a public export comes from its entry instead.
		const listed = await client.connection.sendRequest(CompletionRequest.type, { textDocument: { uri }, position: client.position(uri, 'defin;', 5) })
		const middleware = (Array.isArray(listed) ? listed : (listed?.items ?? [])).find((item) => item.label === 'defineRouteMiddleware')!
		assert.equal(middleware.labelDetails?.description, '@meekojs/meeko/framework')
		const resolvedMiddleware = (await client.connection.sendRequest(CompletionResolveRequest.type, middleware)) as CompletionItem
		assert.deepEqual(
			resolvedMiddleware.additionalTextEdits?.map((edit) => edit.newText),
			['import { defineRouteMiddleware } from "@meekojs/meeko/framework";\n'],
		)
		// The block keeps them.
		const block = await labels(client.position(uri, 'definePage(', 3))
		assert.ok(block.includes('definePage'), JSON.stringify(block.filter((item) => /^define/.test(item))))

		const leak = await client.open(file('app/pages/leak.meeko'))
		const diagnostics = await client.waitForDiagnostics(leak, (items) => items.some((item) => item.code === 'MEEK108'))
		const error = diagnostics.find((item) => item.code === 'MEEK108')!
		assert.equal(client.document(leak).getText(error.range), 'findUser')
		assert.match(String(error.message), /server\/utils\/users\.ts, que sólo existe en el servidor/)
		assert.equal(error.severity, 1)

		await client.change(leak, leakPage.replace('const user = findUser();', 'const route = definePage({});\nconst user = { name: "Ada" };'))
		const warnings = await client.waitForDiagnostics(leak, (items) => items.some((item) => item.code === 'MEEK109'))
		const warning = warnings.find((item) => item.code === 'MEEK109')!
		assert.equal(client.document(leak).getText(warning.range), 'definePage')
		assert.equal(warning.severity, 2)
		await client.change(leak, leakPage)
	})

	test('MEEK044 and MEEK043 mark the opening tag of a misplaced or malformed block', async () => {
		const uri = await client.open(file('app/components/Widget.meeko'))
		const diagnostics = await client.waitForDiagnostics(uri, (items) => items.some((item) => item.code === 'MEEK044'))
		const placement = diagnostics.find((item) => item.code === 'MEEK044')!
		assert.equal(client.document(uri).getText(placement.range), '<script server lang="ts">')
		assert.match(String(placement.message), /sólo se admite en las páginas de app\/pages/)

		const page = await client.open(file('app/pages/index.meeko'))
		await client.change(page, serverPage.replace('<script server lang', '<script server="yes" lang'))
		const malformed = await client.waitForDiagnostics(page, (items) => items.some((item) => item.code === 'MEEK043'))
		assert.equal(client.document(page).getText(malformed.find((item) => item.code === 'MEEK043')!.range), '<script server="yes" lang="ts">')
		await client.change(page, serverPage)
		await client.waitForDiagnostics(page, (items) => !items.some((item) => item.code === 'MEEK043'))
	})

	test('defineLayout is typed and documented in a named layout, and MEEK144 elsewhere', async () => {
		const layout = '<script lang="ts">\ndefineLayout({ pages: ["(dashboard)/**"] });\n</script>\n<template><MeekoOutlet /></template>\n'
		await mkdir(file('app/layouts'), { recursive: true })
		await writeFile(file('app/layouts/dashboard.meeko'), layout)
		const uri = await client.open(file('app/layouts/dashboard.meeko'), layout.replace('"(dashboard)/**"', '1'))
		const typed = await client.waitForDiagnostics(uri, (items) => items.some((item) => item.code === 'TS2322'))
		assert.equal(client.document(uri).getText(typed.find((item) => item.code === 'TS2322')!.range), '1')
		await client.change(uri, layout)
		await client.waitForDiagnostics(uri, (items) => items.length === 0)
		const hover = await client.connection.sendRequest(HoverRequest.type, { textDocument: { uri }, position: client.position(uri, 'defineLayout', 2) })
		assert.match((hover?.contents as MarkupContent).value, /declara las páginas que envuelve/)

		const widget = await client.open(file('app/components/Shell.meeko'), layout)
		const misplaced = await client.waitForDiagnostics(widget, (items) => items.some((item) => item.code === 'MEEK144'))
		assert.equal(client.document(widget).getText(misplaced.find((item) => item.code === 'MEEK144')!.range), 'defineLayout')
	})

	test('formatting indents script, server block, template and style only with indentSections', async () => {
		const source = '<script server lang="ts">\nexport const route={load:()=>({ ok:true })};\n</script>\n<script lang="ts">\nconst count=signal(0);\n</script>\n<template>\n<section>\n<button  class="counter">{count.value}</button>\n<pre>a\n  b</pre>\n</section>\n</template>\n<style>.counter{color:red;}</style>\n'
		const formatOnce = async (format: Client, uri: string, text: string): Promise<string> => {
			await format.change(uri, text)
			const edits = (await format.connection.sendRequest(DocumentFormattingRequest.type, { textDocument: { uri }, options: { tabSize: 2, insertSpaces: true } })) ?? []
			return applyEdits(text, edits)
		}

		const plain = await client.open(file('app/pages/format.meeko'), source)
		const flat = await formatOnce(client, plain, source)
		assert.ok(flat.includes('\nexport const route = { load: () => ({ ok: true }) };\n'), flat)
		assert.ok(flat.includes('\nconst count = signal(0);\n'), flat)
		assert.ok(flat.includes('\n.counter {\n  color: red;\n}\n'), flat)
		assert.equal(await formatOnce(client, plain, flat), flat, 'formatting without indentation is idempotent')

		// A client with workspace/configuration answers the meeko.format section.
		const configured = await inProcess(root, { projectContracts: false, format: { indentSections: false } }, { configuration: true })
		const sections: unknown[] = []
		configured.connection.onRequest(ConfigurationRequest.type, (params) => {
			sections.push(...params.items.map((item) => item.section))
			return params.items.map(() => ({ indentSections: true }))
		})
		try {
			const uri = await configured.open(file('app/pages/format.meeko'), flat)
			for (const newline of ['\n', '\r\n']) {
				const input = flat.replaceAll('\n', newline)
				const indented = await formatOnce(configured, uri, input)
				const lines = indented.split(newline)
				if (newline === '\r\n') assert.ok(!indented.replaceAll('\r\n', '').includes('\n'), 'keeps CRLF line endings')
				assert.ok(lines.includes('  export const route = { load: () => ({ ok: true }) };'), indented)
				assert.ok(lines.includes('  const count = signal(0);'), indented)
				assert.ok(lines.includes('  .counter {') && lines.includes('    color: red;') && lines.includes('  }'), indented)
				assert.ok(lines.includes('  <section>') && lines.includes('    <button class="counter">{count.value}</button>') && lines.includes('  </section>'), indented)
				// Preformatted content never changes; HTML ignores the line feed Prettier adds after <pre>.
				assert.ok(indented.includes(`<pre>${newline}a${newline}  b</pre>`), indented)
				assert.equal(await formatOnce(configured, uri, indented), indented, 'formatting with indentation is idempotent')
				// Turning the option off removes the base indentation again.
				assert.equal(await formatOnce(client, plain, indented), input)
			}
			assert.ok(sections.includes('meeko.format'), JSON.stringify(sections))
		} finally {
			await configured.close()
		}

		// Without workspace/configuration the initialization options apply.
		const fallback = await inProcess(root, { projectContracts: false, format: { indentSections: true } })
		try {
			const uri = await fallback.open(file('app/pages/format.meeko'), flat)
			assert.ok((await formatOnce(fallback, uri, flat)).includes('\n  const count = signal(0);\n'))
		} finally {
			await fallback.close()
		}
	})
})

describe('Meeko language server page contracts with <script server>', () => {
	test('a contract error still points to defineProps of the component script', async () => {
		const source = `<script server lang="ts">
import { definePage } from "@meekojs/meeko/framework";
export const route = definePage({ load: () => ({ name: "Ada" }) });
</script>
<script lang="ts">
const props = defineProps<{ data: { name: number } }>();
</script>
<template><p>{props.data.name}</p></template>
`
		const root = await project('lsp-route-block-contract-', { 'app/pages/index.meeko': source })
		try {
			const trusted = await inProcess(root)
			try {
				const uri = await trusted.open(join(root, 'app', 'pages', 'index.meeko'))
				const diagnostics = await trusted.waitForDiagnostics(uri, (items) => items.some((item) => item.code === 'MEEK_PAGE_PROPS'))
				const contract = diagnostics.find((item) => item.code === 'MEEK_PAGE_PROPS')!
				assert.equal(trusted.document(uri).getText(contract.range), '{ data: { name: number } }')
			} finally {
				await trusted.close()
			}
		} finally {
			await rm(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 })
		}
	})
})

describe('meeko lsp --stdio', () => {
	test('a spawned server answers initialize, diagnostics and hover over JSON-RPC like meeko check', async () => {
		const root = await project('lsp-stdio-', { 'Bad.meeko': badComponent })
		const child = spawn(process.execPath, [resolve('dist/cli.js'), 'lsp', '--stdio'], { stdio: ['pipe', 'pipe', 'inherit'] })
		const exited = new Promise<number | null>((resolve) => child.once('exit', resolve))
		const client = new Client(createProtocolConnection(new StreamMessageReader(child.stdout), new StreamMessageWriter(child.stdin)))
		try {
			const result = await client.initialize(root)
			assert.equal(result.serverInfo?.name, 'meeko-language-server')
			assert.equal(result.serverInfo?.version, JSON.parse(await readFile('package.json', 'utf8')).version)
			const uri = await client.open(join(root, 'Bad.meeko'))
			const diagnostics = await client.waitForDiagnostics(uri, (items) => items.length >= 2)
			const cliPath = resolve('dist/cli.js')
			const cli = await new Promise<string>((done, reject) => {
				const check = spawn(process.execPath, [cliPath, 'check', join(root, 'Bad.meeko'), '--json'], { stdio: ['ignore', 'pipe', 'inherit'] })
				let output = ''
				check.stdout.on('data', (chunk: Buffer) => {
					output += chunk.toString()
				})
				check.once('error', reject)
				check.once('exit', () => done(output))
			})
			const expected = (JSON.parse(cli) as Array<{ code: string; location: { offset: number } }>).map((item) => `${item.code}:${item.location.offset}`)
			assert.deepEqual(diagnostics.map((item) => `${item.code}:${client.document(uri).offsetAt(item.range.start)}`).sort(), [...new Set(expected)].sort())
			const hover = await client.connection.sendRequest(HoverRequest.type, { textDocument: { uri }, position: client.position(uri, 'count.missing', 1) })
			assert.match((hover?.contents as MarkupContent).value, /const count: 1/)
			await client.connection.sendRequest(ShutdownRequest.type)
			await client.connection.sendNotification(ExitNotification.type)
			assert.equal(await exited, 0)
		} finally {
			client.connection.dispose()
			child.kill()
			await rm(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 })
		}
	})

	test('the meeko-language-server bin starts the same server and rejects a missing transport', async () => {
		const usage = spawn(process.execPath, [resolve('dist/language-server/main.js')], { stdio: ['ignore', 'ignore', 'pipe'] })
		let stderr = ''
		usage.stderr.on('data', (chunk: Buffer) => {
			stderr += chunk.toString()
		})
		assert.equal(await new Promise((resolve) => usage.once('exit', resolve)), 1)
		assert.match(stderr, /--stdio/)
		const child = spawn(process.execPath, [resolve('dist/language-server/main.js'), '--stdio'], { stdio: ['pipe', 'pipe', 'inherit'] })
		const exited = new Promise<number | null>((resolve) => child.once('exit', resolve))
		const client = new Client(createProtocolConnection(new StreamMessageReader(child.stdout), new StreamMessageWriter(child.stdin)))
		try {
			const result = await client.initialize(resolve('.'))
			assert.ok(result.capabilities.semanticTokensProvider)
			await client.connection.sendRequest(ShutdownRequest.type)
			await client.connection.sendNotification(ExitNotification.type)
			assert.equal(await exited, 0)
		} finally {
			client.connection.dispose()
			child.kill()
		}
	})
})

describe('Meeko language server components with defineEmits and PascalCase tags', () => {
	let root: string
	let client: Client
	const file = (name: string) => join(root, name)
	const child = `<script lang="ts">
const props = defineProps<{ id: number }>();
const emit = defineEmits<{ save: [id: number]; close: [] }>();
</script>
<template><button on:click="() => emit('save', props.id)">Save</button></template>
`
	const page = (body: string): string => `<script lang="ts">
const saved: number[] = [];
</script>
<template>
<section>
${body}
</section>
</template>
`
	const valid = page('<SaveButton bind:id="1" on:save="(id) => saved.push(id)" />\n<SaveButton bind:id="2"></SaveButton>')

	before(async () => {
		// The package resolves to src/ so the test does not depend on a build of dist/; every
		// entry the generated framework files import is mapped, so they type-check too.
		const source = (file: string): string[] => [join(repositoryRoot, 'src', file).replaceAll('\\', '/')]
		root = await project(
			'lsp-components-',
			{
				'tsconfig.json': `${JSON.stringify({
					compilerOptions: {
						strict: true,
						types: ['node'],
						paths: {
							'@meekojs/meeko/framework': source('framework.ts'),
							'@meekojs/meeko/server': source('framework-server.ts'),
							'@meekojs/meeko/internal': source('internal.ts'),
							'@meekojs/meeko': source('index.ts'),
						},
					},
				})}\n`,
				'app/components/save-button.meeko': child,
				'app/pages/index.meeko': valid,
			},
			false,
		)
		client = await inProcess(root, { projectContracts: false })
	})

	after(async () => {
		await client?.close()
		if (root) await rm(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 })
	})

	test('on:event diagnostics cover the directive of a PascalCase tag', async () => {
		const uri = await client.open(file('app/pages/index.meeko'))
		await client.waitForDiagnostics(uri, (items) => items.length === 0)
		await client.change(uri, valid.replace('(id) => saved.push(id)', '(id: string) => saved.push(Number(id))'))
		const wrong = await client.waitForDiagnostics(uri, (items) => items.some((item) => item.code === 'TS2322'))
		assert.equal(client.document(uri).getText(wrong.find((item) => item.code === 'TS2322')!.range), 'on:save')
		await client.change(uri, valid.replace('on:save=', 'on:nope='))
		const unknown = await client.waitForDiagnostics(uri, (items) => items.some((item) => item.code === 'TS2353'))
		assert.equal(client.document(uri).getText(unknown.find((item) => item.code === 'TS2353')!.range), 'on:nope')
		await client.change(uri, valid.replace('bind:id="2">', 'bind:id="2" bind:onSave="() => {}" on:save="() => {}">'))
		const duplicate = await client.waitForDiagnostics(uri, (items) => items.some((item) => item.code === 'MEEK048'))
		assert.match(String(duplicate.find((item) => item.code === 'MEEK048')!.message), /bind:onSave y on:save/)
		await client.change(uri, valid)
		await client.waitForDiagnostics(uri, (items) => items.length === 0)
	})

	test('hover and definition of a component tag lead to its .meeko', async () => {
		const uri = await client.open(file('app/pages/index.meeko'), valid)
		for (const position of [client.position(uri, 'SaveButton', 2), client.position(uri, '/SaveButton', 3)]) {
			const hover = await client.connection.sendRequest(HoverRequest.type, { textDocument: { uri }, position })
			const value = (hover?.contents as MarkupContent).value
			assert.match(value, /^```ts\n<SaveButton\n {2}id: number\n {2}on:save\(id: number\)\n {2}on:close\(\)\n\/>\n```/)
			assert.match(value, /Componente · \[app\/components\/save-button\.meeko\]\(file:/)
			assert.equal(client.document(uri).getText(hover!.range!), 'SaveButton')
			const definitions = (await client.connection.sendRequest(DefinitionRequest.type, { textDocument: { uri }, position })) as Location[]
			assert.equal(definitions.length, 1, JSON.stringify(definitions))
			assert.ok(definitions[0]!.uri.endsWith('/app/components/save-button.meeko'), JSON.stringify(definitions))
		}
	})

	test('completion offers component names, event names and emit events', async () => {
		const uri = await client.open(file('app/pages/index.meeko'), valid)
		await client.waitForDiagnostics(uri, (items) => items.length === 0)
		const typing = page('<Sa')
		await client.change(uri, typing)
		const tags = await client.connection.sendRequest(CompletionRequest.type, { textDocument: { uri }, position: client.position(uri, '<Sa', 3) })
		const tagItems = Array.isArray(tags) ? tags : (tags?.items ?? [])
		const tag = tagItems.find((item) => item.label === 'SaveButton')
		assert.ok(tag, JSON.stringify(tagItems))
		assert.equal(tag.detail, 'app/components/save-button.meeko')

		const partial = valid.replace('on:save=', 'on:s=')
		await client.change(uri, partial)
		const events = await client.connection.sendRequest(CompletionRequest.type, { textDocument: { uri }, position: client.position(uri, 'on:s=', 4) })
		const eventItems = Array.isArray(events) ? events : (events?.items ?? [])
		// The child's events, replacing the whole name; the value is already there.
		assert.deepEqual(eventItems.map((item) => item.label).sort(), ['on:close', 'on:save'], JSON.stringify(eventItems))
		const save = eventItems.find((item) => item.label === 'on:save')!
		assert.equal(applyEdits(partial, [save.textEdit as TextEdit]), valid)
		const resolved = (await client.connection.sendRequest(CompletionResolveRequest.type, save)) as CompletionItem
		assert.equal(resolved.detail, 'on:save(id: number)')
		await client.change(uri, valid)

		const childUri = await client.open(file('app/components/save-button.meeko'))
		const names = await client.connection.sendRequest(CompletionRequest.type, { textDocument: { uri: childUri }, position: client.position(childUri, "emit('save'", 6) })
		const nameItems = Array.isArray(names) ? names : (names?.items ?? [])
		assert.ok(
			['save', 'close'].every((name) => nameItems.some((item) => item.label === name)),
			JSON.stringify(nameItems.map((item) => item.label)),
		)
		const hover = await client.connection.sendRequest(HoverRequest.type, { textDocument: { uri: childUri }, position: client.position(childUri, 'emit =', 1) })
		assert.match((hover?.contents as MarkupContent).value, /save: \[id: number\];/)
	})

	test('formatting keeps PascalCase tags and their self-closing form', async () => {
		const compact = page('<div>\n<SaveButton bind:id="1" on:save="(id) => saved.push(id)" /><SaveButton bind:id="2"></SaveButton>\n<p>after</p>\n</div>')
		const formatWith = async (format: Client): Promise<string> => {
			const uri = await format.open(file('app/pages/index.meeko'), compact)
			const edits = (await format.connection.sendRequest(DocumentFormattingRequest.type, { textDocument: { uri }, options: { tabSize: 2, insertSpaces: true } })) ?? []
			return applyEdits(compact, edits)
		}
		// Without whitespace between the two components Prettier keeps them adjacent.
		const flat = await formatWith(client)
		assert.ok(flat.includes('\n    <SaveButton bind:id="1" on:save="(id) => saved.push(id)" /><SaveButton\n      bind:id="2"\n    ></SaveButton>\n'), flat)
		assert.ok(flat.includes('\n    <p>after</p>\n'), flat)
		const indentedClient = await inProcess(root, { projectContracts: false, format: { indentSections: true } })
		try {
			const indented = await formatWith(indentedClient)
			assert.ok(indented.includes('\n      <SaveButton bind:id="1" on:save="(id) => saved.push(id)" /><SaveButton\n        bind:id="2"\n      ></SaveButton>\n'), indented)
			assert.ok(indented.includes('\n      <p>after</p>\n'), indented)
		} finally {
			await indentedClient.close()
		}
	})
})

/** The items of a completion response, a list or an array. */
function itemsOf(result: CompletionItem[] | { items: CompletionItem[] } | null | undefined): CompletionItem[] {
	return Array.isArray(result) ? result : (result?.items ?? [])
}

/** Waits until `check` holds or the time runs out; the project check runs tsc, so it takes seconds. */
async function eventually(check: () => boolean, message: () => string, timeout = 90_000): Promise<void> {
	const deadline = Date.now() + timeout
	while (!check()) {
		if (Date.now() > deadline) throw new Error(message())
		await new Promise((done) => setTimeout(done, 100))
	}
}

const builtinLayout = `<script lang="ts">
const id = "1";
</script>
<template>
  <header><MeekoLink to="/users/[id]" bind:params="{ id }" class="brand">Perfil</MeekoLink></header>
  <main><MeekoOutlet /></main>
</template>
`

const documentedCard = `<script lang="ts">
type CardVariant = "primary" | "secondary";
const props = defineProps<{
  /** Estilo de la tarjeta. */
  variant?: CardVariant;
  title: string;
}>();
const snippets = defineSnippets<{ header?: []; default: [] }>();
</script>
<template><article class={props.variant}><render snippet="snippets.header" /><h2>{props.title}</h2><render snippet="snippets.default" /></article></template>
`

/**
 * A type in the script that starts with `Meeko`: completion lists the package's exports and local
 * names. `useRoute` brings the package's framework declarations into the program.
 */
const typing = `<script lang="ts">
const route = useRoute();
type MeekoLocalAlias = { local: true };
type Wanted = Meeko;
</script>
<template><p>{route.path.value}</p></template>
`

describe('Meeko language server built-in tags, component hover and completion', () => {
	/** Files of a project whose `@meekojs/meeko` is the repository, linked (junction) or installed. */
	const files: Record<string, string> = {
		'package.json': `${JSON.stringify({ private: true, type: 'module', dependencies: { '@meekojs/meeko': 'link:meeko' } })}\n`,
		'tsconfig.json': `${JSON.stringify({ compilerOptions: { strict: true, module: 'ESNext', moduleResolution: 'Bundler', target: 'ES2022', types: [], skipLibCheck: true, noEmit: true, allowArbitraryExtensions: true }, include: ['lib/**/*.ts'] })}\n`,
		'lib/meeko-local.ts': '/** Opciones del proyecto. */\nexport interface MeekoLocalOptions { readonly name: string }\n',
		'app/layouts/default.meeko': builtinLayout,
		'app/pages/index.meeko': '<script lang="ts"></script><template><AppCard title="Hola" variant="primary">Cuerpo</AppCard></template>\n',
		'app/pages/users/[id].meeko': '<script lang="ts"></script><template><p>User</p></template>\n',
		'app/pages/typing.meeko': typing,
		'app/components/AppCard.meeko': documentedCard,
	}

	test('<MeekoLink> and <MeekoOutlet> hover with their props and go to the type that declares them', async () => {
		const root = await project('lsp-builtins-', files)
		const client = await inProcess(root, { projectContracts: false })
		try {
			const uri = await client.open(join(root, 'app', 'layouts', 'default.meeko'))
			await client.waitForDiagnostics(uri, () => true)
			const hoverAt = async (needle: string, delta: number): Promise<{ value: string; range: string }> => {
				const hover = await client.connection.sendRequest(HoverRequest.type, { textDocument: { uri }, position: client.position(uri, needle, delta) })
				return { value: (hover?.contents as MarkupContent | undefined)?.value ?? '', range: hover?.range ? client.document(uri).getText(hover.range) : '' }
			}
			const link = await hoverAt('<MeekoLink', 3)
			assert.equal(link.range, 'MeekoLink')
			assert.match(link.value, /^```ts\n<MeekoLink\n {2}to: "\/users\/\[id\]"\n {2}bind:params\?: [^\n]+\n {2}bind:search\?: Readonly<Record<string, [^\n]+>>\n {2}match\?: "exact" \| "prefix"\n {2}bind:resolve\?: boolean\n {2}\/\/ …y \d+ atributos HTML\n>\n {2}default\?\(\)\n<\/MeekoLink>\n```/)
			assert.doesNotMatch(link.value, /\bany\b/)
			assert.match(link.value, /props: \[`MeekoLinkProps`\]\(file:\/\/\/[^)]+framework\.d\.ts#L\d+,\d+\)/)
			assert.match(link.value, /- `bind:params`: Parámetros de una ruta dinámica/)
			assert.match(link.value, /- `match`: Cuándo el enlace está activo/)
			assert.match(link.value, /\[Guía de `<MeekoLink>`\]\(https:\/\/github\.com\/meekojs\/meeko\/blob\/main\/docs\/framework\.md#meekooutlet--y-meekolink\)/)
			// The closing tag hovers the same.
			assert.equal((await hoverAt('/MeekoLink', 3)).range, 'MeekoLink')
			const outlet = await hoverAt('<MeekoOutlet', 3)
			assert.match(outlet.value, /^```ts\n<MeekoOutlet \/>\n```\n\nEtiqueta de Meeko · props: \[`MeekoOutletProps`\]/)
			assert.match(outlet.value, /MEEK104/)
			// The attributes have the types of MeekoLinkProps, with their JSDoc.
			const params = await hoverAt('bind:params', 'bind:pa'.length)
			assert.match(params.value, /\(property\) MeekoLinkProps<"\/users\/\[id\]">\.params\?/)
			assert.match(params.value, /Parámetros de una ruta dinámica/)

			for (const [needle, name] of [
				['<MeekoLink', 'MeekoLinkProps'],
				['<MeekoOutlet', 'MeekoOutletProps'],
			] as const) {
				const definitions = (await client.connection.sendRequest(DefinitionRequest.type, { textDocument: { uri }, position: client.position(uri, needle, 3) })) as Location[]
				assert.equal(definitions.length, 1, JSON.stringify(definitions))
				assert.match(definitions[0]!.uri, /\/dist\/framework\.d\.ts$/)
				const text = await readFile(new URL(definitions[0]!.uri), 'utf8')
				const declaration = TextDocument.create(definitions[0]!.uri, 'typescript', 0, text).getText(definitions[0]!.range)
				assert.equal(declaration, name)
			}
			// `to="…"` goes to the page of the route.
			const page = (await client.connection.sendRequest(DefinitionRequest.type, { textDocument: { uri }, position: client.position(uri, '/users/[id]"', 2) })) as Location[]
			assert.ok(
				page.some((item) => item.uri.endsWith('/app/pages/users/%5Bid%5D.meeko')),
				JSON.stringify(page),
			)

			// Completion: the props of the tag and the attributes of the <a> it renders, never href.
			const attributes = itemsOf(await client.connection.sendRequest(CompletionRequest.type, { textDocument: { uri }, position: client.position(uri, ' class="brand"', 1) })).map((item) => item.label)
			assert.ok(attributes.includes('bind:search') && attributes.includes('match') && attributes.includes('target') && attributes.includes('on:'), JSON.stringify(attributes))
			assert.ok(!attributes.includes('href') && !attributes.includes('to') && !attributes.includes('bind:params'), JSON.stringify(attributes))
		} finally {
			await client.close()
			await rm(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 })
		}
	})

	/** The line and column (1-based) of a diagnostic, and its text in the document. */
	const placeOf = (document: TextDocument, diagnostic: Diagnostic): string => `${diagnostic.range.start.line + 1}:${diagnostic.range.start.character + 1} ${document.getText(diagnostic.range)}`

	test('<MeekoLink> and <component is="\'MeekoLink\'"> require params in a dynamic route and forbid them in a static one, as meeko check', async () => {
		const page = [
			'<script lang="ts">',
			'const props = defineProps<{ internal?: boolean }>();',
			'</script>',
			'<template>',
			'  <MeekoLink to="/users/[id]">missing</MeekoLink>',
			'  <MeekoLink to="/" bind:params="{ id: \'1\' }">extra</MeekoLink>',
			'  <MeekoLink to="/users/[id]" bind:params="{ id: \'1\' }">ok</MeekoLink>',
			'  <MeekoLink to="/">ok</MeekoLink>',
			'  <component is="props.internal ? \'MeekoLink\' : \'a\'" bind:to="\'/users/[id]\'" href="/x">missing in is</component>',
			'  <component is="props.internal ? \'MeekoLink\' : \'a\'" bind:to="\'/users/[id]\'" bind:params="{ id: \'1\' }" href="/x">ok in is</component>',
			'</template>',
			'',
		].join('\n')
		const root = await project('lsp-link-params-', { ...files, 'app/pages/links.meeko': page })
		// The project's generated route types (`meeko types`), as in an editor session after `meeko dev`.
		await prepareFrameworkTypes(root)
		const client = await inProcess(root, { projectContracts: false })
		try {
			const uri = await client.open(join(root, 'app', 'pages', 'links.meeko'))
			const diagnostics = await client.waitForDiagnostics(uri, (items) => items.length >= 3)
			const document = client.document(uri)
			const editor = diagnostics
				.filter((item) => /^TS2\d+$/.test(String(item.code)))
				.map((item) => placeOf(document, item))
				.sort()
			// meeko check reports the same lines for the same file.
			const checked = await checkApp(root)
			const lines = [...new Set(editor.map((place) => Number(place.split(':')[0])))].sort((a, b) => a - b)
			assert.deepEqual(lines, [5, 6, 9], JSON.stringify(editor))
			const checkedLines = [...new Set(checked.filter((item) => item.filename.endsWith('links.meeko')).map((item) => item.location.line))].sort((a, b) => a - b)
			assert.deepEqual(checkedLines, lines, JSON.stringify(checked))
		} finally {
			await client.close()
			await rm(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 })
		}
	})

	test('<MeekoLink> keeps params optional without generated routes', async () => {
		const page = '<script lang="ts"></script><template><MeekoLink to="/users/[id]">a</MeekoLink><MeekoLink to="/x" bind:params="{ id: \'1\' }">b</MeekoLink></template>\n'
		const root = await project('lsp-link-params-none-', { 'app/pages/index.meeko': page })
		const client = await inProcess(root, { projectContracts: false })
		try {
			const uri = await client.open(join(root, 'app', 'pages', 'index.meeko'))
			const diagnostics = await client.waitForDiagnostics(uri, () => true)
			assert.deepEqual(
				diagnostics.filter((item) => String(item.code).startsWith('TS2')).map((item) => `${String(item.code)} ${item.message}`),
				[],
			)
		} finally {
			await client.close()
			await rm(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 })
		}
	})

	test('the hover of a component is its signature in a ts block, with its file and JSDoc, without empty sections', async () => {
		const root = await project('lsp-card-hover-', files)
		const client = await inProcess(root, { projectContracts: false })
		try {
			const uri = await client.open(join(root, 'app', 'pages', 'index.meeko'))
			await client.waitForDiagnostics(uri, () => true)
			const hover = await client.connection.sendRequest(HoverRequest.type, { textDocument: { uri }, position: client.position(uri, '<AppCard', 2) })
			const value = (hover?.contents as MarkupContent).value
			assert.equal(value.slice(0, value.indexOf('```', 5) + 3), '```ts\n<AppCard\n  variant?: CardVariant\n  title: string\n>\n  header?()\n  default()\n</AppCard>\n```')
			assert.match(value, /\n\nComponente · \[app\/components\/AppCard\.meeko\]\(file:\/\/\/[^)]+\/app\/components\/AppCard\.meeko\)\n\n/)
			assert.match(value, /\*\*Props\*\*\n- `variant`: Estilo de la tarjeta\./)
			assert.doesNotMatch(value, /ninguno|Eventos|Modelos|\(componente\)/)
		} finally {
			await client.close()
			await rm(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 })
		}
	})

	for (const install of ['linked', 'installed'] as const) {
		test(`completion in the script leaves out virtual helpers and internal paths of a ${install} package`, async () => {
			const root = await project(`lsp-completion-${install}-`, files, install === 'linked')
			if (install === 'installed') {
				// A copy like an install: the manifest and the declarations of dist/, in node_modules.
				const target = join(root, 'node_modules', '@meekojs', 'meeko')
				await mkdir(target, { recursive: true })
				await cp(join(repositoryRoot, 'package.json'), join(target, 'package.json'))
				await cp(join(repositoryRoot, 'dist'), join(target, 'dist'), { recursive: true, filter: (source) => !/\.(?:js|map)$/.test(source) })
			}
			const client = await inProcess(root, { projectContracts: false })
			try {
				const uri = await client.open(join(root, 'app', 'pages', 'typing.meeko'))
				await client.waitForDiagnostics(uri, () => true)
				const position = client.position(uri, 'Meeko;', 'Meeko'.length)
				let items: CompletionItem[] = []
				// TypeScript resolves auto-import paths within a budget: ask again while the list is incomplete.
				for (let attempt = 0; attempt < 10; attempt++) {
					const result = await client.connection.sendRequest(CompletionRequest.type, { textDocument: { uri }, position })
					items = itemsOf(result)
					if (!Array.isArray(result) && !result?.isIncomplete) break
				}
				const labels = items.map((item) => item.label)
				assert.ok(labels.includes('MeekoLocalAlias'), JSON.stringify(labels))
				assert.deepEqual(
					labels.filter((label) => /^__meeko/i.test(label)),
					[],
				)
				const repository = repositoryRoot.replaceAll('\\', '/').toLowerCase()
				for (const item of items) {
					const data = (item.data as CompletionData | undefined)?.data
					const specifier = data?.moduleSpecifier ?? item.labelDetails?.description
					if (specifier) {
						assert.doesNotMatch(specifier, /^@meekojs\/meeko\/(?:internal|dist|src)/, item.label)
						assert.ok(!(/^\.\.?\//.test(specifier) && /meeko[\\/](?:dist|src)[\\/]/.test(specifier)), `${item.label} from ${specifier}`)
					}
					// An export of the package is imported from one of its public entries, never by its path.
					const file = data?.fileName?.replaceAll('\\', '/').toLowerCase()
					const inPackage = file && (file.startsWith(`${repository}/`) || file.includes('/node_modules/@meekojs/meeko/'))
					if (inPackage) assert.match(item.labelDetails?.description ?? '', /^@meekojs\/meeko(?:\/[a-z-]+)?$/, `${item.label} from ${file}`)
				}
				// Declared in dist/modules/define-meeko-config.d.ts and not exported by any entry: only its path
				// reaches it, so it is not offered.
				assert.ok(!labels.includes('MeekoAdapterName'), JSON.stringify(labels))
				const module = items.find((item) => item.label === 'MeekoModule')
				assert.ok(module, JSON.stringify(labels))
				// The props types of the built-in tags and RouteId are autoimported: offered without an import.
				for (const name of ['MeekoLinkProps', 'MeekoOutletProps', 'RouteId']) {
					const offered = items.filter((item) => item.label === name)
					assert.equal(offered.length, 1, `${name}: ${JSON.stringify(offered)}`)
					assert.equal(offered[0]!.labelDetails?.description, '@meekojs/meeko/framework')
					assert.equal(offered[0]!.data, undefined, `${name} adds no import`)
				}
				// The package's exports after the local names and the project's auto-imports.
				const local = items.find((item) => item.label === 'MeekoLocalAlias')!
				assert.ok(module.sortText! > local.sortText!, `${module.sortText} <= ${local.sortText}`)
				const project = items.find((item) => item.label === 'MeekoLocalOptions')
				if (project) assert.ok(module.sortText! > project.sortText!, `${module.sortText} <= ${project.sortText}`)
				const resolved = (await client.connection.sendRequest(CompletionResolveRequest.type, module)) as CompletionItem
				// Its own import, not a name added to the one the virtual code generates for `useRoute`.
				assert.equal(resolved.additionalTextEdits?.length, 1, JSON.stringify(resolved.additionalTextEdits))
				assert.match(resolved.additionalTextEdits[0]!.newText, /^import \{ (?:type )?MeekoModule \} from "@meekojs\/meeko\/framework";\n$/)
			} finally {
				await client.close()
				await rm(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 })
			}
		})
	}
})

describe('Meeko language server project check', () => {
	test('refreshes on a new component in a new folder, keeps checking with an empty one and reads unsaved text', async () => {
		const layoutSource = '<script lang="ts">const props = defineProps<{ outlet: object }>();</script><template><p>Shell</p></template>\n'
		const root = await project('lsp-project-check-', {
			'app/pages/index.meeko': '<script lang="ts"></script><template><p>Home</p></template>\n',
			'app/layouts/default.meeko': layoutSource,
		})
		const client = await inProcess(root)
		const watched = async (path: string, type: FileChangeType): Promise<void> => {
			await client.connection.sendNotification(DidChangeWatchedFilesNotification.type, { changes: [{ uri: pathToFileURL(join(root, path)).href, type }] })
		}
		try {
			// The open layout with unsaved text that breaks its contract: the check reads it, not the disk.
			const layout = join(root, 'app', 'layouts', 'default.meeko')
			const layoutUri = await client.open(layout, layoutSource.replace('outlet: object', 'outlet: object; missing: string'))
			await client.waitForDiagnostics(layoutUri, (items) => items.some((item) => item.code === 'MEEK_LAYOUT_PROPS'))

			// A new folder with an empty component, as the editor creates it: no failure anywhere.
			const navbar = join(root, 'app', 'components', 'Layout', 'LayoutNavbar.meeko')
			const navbarUri = pathToFileURL(navbar).href
			await mkdir(dirname(navbar), { recursive: true })
			await writeFile(navbar, '')
			await watched('app/components/Layout', FileChangeType.Created)
			await watched('app/components/Layout/LayoutNavbar.meeko', FileChangeType.Created)
			// A component that does not compile yet: its error goes to that file, not to the open ones.
			await writeFile(navbar, '<script lang="ts">const props = defineProps<{ title: string }>();</script>\n')
			await watched('app/components/Layout/LayoutNavbar.meeko', FileChangeType.Changed)
			await client.waitForDiagnostics(navbarUri, (items) => items.some((item) => item.code === 'MEEK007'))
			const layoutItems = client.diagnostics.get(layoutUri) ?? []
			assert.ok(
				layoutItems.some((item) => item.code === 'MEEK_LAYOUT_PROPS'),
				JSON.stringify(layoutItems),
			)
			assert.ok(!layoutItems.some((item) => item.code === 'MEEK_PROJECT_CHECK' || item.code === 'MEEK007'), JSON.stringify(layoutItems))

			// Saved with its content, as in the editor: the check runs again and the error goes away.
			const fixed = '<script lang="ts">const props = defineProps<{ title: string }>();</script>\n<template><nav>{props.title}</nav></template>\n'
			await client.open(navbar, fixed)
			await writeFile(navbar, fixed)
			await client.connection.sendNotification(DidSaveTextDocumentNotification.type, { textDocument: { uri: navbarUri } })
			await eventually(
				() => !client.diagnostics.get(navbarUri)?.some((item) => item.code === 'MEEK007' || item.code === 'MEEK_PROJECT_CHECK'),
				() => JSON.stringify(client.diagnostics.get(navbarUri)),
			)
			assert.ok(existsSync(join(root, '.meeko', 'types', 'app', 'components', 'Layout', 'LayoutNavbar.d.meeko.ts')), 'The new component has its declaration')

			// Fixing the layout's unsaved text and saving another file clears its contract.
			await client.change(layoutUri, layoutSource)
			await client.connection.sendNotification(DidSaveTextDocumentNotification.type, { textDocument: { uri: navbarUri } })
			await eventually(
				() => !client.diagnostics.get(layoutUri)?.some((item) => item.code === 'MEEK_LAYOUT_PROPS' || item.code === 'MEEK_PROJECT_CHECK'),
				() => JSON.stringify(client.diagnostics.get(layoutUri)),
			)

			// A removed folder checks the project again too.
			await client.connection.sendNotification(DidCloseTextDocumentNotification.type, { textDocument: { uri: navbarUri } })
			await rm(dirname(navbar), { recursive: true, force: true, maxRetries: 10, retryDelay: 200 })
			await watched('app/components/Layout', FileChangeType.Deleted)
			await eventually(
				() => !existsSync(join(root, '.meeko', 'types', 'app', 'components', 'Layout', 'LayoutNavbar.d.meeko.ts')),
				() => 'The declaration of the removed component is still there',
			)
		} finally {
			await client.close()
			await rm(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 })
		}
	})
})

describe('Meeko language server requests to the client', () => {
	test('a refresh the client rejects is logged and one still pending at shutdown is dropped, never an unhandled rejection', async () => {
		const root = await project('lsp-pending-refresh-', { 'lib/value.ts': 'export const value = 1;\n', 'A.meeko': '<script lang="ts">\nimport { value } from "./lib/value.js";\n</script>\n<template><p>{value}</p></template>\n' }, false)
		const rejections: unknown[] = []
		const onRejection = (reason: unknown): void => {
			rejections.push(reason)
		}
		process.on('unhandledRejection', onRejection)
		const client = await inProcess(root, { projectContracts: false })
		const logs: string[] = []
		client.connection.onNotification('window/logMessage', ({ message }: { message: string }) => {
			logs.push(message)
		})
		let refreshes = 0
		let answer: 'reject' | 'pending' = 'reject'
		client.connection.onRequest(SemanticTokensRefreshRequest.type, () => {
			refreshes++
			if (answer === 'reject') throw new Error('refresh refused by the client')
			// Never answered: the reply is still pending when the server's connection is disposed.
			return new Promise<void>(() => undefined)
		})
		const changed = (): Promise<void> => client.connection.sendNotification(DidChangeWatchedFilesNotification.type, { changes: [{ uri: pathToFileURL(join(root, 'lib', 'value.ts')).href, type: FileChangeType.Changed }] })
		try {
			const uri = await client.open(join(root, 'A.meeko'))
			await client.waitForDiagnostics(uri, () => true)
			// A real failure of the request reaches the client log.
			await changed()
			await eventually(
				() => logs.some((message) => message.includes('refresh refused by the client')),
				() => `The rejected refresh was not logged: ${JSON.stringify(logs)}`,
			)
			answer = 'pending'
			await changed()
			await eventually(
				() => refreshes === 2,
				() => `The server sent ${refreshes} refreshes`,
			)
		} finally {
			await client.close()
			// Unhandled rejections are reported after the microtask queue drains.
			await new Promise((done) => setTimeout(done, 50))
			process.off('unhandledRejection', onRejection)
			await rm(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 })
		}
		assert.deepEqual(rejections, [])
	})
})

test('meeko.classes settings are asked once per document, until a configuration change or a close', async () => {
	const root = await project(
		'lsp-class-settings-',
		{
			'app/styles/main.css': '.alpha { color: red; }\n',
			'app/pages/index.meeko': '<template><p class="alpha">x</p></template>\n',
		},
		false,
	)
	const client = await inProcess(root, { projectContracts: false }, { configuration: true, didChangeConfiguration: { dynamicRegistration: true } })
	let asked = 0
	client.connection.onRequest(ConfigurationRequest.type, (params) =>
		params.items.map((item) => {
			if (item.section !== 'meeko.classes') return null
			asked++
			// What a client from 1.12 sends with an active class provider extension, which keeps them cached.
			return { completion: 'on', activeExtensions: ['bradlc.vscode-tailwindcss'], tailwindActive: true }
		}),
	)
	try {
		const file = join(root, 'app/pages/index.meeko')
		let uri = await client.open(file)
		const hover = async (): Promise<void> => {
			const result = await client.connection.sendRequest(HoverRequest.type, { textDocument: { uri }, position: client.position(uri, 'alpha', 1) })
			assert.match((result!.contents as MarkupContent).value, /\.alpha/)
		}
		await hover()
		await hover()
		await client.connection.sendRequest(CompletionRequest.type, { textDocument: { uri }, position: client.position(uri, 'alpha', 1) })
		assert.equal(asked, 1, 'one workspace/configuration request for every completion and hover')
		// A pull-model client (VS Code) only notifies changes of a registered section.
		assert.ok(client.registered.includes(DidChangeConfigurationNotification.method), client.registered.join(', '))
		await client.connection.sendNotification(DidChangeConfigurationNotification.type, { settings: null })
		await hover()
		assert.equal(asked, 2, 'a configuration change asks again')
		await client.connection.sendNotification(DidCloseTextDocumentNotification.type, { textDocument: { uri } })
		uri = await client.open(file)
		await hover()
		assert.equal(asked, 3, 'a reopened document asks again')
	} finally {
		await client.close()
		await rm(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 })
	}
})
