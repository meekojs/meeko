import type { CompletionItem, CompletionList, Hover } from 'vscode-languageserver/node'

import assert from 'node:assert/strict'
import { mkdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { PassThrough } from 'node:stream'
import test from 'node:test'
import { pathToFileURL } from 'node:url'
import { TextDocument } from 'vscode-languageserver-textdocument'
import { CompletionRequest, ConfigurationRequest, createConnection, createProtocolConnection, DidChangeConfigurationNotification, DidOpenTextDocumentNotification, HoverRequest, InitializedNotification, InitializeRequest, ShutdownRequest, StreamMessageReader, StreamMessageWriter } from 'vscode-languageserver/node'

import { startLanguageServer } from '../src/language-server/server'
import { tempProject } from './helpers/temp-project'

const text = '<template><p>Hi</p></template>\n\n<style>\np { color: red; colo }\n</style>\n'

type Source = 'initializationOptions' | 'workspace/configuration' | 'didChangeConfiguration'

/** Arranca un servidor con la página abierta y devuelve el completado y el hover sobre `<style>`. */
async function connect(context: test.TestContext, source: Source, completion: boolean) {
	const root = await tempProject(context, 'lsp-css-completion')
	await mkdir(join(root, 'app/pages'), { recursive: true })
	await writeFile(join(root, 'package.json'), '{"private":true,"type":"module"}')
	const page = join(root, 'app/pages/index.meeko')
	await writeFile(page, text)
	const uri = pathToFileURL(page).href
	const toServer = new PassThrough()
	const toClient = new PassThrough()
	const server = createConnection(new StreamMessageReader(toServer), new StreamMessageWriter(toClient))
	startLanguageServer(server)
	server.listen()
	const client = createProtocolConnection(new StreamMessageReader(toClient), new StreamMessageWriter(toServer))
	client.onNotification('window/logMessage', () => undefined)
	client.onNotification('textDocument/publishDiagnostics', () => undefined)
	client.onRequest(ConfigurationRequest.type, ({ items }) => items.map(({ section }) => (section === 'meeko.css' && source === 'workspace/configuration' ? { completion } : {})))
	client.listen()
	context.after(async () => {
		await client.sendRequest(ShutdownRequest.type)
		client.dispose()
		server.dispose()
	})
	await client.sendRequest(InitializeRequest.type, {
		processId: null,
		rootUri: pathToFileURL(root).href,
		capabilities: { workspace: { configuration: source === 'workspace/configuration' } },
		initializationOptions: { trusted: false, projectContracts: false, diagnosticsDelay: 60_000, ...(source === 'initializationOptions' ? { css: { completion } } : {}) },
	})
	await client.sendNotification(InitializedNotification.type, {})
	await client.sendNotification(DidOpenTextDocumentNotification.type, { textDocument: { uri, languageId: 'meeko', version: 1, text } })
	if (source === 'didChangeConfiguration') await client.sendNotification(DidChangeConfigurationNotification.type, { settings: { meeko: { css: { completion } } } })
	const params = { textDocument: { uri }, position: TextDocument.create(uri, 'meeko', 1, text).positionAt(text.lastIndexOf('colo') + 4) }
	return {
		complete: async () => (await client.sendRequest(CompletionRequest.type, params)) as CompletionItem[] | CompletionList | null,
		hover: () => client.sendRequest(HoverRequest.type, { textDocument: { uri }, position: TextDocument.create(uri, 'meeko', 1, text).positionAt(text.indexOf('color') + 2) }) as Promise<Hover | null>,
	}
}

const sources: Source[] = ['initializationOptions', 'workspace/configuration', 'didChangeConfiguration']

for (const source of sources) {
	test(`meeko.css completion false removes the CSS completion of <style> and keeps its hover, set by ${source}`, { timeout: 30_000 }, async (context) => {
		const { complete, hover } = await connect(context, source, false)
		assert.equal(await complete(), null)
		assert.ok(await hover(), 'CSS hover stays on')
	})
}

test('CSS completion of <style> stays on without the setting', { timeout: 30_000 }, async (context) => {
	const { complete } = await connect(context, 'initializationOptions', true)
	const result = await complete()
	const items = Array.isArray(result) ? result : (result?.items ?? [])
	assert.ok(items.some(({ label }) => label === 'color'))
})
