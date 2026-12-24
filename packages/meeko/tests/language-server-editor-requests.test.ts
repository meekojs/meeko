import assert from 'node:assert/strict'
import { PassThrough } from 'node:stream'
import { after, before, describe, test } from 'node:test'
import { pathToFileURL } from 'node:url'
import { CodeActionRequest, createConnection, createProtocolConnection, DidOpenTextDocumentNotification, DocumentHighlightRequest, DocumentRangeFormattingRequest, ImplementationRequest, InitializedNotification, InitializeRequest, SelectionRangeRequest, ShutdownRequest, StreamMessageReader, StreamMessageWriter, TypeDefinitionRequest } from 'vscode-languageserver/node'

import type { LanguageProject } from './language-server-workspace.ts'

import { startLanguageServer } from '../src/language-server/server.ts'
import { languageProject } from './language-server-workspace.ts'

const page = `<script lang="ts">
import { unused } from "./values";
const count = 1;
</script>
<template><p>{count}</p></template>
`

const broken = '<script lang="ts">\nconst x = (;\n</script>\n<template><p></p></template>\n'

describe('language server: standard editor requests', () => {
	let workspace: LanguageProject
	let client: ReturnType<typeof createProtocolConnection>
	let capabilities: Record<string, unknown>
	let uri: string
	const at = { line: 4, character: 15 }

	const open = async (name: string, text: string): Promise<string> => {
		const opened = pathToFileURL(workspace.file(name)).href
		await client.sendNotification(DidOpenTextDocumentNotification.type, { textDocument: { uri: opened, languageId: 'meeko', version: 1, text } })
		return opened
	}

	before(async () => {
		workspace = await languageProject('lsp-editor-requests-', { 'Page.meeko': page, 'values.ts': 'export const unused = 1;\n' })
		const toServer = new PassThrough()
		const toClient = new PassThrough()
		const server = createConnection(new StreamMessageReader(toServer), new StreamMessageWriter(toClient))
		startLanguageServer(server)
		server.listen()
		client = createProtocolConnection(new StreamMessageReader(toClient), new StreamMessageWriter(toServer))
		client.onNotification(() => undefined)
		client.onRequest(() => null)
		client.listen()
		const rootUri = pathToFileURL(workspace.root).href
		capabilities = (await client.sendRequest(InitializeRequest.type, { processId: null, rootUri, capabilities: {}, initializationOptions: { trusted: false, warmup: false } })).capabilities as Record<string, unknown>
		await client.sendNotification(InitializedNotification.type, {})
		uri = await open('Page.meeko', page)
	})

	after(async () => {
		await client?.sendRequest(ShutdownRequest.type)
		client?.dispose()
		await workspace?.dispose()
	})

	test('the server announces and answers them', async () => {
		for (const provider of ['documentHighlightProvider', 'typeDefinitionProvider', 'implementationProvider', 'selectionRangeProvider', 'documentRangeFormattingProvider']) assert.equal(capabilities[provider], true, provider)
		const textDocument = { uri }
		assert.equal((await client.sendRequest(DocumentHighlightRequest.type, { textDocument, position: at }))?.length, 2)
		assert.ok(await client.sendRequest(TypeDefinitionRequest.type, { textDocument, position: at }))
		assert.ok(await client.sendRequest(ImplementationRequest.type, { textDocument, position: at }))
		assert.ok((await client.sendRequest(SelectionRangeRequest.type, { textDocument, positions: [at] }))?.[0]?.parent)
		assert.ok(Array.isArray(await client.sendRequest(DocumentRangeFormattingRequest.type, { textDocument, range: { start: at, end: at }, options: { tabSize: 2, insertSpaces: true } })))
	})

	test('organize imports is a source action, absent from the quick fixes', async () => {
		const kinds = async (only?: string[]): Promise<string[]> => {
			const line = { line: 1, character: 0 }
			const actions = await client.sendRequest(CodeActionRequest.type, { textDocument: { uri }, range: { start: line, end: line }, context: { diagnostics: [], ...(only ? { only } : {}) } })
			return (actions ?? []).flatMap((action) => ('kind' in action && action.kind?.startsWith('source') ? [action.kind] : []))
		}
		assert.deepEqual(await kinds(['source.organizeImports']), ['source.organizeImports'])
		assert.deepEqual(await kinds(), [])
	})

	test('a component that does not compile still selects and highlights from its text', async () => {
		const textDocument = { uri: await open('Broken.meeko', broken) }
		const position = { line: 3, character: 12 }
		assert.equal((await client.sendRequest(DocumentHighlightRequest.type, { textDocument, position }))?.length, 2)
		assert.ok((await client.sendRequest(SelectionRangeRequest.type, { textDocument, positions: [position] }))?.[0]?.parent)
	})
})
