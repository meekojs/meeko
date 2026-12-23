import type { CompletionList, ConfigurationParams, ProtocolConnection } from 'vscode-languageserver/node'

import assert from 'node:assert/strict'
import { writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { PassThrough } from 'node:stream'
import { after, before, test } from 'node:test'
import { pathToFileURL } from 'node:url'
import { CancellationTokenSource, CompletionRequest, ConfigurationRequest, createConnection, createProtocolConnection, DidOpenTextDocumentNotification, InitializedNotification, InitializeRequest, ShutdownRequest, StreamMessageReader, StreamMessageWriter } from 'vscode-languageserver/node'

import { startLanguageServer } from '../src/language-server/server.ts'
import { removeDirectory } from './helpers/remove-directory.ts'
import { createTempProject, linkRepositoryPackages } from './helpers/temp-project.ts'

const text = '<script lang="ts">\nconst user = { name: "a", age: 1 };\nuser.\n</script>\n<template><p>{user.name}</p></template>\n'

let root: string
let client: ProtocolConnection
let dispose: () => void
/** Run by the client when the server asks for its settings, before it answers. */
let onSettings: (() => void) | undefined

before(async () => {
	;({ root } = await createTempProject('lsp-cancellation-'))
	await writeFile(join(root, 'package.json'), '{"private":true,"type":"module"}\n')
	await linkRepositoryPackages(root)
	await writeFile(join(root, 'tsconfig.json'), JSON.stringify({ compilerOptions: { target: 'ES2022', module: 'ESNext', moduleResolution: 'Bundler', lib: ['ES2022', 'DOM'], types: [], strict: true, noEmit: true, skipLibCheck: true } }))
	const toServer = new PassThrough()
	const toClient = new PassThrough()
	const server = createConnection(new StreamMessageReader(toServer), new StreamMessageWriter(toClient))
	startLanguageServer(server)
	server.listen()
	client = createProtocolConnection(new StreamMessageReader(toClient), new StreamMessageWriter(toServer))
	client.onNotification('window/logMessage', () => undefined)
	client.onNotification('textDocument/publishDiagnostics', () => undefined)
	client.onRequest('client/registerCapability', () => undefined)
	client.onRequest(ConfigurationRequest.type, (params: ConfigurationParams) => {
		onSettings?.()
		onSettings = undefined
		return params.items.map(() => null)
	})
	client.listen()
	dispose = () => server.dispose()
	await client.sendRequest(InitializeRequest.type, {
		processId: null,
		rootUri: pathToFileURL(root).href,
		workspaceFolders: [{ uri: pathToFileURL(root).href, name: 'fixture' }],
		capabilities: { workspace: { configuration: true } },
		initializationOptions: { diagnosticsDelay: 0, trusted: false, projectContracts: false, warmup: false },
	})
	await client.sendNotification(InitializedNotification.type, {})
})

after(async () => {
	await client.sendRequest(ShutdownRequest.type)
	client.dispose()
	dispose()
	await removeDirectory(root)
})

test('a completion cancelled while it waits is not computed, and the next one is', async () => {
	const file = join(root, 'Card.meeko')
	await writeFile(file, text)
	const uri = pathToFileURL(file).href
	await client.sendNotification(DidOpenTextDocumentNotification.type, { textDocument: { uri, languageId: 'meeko', version: 1, text } })
	const position = { line: 2, character: 'user.'.length }
	// The request waits for the client's settings; the editor cancels it meanwhile (the user typed on).
	const source = new CancellationTokenSource()
	onSettings = () => source.cancel()
	const cancelled = await client.sendRequest(CompletionRequest.type, { textDocument: { uri }, position }, source.token)
	assert.equal(cancelled, null)
	// The settings are known now: the same completion, not cancelled, answers.
	const answered = (await client.sendRequest(CompletionRequest.type, { textDocument: { uri }, position })) as CompletionList | null
	const labels = answered?.items.map((item) => item.label) ?? []
	assert.ok(labels.includes('name') && labels.includes('age'), labels.join())
})
